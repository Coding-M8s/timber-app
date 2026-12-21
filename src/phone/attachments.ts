import { messageOf } from "../shared/error-message";
import { b64 } from "../shared/phone/secure-channel";
import { MAX_ATTACHMENTS, type PhoneUploads, UPLOAD_PART_BYTES, uploadProblem } from "../shared/phone/uploads";
import { NOT_CONNECTED } from "./socket-engine";

/**
 * Files attached to a message on the Terminal screen (issue 866, see docs/phone.md): what each file in the tray is
 * doing, the words for it, whether Enter may send, and how one file crosses to the desktop in parts. Pure, apart from
 * reading the file's bytes and the calls on the engine it is given, so every rule is tested without a page.
 */

/**
 * Where a file is. A file waits for its turn (and for the connection), is made ready (a photo the browser can open
 * becomes a JPEG), uploads, and is then ready to send. One that cannot go is failed, and may be tried again, or
 * refused, which only Remove answers.
 */
export type AttachmentState = "waiting" | "preparing" | "uploading" | "ready" | "failed" | "refused";

export interface Attachment {
	/** This page's own number for the file, never the desktop's id. */
	key: number;
	name: string;
	size: number;
	state: AttachmentState;
	/** How many bytes the desktop has said it received. */
	sent: number;
	/** The desktop's id once the file is whole there, else null. */
	id: string | null;
	/** Why it failed or was refused. */
	problem: string | null;
	/** An address the browser draws a thumbnail from, or null for a name only. */
	preview: string | null;
	/** How many times a lost connection started it over by itself. */
	cuts: number;
}

/** A lost connection starts a file again by itself this many times; the next loss shows the error. */
export const AUTOMATIC_RESTARTS = 1;

/** Parts of one file on their way at once. Typing waits behind at most this many, about 58 KB each. */
export const PARTS_IN_FLIGHT = 2;

export const BLOCKED_BY_UPLOAD = "Wait for the files to upload, or remove them to send now.";
export const BLOCKED_BY_FAILURE = "A file did not upload. Retry it or remove it to send.";
export const CHANGED_WHILE_SENDING = "The file changed while it was being sent. Remove it and attach it again.";

/** A file as the page holds it before it is a list entry: only what a name check and the tray need. */
export interface PickedFile {
	name: string;
	size: number;
}

/** A new tray entry. A name or size the desktop would refuse is refused here, with its words, before anything is sent. */
export function newAttachment(key: number, file: PickedFile, preview: string | null): Attachment {
	const problem = uploadProblem(file);
	return { key, name: file.name, size: file.size, state: problem === null ? "waiting" : "refused", sent: 0, id: null, problem, preview, cuts: 0 };
}

/** How many of `picked` files fit beside the `held` ones, and what to say when some do not. */
export function roomFor(held: number, picked: number): { take: number; note: string | null } {
	const take = Math.max(0, Math.min(picked, MAX_ATTACHMENTS - held));
	if (take === picked) return { take, note: null };
	const added = take === 0 ? "none were added" : `the first ${take} were added`;
	return { take, note: `A message carries at most ${MAX_ATTACHMENTS} files, so ${added}.` };
}

/** Percent of the file the desktop has, a whole number; 100 only once it is ready. */
export function percent(item: Attachment): number {
	if (item.state === "ready") return 100;
	return Math.max(0, Math.min(99, Math.floor((item.sent / Math.max(1, item.size)) * 100)));
}

/** What the tray says of a file, beside its name. */
export function stateWords(item: Attachment, live: boolean): string {
	switch (item.state) {
		case "waiting": return live ? "Waiting" : "Waiting for the connection";
		case "preparing": return "Preparing…";
		case "uploading": return `Uploading ${percent(item)}%`;
		case "ready": return "Ready";
		case "failed":
		case "refused": return item.problem ?? "This file could not be sent.";
	}
}

/** Whether the file may be tried again: only a failure, never a refusal. */
export const canRetry = (item: Attachment): boolean => item.state === "failed";

/** Whether the file is on its way, so Remove has something to cancel. */
export const working = (item: Attachment): boolean => item.state === "preparing" || item.state === "uploading";

/** Why Enter may not send the files yet, in words, or null when every file is ready. */
export function sendBlock(items: readonly Attachment[]): string | null {
	if (items.some(item => item.state === "waiting" || working(item))) return BLOCKED_BY_UPLOAD;
	if (items.some(item => item.state === "failed" || item.state === "refused")) return BLOCKED_BY_FAILURE;
	return null;
}

/** What to show under the tray: a reason Enter did not send goes away once it no longer holds; anything else stays until it is replaced. */
export function currentNote(note: string | null, items: readonly Attachment[]): string | null {
	const isBlock = note === BLOCKED_BY_UPLOAD || note === BLOCKED_BY_FAILURE;
	return isBlock ? sendBlock(items) : note;
}

/** The file to begin now: the first one waiting, while connected and no other is on its way. One file at a time. */
export function nextToStart(items: readonly Attachment[], live: boolean): Attachment | null {
	if (!live || items.some(working)) return null;
	return items.find(item => item.state === "waiting") ?? null;
}

