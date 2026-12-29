// The mock's landing engine (issue 1537): the whole flow acted out over the sample worktrees, with the pure
// decisions of the real one (../../shared/landing*.ts) and its words. tests/engine-contract/suites/landings.ts
// holds the two to the same answers.

import type { Engine } from "../../shared/engine";
import type { EmitEngineEvent } from "../../shared/engine-events";
import { messageOf } from "../../shared/error-message";
import {
	type Landing, type LandingAnswer, type LandingApproveRequest, type LandingBranch, type LandingChangeRequest, type LandingConflict, type LandingPlanAnswer,
	type LandingPlanRequest, type LandingStartRequest, type SetAside, describeSetAside, landingPullRequestArguments, landingPullRequestBase, landingPullRequestCommand,
	landingWorktreeCommand,
} from "../../shared/landing";
import { landingOrder } from "../../shared/landing-order";
import { findBreaker } from "../../shared/landing-search";
import type { Repository, Worktree } from "../../shared/model";
import { describeTimberCommand } from "../../shared/timber-result";
import { worktreeSetupArguments } from "../../shared/worktree-commands";
import { mockHash } from "./mock-history";

export type LandingCapabilities = Pick<Engine, "planLanding" | "readLanding" | "startLanding" | "changeLanding" | "approveLanding">;

export interface LandingControls {
	/** Which branches Git cannot merge by itself (`with` null: with main). The mock, as the app for now, refuses every such file. */
	setLandingConflicts(repository: string, conflicts: LandingConflict[]): void;
	/** The check fails while `branch` is in the combination with all of `together`. Null: nothing breaks it any more. */
	breakLanding(repository: string, branch: string | null, together?: string[]): void;
	/** The next check fails once, as a flaky test does: it passes when run again. */
	failLandingCheckOnce(repository: string): void;
	/** Main gets a commit, as when a teammate's pull request is merged. */
	moveLandingMain(repository: string): void;
	/** Wait before each stage until `stepLanding`, or run through again. */
	holdLanding(held: boolean): void;
	/** Let a held landing go one stage on. Resolves when it waits again or has ended. */
	stepLanding(repository: string): Promise<void>;
	/** Resolves when the landing runs no more, or, while held, waits for a step. */
	landingSettled(repository: string): Promise<void>;
}

export interface MockLandingOptions {
	/** A repository of the pretend list, as it is read. */
	repository(path: string): Repository | undefined;
	/** Its local branches by name. */
	branches(repository: Repository): string[];
	/** The mock's own `newWorktree` and `createPullRequest`, standing in for Timber. */
	create: Engine["newWorktree"];
	pullRequest: Engine["createPullRequest"];
	emit: EmitEngineEvent;
	/** How long each stage takes. 0: it runs through at once. */
	stepMilliseconds: number;
}

/** What the controls made of a repository. */
interface World {
	conflicts: LandingConflict[];
	breaks: { branch: string; together: string[] } | null;
	failOnce: boolean;
	mainMoves: number;
}

interface Run {
	landing: Landing;
	branches: LandingBranch[];
	/** Set aside while combining, for that stack only: the next one decides them anew. */
	forNow: string[];
	abort: AbortController | null;
	/** Resolves at the next wait for a step, and when the run ends. */
	rest: PromiseWithResolvers<void>;
	/** Set while it waits for a step. */
	step: (() => void) | null;
}

const REFUSED_FILE = "Git cannot merge it, and there is no merge for it yet";
const refused = (message: string): LandingAnswer => ({ outcome: "refused", message });
const gone = () => refused("This landing is not there any more.");
const isText = (value: unknown): value is string => typeof value === "string" && value !== "";

function uncommittedIn(worktrees: readonly Worktree[], branch: string): string | null {
	const found = worktrees.find(worktree => worktree.branch === branch && worktree.changes.kind === "known" && worktree.changes.modified.length + worktree.changes.untracked.length > 0);
	return found?.path ?? null;
}

function mainBranchRef(repository: Repository): string | null {
	const primary = repository.worktrees.find(worktree => worktree.primary)?.branch;
	return repository.fallbackBase ?? (primary ? `refs/heads/${primary}` : null);
}

const headOf = (branch: string) => mockHash(`branch ${branch}`);

/** Why a chosen branch cannot take part, or null when it can. */
function unfit(repository: Repository, known: ReadonlySet<string>, mainRef: string, branch: string): SetAside["reason"] | null {
	if (!known.has(branch)) return { kind: "unreadable", why: "There is no local branch of this name" };
	const worktree = uncommittedIn(repository.worktrees, branch);
	if (worktree !== null) return { kind: "uncommitted", worktree };
	return mainRef.endsWith(`/${branch}`) ? { kind: "nothing-to-land" } : null;
}

