import { textDigest } from "../shared/phone/file-saves";
import { type WorktreeFileResult, editableText, lineEndingProblem, usesCrLf } from "../shared/worktree-files";
import { previewNotice } from "./files-format";
import type { FileDraft } from "./file-drafts";

/**
 * The rules of editing a file on the phone (issue 823), as plain functions so
 * they are tested without a page: what an edit started from, what a read of
 * the file means while it is edited, and what the screen says.
 */

/** The text on disk an edit started from. */
export interface EditBase {
	/** `textDigest` of it as the desktop answered it, which a save is checked against. */
	digest: string;
	/** It as it is edited, with plain new lines. Null for a draft whose file is no longer what it started from. */
	text: string | null;
	/** Whether its lines end with CR LF, which a save puts back. */
	crlf: boolean;
}

/** The base for a text as the desktop answered it. */
export function baseOf(disk: string): EditBase {
	return { digest: textDigest(disk), text: editableText(disk), crlf: usesCrLf(disk) };
}

/** An edited text as it goes on disk. */
export const diskTextOf = (base: Pick<EditBase, "crlf">, edited: string): string => base.crlf ? edited.replace(/\n/g, "\r\n") : edited;

/** What the editor opens with. */
export interface EditStart {
	text: string;
	base: EditBase;
}

/** The text of a file's answer, or null when it is not text. */
export const diskTextIn = (result: WorktreeFileResult | null): string | null =>
	result?.outcome === "read" && result.content.kind === "text" ? result.content.text : null;

/** Why a file cannot be edited here, or null when it can. A file that is not shown as text says nothing: its own notice does. */
export function editProblem(result: WorktreeFileResult | null): string | null {
	const text = diskTextIn(result);
	const problem = text === null ? null : lineEndingProblem(text);
	return problem === null ? null : `This file cannot be edited here. ${problem}`;
}

/**
 * The draft kept for a file against the file as just read: nothing to offer
 * when the file already holds its text, as after a save whose answer was lost.
 */
export function draftIsSaved(draft: FileDraft, result: WorktreeFileResult): boolean {
	const disk = diskTextIn(result);
	return disk !== null && disk === diskTextOf(draft, draft.text);
}

/** The editor's start from a draft. Its base has a text only while the file is still what the draft started from. */
export function startOfDraft(draft: FileDraft, result: WorktreeFileResult): EditStart {
	const disk = diskTextIn(result);
	const base = disk === null ? null : baseOf(disk);
	return { text: draft.text, base: base?.digest === draft.base ? base : { digest: draft.base, text: null, crlf: draft.crlf } };
}

/** What a read of the file means for the edit. */
export type DiskStep =
	/** The file is what the edit started from. */
	| { kind: "same" }
	/** The file already holds the edited text. */
	| { kind: "saved"; base: EditBase }
	/** Nothing is unsaved, so the new text takes the old one's place. */
	| { kind: "reload"; start: EditStart }
	/** The file holds another text and the edit is not saved. */
	| { kind: "conflict"; disk: string }
	/** The file is gone, or no longer a text. */
	| { kind: "lost"; why: string };

export function diskStep(base: EditBase, edited: string, result: WorktreeFileResult): DiskStep {
	const disk = diskTextIn(result);
	if (disk === null) return { kind: "lost", why: previewNotice(result)?.text ?? "This file is no longer a text." };
	const next = baseOf(disk);
	if (next.digest === base.digest) return { kind: "same" };
	if (disk === diskTextOf(base, edited)) return { kind: "saved", base: next };
	// A text with mixed line endings cannot be edited, so it never takes the editor's place.
	if (edited === base.text && lineEndingProblem(disk) === null) return { kind: "reload", start: { text: next.text ?? "", base: next } };
	return { kind: "conflict", disk };
}

/** The line under the path: what state the edit is in. */
export function editState(view: { dirty: boolean; saving: boolean; saved: boolean }): string {
	if (view.saving) return "Saving…";
	if (view.dirty) return "Unsaved edits";
	return view.saved ? "Saved" : "Editing";
}

/** Whether this phone may save at all: phones may edit files, as far as the desktop said, and it is connected. */
export const savingOn = (allowed: boolean | null, connected: boolean): boolean => allowed !== false && connected;

/** Whether Save is on: the editor is up, something is unsaved, no save is on its way, saving is on, and nothing stands in the way. */
export const maySave = (edit: { ready: boolean; dirty: boolean; saving: boolean; troubled: boolean }, saving: boolean): boolean =>
	edit.ready && edit.dirty && !edit.saving && saving && !edit.troubled;

/** Whether a read of the file is followed in the editor: it is up, no save is on its way, and no save began or ended since the read was asked for. */
export function readIsNews<Read extends { saves: number }>(read: Read | null, at: { ready: boolean; saving: boolean; saves: number }): read is Read {
	return at.ready && !at.saving && read !== null && read.saves === at.saves;
}

/** When a draft was kept, as the offer says it: "just now", "5 minutes ago", "3 hours ago", "2 days ago". */
export function draftAge(at: number, now: number): string {
	const minutes = Math.floor(Math.max(0, now - at) / 60_000);
	const counted = (count: number, unit: string) => `${count} ${unit}${count === 1 ? "" : "s"} ago`;
	if (minutes < 1) return "just now";
	if (minutes < 60) return counted(minutes, "minute");
	if (minutes < 24 * 60) return counted(Math.floor(minutes / 60), "hour");
	return counted(Math.floor(minutes / (24 * 60)), "day");
}

/** The line a Go to line field asks for, kept inside the file, or null when it holds no number. */
export function lineAsked(text: string, lines: number): number | null {
	const wanted = /^\d+$/.test(text.trim()) ? Number(text.trim()) : null;
	return wanted === null ? null : Math.min(Math.max(wanted, 1), lines);
}

/** The characters of the key row, the ones a phone keyboard hides, in the order code needs them. */
export const EDIT_CHARACTERS: readonly string[] = ["{", "}", "(", ")", "[", "]", "<", ">", "=", ";", ":", "\"", "'", "`", "/", "\\", "|", "&", "!", "_", "-", "+", "*", "#", "$", "%", "@", "~", "^", "?"];
