import { type FileChange, type FileChangeTarget, type FileChangesRequest, type FileChangesResult } from "../shared/file-changes";
import { listedOrder } from "../mainview/changes-format";
import { targetOf } from "./diff-neighbors";

/**
 * Whether the File screen offers a Diff button for a file, and which diff it opens (issue 915). Pure, so it is tested
 * without a page.
 */

/** A list that was read: its files and the request that asked for it, with the comparison it answered. */
export interface ChangeList {
	request: FileChangesRequest;
	files: readonly FileChange[];
}

/** What the button opens: the list it came from, for unchanged lines, and the file as that list names it. */
export interface ChangeOffer {
	list: ChangeList;
	target: FileChangeTarget;
}

/** The list a read answered, or null when it did not read. The request names the comparison the answer is for. */
export function listOf(request: FileChangesRequest, answer: FileChangesResult | null): ChangeList | null {
	return answer?.outcome === "read" ? { request: { ...request, compare: answer.compared }, files: answer.files } : null;
}

/** The file's first entry in the list's order, or undefined when it is not among the changes. */
export const entryOf = (files: readonly FileChange[], path: string): FileChange | undefined => listedOrder(files).find(file => file.path === path);

/**
 * The offer for a file: from the uncommitted list when the file is in it, otherwise from the list since the base. A
 * file with both staged and unstaged changes is offered its staged entry only (the first in the list's order); the
 * Changes tab is where the other part is. A file whose entry is a deletion has none, and a file found in the uncommitted list is not looked for in the other.
 * `base` is used only when it really is the base comparison, since a base that cannot be used answers with the
 * uncommitted list.
 */
export function offerFor(uncommitted: ChangeList | null, base: ChangeList | null, path: string): ChangeOffer | null {
	for (const list of [uncommitted, base]) {
		if (list === null) continue;
		const entry = entryOf(list.files, path);
		if (entry === undefined) continue;
		return entry.kind === "deleted" ? null : { list, target: targetOf(entry) };
	}
	return null;
}

/** Whether the list since the base still has to be read for this file: the uncommitted list is read and does not hold it. */
export const needsBase = (uncommitted: ChangeList | null, path: string): boolean => uncommitted !== null && entryOf(uncommitted.files, path) === undefined;

/** The two lists a worktree's changes are read as, and which reads have answered, whether they listed or failed. */
export interface ChangeLists {
	uncommitted: ChangeList | null;
	base: ChangeList | null;
	answered: { uncommitted: boolean; base: boolean };
}

export const NOTHING_READ: ChangeLists = { uncommitted: null, base: null, answered: { uncommitted: false, base: false } };

/**
 * The lists once the uncommitted list answered, `null` for a read that failed. A list read before stays until its
 * replacement answers, and a failed read keeps what was read before, so a file changed only since the base does not
 * lose its offer while the lists are read again. Whether the base has answered is not touched here: the base is read
 * for the same ask and may have answered first (`baseAsked`, `afterBase`).
 */
export function afterUncommitted(before: ChangeLists, uncommitted: ChangeList | null): ChangeLists {
	if (uncommitted === null) return { ...before, answered: { ...before.answered, uncommitted: true } };
	return { ...before, uncommitted, answered: { ...before.answered, uncommitted: true } };
}

/** The lists once a read of the list since the base is sent: the base is not answered until that read is, whatever answered before. */
export const baseAsked = (before: ChangeLists): ChangeLists => before.answered.base ? { ...before, answered: { ...before.answered, base: false } } : before;

/**
 * The lists once the list since the base answered, `null` for a read that failed, which keeps the earlier base. A
 * base that cannot be used answers with the uncommitted list, which says there is no base list, so it replaces it
 * with none.
 */
export function afterBase(before: ChangeLists, base: ChangeList | null): ChangeLists {
	const answered = { ...before.answered, base: true };
	if (base === null) return { ...before, answered };
	return { ...before, base: base.request.compare === "base" ? base : null, answered };
}
