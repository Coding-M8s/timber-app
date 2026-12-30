import { type AgentId, isAgentId } from "./agent-registry";
import type { CheckReturnView } from "./check-return";
import type { ProgramStatus, StatusState } from "./program-status";
import { pasteProblem } from "./terminal";
import { onlyReports } from "./terminal-answer";
import { isFields } from "./timber-record";

/**
 * A follow-up for a running worker (issue 1239): words typed on its card, or
 * sent by the orchestrator with `timber crew send`. It waits until the
 * worker's agent can read it, so it is never taken as the answer to a
 * question. Pure: what one holds, when an agent can take it, and the words
 * the card says meanwhile. The work is ./follow-up-runner.ts.
 */

/** The most follow-ups that wait for one worker. */
export const FOLLOW_UP_LIMIT = 10;
/** The most one follow-up holds, in bytes of UTF-8, as a `timber crew` file does. */
export const FOLLOW_UP_BYTE_LIMIT = 16 * 1024;

/** What the orchestrator's words come after. It also keeps a first `!` or `/` from being read as a shell or slash command. */
export const ORCHESTRATOR_FOLLOW_UP = "Follow-up from the orchestrator in the Timber app.";

export interface FollowUp {
	/** A new id, or the `send` request's. */
	id: string;
	/** The worker's worktree, by its path. */
	worktree: string;
	/**
	 * `checks` is the app's own, about a failing check (issue 1246). `review` carries the open points of a review back to its worker (issue 1245).
	 * `merge` is the app's own too, about conflicts in a pull request it is to merge (issue 1554).
	 */
	from: "person" | "orchestrator" | "checks" | "review" | "merge";
	text: string;
	/** What a message about failing checks was written for. Kept when the person edits it, so it still counts as a try. */
	check?: { pull: number; commit: string; names: string[] };
	/** The session it was written to, and what ran there then. Left out when none ran. */
	target?: FollowUpTarget;
	/** An orchestrator's `send` that is not answered: it waits for the person, for the reason `why`. */
	ask?: { session: string; why: string };
	/** The person pressed Send on an orchestrator's message. */
	approved?: true;
	/** The person holds it. */
	held?: true;
	/** It is being typed. One found so at launch was cut short, and is never typed again by itself. */
	sending?: true;
	/** It was typed, whole or in part, and not sent. It waits for the person, who is told so. */
	problem?: FollowUpProblem;
	/** An ISO time it waits for: the reset of a plan limit (issue 1247). Dropped when its agent starts a turn before then. */
	notBefore?: string;
}

export interface FollowUpTarget {
	session: string;
	agent: AgentId | null;
	conversation: string | null;
}

export const FOLLOW_UP_PROBLEMS = {
	asked: "It asked a question before Timber could press Enter. The text may be in its input: look in its terminal before you send it again.",
	ended: "Its agent ended before Timber could press Enter. Look in its terminal before you send it again.",
	quit: "Timber was cut short while it typed this. Look in its terminal before you send it again.",
	pasted: "Typed into its terminal and not sent. Press Enter there, then remove this.",
} as const;
export type FollowUpProblem = keyof typeof FOLLOW_UP_PROBLEMS;

/** Why a running agent session cannot take a follow-up now. */
export type InputBlock = "starting" | "asking" | "busy" | "unknown" | "no-paste" | "typing" | "awaiting";

/** What is known of a session's input. */
export interface InputState {
	/** The first prompt, or a review, is not sent yet. */
	starting: boolean;
	/** The root status record, and whether any child record is blocked. */
	status: ProgramStatus | null;
	childAsks: boolean;
	pasteOn: boolean;
	marks: InputMarks;
	/** Its agent reports idle also while it asks something, as before a first turn (the registry's `idleMayAsk`). */
	idleMayAsk: boolean;
}

/** What was typed into a session, and what its agent did since. */
export interface InputMarks {
	/** Text is typed and not sent with Enter. */
	draft: boolean;
	/** Something was typed since the agent last reported it was ready. */
	touched: boolean;
	/** The app typed text the agent has not started on. */
	awaiting: boolean;
	/** The agent reported Working in this session. */
	worked: boolean;
	/** The session was taken over with no word of its input: nothing is known until it reports ready. */
	unsure: boolean;
}

export const NO_MARKS: InputMarks = { draft: false, touched: false, awaiting: false, worked: false, unsure: false };

/** Whether a reported state is the end of a turn: the agent is at its prompt. */
export const isReadyState = (state: StatusState | undefined): boolean => state === "idle" || state === "done" || state === "error";

