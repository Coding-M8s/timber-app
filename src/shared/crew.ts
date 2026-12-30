import { isFields } from "./timber-record";

/**
 * The questions an agent asks with `timber crew ask` in one of the app's
 * terminals (issue 1235), the orchestrator's `propose`, `delegate`, `send`,
 * `wait` and `status` (issue 1238), and any session's `add` (issue 1343;
 * Timber's docs/ide-contract.md, "Crew commands").
 * Each session has a private folder, named to it by `CREW_VARIABLE`: Timber
 * leaves a request there and the app writes the reply beside it, or, while the
 * person holds a `send` or `delegate`, a note of why (issue 1555). Pure: the
 * main process (src/bun/crew.ts) reads and writes the files.
 */

/** Set in the app's terminals only, to the session's crew folder. Never passed on from the app's own environment. */
export const CREW_VARIABLE = "TIMBER_APP_CREW";

/** How a crew folder's name starts. `mkdtemp` adds the rest. */
export const CREW_FOLDER_PREFIX = "timber-app-crew-";

/** Said when the person answers a question only the orchestrator may. */
export const HELD_FOR_ORCHESTRATOR = "The orchestrator answers this. Settings, Orchestration changes who may.";

/** Said on a question the orchestrator left to the person. */
export const PASSED_TO_YOU = "The orchestrator left this one to you.";

/** Why a second answer is not taken, naming who gave the first when the app knows. */
export const answeredAlready = (by: CrewAnswerer | undefined) => by === "orchestrator" ? "The orchestrator answered this question first." : "This question was answered already.";

/** The file in its crew folder a worker leaves its report in (issue 1242). */
export const REPORT_FILE = "report.md";
/** The most of a report that is kept, in bytes. */
export const REPORT_LIMIT = 4 * 1024;
const REPORT_CUT = "\n\n[The report was cut here: it is over 4 KB.]";

/** A report as it is kept, from the first bytes of its file and the file's whole size; null for an empty one. */
export function reportText(head: Uint8Array, size: number): string | null {
	// A character the cut split in two is left out.
	const text = new TextDecoder().decode(head.subarray(0, REPORT_LIMIT), { stream: size > REPORT_LIMIT }).replaceAll("\0", "").trim();
	if (text === "") return null;
	return size > REPORT_LIMIT ? `${text}${REPORT_CUT}` : text;
}

/** Said under a question whose `timber crew ask` gave up waiting, or was not seen. */
export const NOT_WAITING = "The agent is not waiting right now. It gets your answer when it asks again.";

/** The most a request file may hold, as the contract says. */
export const CREW_RECORD_LIMIT = 128 * 1024;

/** The most a question or an answer may hold, in bytes of UTF-8. Timber takes no larger file. */
export const CREW_TEXT_LIMIT = 16 * 1024;

/** The most a waiting note may hold, in bytes, as the contract says (issue 1555). */
export const CREW_NOTE_LIMIT = 4 * 1024;

/** The most questions of one session that wait at once. The rest are refused. */
export const CREW_QUESTION_LIMIT = 32;

/** The most buttons a question's own list gives its card. */
const CHOICE_LIMIT = 6;

/** A question that waits for an answer, as the window shows it. */
export interface CrewQuestion {
	/** The asking session's id. */
	session: string;
	/** The request's id, 32 hex digits. */
	id: string;
	/** The asking session's repository, by its primary checkout. */
	repository: string;
	/** The asking session's worktree (`Worktree.id`). */
	worktree: string;
	/** The same worktree by its path. */
	path: string;
	/** The asking session's name, as its chip has it. */
	name: string;
	text: string;
	/** When the request was left, in milliseconds. */
	askedAt: number;
	/** Whether the command waits for the answer now; null when the app cannot tell. */
	waiting: boolean | null;
	/** Only the orchestrator answers it (issue 1242), so the card has no answer controls. */
	held?: true;
	/** The orchestrator left it to the person. */
	passed?: true;
}

/** How the setting and the plan stand for one question (issue 1242). */
export type CrewQuestionJudgment = Pick<CrewQuestion, "held" | "passed">;

export interface CrewAnswerRequest {
	session: string;
	id: string;
	text: string;
}

export type CrewAnswerResult = { outcome: "sent" } | { outcome: "refused"; message: string };

/** Who answered, as Timber reads it. */
export type CrewAnswerer = "person" | "orchestrator";

