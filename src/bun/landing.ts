// The landing engine's runner (issue 1537): plans, makes the landing worktree through Timber, combines the branches,
// checks the combination, sets aside what breaks it, and opens one pull request once the person approves. One
// landing per repository. Every step is saved, so a landing goes on after a restart from what was done.
//
// The repository's turns are held only for this file's own writes: Timber's commands take the same turns, and
// holding one around them would wait on itself.
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { landingPullRequestArguments, landingPullRequestBase, landingPullRequestCommand, landingWorktreeCommand, type Landing, type LandingAnswer, type LandedBranch, type LandingApproveRequest, type LandingChangeRequest, type LandingPlanAnswer, type LandingPlanRequest, type LandingStartRequest, type MergeFile, type SetAside, describeSetAside } from "../shared/landing";
import { findBreaker } from "../shared/landing-search";
import { messageOf } from "../shared/error-message";
import { describeTimberCommand } from "../shared/timber-result";
import { worktreeSetupArguments } from "../shared/worktree-commands";
import type { Repository } from "../shared/model";
import { runCheck } from "./landing-check";
import { combine, refuseEveryFile } from "./landing-combine";
import { createGit } from "./landing-git";
import { commitOf, landingBranchName, localHeads, mainRefOf, planBranches } from "./landing-plan";
import type { LandingMemory, LandingStore, StoredLanding } from "./landing-store";
import { type RepositoryTurns, createRepositoryTurns } from "./repository-turns";
import type { WorktreeCommands } from "./worktree-commands";

export { createLandingStore } from "./landing-store";

export interface LandingRunnerOptions {
	timber: Pick<WorktreeCommands, "create" | "pullRequest">;
	/** The worktrees of a repository in the app's list right now; null when it is not in the list. */
	repository(path: string): Promise<Repository | null>;
	/** Runs Timber's setup scripts in the new worktree; answers why they failed, or null. */
	setUp(repository: string, worktree: string, signal: AbortSignal): Promise<string | null>;
	/** Merges a file Git could not. Refuses every one by default. */
	merge?: MergeFile;
	store: LandingStore;
	changed(landing: Landing | null, repository: string): void;
	turns?: RepositoryTurns;
	environment?: Record<string, string | undefined>;
	now?: () => Date;
}

export interface LandingRunner {
	plan(request: LandingPlanRequest): Promise<LandingPlanAnswer>;
	read(repository: string): Promise<Landing | null>;
	/** Answers once it is under way; the rest is told by `changed`. */
	start(request: LandingStartRequest): Promise<LandingAnswer>;
	change(request: LandingChangeRequest): Promise<LandingAnswer>;
	approve(request: LandingApproveRequest): Promise<LandingAnswer>;
	/** The app is closing: kill what runs, save. */
	close(): Promise<void>;
	/** Resolves when nothing runs for the repository (for scripts and tests). */
	settled(repository: string): Promise<void>;
}

/** A landing as it is held: what is kept, and what runs for it now. */
interface Live {
	stored: StoredLanding;
	abort: AbortController | null;
	running: Promise<void>;
}

/** Why a landing cannot go on, in words for the person. */
class Halt extends Error {}

const STEP_LIMIT = 500;
const REMOTE_ASK_MILLISECONDS = 60_000;

/** What each phase was doing, for a landing the app closed on. */
const DOING: Partial<Record<Landing["phase"], string>> = {
	planning: "checking the branches",
	creating: "making the landing worktree",
	combining: "combining the branches",
	checking: "running the check",
	searching: "looking for the branch that breaks the check",
	opening: "opening the pull request",
};

const closedWhile = (doing: string) => `The app closed while it was ${doing}. Continue to go on.`;
const short = (commit: string) => commit.slice(0, 10);
const refused = (message: string): LandingAnswer => ({ outcome: "refused", message });

const isText = (value: unknown): value is string => typeof value === "string" && value !== "";
const isBranches = (value: unknown): boolean => Array.isArray(value) && value.length > 0 && value.every(branch => isText(branch?.name) && isText(branch?.head));

function isStartRequest(request: LandingStartRequest): boolean {
	const { repository, branches, main, branch, check, command } = request ?? {};
	return [repository, branch, command, main?.ref, main?.commit].every(isText) && !branch.startsWith("-") && typeof check === "string" && isBranches(branches);
}

