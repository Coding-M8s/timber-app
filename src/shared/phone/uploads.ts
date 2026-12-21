import type { PasteResult } from "../terminal";
import { isRecord, text } from "./changes-params";
import { fromB64 } from "./secure-channel";

/**
 * Files a phone attaches to a message (issue 866, see docs/phone.md): the
 * limits, the requests, and their readers. A file crosses in parts, since one
 * message is at most MAX_MESSAGE_BYTES. The desktop makes the id and picks
 * where the file is saved, and the phone never learns the path. Pure; a bad
 * shape throws an Error, which the bridge answers without keeping anything.
 */

/** The largest file a phone may attach. */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

/** The most of a file one part holds. Base64 twice, in the JSON and in the sealed frame, makes it about 58 KB, inside MAX_MESSAGE_BYTES. */
export const UPLOAD_PART_BYTES = 32 * 1024;

/** How many files one message may carry. */
export const MAX_ATTACHMENTS = 10;

/** The longest text sent with files, the longest a phone types at once. */
const MAX_TEXT = 8192;
const MAX_NAME = 255;

export interface UploadStart {
	/** The file's own name, never a path. */
	name: string;
	/** Its size in bytes. */
	size: number;
}

export interface UploadPart {
	id: string;
	/** How many bytes came before this part. It must be what the desktop has. */
	offset: number;
	/** The bytes, in base64. */
	data: string;
}

export interface UploadSend {
	/** The terminal session the message goes to. */
	session: string;
	/** The field's text, which may be empty. */
	text: string;
	/** The finished uploads, in the order they are attached. */
	ids: string[];
	/** False types them at the prompt and leaves Enter to the person (issue 949). Absent: Enter follows. */
	enter?: false;
}

/** The calls the bridge answers for a phone's own files. */
export interface PhoneUploads {
	/** Begin a file. The desktop answers the id its parts are sent under. */
	startUpload(request: UploadStart): Promise<{ id: string }>;
	/** The next part. The file is whole once its size has come. */
	uploadPart(part: UploadPart): Promise<void>;
	/** Cancel a file that is still coming, or remove one not sent yet. */
	dropUpload(id: string): Promise<void>;
	/** Type the files' paths and the text into a session, then Enter unless told not to. Files that went are never sent again. */
	sendUploads(request: UploadSend): Promise<PasteResult>;
}

/** Whether the text has a control character (C0, delete, or C1). */
const hasControl = (value: string): boolean => [...value].some(character => {
	const code = character.codePointAt(0)!;
	return code < 0x20 || (code >= 0x7f && code <= 0x9f);
});

/** Why a file may not be attached, or null: what both the page and the desktop say about its name and size. */
export function uploadProblem({ name, size }: UploadStart): string | null {
	if (name === "" || name === "." || name === ".." || name.length > MAX_NAME || /[/\\]/.test(name) || hasControl(name)) return "This file's name cannot be used. Rename it and try again.";
	if (size === 0) return "This file is empty.";
	if (size > MAX_UPLOAD_BYTES) return `This file is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`;
	return null;
}

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export function readUploadStartParams(params: unknown): UploadStart {
	if (!isRecord(params) || typeof params.name !== "string" || !isCount(params.size)) throw new Error("The request needs a file's name and size.");
	const start = { name: params.name, size: params.size };
	const problem = uploadProblem(start);
	if (problem !== null) throw new Error(problem);
	return start;
}

/** A part as the desktop keeps it: its bytes decoded. */
export function readUploadPartParams(params: unknown): { id: string; offset: number; bytes: Uint8Array } {
	if (!isRecord(params) || !isCount(params.offset) || typeof params.data !== "string") throw new Error("The request needs id, offset, and data.");
	const bytes = fromB64(params.data);
	if (bytes === null || bytes.length === 0 || bytes.length > UPLOAD_PART_BYTES) throw new Error("The request needs data as a part of a file.");
	return { id: text(params, "id"), offset: params.offset, bytes };
}

export function readUploadSendParams(params: unknown): UploadSend {
	if (!isRecord(params) || typeof params.text !== "string" || !Array.isArray(params.ids)) throw new Error("The request needs session, text, and ids.");
	const ids: unknown[] = params.ids;
	if (ids.length === 0 || ids.length > MAX_ATTACHMENTS || new Set(ids).size !== ids.length || !ids.every(id => typeof id === "string" && id !== "")) throw new Error(`The request needs ids, 1 to ${MAX_ATTACHMENTS} different ones.`);
	if (params.text.length > MAX_TEXT) throw new Error(`A phone types at most ${MAX_TEXT} characters at once.`);
	if (params.enter !== undefined && params.enter !== false) throw new Error("The request's enter may only be false.");
	return { session: text(params, "session"), text: params.text, ids: [...ids] as string[], ...(params.enter === false ? { enter: false as const } : {}) };
}
