import { type DraftStorage, memoryDrafts } from "./file-drafts";
import type { Edit } from "./direct-typing";

/**
 * What was typed while the phone was not connected (issue 1165, see docs/phone.md), kept on this phone under its
 * session's id. Nothing here sends anything: the person sends it with one tap or throws it away. It goes then, when the
 * switch is turned off, when the desktop is forgotten, and after `KEPT_TYPING_MS`.
 */

/** How long words nobody came back to are kept. A session's id is never used again, so nothing else can get them. */
export const KEPT_TYPING_MS = 7 * 24 * 60 * 60 * 1000;

export interface KeptTyping {
	/** The words kept for a session, or "". */
	read(session: string): string;
	/** Change the words at their end, as typed. */
	edit(session: string, edit: Edit): void;
	/** The words, which are not kept from here on: asked before they are typed, so they never go twice, also from a second tab. */
	take(session: string): string;
	/** Every session's words. */
	clear(): void;
	/** Whether the phone did not keep the last change, so it lasts only until the page closes. */
	unsaved(): boolean;
	subscribe(listener: () => void): () => void;
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const graphemes = (text: string): string[] => Array.from(segmenter.segment(text), ({ segment }) => segment);

/** `text` after an edit of its end. A line break is Enter, which is never kept, so one inside a paste is a space, and no other control character stays. */
export function editedText(text: string, { gone, text: more }: Edit): string {
	const left = graphemes(text);
	return left.slice(0, Math.max(0, left.length - graphemes(gone).length)).join("") + more.replace(/[\r\n]+/g, " ").replace(/[\u0000-\u001f\u007f-\u009f]/g, "");
}

/** A kept value, or null for anything else. */
function parse(value: string | null): { text: string; at: number } | null {
	if (value === null) return null;
	try {
		const { text, at } = JSON.parse(value) as { text?: unknown; at?: unknown };
		return typeof text === "string" && typeof at === "number" ? { text, at } : null;
	} catch {
		return null;
	}
}

export function createKeptTyping(storage: DraftStorage, now: () => number = Date.now): KeptTyping {
	for (const name of storage.names()) {
		const kept = parse(storage.get(name));
		if (kept === null || now() - kept.at > KEPT_TYPING_MS) storage.remove(name);
	}
	/** What the phone had no room for, or refused to keep. */
	const visit = memoryDrafts();
	const listeners = new Set<() => void>();
	const tell = () => {
		for (const listener of [...listeners]) listener();
	};
	const read = (session: string) => parse(visit.get(session) ?? storage.get(session))?.text ?? "";
	const remove = (session: string) => {
		visit.remove(session);
		storage.remove(session);
	};
	return {
		read,
		edit(session, edit) {
			const text = editedText(read(session), edit);
			remove(session);
			const value = JSON.stringify({ text, at: now() });
			if (text !== "" && !storage.set(session, value)) visit.set(session, value);
			tell();
		},
		take(session) {
			const text = read(session);
			remove(session);
			tell();
			return text;
		},
		clear() {
			for (const from of [visit, storage]) for (const name of from.names()) from.remove(name);
			tell();
		},
		unsaved: () => visit.names().length > 0,
		subscribe(listener) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
	};
}