const isPlanRequest = (request: LandingPlanRequest): boolean =>
	isText(request?.repository) && Array.isArray(request.branches) && request.branches.length > 0 && request.branches.every(isText);

/** What is set aside for good: by the plan or by the check, and not only by the stack it was combined with. */
const forGood = ({ landing, memory }: StoredLanding): SetAside[] => landing.setAside.filter(entry => !memory.forNow.includes(entry.branch));

/** The branches set aside so far that keep those built on them out. */
const held = (setAside: readonly SetAside[]): Set<string> => new Set(setAside.filter(entry => entry.reason.kind !== "nothing-to-land").map(entry => entry.branch));

/** Every commit this landing may have left its worktree at. */
const madeCommits = ({ landing, memory }: StoredLanding): Set<string> =>
	new Set([landing.main.commit, ...Object.values(memory.commits).flatMap(landed => (landed === null ? [] : [landed.commit]))]);

export function createLandingRunner(options: LandingRunnerOptions): LandingRunner {
	const { timber, store, changed, merge = refuseEveryFile, now = () => new Date() } = options;
	const environment = options.environment ?? process.env;
	const turns = options.turns ?? createRepositoryTurns();
	const git = createGit(environment);
	const records = new Map<string, Live>();
	/** Repositories with a start under way, so that a second one waits for no answer of the first. */
	const starting = new Set<string>();

	const save = () => store.save([...records.values()].map(live => live.stored));
	const tell = (live: Live) => {
		save();
		changed(structuredClone(live.stored.landing), live.stored.landing.repository);
	};

	function step(live: Live, text: string, command?: string): void {
		const { steps } = live.stored.landing;
		steps.push({ at: now().toISOString(), text, ...(command === undefined ? {} : { command }) });
		steps.splice(0, steps.length - STEP_LIMIT);
		tell(live);
	}

	function enter(live: Live, phase: Landing["phase"], message: string, command?: string): void {
		live.stored.landing.phase = phase;
		live.stored.landing.message = message;
		step(live, message, command);
	}

	for (const stored of store.load()) {
		const live: Live = { stored, abort: null, running: Promise.resolve() };
		records.set(stored.landing.repository, live);
		const doing = DOING[stored.landing.phase];
		if (doing !== undefined) enter(live, "stopped", closedWhile(doing));
	}

	async function listed(path: string): Promise<Repository> {
		const repository = await options.repository(path);
		if (repository === null) throw new Halt(`${path} is not a repository in the app's list.`);
		return repository;
	}

	async function mainNow(repository: Repository): Promise<{ ref: string; commit: string }> {
		const ref = await mainRefOf(git, repository);
		const commit = ref === null ? null : await commitOf(git, repository.path, ref);
		if (ref === null || commit === null) throw new Halt("The app cannot tell which branch is main here.");
		return { ref, commit };
	}

	/** The commit `branch` makes on `tip`, from the one made before when there is one, or why the merge refused it. */
	async function commitFor({ landing, memory }: StoredLanding, branch: string, tip: string): Promise<{ made: LandedBranch | null } | { refusal: SetAside["reason"] }> {
		const key = `${tip} ${branch}`;
		const known = memory.commits[key];
		if (known !== undefined) return { made: known };
		const heads = new Map(memory.branches.map(chosen => [chosen.name, chosen.head]));
		const below = memory.deps[branch]!.map(name => heads.get(name)!);
		const combined = await combine({ git, cwd: landing.repository, branch, head: heads.get(branch)!, tip, main: landing.main.commit, below, merge });
		if (combined.kind === "refused") return { refusal: { kind: "refused", file: combined.file, why: combined.why } };
		const made = combined.kind === "landed" ? combined.landed : null;
		memory.commits[key] = made;
		return { made };
	}

	/** Puts `names` on main, one commit each. */
	async function build(live: Live, names: readonly string[], signal: AbortSignal) {
		const { landing, memory } = live.stored;
		const out = held(forGood(live.stored));
		let tip = landing.main.commit;
		const landed: LandedBranch[] = [];
		const dropped: SetAside[] = [];
		const drop = (branch: string, reason: SetAside["reason"]) => {
			if (reason.kind !== "nothing-to-land") out.add(branch);
			dropped.push({ branch, reason });
		};
		for (const branch of names) {
			signal.throwIfAborted();
			const needed = memory.deps[branch]!.find(other => out.has(other));
			const result = needed === undefined ? await commitFor(live.stored, branch, tip) : { refusal: { kind: "needs" as const, branch: needed } };
			if ("refusal" in result) drop(branch, result.refusal);
			else if (result.made === null) drop(branch, { kind: "nothing-to-land" });
			else {
				landed.push(result.made);
				tip = result.made.commit;
			}
		}
		return { tip, landed, dropped };
	}

	/** Why the landing worktree is not one this landing may move or publish, or null when it is. */
	async function worktreeTrouble(stored: StoredLanding, at?: string): Promise<string | null> {
		const { landing } = stored;
		const cwd = landing.worktree!;
		const on = await git.attempt(cwd, ["symbolic-ref", "--quiet", "HEAD"]);
		if (on.stdout.trim() !== `refs/heads/${landing.branch}`) return `The landing worktree is no longer on ${landing.branch}.`;
		const head = await commitOf(git, cwd, "HEAD");
		if (head === null || (at === undefined ? !madeCommits(stored).has(head) : head !== at)) return `${landing.branch} moved since the landing left it.`;
		const changes = await git.run(cwd, ["status", "--porcelain", "--untracked-files=no"]);
		return changes === "" ? null : `The landing worktree has changed files:\n${changes.trimEnd()}`;
	}

	/** Moves the landing worktree to one of the landing's commits, keeping anything that is not committed. */
	function move(live: Live, commit: string): Promise<void> {
		const { landing } = live.stored;
		return turns.inTurn(landing.repository, async () => {
			const trouble = await worktreeTrouble(live.stored);
			if (trouble !== null) throw new Halt(`${trouble} Nothing was changed.`);
			await git.run(landing.worktree!, ["-c", "core.hooksPath=/dev/null", "reset", "--quiet", "--keep", commit, "--"]);
		});
	}

	async function checkOnce(live: Live, commit: string, signal: AbortSignal): Promise<boolean> {
		const { landing } = live.stored;
		step(live, `Running the check on ${short(commit)}`, landing.check);
		const run = await runCheck(landing.check, landing.worktree!, environment, signal);
		signal.throwIfAborted();
		const trouble = await worktreeTrouble(live.stored, commit);
		if (trouble !== null) throw new Halt(`After the check: ${trouble} Nothing was discarded.`);
		if (!run.passed) landing.output = run.output;
		return run.passed;
	}

	/** Whether the check passes on a commit: run once more when it fails, and remembered by the tree. */
	async function passes(live: Live, commit: string, signal: AbortSignal): Promise<boolean> {
		const { landing, memory } = live.stored;
		if (landing.check === "") return true;
		const tree = (await git.run(landing.repository, ["rev-parse", `${commit}^{tree}`])).trim();
		const known = memory.results[tree];
		if (known !== undefined) return known;
		await move(live, commit);
		let passed = await checkOnce(live, commit, signal);
		if (!passed) {
			step(live, "The check failed. Running it once more.");
			passed = await checkOnce(live, commit, signal);
			if (passed) step(live, "It passed the second time: the failure was not the branches'.");
		}
		memory.results[tree] = passed;
		step(live, passed ? "The check passed" : "The check failed twice");
		return passed;
	}

	const sayAside = (live: Live, { branch, reason }: SetAside) => step(live, `Set aside ${branch}: ${describeSetAside(reason)}`);

	/** Sets branches aside for good. */
	function setAside(live: Live, entries: readonly SetAside[]): void {
		const { landing, memory } = live.stored;
		for (const entry of entries) {
			const kept = forGood(live.stored);
			if (kept.some(other => other.branch === entry.branch)) continue;
			landing.setAside = [...landing.setAside.filter(other => other.branch !== entry.branch), entry];
			memory.forNow = memory.forNow.filter(name => name !== entry.branch);
			sayAside(live, entry);
		}
	}

	/** Takes what combining left out this time in place of what it left out of the stack before. */
	function setAsideForNow(live: Live, dropped: readonly SetAside[]): void {
		const { landing, memory } = live.stored;
		const before = landing.setAside.filter(entry => memory.forNow.includes(entry.branch));
		landing.setAside = [...forGood(live.stored), ...dropped];
		memory.forNow = dropped.map(entry => entry.branch);
		for (const { branch } of before) if (!memory.forNow.includes(branch)) step(live, `${branch} lands after all`);
		for (const entry of dropped) if (!before.some(other => isDeepStrictEqual(other, entry))) sayAside(live, entry);
	}

	/** Sets aside the branch that breaks a combination that fails, and those built on it. */
	async function search(live: Live, names: readonly string[], signal: AbortSignal): Promise<void> {
		const { landing, memory } = live.stored;
		enter(live, "searching", "Looking for the branch that breaks the check");
		if (!await passes(live, landing.main.commit, signal)) throw new Halt("The check fails on main itself, so no branch is to blame.");
		const blame = await findBreaker({
			branches: names,
			dependsOn: new Map(Object.entries(memory.deps)),
			probe: async chosen => {
				const built = await build(live, chosen, signal);
				if (built.dropped.some(entry => entry.reason.kind !== "nothing-to-land")) return null;
				return passes(live, built.tip, signal);
			},
		});
		setAside(live, [{ branch: blame.branch, reason: blame.with.length === 0 ? { kind: "breaks-alone" } : { kind: "breaks-together", with: blame.with } }]);
		setAside(live, names.filter(name => memory.deps[name]!.includes(blame.branch)).map(branch => ({ branch, reason: { kind: "needs", branch: blame.branch } })));
	}

	/** Combines and checks, setting aside what breaks the check, until what is left passes. */
	async function land(live: Live, signal: AbortSignal): Promise<void> {
		const { landing } = live.stored;
		for (;;) {
			enter(live, "combining", "Combining the branches");
			const names = landing.order.filter(name => !forGood(live.stored).some(entry => entry.branch === name));
			const built = await build(live, names, signal);
			landing.landed = built.landed;
			setAsideForNow(live, built.dropped);
			if (built.landed.length === 0) throw new Halt("No branch is left to land.");
			enter(live, "checking", landing.check === "" ? "No check was given, so nothing is tested" : "Checking the combination");
			if (await passes(live, built.tip, signal)) {
				await move(live, built.tip);
				landing.commit = built.tip;
				landing.output = null;
				enter(live, "ready", landing.check === "" ? `${landing.branch} is combined and not tested. Nothing was pushed.` : `The check passed on ${short(built.tip)}. Nothing was pushed.`);
				return;
			}
			// One that changes nothing here may be what another is built on, and land without the branch that has its change.
			const left = new Set(built.dropped.filter(entry => entry.reason.kind !== "nothing-to-land").map(entry => entry.branch));
			await search(live, names.filter(name => !left.has(name)), signal);
		}
	}

	/** Works out order and set-aside branches on `main`, and keeps them. */
	async function planOn(live: Live, main: { ref: string; commit: string }): Promise<void> {
		const { landing, memory } = live.stored;
		const planned = await planBranches({ git, repository: await listed(landing.repository), names: memory.branches.map(branch => branch.name), main });
		landing.main = main;
		landing.order = planned.order;
		landing.setAside = [];
		memory.forNow = [];
		memory.deps = planned.deps;
		setAside(live, planned.setAside);
		step(live, `Order: ${planned.order.join(", ") || "none"}`);
	}

	/** Makes the landing worktree with Timber, or takes the one a closed app left behind. */
	async function createWorktree(live: Live, signal: AbortSignal): Promise<void> {
		const { landing, memory } = live.stored;
		const left = (await listed(landing.repository)).worktrees.find(worktree => worktree.branch === landing.branch);
		// Only a landing that asked Timber for it before: a branch of this name is otherwise not its own.
		if (left !== undefined && landing.steps.some(entry => entry.command !== undefined)) {
			landing.worktree = left.path;
			memory.setUp = false;
		} else {
			enter(live, "creating", `Making ${landing.branch} with Timber`, landingWorktreeCommand(landing.repository, landing.branch, landing.main.ref));
			const made = await timber.create({ repository: landing.repository, name: landing.branch, base: landing.main.ref });
			if (made.outcome === "cancelled") throw new Halt("Timber cancelled making the worktree.");
			if (made.outcome === "failed") throw new Halt(made.failure.diagnostic);
			landing.worktree = made.worktree.path;
			memory.setUp = !made.setupSkipped;
		}
		tell(live);
		// Before a stop is heeded: the worktree is at this main, and going on starts from it.
		const head = await commitOf(git, landing.worktree, "HEAD");
		if (head !== null && head !== landing.main.commit) {
			step(live, `Timber fetched a newer main, ${short(head)}. Planning on it.`);
			await planOn(live, { ref: landing.main.ref, commit: head });
		}
		signal.throwIfAborted();
	}

	async function setUpWorktree(live: Live, signal: AbortSignal): Promise<void> {
		const { landing, memory } = live.stored;
		if (memory.setUp) return;
		enter(live, "creating", "Running the setup scripts", describeTimberCommand(worktreeSetupArguments(landing.worktree!)));
		const why = await options.setUp(landing.repository, landing.worktree!, signal);
		signal.throwIfAborted();
		if (why !== null) throw new Halt(`Setting up the worktree failed: ${why}`);
		memory.setUp = true;
	}

	async function work(live: Live, signal: AbortSignal): Promise<void> {
		const { landing } = live.stored;
		if (landing.worktree === null) {
			enter(live, "planning", "Working out the conflicts and the order");
			await planOn(live, landing.main);
			signal.throwIfAborted();
			await createWorktree(live, signal);
		}
		await setUpWorktree(live, signal);
		signal.throwIfAborted();
		await land(live, signal);
	}

	function run(live: Live): void {
		const abort = new AbortController();
		live.abort = abort;
		// Started a turn later, so that the caller has its answer's record before the first change is told.
		live.running = Promise.resolve().then(() => work(live, abort.signal)).catch((error: unknown) => {
			const { landing } = live.stored;
			if (!abort.signal.aborted) enter(live, "failed", messageOf(error));
			else if (abort.signal.reason === "close") enter(live, "stopped", closedWhile(DOING[landing.phase] ?? "landing"));
			else enter(live, "stopped", "Stopped. Continue goes on from what was done.");
		}).finally(() => {
			live.abort = null;
		});
	}

	function begin(repository: string, start: Pick<LandingStartRequest, "branches" | "main" | "branch" | "check">): Live {
		const memory: LandingMemory = { branches: start.branches.map(({ name, head }) => ({ name, head })), deps: {}, forNow: [], commits: {}, results: {}, setUp: false };
		const landing: Landing = {
			id: randomUUID(),
			repository,
			branch: start.branch,
			worktree: null,
			main: { ref: start.main.ref, commit: start.main.commit },
			check: start.check.trim(),
			phase: "planning",
			message: "Working out the conflicts and the order",
			order: [],
			landed: [],
			setAside: [],
			commit: null,
			output: null,
			pullRequest: null,
			steps: [],
		};
		const live: Live = { stored: { landing, memory }, abort: null, running: Promise.resolve() };
		records.set(repository, live);
		tell(live);
		run(live);
		return live;
	}

	/** Where main is now, asking the remote when it is a remote's branch. */
	async function whereIsMain(repository: string, ref: string): Promise<string> {
		if (!ref.startsWith("refs/remotes/")) {
			const commit = await commitOf(git, repository, ref);
			if (commit === null) throw new Halt(`${ref} is gone.`);
			return commit;
		}
		const name = ref.slice("refs/remotes/".length);
		const remotes = (await git.run(repository, ["remote"])).split("\n").filter(remote => remote !== "" && name.startsWith(`${remote}/`));
		const remote = remotes.sort((a, b) => b.length - a.length)[0];
		if (remote === undefined) throw new Halt(`There is no remote for ${name}.`);
		const branch = `refs/heads/${name.slice(remote.length + 1)}`;
		const asked = await git.attempt(repository, ["ls-remote", "--", remote, branch], { timeoutMs: REMOTE_ASK_MILLISECONDS, environment: { GIT_TERMINAL_PROMPT: "0" } });
		const line = asked.stdout.split("\n").find(candidate => candidate.split("\t")[1] === branch);
		if (asked.code !== 0 || line === undefined) throw new Halt(`Could not ask ${remote} where ${name} is now.`);
		return line.split("\t")[0]!;
	}

	/** Main and the branches that are not where this landing took them from. */
	async function movedSince({ landing, memory }: StoredLanding): Promise<string[]> {
		const main = await whereIsMain(landing.repository, landing.main.ref);
		const heads = await localHeads(git, landing.repository);
		const branches = memory.branches.filter(branch => heads.get(branch.name) !== branch.head).map(branch => branch.name);
		return main === landing.main.commit ? branches : [landingPullRequestBase(landing.main.ref), ...branches];
	}

	const movedAnswer = (moved: string[]): LandingAnswer => ({ outcome: "moved", moved, message: `Moved since the check: ${moved.join(", ")}. Land them again to check anew.` });
	const done = (live: Live): LandingAnswer => ({ outcome: "done", landing: structuredClone(live.stored.landing) });

	async function start(request: LandingStartRequest): Promise<LandingAnswer> {
		if (!isStartRequest(request)) return refused("The request to start a landing is not complete.");
		const { repository, branches, main, branch, command } = request;
		const current = records.get(repository)?.stored.landing;
		if (starting.has(repository) || (current !== undefined && current.phase !== "opened")) return refused("This repository has a landing already. Forget it first.");
		starting.add(repository);
		try {
			const found = await listed(repository);
			const now = await mainNow(found);
			if (now.ref !== main.ref || now.commit !== main.commit) return refused("Main moved since the plan. Plan again.");
			const heads = await localHeads(git, repository);
			const moved = branches.filter(chosen => heads.get(chosen.name) !== chosen.head);
			if (moved.length > 0) return refused(`Moved since the plan: ${moved.map(chosen => chosen.name).join(", ")}. Plan again.`);
			if (landingWorktreeCommand(repository, branch, main.ref) !== command) return refused("The command is not the one shown any more. Plan again.");
			return done(begin(repository, request));
		} finally {
			starting.delete(repository);
		}
	}

	async function resume(live: Live): Promise<LandingAnswer> {
		const { landing } = live.stored;
		if (landing.phase !== "stopped") return refused("Only a stopped landing can go on.");
		const moved = await movedSince(live.stored);
		if (moved.length > 0) return movedAnswer(moved);
		const trouble = landing.worktree === null ? null : await worktreeTrouble(live.stored);
		if (trouble !== null) return refused(`${trouble} Nothing was changed.`);
		// The remote may take a while to answer: the landing may be forgotten, or gone on with, by now.
		if (records.get(landing.repository) !== live) return refused("This landing is not there any more.");
		if (live.abort !== null || landing.phase !== "stopped") return refused("It is under way already.");
		run(live);
		return done(live);
	}

	async function again(live: Live): Promise<LandingAnswer> {
		const { landing, memory } = live.stored;
		const repository = await listed(landing.repository);
		const main = await mainNow(repository);
		const heads = await localHeads(git, landing.repository);
		const branches = memory.branches.flatMap(({ name }) => (heads.has(name) ? [{ name, head: heads.get(name)! }] : []));
		if (branches.length === 0) return refused("None of the branches is there any more.");
		const branch = await landingBranchName(git, landing.repository, now());
		if (live.abort !== null || records.get(landing.repository) !== live) return refused("The landing changed meanwhile.");
		return done(begin(landing.repository, { branches, main, branch, check: landing.check }));
	}

	function forget(live: Live): LandingAnswer {
		const { repository } = live.stored.landing;
		records.delete(repository);
		save();
		changed(null, repository);
		return { outcome: "done", landing: null };
	}

	/** Each action but `stop` needs a landing that nothing runs for. */
	const actions = { continue: resume, again, forget };

	/** The landing a request is about: the repository's, under the id the person sees. */
	function seen(repository: unknown, id: unknown): Live | undefined {
		const live = isText(repository) ? records.get(repository) : undefined;
		return live?.stored.landing.id === id ? live : undefined;
	}

	function stop(live: Live): LandingAnswer {
		if (live.abort === null) return refused("Nothing is running that could be stopped.");
		live.abort.abort("stop");
		return done(live);
	}

	async function change(request: LandingChangeRequest): Promise<LandingAnswer> {
		const { repository, id, action } = request ?? {};
		const live = seen(repository, id);
		if (live === undefined) return refused("This landing is not there any more.");
		if (action === "stop") return stop(live);
		if (!Object.hasOwn(actions, action)) return refused("The request to change the landing is not complete.");
		if (live.abort !== null || live.stored.landing.phase === "opening") return refused("Stop it first.");
		return actions[action](live);
	}

	/** Asks Timber for the pull request, once nothing moved. The landing is `opening` meanwhile. */
	async function open(live: Live, request: LandingApproveRequest): Promise<LandingAnswer> {
		const { landing } = live.stored;
		const moved = await movedSince(live.stored);
		if (moved.length > 0) return movedAnswer(moved);
		// Last, as the remote may take a while to answer: Timber publishes what the worktree has.
		const trouble = await worktreeTrouble(live.stored, request.commit);
		if (trouble !== null) return refused(`${trouble} Nothing was opened.`);
		step(live, "Opening the pull request", request.command);
		const result = await timber.pullRequest({ repository: landing.repository, ...landingPullRequestArguments(landing, request.title, request.body) });
		if (result.outcome !== "created" && result.outcome !== "exists") return refused(result.failure.diagnostic);
		landing.pullRequest = { number: result.number, url: result.url };
		enter(live, "opened", `Pull request #${result.number} is open.`);
		return done(live);
	}

	/** Why an approval is not of what the person was shown, or null when it is. */
	function unfitApproval({ phase, commit, worktree, main, check }: Landing, request: LandingApproveRequest): string | null {
		const { title, body, command } = request;
		if (phase !== "ready") return "Only a checked landing can be approved.";
		if (check === "") return "Nothing was tested, so this landing cannot be approved. Land again with a check.";
		if (request.commit !== commit) return "That is not the commit the check passed on.";
		if (typeof title !== "string" || typeof body !== "string" || command !== landingPullRequestCommand({ worktree, main }, title, body)) {
			return "The command is not the one shown any more. Look again.";
		}
		return null;
	}

	async function approve(request: LandingApproveRequest): Promise<LandingAnswer> {
		const live = seen(request?.repository, request?.id);
		if (live === undefined) return refused("This landing is not there any more.");
		const why = unfitApproval(live.stored.landing, request);
		if (why !== null) return refused(why);
		// Set before anything is awaited, so a second approval finds it taken.
		enter(live, "opening", "Looking whether anything moved");
		const opening = open(live, request).catch((error: unknown) => refused(messageOf(error))).then(answer => {
			if (answer.outcome !== "done") enter(live, "ready", answer.message);
			return answer;
		});
		live.running = opening.then(() => {});
		return opening;
	}

	async function plan(request: LandingPlanRequest): Promise<LandingPlanAnswer> {
		if (!isPlanRequest(request)) return { outcome: "failed", message: "The request to plan a landing is not complete." };
		try {
			const repository = await listed(request.repository);
			const main = await mainNow(repository);
			const { branches, conflicts, order, setAside: out } = await planBranches({ git, repository, names: request.branches, main });
			const branch = await landingBranchName(git, repository.path, now());
			return { outcome: "planned", plan: { branches, main, conflicts, order, setAside: out, branch, command: landingWorktreeCommand(request.repository, branch, main.ref) } };
		} catch (error) {
			return { outcome: "failed", message: messageOf(error) };
		}
	}

	/** A failure to look is an answer, not an exception across the bridge. */
	const answered = <Request>(task: (request: Request) => Promise<LandingAnswer>) => (request: Request) =>
		task(request).catch((error: unknown) => refused(messageOf(error)));

	return {
		plan,
		async read(repository) {
			const live = records.get(repository);
			return live === undefined ? null : structuredClone(live.stored.landing);
		},
		start: answered(start),
		change: answered(change),
		approve: answered(approve),
		async close() {
			for (const live of records.values()) live.abort?.abort("close");
			await Promise.all([...records.values()].map(live => live.running));
			save();
		},
		async settled(repository) {
			let running: Promise<void> | undefined;
			while (records.has(repository) && records.get(repository)!.running !== running) {
				running = records.get(repository)!.running;
				await running;
			}
		},
	};
}
