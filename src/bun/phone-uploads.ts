import { chmodSync, closeSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, renameSync, rmSync, utimesSync, writeSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { messageOf } from "../shared/error-message";
import type { PasteResult } from "../shared/terminal";
import type { UploadSend, UploadStart } from "../shared/phone/uploads";

/**
 * The files phones attach to a message (issue 866, see docs/phone.md). A file
 * comes in parts, is saved outside every worktree in a folder only this user
 * can open, and is typed into a session by its path only when the phone sends
 * it. The phone never learns a path, and never names where a file is saved.
 *
 * Under `phone-uploads/` beside the settings file: `pending/<folder>/<name>`
 * while a file comes or waits, and `sent/<folder>/<name>` once its path was
 * typed. Folders are 0700 and files 0600, opened with `wx` so nothing is
 * overwritten. Nothing here follows a link or touches anything outside that
 * folder. Everything is synchronous, so parts keep their order and the bridge
 * can answer a part without waiting.
 *
 * A file is dropped when its phone cancels it, when the socket that began it
 * closes before it is whole, when the bridge stops, when the phone is
 * removed, and at the start of the app (`pending/` is wiped). A file that
 * went stays 7 days, which the sweep enforces, once at the start and then
 * daily.
 */

const PENDING = "pending";
const SENT = "sent";

/** How long a sent file stays, counted from when it was sent. */
export const SENT_KEEP_MS = 7 * 24 * 60 * 60 * 1000;

/** How long a whole file waits to be sent. A page that was closed or loaded again leaves its files behind. */
export const UNSENT_KEEP_MS = 24 * 60 * 60 * 1000;

/** How many files one phone may have on the desktop and not sent. The oldest goes first. */
export const MAX_UNSENT = 20;

const STEM_LIMIT = 80;
const FALLBACK_STEM = "file";

/** `phone-uploads/` beside the settings file. */
export function phoneUploadsFolder(settingsFile: string): string {
	return join(dirname(settingsFile), "phone-uploads");
}

/**
 * The name a file is saved under: the last extension when it is 1 to 10 ASCII letters and digits, and a stem of
 * letters, digits, dots, dashes, and underscores with no leading dot or dash. Whatever is left of the stem when
 * nothing is, is `file`. So `照片.jpg` is `file.jpg`, and a name never reads as an option or a hidden file.
 */
export function savedName(name: string): string {
	const dot = name.lastIndexOf(".");
	const extension = dot > 0 && /^[A-Za-z0-9]{1,10}$/.test(name.slice(dot + 1)) ? name.slice(dot + 1) : "";
	const stem = (extension === "" ? name : name.slice(0, dot)).replace(/[^A-Za-z0-9._-]/g, "").replace(/^[.-]+/, "").slice(0, STEM_LIMIT);
	return `${stem === "" ? FALLBACK_STEM : stem}${extension === "" ? "" : `.${extension}`}`;
}

export interface PhoneUploadsOptions {
	/** The folder `phoneUploadsFolder` names. */
	folder: string;
	/** Types the paths and the text into a session, then Enter (`TerminalSessions.sendAttachments`). */
	deliver: (session: string, paths: string[], text: string) => PasteResult;
	/** The time in milliseconds. */
	now?: () => number;
	/** Where a problem with the disk is told, which never stops a phone's call. */
	warn?: (text: string) => void;
}

/** What the bridge asks of the store. `owner` is the socket that asks, which the store only compares. */
export interface PhoneUploadStore {
	/** Begin a file. Throws with a plain reason when it may not be. */
	start(deviceId: string, owner: object, request: UploadStart): { id: string };
	/** The next part, its bytes decoded: it must start where the last ended and stay inside the size. Throws, and drops the file when the disk fails. */
	part(deviceId: string, owner: object, part: { id: string; offset: number; bytes: Uint8Array }): void;
	/** Cancel a file still coming or remove one not sent. Another phone's or an unknown id does nothing. */
	drop(deviceId: string, id: string): void;
	/** Type the files into a session. Refused, with nothing typed, unless every id is this phone's and whole. */
	send(deviceId: string, request: UploadSend): PasteResult;
	/** A socket closed: drop the files it began that are not whole. */
	closed(owner: object): void;
	/** A phone was removed: drop everything of it not sent. */
	forget(deviceId: string): void;
	/** The bridge stopped: drop every file not whole. */
	stopped(): void;
	/** Remove sent folders older than SENT_KEEP_MS, and files not sent for UNSENT_KEEP_MS. */
	sweep(): void;
}

interface Upload {
	id: string;
	deviceId: string;
	owner: object;
	size: number;
	/** When it began, in milliseconds. */
	began: number;
	received: number;
	/** Open while parts come, null once whole. */
	fd: number | null;
	/** The folder made for this file, under `pending/` and then `sent/`. */
	directory: string;
	name: string;
}

const refusal = (message: string): PasteResult => ({ outcome: "refused", message });

export function createPhoneUploads(options: PhoneUploadsOptions): PhoneUploadStore {
	const { folder, deliver, now = Date.now, warn = () => undefined } = options;
	const pending = join(folder, PENDING);
	const sent = join(folder, SENT);
	/** Every file not sent, oldest first. */
	const uploads = new Map<string, Upload>();

	/** The folder and the two under it, 0700, whatever the umask. Throws when one is a link, which would lead the sweep elsewhere. */
	function ensureFolders(): void {
		for (const path of [folder, pending, sent]) {
			mkdirSync(path, { recursive: true, mode: 0o700 });
			if (!lstatSync(path).isDirectory()) throw new Error(`${path} is a link, not a folder.`);
			chmodSync(path, 0o700);
		}
	}

	function release(upload: Upload): void {
		if (upload.fd === null) return;
		try {
			closeSync(upload.fd);
		} catch {
			// Already closed.
		}
		upload.fd = null;
	}

	function remove(upload: Upload): void {
		release(upload);
		uploads.delete(upload.id);
		try {
			rmSync(upload.directory, { recursive: true, force: true });
		} catch (error) {
			warn(`Timber could not remove a file a phone attached: ${messageOf(error)}`);
		}
	}

	/** The upload of this phone, or why it may not be used. Another phone's id says what an unknown one does. */
	function own(deviceId: string, id: string): Upload {
		const upload = uploads.get(id);
		if (upload === undefined || upload.deviceId !== deviceId) throw new Error("This file is not being attached. Attach it again.");
		return upload;
	}

	function dropWhere(matches: (upload: Upload) => boolean): void {
		for (const upload of [...uploads.values()]) if (matches(upload)) remove(upload);
	}

	/** Remove what waited too long to be sent, and the sent folders past their time. */
	function sweep(): void {
		dropWhere(upload => upload.began < now() - UNSENT_KEEP_MS);
		try {
			ensureFolders();
			const limit = now() - SENT_KEEP_MS;
			for (const entry of readdirSync(sent)) {
				const path = join(sent, entry);
				const stat = lstatSync(path);
				// Only a folder of ours. A link or a file here is left alone, and a link is never followed.
				if (stat.isDirectory() && stat.mtimeMs < limit) rmSync(path, { recursive: true, force: true });
			}
		} catch (error) {
			warn(`Timber could not clean up the files phones sent: ${messageOf(error)}`);
		}
	}

	try {
		rmSync(pending, { recursive: true, force: true });
	} catch (error) {
		warn(`Timber could not clear the files a phone was still attaching: ${messageOf(error)}`);
	}
	sweep();

	function start(deviceId: string, owner: object, request: UploadStart): { id: string } {
		const name = savedName(request.name);
		const mine = [...uploads.values()].filter(upload => upload.deviceId === deviceId);
		for (const old of mine.slice(0, Math.max(0, mine.length - (MAX_UNSENT - 1)))) remove(old);
		ensureFolders();
		const directory = mkdtempSync(join(pending, "u-"));
		let fd: number;
		try {
			fd = openSync(join(directory, name), "wx", 0o600);
		} catch (error) {
			rmSync(directory, { recursive: true, force: true });
			throw new Error(`Timber could not save this file: ${messageOf(error)}`);
		}
		const id = randomUUID();
		uploads.set(id, { id, deviceId, owner, size: request.size, began: now(), received: 0, fd, directory, name });
		return { id };
	}

	function part(deviceId: string, owner: object, { id, offset, bytes }: { id: string; offset: number; bytes: Uint8Array }): void {
		const upload = own(deviceId, id);
		if (upload.owner !== owner) throw new Error("This file was started on another connection. Attach it again.");
		if (upload.fd === null) throw new Error("This file is already whole.");
		if (offset !== upload.received) throw new Error(`This part starts at ${offset}, but ${upload.received} bytes came. Attach the file again.`);
		if (offset + bytes.length > upload.size) throw new Error("This part goes past the end of the file.");
		try {
			let written = 0;
			while (written < bytes.length) written += writeSync(upload.fd, bytes, written);
		} catch (error) {
			remove(upload);
			throw new Error(`Timber could not save this file: ${messageOf(error)}`);
		}
		upload.received += bytes.length;
		if (upload.received === upload.size) release(upload);
	}

	/** Move an upload's folder under `parent`, keeping its name. A move that fails is told and leaves it where it was. */
	function put(upload: Upload, parent: string): boolean {
		const destination = join(parent, basename(upload.directory));
		try {
			renameSync(upload.directory, destination);
		} catch (error) {
			warn(`Timber could not move a file a phone attached: ${messageOf(error)}`);
			return false;
		}
		upload.directory = destination;
		return true;
	}

	/** Move every folder from one parent to another, or put back what moved when one cannot. Answers whether all moved. */
	function move(batch: Upload[], from: string, to: string): boolean {
		const done: Upload[] = [];
		for (const upload of batch) {
			if (!put(upload, to)) {
				for (const back of done) put(back, from);
				return false;
			}
			done.push(upload);
		}
		return true;
	}

	/** The whole files of this phone, in the order asked, or why they cannot go. */
	function wholeFiles(deviceId: string, ids: readonly string[]): Upload[] | string {
		const batch: Upload[] = [];
		for (const id of ids) {
			const upload = uploads.get(id);
			if (upload === undefined || upload.deviceId !== deviceId) return "A file is no longer on the desktop. Remove it and attach it again.";
			if (upload.fd !== null) return "A file has not finished coming. Wait for it, or remove it.";
			batch.push(upload);
		}
		return batch;
	}

	/** Count a sent file's days from now. */
	function stamp(upload: Upload): void {
		const at = new Date(now());
		try {
			utimesSync(upload.directory, at, at);
		} catch (error) {
			warn(`Timber could not date a sent file: ${messageOf(error)}`);
		}
	}

	function send(deviceId: string, request: UploadSend): PasteResult {
		const batch = wholeFiles(deviceId, request.ids);
		if (typeof batch === "string") return refusal(batch);
		ensureFolders();
		if (!move(batch, pending, sent)) return refusal("Timber could not move the files to send them. Try again.");
		batch.forEach(stamp);
		const result = deliver(request.session, batch.map(upload => join(upload.directory, upload.name)), request.text);
		if (result.outcome === "pasted") for (const upload of batch) uploads.delete(upload.id);
		// Nothing was typed, so the files wait for another Enter.
		else move(batch, sent, pending);
		return result;
	}

	return {
		start,
		part,
		drop: (deviceId, id) => {
			const upload = uploads.get(id);
			if (upload !== undefined && upload.deviceId === deviceId) remove(upload);
		},
		send,
		closed: owner => dropWhere(upload => upload.owner === owner && upload.fd !== null),
		forget: deviceId => dropWhere(upload => upload.deviceId === deviceId),
		stopped: () => dropWhere(upload => upload.fd !== null),
		sweep,
	};
}
