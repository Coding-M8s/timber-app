/*
 * The state of every branch of a landing, and of every step (issue 1538),
 * read from the `Landing` alone. The rows of List and the squares of Cards are
 * made from the same states, so they cannot disagree. Pure.
 */
import { type Landing, type LandingConflict, type LandingPlan, describeSetAside } from "../shared/landing";
import { LANDING_TEXT, describeBranches, describeConflicts, describePullRequestOpen, shortLandingCommit } from "./landing-format";

export type BranchKind = "waiting" | "ticked" | "unticked" | "cannot" | "combining" | "landed" | "testing" | "passes" | "fails" | "left" | "aside";

/** A kind's words, and the status glyph that goes with them. */
export const KINDS: Record<BranchKind, { glyph: "idle" | "done" | "error" | "working" | "needs-you"; word: string }> = {
	waiting: { glyph: "idle", word: "Waiting" },
	ticked: { glyph: "done", word: "Ticked" },
	unticked: { glyph: "idle", word: "Not ticked" },
	cannot: { glyph: "error", word: "Cannot land" },
	combining: { glyph: "working", word: "Combining" },
	landed: { glyph: "done", word: "Landed" },
	testing: { glyph: "working", word: "Testing" },
	passes: { glyph: "done", word: "Passes together" },
	fails: { glyph: "error", word: "Fails together" },
	left: { glyph: "idle", word: "Left out" },
	aside: { glyph: "needs-you", word: "Set aside" },
};

export interface BranchState {
	branch: string;
	/** Its place in the order it lands, from 1; null before there is one. */
	number: number | null;
	kind: BranchKind;
	/** A conflict the merge decided, or one it would meet: drawn as a ring. */
	ring: "solved" | "meets" | null;
	/** Why it is in this state, in words, or "". */
	note: string;
}

export const inWords = ({ kind, ring }: Pick<BranchState, "kind" | "ring">): string =>
	KINDS[kind].word + (ring === "solved" ? ", conflict merged" : ring === "meets" ? ", meets a conflict" : "");

/** A square's name for a screen reader: number, branch, state and reason. */
export const describeSquare = (branch: BranchState): string =>
	`${branch.number === null ? "" : `${branch.number}. `}${branch.branch}: ${inWords(branch)}. ${branch.note}`.trim();

/** Phases during which the app works on the landing. */
const RUNNING = new Set<Landing["phase"]>(["planning", "creating", "combining", "checking", "searching"]);
export const isRunning = (landing: Pick<Landing, "phase">) => RUNNING.has(landing.phase);
/** The phases after the check passed. */
const PASSED = new Set<Landing["phase"]>(["ready", "opening", "opened"]);
export const hasPassed = (landing: Pick<Landing, "phase">) => PASSED.has(landing.phase);

/** Every branch of the landing: the order, then what was set aside before it. Before the order is known, what was picked. */
export function landingBranches(landing: Pick<Landing, "order" | "setAside">, picked: readonly string[] = []): string[] {
	const named = landing.order.length > 0 ? landing.order : picked;
	return [...new Set([...named, ...landing.setAside.map(entry => entry.branch)])];
}

/** The branches the check looks at now, or null when none does. */
const tested = (landing: Landing) => landing.now?.kind === "testing" && isRunning(landing) ? landing.now : null;

function solvedNote(landing: Landing, branch: string): string | null {
	const merged = landing.landed.find(entry => entry.branch === branch)?.merged ?? [];
	if (merged.length === 0) return null;
	return merged.map(file => `Conflict in ${file.path} merged by structure. ${file.rules.join(" ")}`).join(" ");
}

interface StateOptions {
	picked?: readonly string[];
	/** Left out, the states do not say what a check looks at. */
	testing?: boolean;
}

function kindOf(landing: Landing, branch: string, landed: boolean, testing: ReturnType<typeof tested>): BranchKind {
	if (landing.now?.kind === "combining" && landing.now.branch === branch && isRunning(landing)) return "combining";
	if (testing !== null) {
		if (!testing.branches.includes(branch)) return "left";
		return testing.passed === null ? "testing" : testing.passed ? "passes" : "fails";
	}
	return landed ? "landed" : "waiting";
}

