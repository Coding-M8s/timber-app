import { isRecord } from "./changes-params";
import { fitsOneMessage } from "./protocol";

/**
 * A problem report from a phone (issue 1188, see docs/phone.md): what the
 * phone page saw, a line for what went wrong, and optionally a screenshot. The
 * report crosses in one request; the screenshot goes first, in parts, as an
 * attached file does (./uploads.ts), and the request names its upload. Pure.
 */

export interface ProblemReport {
	/** The page's own name for this report, so the desktop saves it once however often it is sent. */
	id: string;
	/** What went wrong, in the person's words. May be empty. */
	note: string;
	/** What the page saw, as the phone showed it before sending. */
	text: string;
	/** The upload that holds the screenshot, a JPEG. */
	shot?: string;
}

/** A report the desktop saved, as Settings, Phone lists it. */
export interface SavedPhoneReport {
	id: string;
	/** When it arrived, in milliseconds since the epoch. */
	at: number;
	/** The paired phone's name. */
	phone: string;
	note: string;
	/** The full path of its file, for Copy path. */
	path: string;
	screenshot: boolean;
}

/** 16 random bytes in base64url. It names a folder, so nothing else is taken. */
const REPORT_ID = /^[A-Za-z0-9_-]{22}$/;
export const MAX_NOTE_LENGTH = 500;
/** The most of a report's text, in bytes as JSON writes it, so that the request stays inside one message. */
export const MAX_REPORT_TEXT_BYTES = 32 * 1024;
/** The largest screenshot: the page makes it small, so this is far above what it sends. */
export const MAX_SCREENSHOT_BYTES = 2 * 1024 * 1024;

/** The bytes `text` takes inside a request. */
export const sentBytes = (text: string): number => new TextEncoder().encode(JSON.stringify(text)).length;

/** The part of a report's file the phone wrote, which its preview shows word for word. */
export function reportBody(note: string, text: string): string {
	return `What went wrong: ${note.trim() === "" ? "(not said)" : note.trim()}\n\n${text}`;
}

export function readProblemReportParams(params: unknown): ProblemReport {
	const bad = new Error("The request needs a report's id, note, and text.");
	if (!isRecord(params)) throw bad;
	const { id, note, text, shot } = params;
	if (typeof id !== "string" || !REPORT_ID.test(id) || typeof note !== "string" || typeof text !== "string") throw bad;
	if (shot !== undefined && (typeof shot !== "string" || shot === "")) throw bad;
	if (note.length > MAX_NOTE_LENGTH || sentBytes(text) > MAX_REPORT_TEXT_BYTES || !fitsOneMessage(params)) throw new Error("This report is too large to send.");
	return { id, note, text, ...(shot === undefined ? {} : { shot }) };
}

export interface PhoneReporting {
	/** Save a report on the desktop. Sent again with the same id, it is saved once. */
	sendProblemReport(report: ProblemReport): Promise<void>;
}