/** Whether an error says the connection was gone, not that the desktop refused something. */
export const isCut = (message: string): boolean => message === NOT_CONNECTED;

/**
 * What a failed upload becomes. A cut connection starts the file over once by itself, after the reconnect; a second
 * cut, or anything the desktop said, shows the words and offers Retry.
 */
export function afterFailure(item: Attachment, message: string, cut: boolean): Attachment {
	if (cut && item.cuts < AUTOMATIC_RESTARTS) return { ...item, state: "waiting", sent: 0, cuts: item.cuts + 1, problem: null };
	const words = cut ? "The connection was lost. Retry when Timber is connected." : message;
	return { ...item, state: "failed", sent: 0, problem: words };
}

/** A file's own Retry: its count of cuts starts over, so it gets its automatic restart again. */
export const retried = (item: Attachment): Attachment => ({ ...item, state: "waiting", sent: 0, cuts: 0, problem: null });

/** The file was stopped by a Remove or by leaving the screen. */
export class UploadCancelled extends Error {
	constructor() {
		super("The upload was canceled.");
	}
}

export interface UploadRequest {
	engine: PhoneUploads;
	/** The bytes to send. */
	file: Blob;
	/** The name the desktop is told, never a path. */
	name: string;
	/** Aborting stops sending parts and drops what the desktop holds. */
	signal: AbortSignal;
	/** Called with the bytes the desktop has said it received. */
	onProgress: (sent: number) => void;
}

/**
 * Sends one file: starts it, then its parts in order with at most PARTS_IN_FLIGHT unanswered, each read from the
 * file only when its turn comes so a large file is never held whole. Answers the desktop's id once the last part is
 * taken. On any failure, or a cancel, the desktop is told to drop what it holds (it also drops an unfinished file
 * when the connection closes), and the error is thrown.
 */
export async function uploadFile({ engine, file, name, signal, onProgress }: UploadRequest): Promise<string> {
	const { id } = await engine.startUpload({ name, size: file.size });
	try {
		await sendParts(engine, id, file, signal, onProgress);
	} catch (error) {
		await engine.dropUpload(id).catch(() => undefined);
		throw error;
	}
	return id;
}

/** One part's bytes. A file that shrank or changed since it was picked cannot be sent as it was measured. */
async function partOf(file: Blob, offset: number): Promise<Uint8Array> {
	const bytes = new Uint8Array(await file.slice(offset, offset + UPLOAD_PART_BYTES).arrayBuffer());
	if (bytes.length !== Math.min(UPLOAD_PART_BYTES, file.size - offset)) throw new Error(CHANGED_WHILE_SENDING);
	return bytes;
}

async function sendParts(engine: PhoneUploads, id: string, file: Blob, signal: AbortSignal, onProgress: (sent: number) => void): Promise<void> {
	const flying: Promise<void>[] = [];
	let received = 0;
	for (let offset = 0; offset < file.size; offset += UPLOAD_PART_BYTES) {
		// Answers come in the order the parts went, so the oldest is the one to wait for.
		if (flying.length >= PARTS_IN_FLIGHT) await flying.shift();
		const bytes = await partOf(file, offset);
		if (signal.aborted) throw new UploadCancelled();
		const part = engine.uploadPart({ id, offset, data: b64(bytes) }).then(() => {
			received += bytes.length;
			if (!signal.aborted) onProgress(received);
		});
		// A part may fail while the next is read, or after another failed. The one waited for above is heard there.
		part.catch(() => undefined);
		flying.push(part);
	}
	await Promise.all(flying);
	if (signal.aborted) throw new UploadCancelled();
}

/** `unknown`: no answer came, so the files may have been typed. */
export type SendOutcome = { sent: true } | { sent: false; message: string; unknown?: true };

export const PICTURE_UNKNOWN = "The connection was lost while a file went into the terminal. Look at the prompt, and attach the file again if it is not there.";

/**
 * Types the files and the text into the session on the desktop. Only "pasted" is sent; any other answer, or an error,
 * is told in the desktop's words and nothing is cleared. After an error that came with no answer the message says the
 * files may have gone, so the person looks before pressing Enter again; this never sends again by itself. Without
 * `enter` the files are typed and nothing is submitted (issue 949).
 */
export async function sendFiles(engine: PhoneUploads, session: string, text: string, items: readonly Attachment[], enter = true): Promise<SendOutcome> {
	const block = sendBlock(items);
	if (block !== null) return { sent: false, message: block };
	const ids = items.map(item => item.id);
	if (ids.some(id => id === null)) return { sent: false, message: BLOCKED_BY_UPLOAD };
	try {
		const result = await engine.sendUploads({ session, text, ids: ids as string[], ...(enter ? {} : { enter: false as const }) });
		return result.outcome === "pasted" ? { sent: true } : { sent: false, message: result.message };
	} catch (error) {
		const message = messageOf(error);
		if (!message.includes("may still have run")) return { sent: false, message };
		return { sent: false, message: `${message} Look at the terminal before pressing Enter again. The files stay here.`, unknown: true };
	}
}
