import nacl from "tweetnacl";
import type { Engine } from "../engine";
import { type FileContent, MAX_FILE_BYTES, NOT_SAVED, type WorktreeFileRequest, type WorktreeFileWriteResult } from "../worktree-files";
import { isRecord, text } from "./changes-params";
import { readFileParams } from "./files-params";
import { b64 } from "./secure-channel";
import { readUploadPartParams } from "./uploads";

/**
 * Saving a file a phone edited (issue 823, see docs/phone.md): the requests
 * and their readers. A text crosses in parts, as an attached file does, since
 * one message is at most MAX_MESSAGE_BYTES and a file may be 1 MB. The phone
 * never sends the text it started from, only its digest, which the desktop
 * compares with the file just before it writes. Pure; a bad shape throws an
 * Error, which the bridge answers without writing anything.
 */

/** What begins a save: the file, the size of its new text in bytes, and the digest of the text the edit started from. */
export interface FileSaveStart extends WorktreeFileRequest {
	size: number;
	base: string;
}

/** A save as the page asks for it. `text` is the whole new text as it goes on disk, line endings included. */
export interface PhoneSaveRequest extends WorktreeFileRequest {
	text: string;
	/** `textDigest` of the text the edit started from, as the desktop answered it. */
	base: string;
}

/** What a save came to: the window's own answers, without the text the phone just sent. */
export type PhoneSaveResult = { outcome: "saved"; path: string } | Exclude<WorktreeFileWriteResult, { outcome: "saved" }>;

/**
 * Editing files from the phone, as the page sees it. Whether the desktop
 * allows it is the `edit` phone permission (`readPermissions`).
 */
export interface PhoneFileEditing {
	/** Save a text over the file it was edited from. Rejects when it is not known whether it was saved. */
	saveWorktreeFile(request: PhoneSaveRequest): Promise<PhoneSaveResult>;
}

/**
 * The calls `saveWorktreeFile` makes in turn over the socket (issue 1081): the bridge answers each with the result
 * declared here, and the page reads each as it. Only the results are read from this; the params are as the page sends them.
 */
export interface PhoneFileSaveCalls {
	/** Begin a save. The desktop answers the id its parts are sent under. */
	startFileSave(start: FileSaveStart): Promise<{ id: string }>;
	/** The next part of the new text. */
	fileSavePart(part: { id: string; offset: number; data: string }): Promise<void>;
	/** Write the save whose text came whole. */
	finishFileSave(id: string): ReturnType<PhoneFileEditing["saveWorktreeFile"]>;
}

const DIGEST = /^[A-Za-z0-9+/]{86}==$/;

/** The SHA-512 of a text, in base64. Not `crypto.subtle`, which a page over plain http does not have. */
export function textDigest(value: string): string {
	return b64(nacl.hash(new TextEncoder().encode(value)));
}

/** The start of a save. Throws when it is not exactly that, or the text is over what a file may be. */
export function readFileSaveStartParams(params: unknown): FileSaveStart {
	const file = readFileParams(params);
	const record = isRecord(params) ? params : {};
	const { size } = record;
	if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 0) throw new Error("The request needs size as a whole number of bytes.");
	if (size > MAX_FILE_BYTES) throw new Error(`Files up to ${MAX_FILE_BYTES / 1024} KB can be saved from this device. Nothing was saved.`);
	const base = text(record, "base");
	if (!DIGEST.test(base)) throw new Error("The request needs base as the digest of a text.");
	return { ...file, size, base };
}

/** The next part of a save: the shape of an attached file's part. */
export const readFileSavePartParams = readUploadPartParams;

/**
 * The save's own rule (issue 1080): the file must still hold the text the edit started from. Null when it does; the
 * answer that refuses the save, with what the file holds now, when it does not. The desktop asks it with the file
 * open, just before the write (src/bun/phone-file-saves.ts); the demo through `saveIfUnchanged`.
 */
export function changedSinceOpened(path: string, base: string, now: FileContent): WorktreeFileWriteResult | null {
	if (now.kind === "text" && textDigest(now.text) === base) return null;
	return { outcome: "changed", path, content: now, message: `${path} changed on the desktop since it was opened. ${NOT_SAVED}` };
}

/** A write's answer as a phone gets it: not the text it sent, nor the path outside the worktree a link leads to. */
export function forPhone(answer: WorktreeFileWriteResult): PhoneSaveResult {
	if (answer.outcome === "saved") return { outcome: "saved", path: answer.path };
	if (answer.outcome === "outside") return { outcome: "outside", path: answer.path, message: `${answer.path} leads outside this worktree. ${NOT_SAVED}` };
	return answer;
}

/**
 * Save over a file read and written by an engine's own calls, as the demo does on the mock engine's pretend disk:
 * refused by `changedSinceOpened`, then written only while the file still holds what was just read.
 */
export async function saveIfUnchanged(files: Pick<Engine, "readWorktreeFile" | "writeWorktreeFile">, { text, base, ...file }: PhoneSaveRequest): Promise<PhoneSaveResult> {
	const now = await files.readWorktreeFile(file);
	if (now.outcome !== "read") return now;
	const changed = changedSinceOpened(file.path, base, now.content);
	if (changed !== null || now.content.kind !== "text") return forPhone(changed ?? { outcome: "failed", message: NOT_SAVED });
	return forPhone(await files.writeWorktreeFile({ ...file, text, expected: now.content.text }));
}