export function inputBlock({ starting, status, childAsks, pasteOn, marks, idleMayAsk }: InputState): InputBlock | null {
	if (starting) return "starting";
	if (status?.state === "blocked" || childAsks) return "asking";
	if (status?.state === "working") return "busy";
	// Before what a press may pass: with no bracketed paste, its text would arrive as keys.
	if (!pasteOn) return "no-paste";
	if (status === null || marks.unsure || (status.state === "idle" && idleMayAsk && !marks.worked)) return "unknown";
	if (marks.draft || marks.touched) return "typing";
	return marks.awaiting ? "awaiting" : null;
}

/** Whether a person's press may type it anyway, with no Enter: never while it asks or works. */
export const pressOverrides = (block: InputBlock): boolean => block === "unknown" || block === "typing" || block === "awaiting";

/** A mouse press, release, or move, which types no text. */
const MOUSE = /^(?:\x1b\[<\d+;\d+;\d+[Mm])+$/;

/** Whether typed bytes are input at all: not a terminal's own reports, and not the mouse. */
export const isTyping = (data: string): boolean => !onlyReports(data) && !MOUSE.test(data);

/**
 * Keys that put no text in an input: Backspace, most control keys, and cursor
 * and function keys, but not the ones that bring text back (Up, Ctrl+P,
 * Ctrl+R, Ctrl+Y).
 */
const NO_TEXT = /^(?:[\x00-\x02\x04-\x08\x0b\x0c\x0e\x0f\x11\x13-\x18\x1a\x1c-\x1f\x7f]|\x1b(?:\[|O)[0-9;:?]*[B-Za-z~]|\x1b\x7f|\x1b(?![[O\r]))+$/;

/** Esc on its own, once or more. */
const ESCAPE = /^(?:\x1b|\x1b\[27(?:;[0-9:]+)?u)+$/;

/** Whether text waits unsent in an input after these bytes: Enter and Ctrl+C leave none. */
export function draftAfter(data: string): boolean {
	if (data === "\r" || data === "\x03") return false;
	// An Enter after text sends it. One inside a paste, or as Alt+Enter or `\` and Enter, is a new line.
	return !data.endsWith("\r") || data.endsWith("\x1b\r") || data.endsWith("\\\r") || data.includes("\x1b[200~");
}

/** Why a follow-up's text cannot be kept, or null. */
export function followUpTextProblem(text: string): string | null {
	if (text.trim() === "") return "Write a message first.";
	if (new TextEncoder().encode(text).length > FOLLOW_UP_BYTE_LIMIT) return "The message is over 16 KiB. Shorten it.";
	return pasteProblem(text);
}

/** What is typed into the agent. */
export const followUpPaste = ({ from, text }: Pick<FollowUp, "from" | "text">): string =>
	from === "orchestrator" ? `${ORCHESTRATOR_FOLLOW_UP}\n\n${text.trim()}` : text.trim();

/** Whether a message of the worktree's waits for a plan limit to reset (issue 1247), before or after the reset, until it goes. */
export const hasResetWait = (followUps: readonly FollowUp[], worktree: string): boolean =>
	followUps.some(each => each.worktree === worktree && each.notBefore !== undefined && each.problem === undefined);

/** Why a follow-up waits, as its card says it. */
export const FOLLOW_UP_WAITS: Record<InputBlock | "gone" | "asleep" | "asleepUnknown" | "fresh" | "ended" | "place" | "paused" | "review" | "merging" | "held" | "reset" | "queued" | "other" | "sending" | "unread" | "unreadOff", string> = {
	starting: "Its agent is still starting.",
	asking: "It shows a question. The message waits until that is answered.",
	busy: "It is working. The message goes when it is done.",
	unknown: "Timber cannot tell whether it asks a question.",
	"no-paste": "It is not at its prompt.",
	typing: "Something may be typed in its terminal and not sent.",
	awaiting: "It has text it has not started on yet.",
	gone: "Its agent has ended. The message is kept.",
	ended: "Its agent has ended. The message is kept, and goes when its conversation is resumed.",
	asleep: "Its agent is asleep. The message goes once you start it.",
	asleepUnknown: "Its agent is asleep. Start it, then press Send.",
	fresh: "Written while no agent ran here. Press Send to give it to this one.",
	place: "Waiting for a free place (Workers at once).",
	paused: "The orchestrator is paused.",
	review: "Waits for the review to finish.",
	merging: "Waits while the app brings its pull request up to date.",
	reset: "Waits for its plan limit to reset.",
	held: "You are holding it.",
	queued: "Goes after the message above.",
	other: "Another conversation runs there now.",
	sending: "Sending.",
	unread: "Waiting for the pull request to be read again.",
	unreadOff: "Background fetching is off. It goes after Fetch now reads the pull request again.",
};

/** The card's words that speak to the person, as a waiting note says them to the orchestrator (issue 1555). */
const TOLD_OF_THE_PERSON = new Map<string, string>([
	[FOLLOW_UP_WAITS.held, "The person is holding it."],
	[FOLLOW_UP_WAITS.asleep, "Its agent is asleep. The message waits until the person starts it."],
	[FOLLOW_UP_WAITS.asleepUnknown, "Its agent is asleep, and the person has to start it first."],
	[FOLLOW_UP_WAITS.fresh, "No agent ran here when it was written."],
	[FOLLOW_UP_WAITS.queued, "It goes after an earlier message to this worker."],
]);
export const reasonForOrchestrator = (reason: string): string => TOLD_OF_THE_PERSON.get(reason) ?? reason.replace(/^You approved /, "The person approved ");

/** A running agent session as a follow-up sees it. */
export interface FollowUpSession {
	id: string;
	agent: AgentId | null;
	/** The saved agent it runs, or null. */
	name: string | null;
	conversation: string | null;
	block: InputBlock | null;
	/** Its root status record's state, or null with none. */
	state: StatusState | null;
	/** Whether it ever reported Working in this session. */
	worked: boolean;
	/** Whether it, or a child of it, shows a question. */
	asks: boolean;
	/** The model it was started with, or left out for the command's own. */
	model?: string;
}

/** The marks after bytes typed into a session. What answers a question is not left in the input. */
export function marksAfterTyping(marks: InputMarks, bytes: string, asking: boolean): InputMarks {
	if (!isTyping(bytes) || asking) return marks;
	// Esc can open a menu at a prompt (Claude Code's rewind), where Enter would pick from it: it holds until the next turn.
	if (ESCAPE.test(bytes)) return { ...marks, touched: true };
	return NO_TEXT.test(bytes) ? marks : { ...marks, draft: draftAfter(bytes), touched: true };
}

/** The marks after the app typed text for the agent to start on. One that already works takes it after its turn. */
export const marksAfterAppText = (marks: InputMarks, state: StatusState | undefined): InputMarks => state === "working" ? marks : { ...marks, awaiting: true };

/** What a change of the root record's state means: the marks after it, and the turn it starts or ends. */
export function marksAfterState(marks: InputMarks, state: StatusState | undefined): { marks: InputMarks; turn: "working" | "ready" | null } {
	// A turn takes what was entered before it: only what was typed and not sent is still there.
	if (state === "working") return { marks: { ...marks, awaiting: false, touched: false, worked: true }, turn: "working" };
	if (state === "blocked") return { marks: { ...marks, awaiting: false }, turn: null };
	return isReadyState(state) ? { marks: { ...marks, touched: false, unsure: false }, turn: "ready" } : { marks, turn: null };
}

/** Whether a follow-up was typed, or what stopped it. */
export type FollowUpTyped = { outcome: "typed" } | { outcome: "waits"; block: InputBlock | "gone" };

/** What came of the Enter after a typed follow-up. */
export type FollowUpSettled = "entered" | "asked" | "ended";

/** A worker's agent started a turn, ended one, or was found at its prompt as the app took it over. */
export type AgentTurn = "working" | "ready" | "restored";

/** Why text is not typed into a session that asks something. */
export const TYPING_WHILE_ASKING = "It is waiting for an answer. Answer it in its terminal first. Nothing was typed.";

/** What Send does for a follow-up now, or null when a press does nothing yet. */
export type FollowUpSend = "send" | "paste" | "again" | null;

/** What Send is called on a message that waits. */
export const SEND_WORDS: Record<Exclude<FollowUpSend, null>, string> = { send: "Send now", paste: "Type without Enter", again: "Send again" };

/** A follow-up as the window shows it. */
export interface FollowUpView {
	id: string;
	worktree: string;
	from: FollowUp["from"];
	text: string;
	/** Why it waits, in one or two sentences. */
	reason: string;
	send: FollowUpSend;
	held: boolean;
	/** It is being typed now, so it cannot be changed. */
	sending: boolean;
	/** The plan limit's reset it waits for, while that is to come. */
	notBefore?: string;
	/** Whether it waits for the person's Send or Remove (`waitsForPerson`), so its worker needs them (issue 1654). */
	asks?: true;
}

/** Whether an orchestrator's message waits for the person's Send or Remove, as its notification and its worker's card both count it. */
export const waitsForPerson = ({ from, ask, approved }: Pick<FollowUp, "from" | "ask" | "approved">): boolean =>
	from === "orchestrator" && ask !== undefined && approved !== true;

/** A repository's follow-ups, in the order they were written. */
export interface FollowUpList {
	repository: string;
	followUps: FollowUpView[];
	/** What each worker's card says of its failing checks (issue 1246). */
	checks: CheckReturnView[];
}

/** One change the person makes to a worker's follow-ups. */
export type FollowUpChange =
	| { kind: "add"; worktree: string; session: string | null; text: string }
	/** Send the worker its pull request's failing checks (issue 1246). */
	| { kind: "checks"; worktree: string; session: string | null }
	| { kind: "edit"; id: string; text: string }
	| { kind: "hold"; id: string; held: boolean }
	/** `paste` types it with no Enter, over what stops Enter. `again` is a press of "Send again", on one that may be in the input already. */
	| { kind: "send"; id: string; paste: boolean; again?: true }
	| { kind: "remove"; id: string };

export interface FollowUpRequest {
	/** The path of the repository's primary checkout. */
	repository: string;
	change: FollowUpChange;
}

export type FollowUpAnswer = { outcome: "done" } | { outcome: "refused"; message: string };

const isText = (value: unknown): value is string => typeof value === "string";

function readAdd(change: Record<string, unknown>): FollowUpChange | null {
	const { worktree, session, text } = change;
	return isText(worktree) && isText(text) && (session === null || isText(session)) ? { kind: "add", worktree, session, text } : null;
}

function readSendChecks(change: Record<string, unknown>): FollowUpChange | null {
	const { worktree, session } = change;
	return isText(worktree) && (session === null || isText(session)) ? { kind: "checks", worktree, session } : null;
}

function readChange(value: unknown): FollowUpChange | null {
	if (!isFields(value)) return null;
	const { kind, id, text, held, paste, again } = value;
	if (kind === "add") return readAdd(value);
	if (kind === "checks") return readSendChecks(value);
	if (!isText(id)) return null;
	if (kind === "remove") return { kind, id };
	if (kind === "send") return typeof paste === "boolean" ? { kind, id, paste, ...flag("again", again) } : null;
	if (kind === "edit") return isText(text) ? { kind, id, text } : null;
	return kind === "hold" && typeof held === "boolean" ? { kind, id, held } : null;
}

/** A request as it crossed the bridge, its shape checked, or null. */
export function readFollowUpRequest(value: unknown): FollowUpRequest | null {
	if (!isFields(value) || !isText(value.repository)) return null;
	const change = readChange(value.change);
	return change === null ? null : { repository: value.repository, change };
}

function readTarget(value: unknown): FollowUpTarget | null {
	if (!isFields(value) || !isText(value.session)) return null;
	const { session, agent, conversation } = value;
	return { session, agent: isAgentId(agent) ? agent : null, conversation: isText(conversation) ? conversation : null };
}

function readAsk(value: unknown): FollowUp["ask"] {
	return isFields(value) && isText(value.session) && isText(value.why) ? { session: value.session, why: value.why } : undefined;
}

const readProblem = (value: unknown): FollowUpProblem | undefined => isText(value) && Object.hasOwn(FOLLOW_UP_PROBLEMS, value) ? value as FollowUpProblem : undefined;

function readCheck(value: unknown): FollowUp["check"] {
	if (!isFields(value) || typeof value.pull !== "number" || !isText(value.commit) || !Array.isArray(value.names)) return undefined;
	return { pull: value.pull, commit: value.commit, names: value.names.filter(isText) };
}

const flag = <Name extends string>(name: Name, value: unknown) => (value === true ? { [name]: true } : {}) as Partial<Record<Name, true>>;

function readMarks(value: Record<string, unknown>): Partial<FollowUp> {
	const target = readTarget(value.target);
	const ask = readAsk(value.ask);
	const problem = readProblem(value.problem);
	const check = readCheck(value.check);
	return {
		...(check === undefined ? {} : { check }),
		...(target === null ? {} : { target }),
		...(ask === undefined ? {} : { ask }),
		...(problem === undefined ? {} : { problem }),
		...(isText(value.notBefore) && !Number.isNaN(Date.parse(value.notBefore)) ? { notBefore: value.notBefore } : {}),
		...flag("approved", value.approved),
		...flag("held", value.held),
		...flag("sending", value.sending),
	};
}

function readFollowUp(value: unknown): FollowUp | null {
	if (!isFields(value)) return null;
	const { id, worktree, from, text } = value;
	if (!isText(id) || !isText(worktree) || (from !== "person" && from !== "orchestrator" && from !== "checks" && from !== "review" && from !== "merge") || !isText(text) || followUpTextProblem(text) !== null) return null;
	return { id, worktree, from, text, ...readMarks(value) };
}

/** A repository's follow-ups from the settings file. One that cannot be read is dropped on its own. */
export function readFollowUps(value: unknown): FollowUp[] {
	return Array.isArray(value) ? value.flatMap(entry => readFollowUp(entry) ?? []) : [];
}
