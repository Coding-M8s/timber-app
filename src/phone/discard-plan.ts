import { messageOf } from "../shared/error-message";
import { alsoUnstaged, canDiscard, discardCommand, fileDiscardable } from "../shared/discard-files";
import type { ChangeArea, FileChange, FileChangeTarget } from "../shared/file-changes";
import { type IndexWriteRequest, describeGitCommand } from "../shared/index-writes";
import type { PhoneEngine } from "../shared/phone/methods";
import { PERMISSION_REFUSED } from "../shared/phone/settings";
import { AREA_TITLES, KIND_LABELS, groupFileChanges } from "../mainview/changes-format";
import { type ReadChanges } from "./commit-plan";
import { fitsOneMessage } from "../shared/phone/protocol";

/**
 * The phone's Discard sheet (issue 458), as pure functions. The command is the desktop's own (`discardCommand`), and the
 * request carries it as `shown`, so the desktop refuses it when it would run another. No rule about what may be thrown
 * away is written here.
 */

/** The groups of the Uncommitted list with something to discard, in the list's order. */
export function discardableGroups(files: readonly FileChange[], hasCommit: boolean): ChangeArea[] {
	return groupFileChanges(files)
		.filter(group => canDiscard(group.area, hasCommit) && group.files.some(file => fileDiscardable(file, hasCommit)))
		.map(group => group.area);
}

/**
 * What the Changes tab offers of Discard: the groups that get a button, only once the desktop is known to allow it, or
 * why none does, while there is something to discard and phones may not. `listed` is the Uncommitted list, or null.
 */
export function discardOffer(listed: Pick<ReadChanges, "files" | "hasCommit"> | null, allowed: boolean | null): { groups: ChangeArea[]; off: string | null } {
	const groups = listed === null ? [] : discardableGroups(listed.files, listed.hasCommit);
	if (allowed === true) return { groups, off: null };
	return { groups: [], off: allowed === false && groups.length > 0 ? PERMISSION_REFUSED.removal : null };
}

/** Said when the files are too many to send in one request. */
export const DISCARD_TOO_LARGE = "Too many files to send in one request. Discard fewer of them, or discard on the desktop.";

/** What the sheet warns of when this phone has edits of the group's files that are not saved, or null: they are kept, but the files they are of go back or are deleted. */
export function heldDraftsNote(files: readonly Pick<FileChange, "path">[], drafts: readonly string[]): string | null {
	const held = files.map(file => file.path).filter(path => drafts.includes(path));
	return held.length === 0 ? null : `This phone has edits that are not saved in ${held.join(", ")}. They were made on the text that is discarded here.`;
}

/** The first tap of the sheet's button, which arms it. */
export const DISCARD_LABEL = "Discard";
/** Said above the armed button. */
export const DISCARD_AGAIN_NOTE = "Tap again to discard.";

/** The armed button: "Discard 2 files", or "Discard 1 file". */
export const armedLabel = (count: number): string => `${DISCARD_LABEL} ${count} ${count === 1 ? "file" : "files"}`;

const toTarget = (file: FileChange): FileChangeTarget => ({ area: file.area, path: file.path, previousPath: file.previousPath });

/** The words of one group's sheet title: "Discard 2 unstaged files". */
export function discardTitle(area: ChangeArea, count: number): string {
	return `Discard ${count} ${AREA_TITLES[area].toLowerCase()} ${count === 1 ? "file" : "files"}`;
}

/** What discarding a group does, and what else is lost with it. */
export function discardNotes(area: ChangeArea, files: readonly FileChange[], listed: readonly FileChange[]): string[] {
	const cannot = "This cannot be undone.";
	if (area === "untracked") return [`Each file is deleted from the folder. ${cannot}`];
	if (area === "unstaged") return [`Each file goes back as it is staged, or as the last commit has it. ${cannot}`];
	const notes = [`Each file goes back as the last commit has it, in the index and on disk. ${cannot}`];
	const also = alsoUnstaged(files.map(toTarget), listed);
	if (also.length > 0) notes.push(`${also.length === 1 ? "This file also has" : "These files also have"} unstaged changes, which are lost too: ${also.join(", ")}.`);
	return notes;
}

/** One file of "These changes will be lost", with its kind in the desktop's word. */
export const lostLine = (file: FileChange): { path: string; kind: string } => ({ path: file.path, kind: KIND_LABELS[file.kind] });

/** One group's sheet: its title, notes, files, the command as shown, why Discard is off, and the request. */
export interface DiscardSheetPlan {
	title: string;
	notes: string[];
	files: { path: string; kind: string }[];
	count: number;
	/** The command as the desktop shows it, or null when none fits. */
	command: string | null;
	/** This phone's edits of these files that are not saved, or null. */
	warning: string | null;
	/** Why there is no button: the desktop's message when no command fits, or the request's size. */
	blocker: string | null;
	request: IndexWriteRequest | null;
	/**
	 * Changes whenever what would be lost does: another file, another kind, or other contents of the same file. The
	 * command alone does not say so, since for many files it names none of them.
	 */
	key: string;
}

/**
 * The sheet of one group of the Uncommitted list, as the list is now. `listed` is every file of the list, for the files
 * that are also unstaged, and `drafts` the paths this phone has edits of that are not saved.
 */
export function discardSheet(place: { repository: string; worktree: string }, area: ChangeArea, { files: listed, hasCommit }: Pick<ReadChanges, "files" | "hasCommit">, drafts: readonly string[] = []): DiscardSheetPlan {
	const files = listed.filter(file => file.area === area && fileDiscardable(file, hasCommit));
	const notes = discardNotes(area, files, listed);
	const warning = heldDraftsNote(files, drafts);
	const key = JSON.stringify([area, notes, warning, files.map(file => [file.path, file.previousPath, file.kind, file.version])]);
	const base = { title: discardTitle(area, files.length), notes, files: files.map(lostLine), count: files.length, warning, key };
	const plan = discardCommand(files.map(toTarget), hasCommit);
	if (!plan.ok) return { ...base, command: null, blocker: plan.message, request: null };
	const request: IndexWriteRequest = { ...place, files: files.map(toTarget), shown: plan.command.args };
	return { ...base, command: describeGitCommand(plan.command), blocker: fitsOneMessage(request) ? null : DISCARD_TOO_LARGE, request };
}

/** What a discard came to: done, or why not. */
export type DiscardRun = { outcome: "discarded" } | { outcome: "stopped"; problem: string };

/** Sends the discard once. A refusal or a failure, or an error such as the bridge's refusal, is the reason in its own words. */
export async function runDiscard(engine: Pick<PhoneEngine, "discardFiles">, request: IndexWriteRequest): Promise<DiscardRun> {
	try {
		const result = await engine.discardFiles(request);
		return result.outcome === "written" ? { outcome: "discarded" } : { outcome: "stopped", problem: result.message };
	} catch (error) {
		return { outcome: "stopped", problem: messageOf(error) };
	}
}