export function branchStates(landing: Landing, { picked, testing = true }: StateOptions = {}): BranchState[] {
	const aside = new Map(landing.setAside.map(entry => [entry.branch, entry.reason]));
	const landed = new Set(landing.landed.map(entry => entry.branch));
	const check = testing ? tested(landing) : null;
	return landingBranches(landing, picked).map(branch => {
		const at = landing.order.indexOf(branch);
		const state: BranchState = { branch, number: at < 0 ? null : at + 1, kind: "aside", ring: null, note: "" };
		const reason = aside.get(branch);
		if (reason !== undefined) return { ...state, note: describeSetAside(reason) };
		state.kind = kindOf(landing, branch, landed.has(branch), check);
		const solved = solvedNote(landing, branch);
		return solved === null ? state : { ...state, ring: "solved", note: solved };
	});
}

/** The heading over the branches. */
export function describeHeading(landing: Landing): string {
	const testing = tested(landing);
	if (testing === null) return landing.order.length === 0 ? LANDING_TEXT.picked : LANDING_TEXT.inOrder;
	const answer = testing.passed === null ? "" : `: the check ${testing.passed ? "passes" : "fails"}`;
	const verb = testing.passed === null ? "Testing" : "Tested";
	if (testing.branches.length === 0) return `${verb} main alone${answer}`;
	const stack = landing.order.filter(branch => !landing.setAside.some(entry => entry.branch === branch)).length;
	return `${verb} ${testing.branches.length} of ${stack} together${answer}`;
}

export const PHASES = ["planning", "creating", "combining", "checking", "searching", "ready"] as const;
export type Phase = typeof PHASES[number];

export interface PhaseMark {
	phase: Phase;
	label: string;
	glyph: "idle" | "done" | "working";
	current: boolean;
}

/** Whether the search ran: a branch was set aside for breaking the check, or it runs now. */
const searched = (landing: Landing) => landing.phase === "searching"
	|| landing.setAside.some(({ reason }) => reason.kind === "breaks-alone" || reason.kind === "breaks-together");

/** Whether a step happened, as far as the landing says. A step that was passed over never did. */
function happened(landing: Landing, phase: Phase): boolean {
	switch (phase) {
		case "planning": return landing.order.length > 0;
		case "creating": return landing.worktree !== null;
		case "combining": return landing.landed.length > 0;
		case "checking": return landing.check !== "" && (hasPassed(landing) || searched(landing) || landing.output !== null);
		case "searching": return searched(landing);
		case "ready": return hasPassed(landing);
	}
}

/** The phases line under the header. */
export function phaseMarks(landing: Landing): PhaseMark[] {
	// Opening and opened are past the line's end; stopped and failed are at no step of it.
	const now = hasPassed(landing) ? "ready" : isRunning(landing) ? landing.phase : null;
	return PHASES.map(phase => {
		const current = phase === now;
		const glyph = current && phase !== "ready" ? "working" : happened(landing, phase) ? "done" : "idle";
		return { phase, label: `${phase[0]!.toUpperCase()}${phase.slice(1)}`, glyph, current };
	});
}

const conflictsMerged = (landing: Landing) => landing.landed.reduce((total, entry) => total + entry.merged.length, 0);

/** "17 landed, 3 set aside, 3 conflicts merged by structure". */
export function describeLanded(landing: Landing): string {
	return `${landing.landed.length} landed, ${landing.setAside.length} set aside, ${describeConflicts(conflictsMerged(landing))} merged by structure`;
}

/** The sentence at the top, which a screen reader hears change. */
export function describeSummary(landing: Landing, view: "run" | "review" | "approve"): string {
	if (landing.phase === "opened" && landing.pullRequest !== null) return describePullRequestOpen(landing.pullRequest.number);
	if (landing.phase !== "ready" || view === "run") return landing.message;
	return view === "review" ? describeLanded(landing) : `${describeBranches(landing.landed.length)} wait for your approval`;
}

/** The line under the summary of Review and Approve. */
export function describeLimit(landing: Landing, view: "review" | "approve"): string {
	const passed = landing.check === "" || landing.commit === null ? "No check ran, so nothing was tested." : `The check passed on ${shortLandingCommit(landing.commit)}.`;
	if (landing.phase === "opened") return `${passed} One pull request was opened. Nothing was merged.`;
	return view === "review" ? `${passed} Nothing was pushed.` : `${passed} Approving opens one pull request into main. It merges nothing.`;
}

export type CardAt = "done" | "now" | "later";

