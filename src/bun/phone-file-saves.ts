import { randomUUID } from "node:crypto";
import { relative } from "node:path";
import { type FileSaveStart, type PhoneSaveResult, textDigest } from "../shared/phone/file-saves";
import { PERMISSION_REFUSED } from "../shared/phone/settings";
import { type FileContent, NOT_SAVED, type WorktreeFileRequest, type WorktreeFileWriteResult } from "../shared/worktree-files";
import type { WorktreeFiles } from "./worktree-files";

/**
 * Saves of files edited on a phone (issue 823, see docs/phone.md). The new
 * text comes in parts and is held in memory only, one save a socket, until it
 * is whole. It is then written by the window's own write (./worktree-files.ts),
 * under all its rules, and only while three things still hold just before the
 * file is written: the `edit` phone permission (Settings, Phone, "Let phones
 * edit files") is on, the phone is still paired and connected, and the file
 * holds the text the edit started from. The bridge refuses every save call
 * while the permission is off; the check here also stops a save already on
 * its way when it is turned off. A phone never writes into Git's own files: a
 * path through a `.git` folder or file is refused, as written and as it
 * really is, links followed, which the desktop's own editor is not.
 */
export interface PhoneFileSaves {
	/** Begin a save for a socket, in place of one it began before. Throws while editing files is not allowed. */
	start(owner: object, request: FileSaveStart): { id: string };
	/** The next part. Throws when it does not follow the last one, and the save is then gone. */
	part(owner: object, part: { id: string; offset: number; bytes: Uint8Array }): void;
	/** Write the whole text. `live` is asked again just before the write. Throws when the save is not whole. */
	finish(owner: object, id: string, live: () => boolean): Promise<PhoneSaveResult>;
	/** The socket closed or its phone was removed: what it began is dropped. */
	closed(owner: object): void;
}

export interface PhoneFileSavesOptions {
	/** Whether the `edit` phone permission is on. */
	allowed: () => boolean;
	files: Pick<WorktreeFiles, "writeIf">;
	/** A save was written. The file tabs that show it hear it through their own watch; this tells what else follows a worktree's edits. */
	onSaved: (file: WorktreeFileRequest) => void;
}

interface Pending {
	id: string;
	request: FileSaveStart;
	bytes: Uint8Array;
	received: number;
}

const NOT_BEING_SAVED = `This save was dropped. ${NOT_SAVED} Save again.`;

/**
 * Whether one part of a path names Git's own `.git`: in any case, since macOS and Windows match names that way, and
 * with the dots and spaces Windows drops from the end of a name, or as its short name `git~1`.
 */
const isGitName = (part: string): boolean => {
	const name = part.toLowerCase().replace(/[. ]+$/u, "");
	return name === ".git" || name === "git~1";
};

/** Whether a path goes through Git's own files, which would let a phone change what the desktop runs. */
const inGit = (path: string): boolean => path.split(/[/\\]/u).some(isGitName);

const gitRefused = (path: string): string => `${path} is one of Git's own files, which a phone does not change. ${NOT_SAVED}`;

/** An answer as a phone gets it: not the text it sent, nor the path outside the worktree a link leads to. */
function forPhone(answer: WorktreeFileWriteResult): PhoneSaveResult {
	if (answer.outcome === "saved") return { outcome: "saved", path: answer.path };
	if (answer.outcome === "outside") return { outcome: "outside", path: answer.path, message: `${answer.path} leads outside this worktree. ${NOT_SAVED}` };
	return answer;
}

export function createPhoneFileSaves({ allowed, files, onSaved }: PhoneFileSavesOptions): PhoneFileSaves {
	const pending = new Map<object, Pending>();

	function current(owner: object, id: string): Pending {
		const save = pending.get(owner);
		if (save === undefined || save.id !== id) throw new Error(NOT_BEING_SAVED);
		return save;
	}

	return {
		start(owner, request) {
			if (!allowed()) throw new Error(PERMISSION_REFUSED.edit);
			if (inGit(request.path)) throw new Error(gitRefused(request.path));
			const id = randomUUID();
			pending.set(owner, { id, request, bytes: new Uint8Array(request.size), received: 0 });
			return { id };
		},
		part(owner, { id, offset, bytes }) {
			const save = current(owner, id);
			if (offset !== save.received || offset + bytes.length > save.bytes.length) {
				pending.delete(owner);
				throw new Error(`A part of the text does not follow the last one. ${NOT_SAVED} Save again.`);
			}
			save.bytes.set(bytes, offset);
			save.received += bytes.length;
		},
		async finish(owner, id, live) {
			const { request, bytes, received } = current(owner, id);
			pending.delete(owner);
			if (received !== bytes.length) throw new Error(`Not all of the text came. ${NOT_SAVED} Save again.`);
			const { repository, worktree, path, base } = request;
			if (inGit(path)) return { outcome: "failed", message: gitRefused(path) };
			let text: string;
			try {
				text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
			} catch {
				throw new Error(`What came is not text. ${NOT_SAVED}`);
			}
			/** Why the text may not go over what the file holds now, or null. Asked with the file open, just before it is written. */
			const refusal = (now: FileContent, { real, root }: { real: string; root: string }): WorktreeFileWriteResult | null => {
				if (!allowed()) return { outcome: "failed", message: PERMISSION_REFUSED.edit };
				if (!live()) return { outcome: "failed", message: `This phone is not connected. ${NOT_SAVED}` };
				// As it really is: a link in the worktree that leads into `.git` is refused too.
				if (inGit(relative(root, real))) return { outcome: "failed", message: gitRefused(path) };
				if (now.kind === "text" && textDigest(now.text) === base) return null;
				return { outcome: "changed", path, content: now, message: `${path} changed on the desktop since it was opened. ${NOT_SAVED}` };
			};
			const answer = forPhone(await files.writeIf({ repository, worktree, path, text }, refusal));
			if (answer.outcome === "saved") onSaved({ repository, worktree, path });
			return answer;
		},
		closed(owner) {
			pending.delete(owner);
		},
	};
}
