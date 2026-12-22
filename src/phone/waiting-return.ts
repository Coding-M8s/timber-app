import type { AttachmentView } from "./attachment-store";
import { BLOCKED_BY_FAILURE } from "./attachments";

/**
 * Pictures and Return on the Terminal screen (issue 949): each file goes into the prompt as soon
 * as it is on the desktop, and a Return pressed before that waits, so one Return sends the words and the pictures as
 * one message. Plain, so it is tested without a page.
 */

/** How long a Return waits after a picture went in: Claude Code ignores one that comes while it reads the picture. */
export const PICTURE_SETTLES_MS = 1000;

export const RETURN_WAITS = "Return waits for the files, then sends.";
export const RETURN_NOT_SENT = "Return was not sent. Look at the terminal, then press it again.";

export interface WaitingReturnParts {
	/** The files now, and whether the phone's picker has not answered yet. */
	files(): Pick<AttachmentView, "items" | "sending"> & { picking: boolean };
	/** Whether the prompt can take a file now: not in the middle of a word the keyboard may still change. Not asked once a Return waits, which ends the word. */
	mayInsert(): boolean;
	/** Type the files that are ready into the prompt. Answers whether they went. */
	insert(): Promise<boolean>;
	/** Whether the program needs time to read a file that went in. */
	reads(): boolean;
	/** Send the Return. */
	send(): void;
	/** What to tell the person about the Return, or null for nothing. */
	tell(note: string | null): void;
	after(milliseconds: number, run: () => void): () => void;
	now(): number;
}

export interface WaitingReturn {
	/** Return was pressed. A second press does not wait for a picker that never answered. */
	press(): void;
	/** The files changed, or the prompt can take them now. */
	changed(): void;
	/** Something else is typed, or the session cannot be typed into: a Return that waits is not sent, and the person is told. */
	drop(): void;
	/** Whether a Return waits. */
	waits(): boolean;
	/** The screen went. */
	stop(): void;
}

export function createWaitingReturn({ files, mayInsert, insert, reads, send, tell, after, now }: WaitingReturnParts): WaitingReturn {
	let waits: "no" | "once" | "twice" = "no";
	/** The files the desktop did not take: they are not tried again until the person presses Return or changes them. */
	let refused: readonly unknown[] | null = null;
	let settled = Number.NEGATIVE_INFINITY;
	let cancel: (() => void) | null = null;
	let gone = false;

	function forget(): boolean {
		const waited = waits !== "no";
		waits = "no";
		cancel?.();
		cancel = null;
		return waited;
	}

	/** Every file is in, or there was none: the Return goes, once the last picture had time to be read. */
	function release(): void {
		const left = settled - now();
		if (left <= 0) {
			forget();
			tell(null);
			return send();
		}
		cancel ??= after(left, () => {
			cancel = null;
			check();
		});
	}

	async function putIn(): Promise<void> {
		const went = await insert();
		if (gone) return;
		if (went && reads()) settled = now() + PICTURE_SETTLES_MS;
		if (!went) {
			refused = files().items;
			drop();
		}
		check();
	}

	function drop(): void {
		if (forget()) tell(RETURN_NOT_SENT);
	}

	function check(): void {
		const { items, sending, picking } = files();
		if (gone || sending) return;
		const ready = waits !== "no" || mayInsert();
		if (items !== refused && ready && items.some(item => item.state === "ready")) return void putIn();
		if (waits === "no" || (picking && waits === "once")) return;
		if (items.length === 0) return release();
		if (items.some(item => item.state === "failed" || item.state === "refused")) {
			forget();
			tell(BLOCKED_BY_FAILURE);
		}
	}

	return {
		press() {
			refused = null;
			waits = waits === "no" ? "once" : "twice";
			const { items, picking } = files();
			if (items.length > 0 || picking) tell(RETURN_WAITS);
			check();
		},
		changed: check,
		drop,
		waits: () => waits !== "no",
		stop() {
			gone = true;
			forget();
		},
	};
}
