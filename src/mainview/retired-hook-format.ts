import type { RetiredHookView } from "../shared/status-hooks";

/**
 * The words of the banner and dialog that offer to take out the entries an
 * earlier version added to Gemini CLI's settings file, whose status hook the
 * app no longer offers (issue 1061). Pure.
 */

/** The banner's line, or null when it does not show: no entries, or Later in this run. */
export function retiredHookBannerText(retired: RetiredHookView | null, later: boolean): string | null {
	if (retired === null || later) return null;
	return `Gemini CLI is deprecated, and the app no longer offers its status hook. The entries an earlier version added are still in ${retired.file}.`;
}

export interface RetiredHookDialogModel {
	title: string;
	lead: string;
	/** The entries, one per line, as they are in the file now. */
	entries: string;
	/** The label of the button that writes, or null when the file is taken care of by hand. */
	confirm: string | null;
	cancel: string;
}

/** The dialog that shows the change before it is made: the file, and exactly the entries taken out. */
export function describeRetiredHookDialog(retired: RetiredHookView): RetiredHookDialogModel {
	const entries = retired.present.join("\n");
	if (retired.byHand !== null) {
		return {
			title: "Take out the old Gemini CLI entries",
			lead: `${retired.byHand} Take these entries out of ${retired.file} yourself; everything else in it can stay.`,
			entries,
			confirm: null,
			cancel: "Close",
		};
	}
	return {
		title: "Remove the old Gemini CLI entries",
		lead: `Takes these entries out of ${retired.file}. Everything else in the file stays as it is, and a file left with nothing in it is deleted.`,
		entries,
		confirm: "Remove",
		cancel: "Cancel",
	};
}