export function createMockLanding(options: MockLandingOptions): LandingCapabilities & LandingControls {
	const worlds = new Map<string, World>();
	const runs = new Map<string, Run>();
	/** Repositories with a start under way, so that a second one waits for no answer of the first. */
	const starting = new Set<string>();
	let held = false;
	let ids = 0;
	let tried = 0;

	const world = (path: string): World => {
		const found = worlds.get(path) ?? { conflicts: [], breaks: null, failOnce: false, mainMoves: 0 };
		worlds.set(path, found);
		return found;
	};
	const listed = (path: string): Repository => {
		const repository = options.repository(path);
		if (repository === undefined) throw new Error(`${path} is not a repository in the app's list.`);
		return repository;
	};
	const mainNow = (repository: Repository) => {
		const ref = mainBranchRef(repository);
		if (ref === null) throw new Error("The app cannot tell which branch is main here.");
		return { ref, commit: mockHash(`${repository.path} ${ref} ${world(repository.path).mainMoves}`) };
	};

	function tell(run: Run): void {
		options.emit("landingChanged", { repository: run.landing.repository, landing: structuredClone(run.landing) });
	}
	function note(run: Run, text: string, command?: string): void {
		run.landing.steps.push({ at: new Date().toISOString(), text, ...(command === undefined ? {} : { command }) });
		tell(run);
	}
	function enter(run: Run, phase: Landing["phase"], message: string, command?: string): void {
		run.landing.phase = phase;
		run.landing.message = message;
		note(run, message, command);
	}
	function setAside(run: Run, entries: readonly SetAside[]): void {
		for (const entry of entries) {
			if (run.landing.setAside.some(other => other.branch === entry.branch)) continue;
			run.landing.setAside.push(entry);
			note(run, `Set aside ${entry.branch}: ${describeSetAside(entry.reason)}`);
		}
	}

	/** Takes what combining left out this time in place of what it left out of the stack before. */
	function setAsideForNow(run: Run, dropped: readonly SetAside[]): void {
		const before = run.forNow;
		run.landing.setAside = [...run.landing.setAside.filter(entry => !before.includes(entry.branch)), ...dropped];
		run.forNow = dropped.map(entry => entry.branch);
		for (const branch of before) if (!run.forNow.includes(branch)) note(run, `${branch} lands after all`);
		for (const { branch, reason } of dropped) if (!before.includes(branch)) note(run, `Set aside ${branch}: ${describeSetAside(reason)}`);
	}

	/** One stage's time: a step while held, else the pace. A stop ends either wait. */
	async function pause(run: Run, signal: AbortSignal): Promise<void> {
		const released = Promise.withResolvers<void>();
		signal.addEventListener("abort", () => released.resolve(), { once: true });
		if (held) {
			run.step = released.resolve;
			run.rest.resolve();
		} else if (options.stepMilliseconds > 0) setTimeout(released.resolve, options.stepMilliseconds);
		else released.resolve();
		await released.promise;
		run.step = null;
		signal.throwIfAborted();
	}

	function planned(repository: Repository, names: readonly string[]) {
		const main = mainNow(repository);
		const known = new Set(options.branches(repository));
		const chosen = [...new Set(names)];
		const out: SetAside[] = chosen.flatMap(branch => {
			const reason = unfit(repository, known, main.ref, branch);
			return reason === null ? [] : [{ branch, reason }];
		});
		const taking = chosen.filter(name => !out.some(entry => entry.branch === name));
		const conflicts = world(repository.path).conflicts.filter(conflict => taking.includes(conflict.branch) && (conflict.with === null || taking.includes(conflict.with)));
		const branches = chosen.filter(name => known.has(name)).map(name => ({ name, head: headOf(name) }));
		return { branches, main, conflicts, setAside: out, order: landingOrder({ branches: taking, conflicts }) };
	}

	function branchName(repository: Repository): string {
		const today = new Date();
		const two = (value: number) => String(value).padStart(2, "0");
		const stem = `landing/${today.getFullYear()}-${two(today.getMonth() + 1)}-${two(today.getDate())}`;
		const taken = new Set(options.branches(repository));
		let name = stem;
		for (let number = 2; taken.has(name); number++) name = `${stem}-${number}`;
		return name;
	}

	/** The file the merge refuses when `branch` lands after `before`, or null when Git merges it. */
	function refusedFile(path: string, branch: string, before: readonly string[]): string | null {
		const meets = (conflict: LandingConflict) => (conflict.branch === branch && (conflict.with === null || before.includes(conflict.with)))
			|| (conflict.with === branch && before.includes(conflict.branch));
		return world(path).conflicts.find(meets)?.files[0] ?? null;
	}

	function build(run: Run, names: readonly string[]) {
		let tip = run.landing.main.commit;
		const landed: Landing["landed"] = [];
		const dropped: SetAside[] = [];
		for (const branch of names) {
			const file = refusedFile(run.landing.repository, branch, landed.map(entry => entry.branch));
			if (file !== null) {
				dropped.push({ branch, reason: { kind: "refused", file, why: REFUSED_FILE } });
				continue;
			}
			tip = mockHash(`${tip} ${branch}`);
			landed.push({ branch, commit: tip, merged: [] });
		}
		return { tip, landed, dropped };
	}

	const breaksWith = (path: string, names: readonly string[]): boolean => {
		const { breaks } = world(path);
		return breaks !== null && [breaks.branch, ...breaks.together].every(name => names.includes(name));
	};

	/** The check on a combination: run once more when it fails. */
	async function passes(run: Run, names: readonly string[], signal: AbortSignal): Promise<boolean> {
		const { check, repository } = run.landing;
		if (check === "") return true;
		const state = world(repository);
		for (const last of [false, true]) {
			tried += 1;
			note(run, `Running the check on ${mockHash(`${tried} ${names.join()}`).slice(0, 10)}`, check);
			await pause(run, signal);
			const flaked = state.failOnce;
			state.failOnce = false;
			if (!flaked && !breaksWith(repository, names)) {
				note(run, last ? "It passed the second time: the failure was not the branches'." : "The check passed");
				return true;
			}
			run.landing.output = `1 test failed${names.length === 0 ? "" : ` with ${names.join(", ")}`}`;
			note(run, last ? "The check failed twice" : "The check failed. Running it once more.");
		}
		return false;
	}

	async function search(run: Run, names: readonly string[], signal: AbortSignal): Promise<void> {
		enter(run, "searching", "Looking for the branch that breaks the check");
		const blame = await findBreaker({ branches: names, probe: chosen => passes(run, chosen, signal) });
		setAside(run, [{ branch: blame.branch, reason: blame.with.length === 0 ? { kind: "breaks-alone" } : { kind: "breaks-together", with: blame.with } }]);
	}

	async function land(run: Run, signal: AbortSignal): Promise<void> {
		const { landing } = run;
		for (;;) {
			enter(run, "combining", "Combining the branches");
			await pause(run, signal);
			const built = build(run, landing.order.filter(name => run.forNow.includes(name) || !landing.setAside.some(entry => entry.branch === name)));
			landing.landed = built.landed;
			setAsideForNow(run, built.dropped);
			if (built.landed.length === 0) throw new Error("No branch is left to land.");
			enter(run, "checking", landing.check === "" ? "No check was given, so nothing is tested" : "Checking the combination");
			const names = built.landed.map(entry => entry.branch);
			if (await passes(run, names, signal)) {
				landing.commit = built.tip;
				landing.output = null;
				enter(run, "ready", landing.check === "" ? `${landing.branch} is combined and not tested. Nothing was pushed.` : `The check passed on ${built.tip.slice(0, 10)}. Nothing was pushed.`);
				return;
			}
			await search(run, names, signal);
		}
	}

	async function createWorktree(run: Run, signal: AbortSignal): Promise<void> {
		const { landing } = run;
		enter(run, "creating", `Making ${landing.branch} with Timber`, landingWorktreeCommand(landing.repository, landing.branch, landing.main.ref));
		await pause(run, signal);
		const made = await options.create({ repository: landing.repository, name: landing.branch, base: landing.main.ref });
		if (made.outcome === "cancelled") throw new Error("Timber cancelled making the worktree.");
		if (made.outcome === "failed") throw new Error(made.failure.diagnostic);
		landing.worktree = made.worktree.path;
		options.emit("repositoryChanged", landing.repository);
		signal.throwIfAborted();
		if (made.setupSkipped) note(run, "Running the setup scripts", describeTimberCommand(worktreeSetupArguments(made.worktree.path)));
	}

	async function work(run: Run, signal: AbortSignal): Promise<void> {
		const { landing } = run;
		if (landing.worktree === null) {
			enter(run, "planning", "Working out the conflicts and the order");
			await pause(run, signal);
			const plan = planned(listed(landing.repository), run.branches.map(branch => branch.name));
			landing.order = plan.order;
			landing.setAside = [];
			run.forNow = [];
			setAside(run, plan.setAside);
			note(run, `Order: ${plan.order.join(", ") || "none"}`);
			await createWorktree(run, signal);
		}
		await land(run, signal);
	}

	function go(run: Run): void {
		const abort = new AbortController();
		run.abort = abort;
		run.rest = Promise.withResolvers();
		// A turn later, so that the caller has its answer before the first change is told.
		void Promise.resolve().then(() => work(run, abort.signal)).catch((error: unknown) => {
			if (abort.signal.aborted) enter(run, "stopped", "Stopped. Continue goes on from what was done.");
			else enter(run, "failed", messageOf(error));
		}).finally(() => {
			run.abort = null;
			run.rest.resolve();
		});
	}

	function begin(repository: string, start: Pick<LandingStartRequest, "branches" | "main" | "branch" | "check">): Run {
		ids += 1;
		const landing: Landing = {
			id: `mock-landing-${ids}`, repository, branch: start.branch, worktree: null, main: { ...start.main }, check: start.check.trim(),
			phase: "planning", message: "Working out the conflicts and the order", order: [], landed: [], setAside: [], commit: null, output: null, pullRequest: null, steps: [],
		};
		const run: Run = { landing, branches: structuredClone(start.branches), forNow: [], abort: null, rest: Promise.withResolvers(), step: null };
		runs.set(repository, run);
		tell(run);
		go(run);
		return run;
	}

	const done = (run: Run): LandingAnswer => ({ outcome: "done", landing: structuredClone(run.landing) });

	/** Main and the branches that are not where this landing took them from. */
	function movedSince(run: Run): string[] {
		const repository = listed(run.landing.repository);
		const known = new Set(options.branches(repository));
		const branches = run.branches.filter(branch => !known.has(branch.name) || headOf(branch.name) !== branch.head).map(branch => branch.name);
		return mainNow(repository).commit === run.landing.main.commit ? branches : [landingPullRequestBase(run.landing.main.ref), ...branches];
	}

	const movedAnswer = (moved: string[]): LandingAnswer => ({ outcome: "moved", moved, message: `Moved since the check: ${moved.join(", ")}. Land them again to check anew.` });

	const actions: Record<Exclude<LandingChangeRequest["action"], "stop">, (run: Run) => LandingAnswer> = {
		continue(run) {
			if (run.landing.phase !== "stopped") return refused("Only a stopped landing can go on.");
			const moved = movedSince(run);
			if (moved.length > 0) return movedAnswer(moved);
			go(run);
			return done(run);
		},
		again(run) {
			const repository = listed(run.landing.repository);
			const known = new Set(options.branches(repository));
			const branches = run.branches.filter(branch => known.has(branch.name)).map(({ name }) => ({ name, head: headOf(name) }));
			if (branches.length === 0) return refused("None of the branches is there any more.");
			return done(begin(repository.path, { branches, main: mainNow(repository), branch: branchName(repository), check: run.landing.check }));
		},
		forget(run) {
			const { repository } = run.landing;
			runs.delete(repository);
			options.emit("landingChanged", { repository, landing: null });
			return { outcome: "done", landing: null };
		},
	};

	/** Why a start is refused, or null when it may begin. */
	function whyNotStart({ repository, main, branches, branch, command }: LandingStartRequest): string | null {
		const found = listed(repository);
		const now = mainNow(found);
		if (now.ref !== main.ref || now.commit !== main.commit) return "Main moved since the plan. Plan again.";
		const known = new Set(options.branches(found));
		const moved = branches.filter(chosen => !known.has(chosen.name) || headOf(chosen.name) !== chosen.head);
		if (moved.length > 0) return `Moved since the plan: ${moved.map(chosen => chosen.name).join(", ")}. Plan again.`;
		return landingWorktreeCommand(repository, branch, main.ref) === command ? null : "The command is not the one shown any more. Plan again.";
	}

	async function start(request: LandingStartRequest): Promise<LandingAnswer> {
		const { repository, branches, branch, command, main, check } = request;
		if (![repository, branch, command, main.ref, main.commit].every(isText) || branch.startsWith("-") || typeof check !== "string" || branches.length === 0) {
			return refused("The request to start a landing is not complete.");
		}
		const current = runs.get(repository)?.landing;
		if (starting.has(repository) || (current !== undefined && current.phase !== "opened")) return refused("This repository has a landing already. Forget it first.");
		starting.add(repository);
		try {
			await Promise.resolve();
			const why = whyNotStart(request);
			return why === null ? done(begin(repository, request)) : refused(why);
		} finally {
			starting.delete(repository);
		}
	}

	async function change({ repository, id, action }: LandingChangeRequest): Promise<LandingAnswer> {
		const run = runs.get(repository);
		if (run === undefined || run.landing.id !== id) return gone();
		if (action === "stop") {
			if (run.abort === null) return refused("Nothing is running that could be stopped.");
			// Settled once it has stopped, though it waited for a step until now.
			run.rest = Promise.withResolvers();
			run.abort.abort();
			return done(run);
		}
		if (run.abort !== null || run.landing.phase === "opening") return refused("Stop it first.");
		return actions[action](run);
	}

	/** Why an approval is refused before anything is looked up, or null. */
	function whyNotApprove(landing: Landing, { commit, title, body, command }: LandingApproveRequest): string | null {
		if (landing.phase !== "ready") return "Only a checked landing can be approved.";
		if (landing.check === "") return "Nothing was tested, so this landing cannot be approved. Land again with a check.";
		if (commit !== landing.commit) return "That is not the commit the check passed on.";
		return command === landingPullRequestCommand(landing, title, body) ? null : "The command is not the one shown any more. Look again.";
	}

	async function open(run: Run, request: LandingApproveRequest): Promise<LandingAnswer> {
		const { landing } = run;
		const moved = movedSince(run);
		if (moved.length > 0) return movedAnswer(moved);
		note(run, "Opening the pull request", request.command);
		const result = await options.pullRequest({ repository: landing.repository, ...landingPullRequestArguments(landing, request.title, request.body) });
		if (result.outcome !== "created" && result.outcome !== "exists") return refused(result.failure.diagnostic);
		landing.pullRequest = { number: result.number, url: result.url };
		enter(run, "opened", `Pull request #${result.number} is open.`);
		return done(run);
	}

	async function approve(request: LandingApproveRequest): Promise<LandingAnswer> {
		const run = runs.get(request.repository);
		if (run === undefined || run.landing.id !== request.id) return gone();
		const why = whyNotApprove(run.landing, request);
		if (why !== null) return refused(why);
		// Set before anything is awaited, so a second approval finds it taken.
		enter(run, "opening", "Looking whether anything moved");
		const answer = await open(run, request).catch((error: unknown) => refused(messageOf(error)));
		if (answer.outcome !== "done") enter(run, "ready", answer.message);
		return answer;
	}

	const answered = <Request>(task: (request: Request) => Promise<LandingAnswer>) => (request: Request) =>
		task(request).catch((error: unknown) => refused(messageOf(error)));

	return {
		async planLanding(request: LandingPlanRequest): Promise<LandingPlanAnswer> {
			const { repository, branches } = request;
			if (!isText(repository) || branches.length === 0 || !branches.every(isText)) return { outcome: "failed", message: "The request to plan a landing is not complete." };
			try {
				const found = listed(repository);
				const { setAside: out, ...plan } = planned(found, branches);
				const branch = branchName(found);
				return { outcome: "planned", plan: structuredClone({ ...plan, setAside: out, branch, command: landingWorktreeCommand(repository, branch, plan.main.ref) }) };
			} catch (error) {
				return { outcome: "failed", message: messageOf(error) };
			}
		},
		async readLanding(repository) {
			const run = runs.get(repository);
			return run === undefined ? null : structuredClone(run.landing);
		},
		startLanding: answered(start),
		changeLanding: answered(change),
		approveLanding: answered(approve),
		setLandingConflicts(repository, conflicts) {
			world(repository).conflicts = structuredClone(conflicts);
		},
		breakLanding(repository, branch, together = []) {
			world(repository).breaks = branch === null ? null : { branch, together: [...together] };
		},
		failLandingCheckOnce(repository) {
			world(repository).failOnce = true;
		},
		moveLandingMain(repository) {
			world(repository).mainMoves += 1;
		},
		holdLanding(next) {
			held = next;
			if (!next) for (const run of runs.values()) run.step?.();
		},
		async stepLanding(repository) {
			const run = runs.get(repository);
			if (run === undefined || run.abort === null) return;
			await run.rest.promise;
			if (run.step === null) return;
			const release = run.step;
			run.step = null;
			run.rest = Promise.withResolvers();
			release();
			await run.rest.promise;
		},
		async landingSettled(repository) {
			const run = runs.get(repository);
			if (run !== undefined && run.abort !== null) await run.rest.promise;
		},
	};
}