export interface Card {
	id: string;
	title: string;
	count: string;
	at: CardAt;
	/** The glyph, when it is not the one `at` draws. */
	mark: "" | "error" | "needs-you";
	/** A square for each branch, or null on the pull request's card. */
	squares: BranchState[] | null;
	pull: string | null;
}

const card = (id: string, title: string, at: CardAt, count: string, squares: BranchState[] | null, more: Partial<Card> = {}): Card =>
	({ id, title, at, count, squares, mark: "", pull: null, ...more });

const at = (now: boolean, done: boolean): CardAt => now ? "now" : done ? "done" : "later";

interface CardSources {
	picked?: readonly string[];
	plan?: Pick<LandingPlan, "conflicts"> | null;
}

/** The squares of a planned order: waiting, ringed where Git cannot merge the branch with another. */
export function planSquares(order: readonly string[], conflicts: readonly LandingConflict[]): BranchState[] {
	return order.map((branch, index) => {
		const meets = conflicts.filter(conflict => (conflict.branch === branch && (conflict.with === null || order.includes(conflict.with)))
			|| (conflict.with === branch && order.includes(conflict.branch)));
		const note = meets.map(conflict => `${(conflict.branch === branch ? conflict.with : conflict.branch) ?? "main"} in ${conflict.files.join(", ")}`);
		return {
			branch, number: index + 1, kind: "waiting" as const, ring: meets.length === 0 ? null : "meets" as const,
			note: meets.length === 0 ? "No conflict with the others." : `Git cannot merge it with ${note.join(", or with ")}.`,
		};
	});
}

/** The squares before anything was combined: waiting, or set aside. */
const quiet = (landing: Landing, picked?: readonly string[]) =>
	branchStates({ ...landing, landed: [], now: null }, { ...(picked === undefined ? {} : { picked }) });

function orderCard(landing: Landing, { picked, plan }: CardSources): Card {
	const planning = landing.phase === "planning" || landing.phase === "creating";
	const known = landing.order.length > 0;
	const count = !known ? (planning ? "Trying every pair" : "Not worked out") : plan ? (plan.conflicts.length === 1 ? "1 pair conflicts" : `${plan.conflicts.length} pairs conflict`) : "Order worked out";
	const squares = known && plan ? planSquares(landing.order, plan.conflicts) : quiet(landing, picked);
	return card("order", "Order", at(planning, known), count, squares);
}

function mergeCard(landing: Landing, { picked }: CardSources): Card {
	const combining = landing.phase === "combining";
	const squares = branchStates(landing, { ...(picked === undefined ? {} : { picked }), testing: false });
	const done = landing.landed.length > 0;
	const words = done || combining ? `${landing.landed.length} landed, ${describeConflicts(conflictsMerged(landing))} merged` : "Not started";
	return card("merge", "Merge by structure", at(combining, done), words, squares);
}

/** What the check card counts, while it runs, and once it has run. */
function checkWords(landing: Landing, done: boolean): string {
	if (landing.check === "") return "No check: nothing is tested";
	if (landing.phase === "checking") return tested(landing) === null ? "Starting the check" : describeHeading(landing);
	const stack = landing.landed.length;
	if (done) return `${stack} of ${stack}: the check ${hasPassed(landing) ? "passes" : "fails"}`;
	return "Not started";
}

function checkCard(landing: Landing, sources: CardSources): Card {
	const checking = landing.phase === "checking";
	const done = !checking && happened(landing, "checking");
	const failed = checking ? tested(landing)?.passed === false : done && !hasPassed(landing);
	let squares = quiet(landing, sources.picked);
	if (checking) squares = branchStates(landing, sources.picked === undefined ? {} : { picked: sources.picked });
	else if (done) {
		const kind = hasPassed(landing) ? "passes" : "fails";
		squares = branchStates(landing, { testing: false }).map(state => state.kind === "landed" ? { ...state, kind } : state);
	}
	return card("test", "Test the combination", at(checking, done), checkWords(landing, done), squares, { mark: failed ? "error" : "" });
}

