import { isFields } from "./timber-record";

/**
 * The questions an agent asks with `timber crew ask` in one of the app's
 * terminals (issue 1235; Timber's docs/ide-contract.md, "Crew commands").
 * Each session has a private folder, named to it by `CREW_VARIABLE`: Timber
 * leaves a request there and the app writes the reply beside it. Pure: the
 * main process (src/bun/crew.ts) reads and writes the files.
 */

/** Set in the app's terminals only, to the session's crew folder. Never passed on from the app's own environment. */
export const CREW_VARIABLE = "TIMBER_APP_CREW";

/** How a crew folder's name starts. `mkdtemp` adds the rest. */
export const CREW_FOLDER_PREFIX = "timber-app-crew-";

/** Said under a question whose `timber crew ask` gave up waiting, or was not seen. */
export const NOT_WAITING = "The agent is not waiting right now. It gets your answer when it asks again.";

/** The most a request file may hold, as the contract says. */
export const CREW_RECORD_LIMIT = 128 * 1024;

/** The most a question or an answer may hold, in bytes of UTF-8. Timber takes no larger file. */
export const CREW_TEXT_LIMIT = 16 * 1024;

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
	/** The asking session's name, as its chip has it. */
	name: string;
	text: string;
	/** When the request was left, in milliseconds. */
	askedAt: number;
	/** Whether the command waits for the answer now; null when the app cannot tell. */
	waiting: boolean | null;
}

export interface CrewAnswerRequest {
	session: string;
	id: string;
	text: string;
}

export type CrewAnswerResult = { outcome: "sent" } | { outcome: "refused"; message: string };

/** Who answered, as Timber reads it. The orchestrator's answers come with issue 1242. */
export type CrewAnswerer = "person" | "orchestrator";

/** What the app does with a request: show its question, refuse it, or leave a file that names no request. */
export type CrewRequestReading =
	| { kind: "question"; id: string; text: string }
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
	const { id, text } = value;
	const refused = (reason: string): CrewRequestReading => ({ kind: "refused", id, reason });
	if (value.schemaVersion !== 1) return refused("This version of the app reads version 1 requests only.");
	if (value.session !== session) return refused("The request names another session.");
	if (value.command !== "ask") return refused("The Timber app answers timber crew ask only.");
	if (typeof text !== "string" || text.trim() === "") return refused("The question is empty.");
	if (bytes(text) > CREW_TEXT_LIMIT) return refused("The question is over 16 KiB.");
	return { kind: "question", id, text };
}

/** The id near the start of a request too large to read, so that it can be refused; null without one. */
export function crewRequestId(head: string): string | null {
	return /"id"\s*:\s*"([0-9a-f]{32})"/.exec(head)?.[1] ?? null;
}

/** The `app` file: which session the folder is, and what this app answers. */
export function crewAppFile(session: string): string {
	return `${JSON.stringify({ schemaVersion: 1, session, commands: ["ask"] })}\n`;
}

export function crewAnswerFile(id: string, from: CrewAnswerer, text: string): string {
	return `${JSON.stringify({ schemaVersion: 1, id, outcome: "answered", from, text })}\n`;
}

export function crewRefusalFile(id: string, reason: string): string {
	return `${JSON.stringify({ schemaVersion: 1, id, outcome: "refused", reason })}\n`;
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
