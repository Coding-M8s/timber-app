// The landing runner (issues 1537 and 1573): a landing's phases and rules, for the app (../bun/landing.ts) and the
// mock engine (../mainview/engine/mock-landing.ts) alike. It plans, has the landing worktree made through Timber,
// combines the branches, checks the combination, sets aside what breaks it, and has one pull request opened once the
// person approves. One landing per repository. Every step is saved, so a landing goes on after a restart from what
// was done. Each engine gives it only the coarse steps (`LandingSteps`): how they are done is its own affair.

import { messageOf } from "./error-message";
import {
	describeSetAside, landingBranchName, landingPullRequestArguments, landingPullRequestBase, landingPullRequestCommand, landingWorktreeCommand,
	type LandedBranch, type Landing, type LandingAnswer, type LandingApproveRequest, type LandingBranch, type LandingChangeRequest, type LandingConflict,
	type LandingMergeAnswer, type LandingMergeRequest, type LandingPlanAnswer, type LandingPlanRequest, type LandingStartRequest, type MergedFile, type SetAside,
} from "./landing";
import {
	type FinishFacts, type LandedCloseAnswer, type LandedCloseRequest, type LandingFinishPlanAnswer, type LandingFinishRequest,
	FINISH_REFUSED, createLandedClose, finishBranches, whyNotMerged, whyNotOpened,
} from "./landing-finish";
import { landingOrder } from "./landing-order";
import { findBreaker } from "./landing-search";
import type { PullRequestList } from "./pull-requests";
import type { NewWorktreeRequest, Repository, WorktreeCommandResult } from "./model";
import type { CreatePullRequestRequest, CreatePullRequestResult } from "./timber-pr";
import { describeTimberCommand } from "./timber-result";
import { worktreeSetupArguments } from "./worktree-commands";

/** What a landing keeps beside what it shows, so that it can go on after a restart. */
export interface LandingMemory {
	/** The chosen branches, at the commits the person saw. */
	branches: LandingBranch[];
	/** For each branch, the chosen branches it is built on. */
	deps: Record<string, string[]>;
	/** The branches set aside while combining, which holds only for that stack: the next one decides them anew. */
	forNow: string[];
	/** Commits made so far, by `<parent> <branch>`. Null: it changes nothing on that parent. */
	commits: Record<string, LandedBranch | null>;
	/** How the check went, by what a commit holds. */
	results: Record<string, boolean>;
	/** Timber's setup scripts ran in the worktree. */
	setUp: boolean;
}

export interface StoredLanding {
	landing: Landing;
	memory: LandingMemory;
}

export interface LandingStore {
	load(): StoredLanding[];
	save(records: readonly StoredLanding[]): void;
}

/** What became of one branch put on the landing. */
export type Combined =
	| { kind: "landed"; landed: LandedBranch }
	| { kind: "nothing" }
	| { kind: "refused"; file: string; why: string };

/** What an engine finds out about the chosen branches; the runner decides order and set-aside branches from it. */
export interface LandingFacts {
	/** The chosen branches that exist, at their commits. */
	branches: LandingBranch[];
	/** Those of them that can take part, in the order they were chosen. */
	taking: string[];
	conflicts: LandingConflict[];
	/** Those that cannot, as they are. */
	setAside: SetAside[];
	/** For each of `branches`, the other chosen ones whose work it holds. */
	builtOn: Record<string, string[]>;
}

export interface CombineStep {
	landing: Landing;
	branch: string;
	/** The branch's own commit. */
	head: string;
	/** The commit this one goes on. */
	tip: string;
	/** The commits of the chosen branches this one is built on, which are in the landing already. */
	below: string[];
	signal: AbortSignal;
}

/**
 * The coarse steps an engine does for a landing. A step that cannot be done throws, with words for the person; one
 * given a signal ends when it aborts, unless it says otherwise.
 */