function searchCard(landing: Landing, { picked }: CardSources): Card {
	const searching = landing.phase === "searching";
	const done = !searching && searched(landing);
	const squares = searching || done ? branchStates(landing, { ...(picked === undefined ? {} : { picked }), testing: searching }) : quiet(landing, picked);
	const found = landing.setAside.filter(({ reason }) => reason.kind === "breaks-alone" || reason.kind === "breaks-together").length;
	const words = searching ? (tested(landing) === null ? "Looking for the branch" : describeHeading(landing))
		: done ? `${found} set aside` : hasPassed(landing) ? "Not needed" : "Not needed yet";
	return card("search", "Set aside what breaks it", at(searching, done), words, squares);
}

/** Every branch in the state it ended in, once the check passed: what Review, Approve and the opened pull request show in List and in Cards. */
export function endedStates(landing: Landing): BranchState[] {
	return branchStates(landing).map(state => {
		const commit = landing.landed.find(entry => entry.branch === state.branch)?.commit;
		return commit === undefined ? state : { ...state, note: `Commit ${shortLandingCommit(commit)}. ${state.note}`.trim() };
	});
}

/** The steps of a landing that ended, summed up: "17 landed, 3 conflicts merged, 3 set aside, the check passes". */
export function describeEnded(landing: Landing): string {
	const conflicts = conflictsMerged(landing);
	return [
		`${landing.landed.length} landed`,
		...(conflicts === 0 ? [] : [`${describeConflicts(conflicts)} merged`]),
		...(landing.setAside.length === 0 ? [] : [`${landing.setAside.length} set aside`]),
		landing.check === "" ? "nothing was tested" : "the check passes",
	].join(", ");
}

export function approvalCard(landing: Landing, picked?: readonly string[]): Card {
	const { phase, check } = landing;
	const waiting = phase === "ready" && check !== "";
	const approved = phase === "opening" || phase === "opened";
	const number = describeBranches(landing.landed.length);
	const words = approved ? `${number} approved` : waiting ? `${number} wait for you` : phase === "ready" ? "Nothing was tested" : "Not ready yet";
	const squares = hasPassed(landing) ? endedStates(landing) : quiet(landing, picked);
	return card("approve", "Approval", at(phase === "ready", approved), words, squares, { mark: waiting ? "needs-you" : "" });
}

export function pullCard(landing: Landing): Card {
	const opened = landing.phase === "opened" && landing.pullRequest !== null;
	const opening = landing.phase === "opening";
	const words = opened ? `${describeBranches(landing.landed.length)} into main` : opening ? LANDING_TEXT.opening : "Not opened";
	return card("pull", LANDING_TEXT.pullRequest, at(opening, opened), words, null, { pull: opened ? `#${landing.pullRequest!.number} is open` : "None yet" });
}

/** The seven cards of a landing under way. The landing keeps no history: a finished step shows its branches as they are now. */
export function stepCards(landing: Landing, sources: CardSources = {}): Card[] {
	const branches = landingBranches(landing, sources.picked);
	const all = card("all", "Finished branches", "done", `${describeBranches(branches.length)} picked`,
		branches.map(branch => ({ branch, number: landing.order.indexOf(branch) < 0 ? null : landing.order.indexOf(branch) + 1, kind: "ticked" as const, ring: null, note: "" })));
	return [all, orderCard(landing, sources), mergeCard(landing, sources), checkCard(landing, sources), searchCard(landing, sources), approvalCard(landing, sources.picked), pullCard(landing)];
}

export type LegendEntry = Pick<BranchState, "kind" | "ring">;
const plain = (kind: BranchKind): LegendEntry => ({ kind, ring: null });
/** What the squares of a landing under way can mean. */
export const RUN_LEGEND: readonly LegendEntry[] = [plain("waiting"), plain("combining"), plain("landed"), { kind: "landed", ring: "solved" }, plain("testing"), plain("passes"), plain("fails"), plain("left"), plain("aside")];

/** The legend of the squares shown, and of no other: each state once, in the order of `KINDS`, a ringed one after its plain one. */
export function legendOf(squares: readonly LegendEntry[]): LegendEntry[] {
	const kinds = Object.keys(KINDS);
	const shown = new Map(squares.map(({ kind, ring }) => [`${kind} ${ring}`, { kind, ring }]));
	return [...shown.values()].sort((one, other) => kinds.indexOf(one.kind) - kinds.indexOf(other.kind) || Number(one.ring !== null) - Number(other.ring !== null));
}

export const legendWords = ({ kind, ring }: LegendEntry): string =>
	ring === "meets" ? "Meets a conflict" : ring === "solved" ? "Conflict merged" : KINDS[kind].word;