/** The commands this app answers, as the `app` file lists them. */
export const CREW_COMMANDS = ["ask", "propose", "delegate", "wait", "status", "send", "add"] as const;

/** Said to a command while Orchestration is off (issue 1343). */
export const CREW_OFF = "Orchestration is off. Turn it on in Settings, Orchestration, then run this again.";

/** One command the app acts on, the orchestrator's or `add`, its shape checked. Every field is only text from some program of this user. */
export type CrewCommandRequest =
	| { id: string; command: "propose"; text: string }
	| { id: string; command: "delegate"; text: string; worker: string; role?: string; agent?: string; model?: string }
	| { id: string; command: "send"; text: string; worker: string; questionId?: string }
	/** `pullStates`: this Timber reads the events and states of a worker's pull request (issue 1376). */
	| { id: string; command: "wait" | "status"; pullStates?: true }
	/** Any session's: put a task in the orchestrator's plan (issue 1343). `text` is the brief, left out without a file. */
	| { id: string; command: "add"; worker: string; text?: string };

/** Said to a session that is not the orchestrator. */
export const NOT_ORCHESTRATOR = "Only the orchestrator the app started may do this. Start it from its tile on the repository's Orchestration board, then ask again from there.";

/** What the app does with a request: show its question, act on its command, refuse it, or leave a file that names no request. */
export type CrewRequestReading =
	| { kind: "question"; id: string; text: string }
	| { kind: "command"; id: string; request: CrewCommandRequest }
	| { kind: "refused"; id: string; reason: string }
	| { kind: "ignored" };

const REQUEST_ID = /^[0-9a-f]{32}$/;

const bytes = (text: string) => new TextEncoder().encode(text).length;

/** The request a file's text holds, for the session its folder was made for. */
export function parseCrewRequest(raw: string, session: string): CrewRequestReading {
	let value: unknown;
	try {
		value = JSON.parse(raw);
	} catch {
		return { kind: "ignored" };
	}
	if (!isFields(value) || typeof value.id !== "string" || !REQUEST_ID.test(value.id)) return { kind: "ignored" };
	const { id } = value;
	const refused = (reason: string): CrewRequestReading => ({ kind: "refused", id, reason });
	if (value.schemaVersion !== 1) return refused("This version of the app reads version 1 requests only.");
	if (value.session !== session) return refused("The request names another session.");
	return readCommand(value, id, refused);
}

/** What a sentence calls the file each command sends. */
const SENT = { ask: "question", propose: "plan", delegate: "brief", send: "message", add: "brief" } as const;

/** What a request whose header holds asks for. */
function readCommand(value: Record<string, unknown>, id: string, refused: (reason: string) => CrewRequestReading): CrewRequestReading {
	const { command, text } = value;
	if (!(CREW_COMMANDS as readonly unknown[]).includes(command)) return refused("The Timber app does not answer this command yet.");
	if (command === "wait" || command === "status") return { kind: "command", id, request: { id, command, ...(value.reads === "pull-states" ? { pullStates: true as const } : {}) } };
	// Without a file there is no brief, which is not an empty one.
	if (command === "add" && text === undefined) return readAdd(value, id, undefined, refused);
	const what = SENT[command as keyof typeof SENT];
	if (typeof text !== "string" || text.trim() === "") return refused(`The ${what} is empty.`);
	if (bytes(text) > CREW_TEXT_LIMIT) return refused(`The ${what} is over 16 KiB.`);
	if (command === "ask") return { kind: "question", id, text };
	if (command === "propose") return { kind: "command", id, request: { id, command, text } };
	if (command === "add") return readAdd(value, id, text, refused);
	return command === "send" ? readSend(value, id, text, refused) : readDelegate(value, id, text, refused);
}

function readAdd({ worker }: Record<string, unknown>, id: string, text: string | undefined, refused: (reason: string) => CrewRequestReading): CrewRequestReading {
	if (!isArgument(worker)) return refused("The request names no worker.");
	return { kind: "command", id, request: { id, command: "add", worker, ...(text === undefined ? {} : { text }) } };
}

function readSend({ worker, questionId }: Record<string, unknown>, id: string, text: string, refused: (reason: string) => CrewRequestReading): CrewRequestReading {
	if (!isArgument(worker) || (questionId !== undefined && !isArgument(questionId))) return refused("The request names no worker, or a question that cannot be read.");
	return { kind: "command", id, request: { id, command: "send", text, worker, ...(questionId === undefined ? {} : { questionId }) } };
}