export interface LandingSteps {
	/** A repository of the app's list as it is now; null when it is not in the list. */
	repository(path: string): Promise<Repository | null>;
	/** The local branches and their commits. */
	heads(repository: string): Promise<ReadonlyMap<string, string>>;
	/** The branch a landing lands on and where it is, as far as can be told offline; null when it cannot be told. */
	mainNow(repository: Repository): Promise<{ ref: string; commit: string } | null>;
	/** Where `ref` is now, asking the remote when it is a remote's branch. */
	whereIsMain(repository: string, ref: string): Promise<string>;
	/** Tells whether a branch name is taken. */
	takenNames(repository: string): Promise<(name: string) => boolean>;
	/** Without a signal it must not be stopped: see `createWorktree`. */
	plan(repository: Repository, names: readonly string[], main: { ref: string; commit: string }, signal?: AbortSignal): Promise<LandingFacts>;
	/** Puts one branch on `tip` as one commit. No branch or folder moves. */
	combine(step: CombineStep): Promise<Combined>;
	/** What tells apart the files a commit holds: the check is not run twice on the same. */
	content(repository: string, commit: string): Promise<string>;
	/** The commit a worktree is at, or null when it cannot be told. */
	commitAt(worktree: string): Promise<string | null>;
	/** Why the landing worktree is not one to check or publish, when it should be at one of `commits`; null when it is. */
	trouble(landing: Landing, commits: ReadonlySet<string>): Promise<string | null>;
	/** Moves the landing worktree to `commit` when `trouble` finds none; answers the trouble, having moved nothing. */
	move(landing: Landing, commit: string, commits: ReadonlySet<string>): Promise<string | null>;
	/** Runs the check once in the landing worktree, which is at `commit`. */
	check(landing: Landing, commit: string, signal: AbortSignal): Promise<{ passed: boolean; output: string }>;
	/** Timber's new worktree. Once the worktree exists it is answered, also when stopped. */
	create(request: NewWorktreeRequest, signal: AbortSignal): Promise<WorktreeCommandResult>;
	/** Timber's pull request. */
	pullRequest(request: CreatePullRequestRequest): Promise<CreatePullRequestResult>;
	/** Runs Timber's setup scripts in the new worktree; answers why they failed, or null. */
	setUp(repository: string, worktree: string, signal: AbortSignal): Promise<string | null>;
	/** Both sides and the result of a file the merge decided. */
	readMerge(landing: Landing, landed: LandedBranch, file: MergedFile): Promise<LandingMergeAnswer>;
	/** Each worktree's pull request (issue 1552). */
	pullRequests(repository: string): Promise<PullRequestList>;
	/** What became of the branches of a merged landing since it took them. Read-only. */
	finishFacts(stored: StoredLanding, repository: Repository): Promise<Omit<FinishFacts, "taken">>;
	/** Closes a landed branch's pull request with these arguments of `gh`; answers why it failed, or null. */
	closePullRequest(repository: string, branch: string, number: number, args: string[]): Promise<string | null>;
}

export interface LandingCoreOptions {
	steps: LandingSteps;
	store: LandingStore;
	changed(landing: Landing | null, repository: string): void;
	/** The id of a new landing. */
	newId(): string;
	now?: () => Date;
}

