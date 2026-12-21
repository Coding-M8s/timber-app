import { messageOf } from "../shared/error-message";
import type { PhoneUploads } from "../shared/phone/uploads";
import { uploadProblem } from "../shared/phone/uploads";
import { type Attachment, PICTURE_UNKNOWN, type SendOutcome, afterFailure, currentNote, isCut, newAttachment, nextToStart, retried, roomFor, sendBlock, sendFiles, uploadFile } from "./attachments";

/**
 * The files attached to the Terminal screen's message (issue 866, see docs/phone.md), kept apart from React so every
 * rule is tested without a page. Files wait for the connection, then go one at a time: a photo the browser can open
 * is made a JPEG, and every file crosses in parts while typing goes on. A file cut by a lost connection starts again
 * once by itself. Every call goes to the newest engine it was given, since each reconnect makes a new one.
 */

/** What the store needs of the page's browser, apart so tests can stand in for it. */
export interface AttachmentPage {
	/** The file as it is sent: a HEIC made a JPEG, anything else as it was. Throws with a reason in words. */
	prepared(file: File): Promise<File>;
	/** An address the browser draws a thumbnail from. */
	address(file: File): string;
	/** Give an address back. */
	release(address: string): void;
}

/** What the screen draws. A new object on every change. */
export interface AttachmentView {
	items: readonly Attachment[];
	/** What the last pick or Enter said, or null. */
	note: string | null;
	sending: boolean;
	live: boolean;
}

export interface AttachmentStore {
	view(): AttachmentView;
	onChange(listener: () => void): () => void;
	/** The newest engine, and whether it is connected. Files that waited start. */
	connect(engine: PhoneUploads, live: boolean): void;
	add(picked: readonly File[]): void;
	remove(key: number): void;
	retry(key: number): void;
	/** Send the text and the files as one message. Two presses at once send once. */
	send(session: string, text: string): Promise<SendOutcome>;
	/** Type the files that are ready into the prompt, with no Enter (issue 949). The others stay and go on. */
	insert(session: string): Promise<SendOutcome>;
	/** The screen went: stop every file and drop what the desktop holds of it. */
	leave(): void;
}

/** Whether the browser can draw the file as it is. A HEIC is drawn only once it is a JPEG. */
const draws = (file: File): boolean => /^image\/(?!hei[cf])/.test(file.type);

