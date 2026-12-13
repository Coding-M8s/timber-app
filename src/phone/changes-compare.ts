import type { Comparison, FileChangesResult } from "../shared/file-changes";
import { baseUnavailable, describeComparison, describeNoChanges } from "../mainview/changes-format";
import type { Read } from "./use-read";

/**
 * Which list the Changes tab shows, Base or Uncommitted (issue 816), from what the person chose and what each of
 * the two reads has answered. The desktop answers a Base request it cannot serve with the Uncommitted list, marked
 * `compared: "uncommitted"`; that list is never shown as Base. Pure, so it is tested without a page.
 */
export interface CompareView {
	/** The comparison whose list is shown, and which control choice is selected. */
	shown: Comparison;
	/** The read to draw: the shown comparison's, but never an answer that is not that comparison's. */
	read: Read<FileChangesResult>;
	/** Why Base is not shown although it was chosen, or null. */
	unavailable: string | null;
}

const isRead = (result: FileChangesResult | null): result is Extract<FileChangesResult, { outcome: "read" }> => result !== null && result.outcome === "read";

/** Whether a Base read was last answered with the Uncommitted list, as when no base is saved. */
export const baseFellBack = (result: FileChangesResult | null): boolean => isRead(result) && result.compared !== "base";

/** The comparison that is shown: Base only while it is chosen and has not answered that it cannot be used. */
export function compareView(chosen: Comparison, base: Read<FileChangesResult>, uncommitted: Read<FileChangesResult>): CompareView {
	const answer = isRead(base.result) ? base.result : null;
	const fellBack = chosen === "base" && !base.reading && baseFellBack(answer);
	if (chosen === "uncommitted" || fellBack) {
		const reason = fellBack ? baseUnavailable(answer!.base) ?? "Base is not available." : null;
		return { shown: "uncommitted", read: uncommitted, unavailable: reason };
	}
	// An answer from before the fall back, or a stale one while reading again, is the other comparison's list.
	const own = baseFellBack(answer) ? null : base.result;
	return { shown: "base", read: { ...base, result: own }, unavailable: null };
}

/** The line under the control saying what the list is compared with, or null before the list is read. */
export function comparedLine(result: FileChangesResult | null): { text: string; title: string } | null {
	return isRead(result) ? describeComparison(result.compared, result.base) : null;
}

/** What the list says when it holds no file: "No changes" for Uncommitted, and the desktop's longer words for Base. */
export function emptyChangesText(result: FileChangesResult | null): string {
	return isRead(result) && result.compared === "base" ? describeNoChanges("base", result.base) : "No changes";
}
