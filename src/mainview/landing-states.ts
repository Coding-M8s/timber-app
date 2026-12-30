/*
 * The state of every branch of a landing, and of every step (issue 1538),
 * read from the `Landing` alone. The rows of List and the tiles of Cards are
 * made from the same states, so they cannot disagree. Pure.
 */
import { type Landing, type LandingConflict, type LandingPlan, type MergedFile, type SetAsideReason, describeSetAside } from "../shared/landing";
import { LANDING_TONES, type LandingTone } from "../shared/landing-colors";
import { LANDING_TEXT, describeBranches, describeConflicts, describePairs, describePullRequestOpen, shortLandingCommit } from "./landing-format";

export type BranchKind = "waiting" | "ticked" | "unticked" | "cannot" | "combining" | "landed" | "testing" | "passes" | "fails" | "left" | "aside";

/** A kind's words, and the status glyph that goes with them. */
export const KINDS: Record<BranchKind, { glyph: "idle" | "done" | "error" | "working" | "needs-you"; word: string }> = {
	waiting: { glyph: "idle", word: "Waiting" },
	ticked: { glyph: "done", word: "Ticked" },
	unticked: { glyph: "idle", word: "Not ticked" },
	cannot: { glyph: "error", word: "Cannot be merged" },
	combining: { glyph: "working", word: "Combining" },
	landed: { glyph: "done", word: "Merged" },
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
	/** Why it was set aside, or null. */
	reason: SetAsideReason["kind"] | null;
	/** The short third line of a tile: the file or branch the state is about, or "". */
	detail: string;
}

/** The tone of a set-aside branch, where its reason has one of its own. */
const ASIDE_TONES: Partial<Record<SetAsideReason["kind"], LandingTone>> = { refused: "refused", "breaks-alone": "breaks", "breaks-together": "breaks", needs: "needs" };

/** The one color, mark and word a branch shows in Cards. */
export function toneOf({ kind, ring, reason }: Pick<BranchState, "kind" | "ring" | "reason">): LandingTone {
	if (kind === "aside") return (reason === null ? undefined : ASIDE_TONES[reason]) ?? "aside";
	if (kind === "landed" && ring === "solved") return "solved";
	return kind === "ticked" && ring === "meets" ? "meets" : kind;
}

/** A tone's words: `word` in the legend and the line, `short` on a tile, `many` for a count over one. */
const tone = (word: string, { short = word, many = word.toLowerCase() }: { short?: string; many?: string } = {}) => ({ word, short, many });

export const TONES: Record<LandingTone, { word: string; short: string; many: string }> = {
	waiting: tone("Waiting"),
	ticked: tone("Ticked"),
	meets: tone("Meets a conflict", { many: "meet a conflict" }),
	unticked: tone("Not ticked"),
	cannot: tone("Cannot be merged"),
	combining: tone("Combining"),
	landed: tone("Merged"),
	solved: tone("Conflict solved", { many: "conflicts solved" }),
	testing: tone("Testing"),
	passes: tone("Passes together", { many: "pass together" }),
	fails: tone("Fails together", { many: "fail together" }),
	left: tone("Left out of this test", { short: "Left out" }),
	refused: tone("Set aside: refused by the merge", { short: "Set aside: refused" }),
	breaks: tone("Set aside: breaks the check", { short: "Set aside: breaks it" }),
	needs: tone("Set aside: built on one set aside", { short: "Set aside with its base" }),
	aside: tone("Set aside"),
};

export function inWords(state: Pick<BranchState, "kind" | "ring" | "reason">): string {
	const shown = toneOf(state);
	const solved = state.ring === "solved" && shown !== "solved" ? ", conflict solved" : "";
	const meets = state.ring === "meets" && shown !== "meets" ? ", meets a conflict" : "";
	return `${TONES[shown].word}${solved}${meets}`;
}

/** A tile's name for a screen reader: number, branch, state and reason. */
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

function solvedNote(landing: Landing, branch: string): Pick<BranchState, "note" | "detail"> | null {
	const merged = landing.landed.find(entry => entry.branch === branch)?.merged ?? [];
	if (merged.length === 0) return null;
	const note = merged.map(file => `Conflict in ${file.path} solved by structure. ${file.rules.join(" ")}`).join(" ");
	return { note, detail: fileNames(merged.map(file => file.path)) };
}

const fileName = (path: string) => path.split("/").pop() ?? path;
const fileNames = (paths: readonly string[]) => [...new Set(paths.map(fileName))].join(", ");