export function createAttachmentStore(page: AttachmentPage, firstEngine: PhoneUploads, firstLive: boolean): AttachmentStore {
	let engine = firstEngine;
	/** The engine whose connection was lost, which may be heard here before the screen knows. Nothing starts on it again. */
	let lost: PhoneUploads | null = null;
	let items: Attachment[] = [];
	let note: string | null = null;
	let sending = false;
	let live = firstLive;
	let lastKey = 0;
	const files = new Map<number, File>();
	const running = new Map<number, AbortController>();
	const listeners = new Set<() => void>();
	const drawn = (): AttachmentView => ({ items, note: currentNote(note, items), sending, live });
	let view = drawn();

	/** Show what changed, and start the next file when none is on its way. */
	function changed(): void {
		view = drawn();
		for (const listener of listeners) listener();
		const next = nextToStart(items, live && engine !== lost);
		if (next !== null) void run(next.key);
	}

	function patch(key: number, change: (item: Attachment) => Attachment): void {
		items = items.map(item => item.key === key ? change(item) : item);
		changed();
	}

	/** Forget a file: stop it, give back its thumbnail, and let go of its bytes. */
	function forget(item: Attachment): void {
		running.get(item.key)?.abort();
		running.delete(item.key);
		files.delete(item.key);
		if (item.preview !== null) page.release(item.preview);
	}

	/** Forget a file the desktop may hold whole, and have it dropped there. One still coming is dropped by its own cancel. */
	function discard(item: Attachment): void {
		forget(item);
		if (item.id !== null) engine.dropUpload(item.id).catch(() => undefined);
	}

	/** The file made ready and shown as it will be sent, or null when it may not be sent or was removed meanwhile. */
	async function prepare(key: number, file: File, signal: AbortSignal): Promise<File | null> {
		const ready = await page.prepared(file);
		if (signal.aborted) return null;
		const problem = uploadProblem(ready);
		if (problem !== null) {
			patch(key, item => ({ ...item, state: "refused", problem }));
			return null;
		}
		files.set(key, ready);
		const preview = ready === file ? null : page.address(ready);
		patch(key, item => {
			if (preview !== null && item.preview !== null) page.release(item.preview);
			return { ...item, name: ready.name, size: ready.size, state: "uploading", sent: 0, preview: preview ?? item.preview };
		});
		return ready;
	}

	async function run(key: number): Promise<void> {
		const controller = new AbortController();
		const { signal } = controller;
		let used = engine;
		running.set(key, controller);
		try {
			patch(key, item => ({ ...item, state: "preparing", problem: null }));
			const ready = await prepare(key, files.get(key)!, signal);
			if (ready === null) return;
			// The photo may have taken a while to make ready: the engine is the one there is now.
			used = engine;
			const id = await uploadFile({ engine: used, file: ready, name: ready.name, signal, onProgress: sent => patch(key, item => ({ ...item, sent })) });
			patch(key, item => ({ ...item, state: "ready", id, sent: item.size }));
		} catch (error) {
			if (signal.aborted) return;
			const message = messageOf(error);
			const cut = isCut(message);
			if (cut) lost = used;
			patch(key, item => afterFailure(item, message, cut));
		} finally {
			if (running.get(key) === controller) running.delete(key);
		}
	}

	function say(message: string): SendOutcome {
		note = message;
		changed();
		return { sent: false, message };
	}

	/** Send these files, all of them ready, and forget them once the desktop typed them. */
	async function deliver(session: string, text: string, going: readonly Attachment[], enter: boolean): Promise<SendOutcome> {
		const block = sendBlock(going);
		if (block !== null) return say(block);
		if (sending) return { sent: false, message: "The files are being sent." };
		sending = true;
		note = null;
		changed();
		const outcome = await sendFiles(engine, session, text, going, enter);
		sending = false;
		if (!outcome.sent && outcome.unknown && !enter) {
			// Typed or not, trying again cannot tell: the row goes, so that it never keeps a Return from being sent.
			going.forEach(discard);
			items = items.filter(item => !going.some(each => each.key === item.key));
			return say(PICTURE_UNKNOWN);
		}
		if (!outcome.sent) return say(outcome.message);
		// The desktop has used the files up: only the page's copies are let go. A file picked meanwhile stays.
		going.forEach(forget);
		items = items.filter(item => !going.some(each => each.key === item.key));
		changed();
		return outcome;
	}

	return {
		view: () => view,
		onChange(listener) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		connect(newest, connected) {
			if (newest === engine && connected === live) return;
			engine = newest;
			live = connected;
			changed();
		},
		add(picked) {
			const room = roomFor(items.length, picked.length);
			note = room.note;
			items = [...items, ...picked.slice(0, room.take).map(file => {
				lastKey += 1;
				files.set(lastKey, file);
				return newAttachment(lastKey, file, draws(file) && uploadProblem(file) === null ? page.address(file) : null);
			})];
			changed();
		},
		remove(key) {
			const item = items.find(each => each.key === key);
			if (item === undefined) return;
			discard(item);
			items = items.filter(each => each.key !== key);
			note = null;
			changed();
		},
		retry(key) {
			note = null;
			patch(key, retried);
		},
		send: (session, text) => deliver(session, text, items, true),
		insert: session => deliver(session, "", items.filter(item => item.state === "ready"), false),
		leave() {
			items.forEach(discard);
			items = [];
			note = null;
			changed();
		},
	};
}