export interface LandingCore {
	plan(request: LandingPlanRequest): Promise<LandingPlanAnswer>;
	read(repository: string): Promise<Landing | null>;
	/** Answers once it is under way; the rest is told by `changed`. */
	start(request: LandingStartRequest): Promise<LandingAnswer>;
	change(request: LandingChangeRequest): Promise<LandingAnswer>;
	approve(request: LandingApproveRequest): Promise<LandingAnswer>;
	/** Both sides and the result of a file the merge decided, read now. */
	readMerge(request: LandingMergeRequest): Promise<LandingMergeAnswer>;
	/** What finishing the merged landing would do (issue 1552). Read-only. */
	planFinish(request: LandingFinishRequest): Promise<LandingFinishPlanAnswer>;
	/** Closes the pull requests of landed branches, as planned now. */
	closeLanded(request: LandedCloseRequest): Promise<LandedCloseAnswer>;
	/** The app is closing: stop what runs, save. */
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

const STEP_LIMIT = 500;

/** What each phase was doing, for a landing the app closed on. */
const DOING: Partial<Record<Landing["phase"], string>> = {
	planning: "checking the branches",
	creating: "making the mass-merge worktree",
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

/** Branches that keep those built on them out: all set aside but those with nothing to land. */
const keepingOut = (setAside: readonly SetAside[]): SetAside[] => setAside.filter(entry => entry.reason.kind !== "nothing-to-land");

/** The order to land in, and every branch set aside, with what each branch that takes part is built on. */
function orderOf({ branches, taking, conflicts, setAside, builtOn }: LandingFacts): { order: string[]; setAside: SetAside[]; deps: LandingMemory["deps"] } {
	const taken = new Set(taking);
	const deps = Object.fromEntries(taking.map(name => [name, builtOn[name]!.filter(other => taken.has(other))]));
	const order = landingOrder({ branches: taking, conflicts, dependsOn: new Map(Object.entries(deps)) });
	const heads = new Map(branches.map(branch => [branch.name, branch.head]));
	// A branch at the same commit as one that takes part keeps nothing out: that work lands anyway.
	const landing = new Set(taking.map(name => heads.get(name)));
	const out = new Set(keepingOut(setAside).flatMap(({ branch }) => (landing.has(heads.get(branch)) ? [] : [branch])));
	const aside = [...setAside];
	// A branch built on one that cannot take part would land that one's work anyway.
	for (const name of order) {
		const needed = builtOn[name]!.find(other => out.has(other));
		if (needed === undefined) continue;
		out.add(name);
		aside.push({ branch: name, reason: { kind: "needs", branch: needed } });
	}
	return { order: order.filter(name => !out.has(name)), setAside: aside, deps };
}

/** What is set aside for good: by the plan or by the check, and not only by the stack it was combined with. */
const forGood = ({ landing, memory }: StoredLanding): SetAside[] => landing.setAside.filter(entry => !memory.forNow.includes(entry.branch));

/** Told of each branch as it is put on the landing, and of what became of it. */
interface Watch {
	start(branch: string): void;
	landed(branch: LandedBranch): void;
	dropped(entry: SetAside): void;
}

/** Every commit this landing may have left its worktree at. */
const madeCommits = ({ landing, memory }: StoredLanding): Set<string> =>
	new Set([landing.main.commit, ...Object.values(memory.commits).flatMap(landed => (landed === null ? [] : [landed.commit]))]);

export function createLandingCore({ steps, store, changed, newId, now = () => new Date() }: LandingCoreOptions): LandingCore {
	const records = new Map<string, Live>();
	/** Repositories with a start under way, so that a second one waits for no answer of the first. */
	const starting = new Set<string>();

	const save = () => store.save([...records.values()].map(live => live.stored));
	const tell = (live: Live) => {
		save();
		changed(structuredClone(live.stored.landing), live.stored.landing.repository);
	};

	function setNow(live: Live, now: Landing["now"]): void {
		live.stored.landing.now = now;
		tell(live);
	}

	function step(live: Live, text: string, command?: string): void {
		const { steps: said } = live.stored.landing;
		said.push({ at: now().toISOString(), text, ...(command === undefined ? {} : { command }) });
		said.splice(0, said.length - STEP_LIMIT);
		tell(live);
	}

	function enter(live: Live, phase: Landing["phase"], message: string, command?: string): void {
		live.stored.landing.phase = phase;
		live.stored.landing.message = message;
		// A search follows a check that failed, which stays shown until the first combination is tried.
		if (phase !== "searching") live.stored.landing.now = null;
		step(live, message, command);
	}

	for (const stored of store.load()) {
		const live: Live = { stored, abort: null, running: Promise.resolve() };
		records.set(stored.landing.repository, live);
		const doing = DOING[stored.landing.phase];
		if (doing !== undefined) enter(live, "stopped", closedWhile(doing));
	}

	async function listed(path: string): Promise<Repository> {
		const repository = await steps.repository(path);
		if (repository === null) throw new Error(`${path} is not a repository in the app's list.`);
		return repository;
	}

	async function mainNow(repository: Repository): Promise<{ ref: string; commit: string }> {
		const main = await steps.mainNow(repository);
		if (main === null) throw new Error("The app cannot tell which branch is main here.");
		return main;
	}

	const newBranchName = async (repository: string): Promise<string> => landingBranchName(now(), await steps.takenNames(repository));

	/** The commit `branch` makes on `tip`, from the one made before when there is one, or why the merge refused it. */
	async function commitFor({ landing, memory }: StoredLanding, branch: string, tip: string, signal: AbortSignal): Promise<{ made: LandedBranch | null } | { refusal: SetAside["reason"] }> {
		const key = `${tip} ${branch}`;
		const known = memory.commits[key];
		if (known !== undefined) return { made: known };
		const heads = new Map(memory.branches.map(chosen => [chosen.name, chosen.head]));
		const below = memory.deps[branch]!.map(name => heads.get(name)!);
		const combined = await steps.combine({ landing, branch, head: heads.get(branch)!, tip, below, signal });
		signal.throwIfAborted();
		if (combined.kind === "refused") return { refusal: { kind: "refused", file: combined.file, why: combined.why } };
		const made = combined.kind === "landed" ? combined.landed : null;
		memory.commits[key] = made;
		return { made };
	}

	/** Puts `names` on main, one commit each. */
	async function build(live: Live, names: readonly string[], signal: AbortSignal, watch?: Watch) {
		const { landing, memory } = live.stored;
		const out = new Set(keepingOut(forGood(live.stored)).map(entry => entry.branch));
		let tip = landing.main.commit;
		const landed: LandedBranch[] = [];
		const dropped: SetAside[] = [];
		const drop = (branch: string, reason: SetAside["reason"]) => {
			if (reason.kind !== "nothing-to-land") out.add(branch);
			dropped.push({ branch, reason });
			watch?.dropped({ branch, reason });
		};
		for (const branch of names) {
			signal.throwIfAborted();
			watch?.start(branch);
			const needed = memory.deps[branch]!.find(other => out.has(other));
			const result = needed === undefined ? await commitFor(live.stored, branch, tip, signal) : { refusal: { kind: "needs" as const, branch: needed } };
			if ("refusal" in result) drop(branch, result.refusal);
			else if (result.made === null) drop(branch, { kind: "nothing-to-land" });
			else {
				landed.push(result.made);
				tip = result.made.commit;
				watch?.landed(result.made);
			}
		}
		return { tip, landed, dropped };
	}

	/** Moves the landing worktree to one of the landing's commits, keeping anything that is not committed. */
	async function move(live: Live, commit: string): Promise<void> {
		const trouble = await steps.move(live.stored.landing, commit, madeCommits(live.stored));
		if (trouble !== null) throw new Error(`${trouble} Nothing was changed.`);
	}

	async function checkOnce(live: Live, commit: string, signal: AbortSignal): Promise<boolean> {
		const { landing } = live.stored;
		step(live, `Running the check on ${short(commit)}`, landing.check);
		const run = await steps.check(landing, commit, signal);
		signal.throwIfAborted();
		const trouble = await steps.trouble(landing, new Set([commit]));
		if (trouble !== null) throw new Error(`After the check: ${trouble} Nothing was discarded.`);
		if (!run.passed) landing.output = run.output;
		return run.passed;
	}

	/** Whether the check passes on a commit of these branches: run once more when it fails, and remembered by what it holds. */
	async function passes(live: Live, commit: string, branches: string[], signal: AbortSignal): Promise<boolean> {
		const { landing, memory } = live.stored;
		if (landing.check === "") return true;
		const content = await steps.content(landing.repository, commit);
		const known = memory.results[content];
		landing.now = { kind: "testing", branches, passed: known ?? null };
		if (known !== undefined) {
			tell(live);
			return known;
		}
		await move(live, commit);
		let passed = await checkOnce(live, commit, signal);
		if (!passed) {
			step(live, "The check failed. Running it once more.");
			passed = await checkOnce(live, commit, signal);
			if (passed) step(live, "It passed the second time: the failure was not the branches'.");
		}
		memory.results[content] = passed;
		landing.now = { kind: "testing", branches, passed };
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

	/**
	 * What combining left out this time takes the place of what it left out of the stack before, a branch at a time:
	 * one not reached yet is still as it was. `dropped` is said again only when it changed.
	 */
	function asideForNow(live: Live, entry: SetAside): void {
		const { landing, memory } = live.stored;
		const before = landing.setAside.find(other => other.branch === entry.branch && memory.forNow.includes(other.branch));
		landing.setAside = [...landing.setAside.filter(other => other.branch !== entry.branch), entry];
		memory.forNow = [...memory.forNow.filter(name => name !== entry.branch), entry.branch];
		if (JSON.stringify(before) === JSON.stringify(entry)) tell(live);
		else sayAside(live, entry);
	}

	/** A branch that is on the landing, which the stack before may have left out. */
	function onLanding(live: Live, landed: LandedBranch): void {
		const { landing, memory } = live.stored;
		const { branch } = landed;
		landing.landed.push(landed);
		if (!memory.forNow.includes(branch)) return tell(live);
		landing.setAside = landing.setAside.filter(other => other.branch !== branch);
		memory.forNow = memory.forNow.filter(name => name !== branch);
		step(live, `${branch} is merged after all`);
	}

	/** Puts the branches that are not out for good on main, telling of each. */
	function combineAll(live: Live, names: readonly string[], signal: AbortSignal) {
		live.stored.landing.landed = [];
		return build(live, names, signal, {
			start: branch => setNow(live, { kind: "combining", branch }),
			landed: landed => onLanding(live, landed),
			dropped: entry => asideForNow(live, entry),
		});
	}

	/** Sets aside the branch that breaks a combination that fails, and those built on it. */
	async function search(live: Live, names: readonly string[], signal: AbortSignal): Promise<void> {
		const { landing, memory } = live.stored;
		enter(live, "searching", "Looking for the branch that breaks the check");
		if (!await passes(live, landing.main.commit, [], signal)) throw new Error("The check fails on main itself, so no branch is to blame.");
		const blame = await findBreaker({
			branches: names,
			dependsOn: new Map(Object.entries(memory.deps)),
			probe: async chosen => {
				// Shown as a trial from its first merge on, with what it is about to try.
				if (landing.check !== "") setNow(live, { kind: "testing", branches: [...chosen], passed: null });
				const built = await build(live, chosen, signal);
				if (keepingOut(built.dropped).length > 0) return null;
				return passes(live, built.tip, built.landed.map(entry => entry.branch), signal);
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
			const built = await combineAll(live, names, signal);
			if (built.landed.length === 0) throw new Error("No branch is left to merge.");
			enter(live, "checking", landing.check === "" ? "No check was given, so nothing is tested" : "Checking the combination");
			if (await passes(live, built.tip, built.landed.map(entry => entry.branch), signal)) {
				await move(live, built.tip);
				landing.commit = built.tip;
				landing.output = null;
				enter(live, "ready", landing.check === "" ? `${landing.branch} is combined and not tested. Nothing was pushed.` : `The check passed on ${short(built.tip)}. Nothing was pushed.`);
				return;
			}
			// One that changes nothing here may be what another is built on, and land without the branch that has its change.
			const left = new Set(keepingOut(built.dropped).map(entry => entry.branch));
			await search(live, names.filter(name => !left.has(name)), signal);
		}
	}

	/** Works out order and set-aside branches on `main`, and keeps them. */
	async function planOn(live: Live, main: { ref: string; commit: string }, signal?: AbortSignal): Promise<void> {
		const { landing, memory } = live.stored;
		const repository = await listed(landing.repository);
		const planned = orderOf(await steps.plan(repository, memory.branches.map(branch => branch.name), main, signal));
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
			const made = await steps.create({ repository: landing.repository, name: landing.branch, base: landing.main.ref }, signal);
			if (made.outcome === "cancelled") throw new Error("Timber cancelled making the worktree.");
			if (made.outcome === "failed") throw new Error(made.failure.diagnostic);
			landing.worktree = made.worktree.path;
			memory.setUp = !made.setupSkipped;
		}
		tell(live);
		// Before a stop is heeded: the worktree is at this main, and going on starts from it.
		const head = await steps.commitAt(landing.worktree!);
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
		const why = await steps.setUp(landing.repository, landing.worktree!, signal);
		signal.throwIfAborted();
		if (why !== null) throw new Error(`Setting up the worktree failed: ${why}`);
		memory.setUp = true;
	}

	async function work(live: Live, signal: AbortSignal): Promise<void> {
		const { landing } = live.stored;
		if (landing.worktree === null) {
			enter(live, "planning", "Working out the conflicts and the order");
			await planOn(live, landing.main, signal);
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
			else if (abort.signal.reason === "close") enter(live, "stopped", closedWhile(DOING[landing.phase] ?? "mass-merging"));
			else enter(live, "stopped", "Stopped. Continue goes on from what was done.");
		}).finally(() => {
			live.abort = null;
		});
	}

	function begin(repository: string, start: Pick<LandingStartRequest, "branches" | "main" | "branch" | "check">): Live {
		const memory: LandingMemory = { branches: start.branches.map(({ name, head }) => ({ name, head })), deps: {}, forNow: [], commits: {}, results: {}, setUp: false };
		const landing: Landing = {
			id: newId(),
			repository,
			branch: start.branch,
			worktree: null,
			main: { ref: start.main.ref, commit: start.main.commit },
			check: start.check.trim(),
			phase: "planning",
			message: "Working out the conflicts and the order",
			order: [],
			now: null,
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

	/** Main and the branches that are not where this landing took them from. */
	async function movedSince({ landing, memory }: StoredLanding): Promise<string[]> {
		const main = await steps.whereIsMain(landing.repository, landing.main.ref);
		const heads = await steps.heads(landing.repository);
		const branches = memory.branches.filter(branch => heads.get(branch.name) !== branch.head).map(branch => branch.name);
		return main === landing.main.commit ? branches : [landingPullRequestBase(landing.main.ref), ...branches];
	}

	const movedAnswer = (moved: string[]): LandingAnswer => ({ outcome: "moved", moved, message: `Moved since the check: ${moved.join(", ")}. Mass-merge them again to check anew.` });
	const done = (live: Live): LandingAnswer => ({ outcome: "done", landing: structuredClone(live.stored.landing) });

	async function start(request: LandingStartRequest): Promise<LandingAnswer> {
		if (!isStartRequest(request)) return refused("The request to start a mass-merge is not complete.");
		const { repository, branches, main, branch, command } = request;
		const current = records.get(repository)?.stored.landing;
		if (starting.has(repository) || (current !== undefined && current.phase !== "opened")) return refused("This repository has a mass-merge already. Forget it first.");
		starting.add(repository);
		try {
			const found = await listed(repository);
			const now = await mainNow(found);
			if (now.ref !== main.ref || now.commit !== main.commit) return refused("Main moved since the plan. Plan again.");
			const heads = await steps.heads(repository);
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
		if (landing.phase !== "stopped") return refused("Only a stopped mass-merge can go on.");
		const moved = await movedSince(live.stored);
		if (moved.length > 0) return movedAnswer(moved);
		const trouble = landing.worktree === null ? null : await steps.trouble(landing, madeCommits(live.stored));
		if (trouble !== null) return refused(`${trouble} Nothing was changed.`);
		// The remote may take a while to answer: the landing may be forgotten, or gone on with, by now.
		if (records.get(landing.repository) !== live) return refused("This mass-merge is not there any more.");
		if (live.abort !== null || landing.phase !== "stopped") return refused("It is under way already.");
		run(live);
		return done(live);
	}

	async function again(live: Live): Promise<LandingAnswer> {
		const { landing, memory } = live.stored;
		const repository = await listed(landing.repository);
		const main = await mainNow(repository);
		const heads = await steps.heads(landing.repository);
		const branches = memory.branches.flatMap(({ name }) => (heads.has(name) ? [{ name, head: heads.get(name)! }] : []));
		if (branches.length === 0) return refused("None of the branches is there any more.");
		const branch = await newBranchName(landing.repository);
		if (live.abort !== null || records.get(landing.repository) !== live) return refused("The mass-merge changed meanwhile.");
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
		if (live === undefined) return refused("This mass-merge is not there any more.");
		if (action === "stop") return stop(live);
		if (!Object.hasOwn(actions, action)) return refused("The request to change the mass-merge is not complete.");
		if (live.abort !== null || live.stored.landing.phase === "opening") return refused("Stop it first.");
		return actions[action](live);
	}

	/** Asks Timber for the pull request, once nothing moved. The landing is `opening` meanwhile. */
	async function open(live: Live, request: LandingApproveRequest): Promise<LandingAnswer> {
		const { landing } = live.stored;
		const moved = await movedSince(live.stored);
		if (moved.length > 0) return movedAnswer(moved);
		// Last, as the remote may take a while to answer: Timber publishes what the worktree has.
		const trouble = await steps.trouble(landing, new Set([request.commit]));
		if (trouble !== null) return refused(`${trouble} Nothing was opened.`);
		step(live, "Opening the pull request", request.command);
		const result = await steps.pullRequest({ repository: landing.repository, ...landingPullRequestArguments(landing, request.title, request.body) });
		if (result.outcome !== "created" && result.outcome !== "exists") return refused(result.failure.diagnostic);
		landing.pullRequest = { number: result.number, url: result.url };
		enter(live, "opened", `Pull request #${result.number} is open.`);
		return done(live);
	}

	/** Why an approval is not of what the person was shown, or null when it is. */
	function unfitApproval({ phase, commit, worktree, main, check }: Landing, request: LandingApproveRequest): string | null {
		const { title, body, command } = request;
		if (phase !== "ready") return "Only a checked mass-merge can be approved.";
		if (check === "") return "Nothing was tested, so this mass-merge cannot be approved. Mass-merge again with a check.";
		if (request.commit !== commit) return "That is not the commit the check passed on.";
		if (typeof title !== "string" || typeof body !== "string" || command !== landingPullRequestCommand({ worktree, main }, title, body)) {
			return "The command is not the one shown any more. Look again.";
		}
		return null;
	}

	async function approve(request: LandingApproveRequest): Promise<LandingAnswer> {
		const live = seen(request?.repository, request?.id);
		if (live === undefined) return refused("This mass-merge is not there any more.");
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
		if (!isPlanRequest(request)) return { outcome: "failed", message: "The request to plan a mass-merge is not complete." };
		try {
			const repository = await listed(request.repository);
			const main = await mainNow(repository);
			const facts = await steps.plan(repository, request.branches, main);
			const { order, setAside: out } = orderOf(facts);
			const branch = await newBranchName(repository.path);
			const command = landingWorktreeCommand(request.repository, branch, main.ref);
			return { outcome: "planned", plan: { branches: facts.branches, main, conflicts: facts.conflicts, order, setAside: out, branch, command } };
		} catch (error) {
			return { outcome: "failed", message: messageOf(error) };
		}
	}

	/** The landed file a request names, or why there is none. */
	function mergedFile({ repository, id, branch, path }: LandingMergeRequest): { landing: Landing; landed: LandedBranch; file: MergedFile } | string {
		const landing = seen(repository, id)?.stored.landing;
		if (landing === undefined) return "This mass-merge is not there any more.";
		const landed = landing.landed.find(entry => entry.branch === branch);
		const file = landed?.merged.find(entry => entry.path === path);
		return landed === undefined || file === undefined ? "The merge decided no such file of this branch." : { landing, landed, file };
	}

	async function readMerge(request: LandingMergeRequest): Promise<LandingMergeAnswer> {
		const found = mergedFile(request ?? {});
		if (typeof found === "string") return { outcome: "failed", message: found };
		return steps.readMerge(found.landing, found.landed, found.file);
	}

	async function finishPlanOf({ stored }: Live): Promise<LandingFinishPlanAnswer> {
		const { landing, memory } = stored;
		const unopened = whyNotOpened(landing);
		if (unopened !== null) return { outcome: "refused", message: unopened };
		const list = await steps.pullRequests(landing.repository);
		const repository = await listed(landing.repository);
		const unmerged = whyNotMerged(landing, repository.worktrees, list);
		if (unmerged !== null) return { outcome: "refused", message: unmerged };
		const heads = new Map(memory.branches.map(branch => [branch.name, branch.head]));
		const facts: FinishFacts = { ...await steps.finishFacts(stored, repository), taken: branch => heads.get(branch) ?? null };
		return structuredClone({ outcome: "planned", pullRequest: landing.pullRequest!, branches: finishBranches(landing, list, facts) });
	}

	async function planFinish(request: LandingFinishRequest): Promise<LandingFinishPlanAnswer> {
		const live = seen(request?.repository, request?.id);
		if (live === undefined) return { outcome: "refused", message: FINISH_REFUSED.gone };
		return finishPlanOf(live).catch((error: unknown) => ({ outcome: "refused" as const, message: messageOf(error) }));
	}

	const closeLanded = createLandedClose(planFinish, ({ repository, id }) => {
		const live = seen(repository, id)!;
		return {
			// A landing forgotten meanwhile is not told of again.
			step: (text, command) => { if (records.get(repository) === live) step(live, text, command); },
			close: ({ branch, number }, args) => steps.closePullRequest(repository, branch, number, args),
		};
	});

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
		readMerge,
		planFinish,
		closeLanded,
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