/** What a set-aside tile adds to its state: the file or the branch the reason names. */
function asideDetail(reason: SetAsideReason): string {
	switch (reason.kind) {
		case "refused": return fileName(reason.file);
		case "breaks-together": return `with ${reason.with.join(", ")}`;
		case "breaks-alone": return "alone on main";
		case "needs": return `on ${reason.branch}`;
		default: return "";
	}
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
		const state: BranchState = { branch, number: at < 0 ? null : at + 1, kind: "aside", ring: null, note: "", reason: null, detail: "" };
		const reason = aside.get(branch);
		if (reason !== undefined) return { ...state, note: describeSetAside(reason), reason: reason.kind, detail: asideDetail(reason) };
		state.kind = kindOf(landing, branch, landed.has(branch), check);
		const solved = solvedNote(landing, branch);
		return solved === null ? state : { ...state, ring: "solved", ...solved };
	});
}

/** How many branches are stacked: the order without what was set aside. */
const stackOf = (landing: Landing) => landing.order.filter(branch => !landing.setAside.some(entry => entry.branch === branch)).length;

/** The heading over the branches. */
export function describeHeading(landing: Landing): string {
	const testing = tested(landing);
	if (testing === null) return landing.order.length === 0 ? LANDING_TEXT.picked : LANDING_TEXT.inOrder;
	const answer = testing.passed === null ? "" : `: the check ${testing.passed ? "passes" : "fails"}`;
	const verb = testing.passed === null ? "Testing" : "Tested";
	if (testing.branches.length === 0) return `${verb} main alone${answer}`;
	return `${verb} ${testing.branches.length} of ${stackOf(landing)} together${answer}`;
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

export interface Resolved {
	branch: string;
	file: MergedFile;
}

/** The files the merge decided, in the order their branches landed. */
export const resolvedFiles = (landing: Pick<Landing, "landed">): Resolved[] =>
	landing.landed.flatMap(entry => entry.merged.map(file => ({ branch: entry.branch, file })));

const conflictsMerged = (landing: Landing) => landing.landed.reduce((total, entry) => total + entry.merged.length, 0);

/** "17 merged, 3 set aside, 3 conflicts solved by structure". */
export function describeLanded(landing: Landing): string {
	return `${landing.landed.length} merged, ${landing.setAside.length} set aside, ${describeConflicts(conflictsMerged(landing))} solved by structure`;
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

/** A step of the run, as the rail over the tiles shows it. */
export interface Card {
	id: string;
	title: string;
	/** A few words: the rail gives each step about 150 pixels. */
	count: string;
	at: CardAt;
	/** The glyph, when it is not the one `at` draws. */
	mark: "" | "error" | "needs-you";
}

const card = (id: string, title: string, at: CardAt, count: string, mark: Card["mark"] = ""): Card => ({ id, title, at, count, mark });

const at = (now: boolean, done: boolean): CardAt => now ? "now" : done ? "done" : "later";

interface CardSources {
	picked?: readonly string[];
	plan?: Pick<LandingPlan, "conflicts"> | null;
}

/** The branches of a planned order: waiting, ringed where Git cannot merge the branch with another. */
export function planSquares(order: readonly string[], conflicts: readonly LandingConflict[]): BranchState[] {
	return order.map((branch, index) => {
		const meets = conflicts.filter(conflict => (conflict.branch === branch && (conflict.with === null || order.includes(conflict.with)))
			|| (conflict.with === branch && order.includes(conflict.branch)));
		const note = meets.map(conflict => `${(conflict.branch === branch ? conflict.with : conflict.branch) ?? "main"} in ${conflict.files.join(", ")}`);
		return {
			branch, number: index + 1, kind: "waiting" as const, ring: meets.length === 0 ? null : "meets" as const,
			note: meets.length === 0 ? "No conflict with the others." : `Git cannot merge it with ${note.join(", or with ")}.`,
			reason: null, detail: fileNames(meets.flatMap(conflict => conflict.files)),
		};
	});
}

function orderCard(landing: Landing, { plan }: CardSources): Card {
	const planning = landing.phase === "planning" || landing.phase === "creating";
	const known = landing.order.length > 0;
	let count = planning ? "Trying every pair" : "Not worked out";
	if (known) count = !plan ? "Order worked out" : plan.conflicts.length === 0 ? "No conflicts" : describePairs(plan.conflicts.length);
	return card("order", "Order", at(planning, known), count);
}

function mergeCard(landing: Landing): Card {
	const combining = landing.phase === "combining";
	const done = landing.landed.length > 0;
	const merged = conflictsMerged(landing);
	const words = done || combining ? `${landing.landed.length} merged${merged === 0 ? "" : `, ${merged} solved`}` : "Not started";
	return card("merge", "Merge by structure", at(combining, done), words);
}

/** What the check looks at, in the few words of a step. */
function briefly(landing: Landing, { branches, passed }: NonNullable<ReturnType<typeof tested>>): string {
	if (branches.length === 0) return "Main alone";
	const of = `${branches.length} of ${stackOf(landing)}`;
	return passed === null ? `Testing ${of}` : `${of} ${passed ? "pass" : "fail"}`;
}

/** What the check's step counts, while it runs, and once it has run. */
function checkWords(landing: Landing, done: boolean): string {
	if (landing.check === "") return "No check";
	if (landing.phase === "checking") {
		const testing = tested(landing);
		return testing === null ? "Starting" : briefly(landing, testing);
	}
	const stack = landing.landed.length;
	if (done) return `${stack} of ${stack} ${hasPassed(landing) ? "pass" : "fail"}`;
	return "Not started";
}

function checkCard(landing: Landing): Card {
	const checking = landing.phase === "checking";
	const done = !checking && happened(landing, "checking");
	const failed = checking ? tested(landing)?.passed === false : done && !hasPassed(landing);
	return card("test", "Test the combination", at(checking, done), checkWords(landing, done), failed ? "error" : "");
}

function searchCard(landing: Landing): Card {
	const searching = landing.phase === "searching";
	const done = !searching && searched(landing);
	const found = landing.setAside.filter(({ reason }) => reason.kind === "breaks-alone" || reason.kind === "breaks-together").length;
	const testing = tested(landing);
	const words = searching ? (testing === null ? "Looking" : briefly(landing, testing))
		: done ? `${found} set aside` : hasPassed(landing) ? "Not needed" : "Not needed yet";
	return card("search", "Set aside what breaks it", at(searching, done), words);
}

/** Every branch in the state it ended in, once the check passed: what Review, Approve and the opened pull request show in List and in Cards. */
export function endedStates(landing: Landing): BranchState[] {
	return branchStates(landing).map(state => {
		const commit = landing.landed.find(entry => entry.branch === state.branch)?.commit;
		return commit === undefined ? state : { ...state, note: `Commit ${shortLandingCommit(commit)}. ${state.note}`.trim() };
	});
}

/** The steps of a landing that ended, summed up: "17 merged, 3 conflicts solved, 3 set aside, the check passes". */
export function describeEnded(landing: Landing): string {
	const conflicts = conflictsMerged(landing);
	return [
		`${landing.landed.length} merged`,
		...(conflicts === 0 ? [] : [`${describeConflicts(conflicts)} solved`]),
		...(landing.setAside.length === 0 ? [] : [`${landing.setAside.length} set aside`]),
		landing.check === "" ? "nothing was tested" : "the check passes",
	].join(", ");
}

/** The quiet line under the tiles while a landing runs. */
export function describeRun(landing: Landing): string {
	if (tested(landing) !== null) return `${describeHeading(landing)}.`;
	if (landing.phase === "combining") return `${landing.landed.length} of ${stackOf(landing)} merged so far.`;
	return hasPassed(landing) ? `${describeEnded(landing)}.` : landing.message;
}

export function approvalCard(landing: Landing): Card {
	const { phase, check } = landing;
	const waiting = phase === "ready" && check !== "";
	const approved = phase === "opening" || phase === "opened";
	const number = landing.landed.length;
	const words = approved ? `${number} approved` : waiting ? `${number} wait for you` : phase === "ready" ? "Nothing was tested" : "Not ready yet";
	return card("approve", "Approval", at(phase === "ready", approved), words, waiting ? "needs-you" : "");
}

export function pullCard(landing: Landing): Card {
	const opened = landing.phase === "opened" && landing.pullRequest !== null;
	const opening = landing.phase === "opening";
	const words = opened ? `#${landing.pullRequest!.number} is open` : opening ? LANDING_TEXT.opening : "Not opened";
	return card("pull", LANDING_TEXT.pullRequest, at(opening, opened), words);
}

/** The seven steps of a landing under way. The landing keeps no history. */
export function stepCards(landing: Landing, sources: CardSources = {}): Card[] {
	const all = card("all", "Finished branches", "done", `${landingBranches(landing, sources.picked).length} picked`);
	return [all, orderCard(landing, sources), mergeCard(landing), checkCard(landing), searchCard(landing), approvalCard(landing), pullCard(landing)];
}

export interface LegendCount {
	tone: LandingTone;
	count: number;
	words: string;
}

/** The legend of the tiles shown, and of no other: each tone once with its count, in the order of `LANDING_TONES`. */
export function legendOf(states: readonly BranchState[]): LegendCount[] {
	const shown = states.map(toneOf);
	return LANDING_TONES.flatMap(entry => {
		const count = shown.filter(found => found === entry).length;
		return count === 0 ? [] : [{ tone: entry, count, words: `${count} ${count === 1 ? TONES[entry].word.toLowerCase() : TONES[entry].many}` }];
	});
}