function readDelegate(value: Record<string, unknown>, id: string, text: string, refused: (reason: string) => CrewRequestReading): CrewRequestReading {
	const delegation = readDelegation(value);
	return delegation === null ? refused("The request names no worker, or a role, agent or model that cannot be read.") : { kind: "command", id, request: { id, command: "delegate", text, ...delegation } };
}

const isArgument = (value: unknown): value is string => typeof value === "string" && value.trim() !== "" && value.length <= 128 && !/[\u0000-\u001f\u007f]/.test(value);

/** Who a `delegate` is for, and as what. */
function readDelegation(value: Record<string, unknown>): { worker: string; role?: string; agent?: string; model?: string } | null {
	const { worker, role, agent, model } = value;
	if (!isArgument(worker)) return null;
	const optional = { role, agent, model };
	const given = Object.entries(optional).filter(([, each]) => each !== undefined);
	return given.every(([, each]) => isArgument(each)) ? { worker, ...Object.fromEntries(given) } : null;
}

/** The id near the start of a request too large to read, so that it can be refused; null without one. */
export function crewRequestId(head: string): string | null {
	return /"id"\s*:\s*"([0-9a-f]{32})"/.exec(head)?.[1] ?? null;
}

/** The `app` file: which session the folder is, and what this app answers. */
export function crewAppFile(session: string): string {
	return `${JSON.stringify({ schemaVersion: 1, session, commands: CREW_COMMANDS })}\n`;
}

/** An `answered` reply to one of the orchestrator's commands, with that command's own fields. */
export function crewReplyFile(id: string, fields: { decision: "approved" | "changed" | "rejected"; text: string } | { event: object } | { status: object } | Record<string, never>): string {
	return `${JSON.stringify({ schemaVersion: 1, id, outcome: "answered", ...fields })}\n`;
}

export function crewAnswerFile(id: string, from: CrewAnswerer, text: string): string {
	return `${JSON.stringify({ schemaVersion: 1, id, outcome: "answered", from, text })}\n`;
}

export function crewRefusalFile(id: string, reason: string): string {
	return `${JSON.stringify({ schemaVersion: 1, id, outcome: "refused", reason })}\n`;
}

/**
 * Why a `send` or `delegate` waits, as Timber prints it after "Not accepted
 * yet: " (issue 1555): what the person must press, where there is a button,
 * then why, as a sentence of its own.
 */
export const waitingReason = (press: string | null, why: string): string =>
	press === null ? `it waits. ${why}` : `it waits for the person to press ${press}. ${why}`;

/** The note beside an open request: one line, cut where the file would be over the limit. */
export function crewNoteFile(id: string, reason: string): string {
	const file = (text: string) => `${JSON.stringify({ schemaVersion: 1, id, reason: text })}\n`;
	// By code point, so a cut splits no character in two.
	let line = [...reason.replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, " ").trim()];
	while (bytes(file(line.join(""))) > CREW_NOTE_LIMIT) line = line.slice(0, Math.floor(line.length * 0.9));
	return file(line.join(""));
}

/** Why an answer is not sent, or null when its words may be. */
export function whyNotAnswer(text: string): string | null {
	if (text.trim() === "") return "Write an answer first.";
	return bytes(text.trim()) > CREW_TEXT_LIMIT ? "The answer is over 16 KiB. Shorten it." : null;
}

/**
 * The choices a question offers: the numbered list that ends it, "1." or "1)"
 * counting up from 1, of 2 to 6 lines. The request carries only text, so any
 * other question has none and is answered in the person's own words.
 */
export function crewChoices(text: string): string[] {
	const lines = text.trimEnd().split("\n");
	const items: { number: number; words: string }[] = [];
	for (let at = lines.length - 1; at >= 0; at--) {
		const item = /^\s*(\d{1,2})[.)]\s+(\S.*?)\s*$/.exec(lines[at]!);
		if (item === null) break;
		items.unshift({ number: Number(item[1]), words: item[2]! });
	}
	const counted = items.length >= 2 && items.length <= CHOICE_LIMIT && items.every((item, index) => item.number === index + 1);
	return counted ? items.map(item => item.words) : [];
}
