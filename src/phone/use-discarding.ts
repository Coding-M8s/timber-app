import { useEffect, useState } from "react";
import type { ChangeArea } from "../shared/file-changes";
import type { PhoneEngine } from "../shared/phone/methods";
import type { ReadChanges } from "./commit-plan";
import { type DiscardSheetPlan, discardOffer, discardSheet } from "./discard-plan";
import type { FileDrafts } from "./file-drafts";

/** What the Changes tab needs to discard a group of files (issue 458). */
export interface DiscardAccess {
	engine: Pick<PhoneEngine, "discardFiles">;
	place: { repository: string; worktree: string };
	/** This phone's edits not saved yet: the sheet names those of its files. */
	drafts: Pick<FileDrafts, "filesIn">;
	/** Whether the desktop allows it from phones. Null while it is not known: then neither it nor why not is shown. */
	allowed: boolean | null;
	/** The files were discarded: read the list again. */
	onDiscarded: () => void;
}

/**
 * The sheet to draw: the one whose discard runs (`running`), as it was when it began, or else the open group as the list
 * is now, while it has files. With none left, one whose discard was refused (`held` still) stays with the reason.
 */
export const shownDiscard = (held: DiscardSheetPlan | null, live: DiscardSheetPlan | null, running: boolean): DiscardSheetPlan | null =>
	running || live === null || live.count === 0 ? held : live;

/**
 * The Discard buttons and sheet of the Changes tab (issue 458). The sheet follows the list, which the desktop's watch
 * keeps new, until its discard runs: from then on it keeps what it showed, also when the list loses the files before
 * the answer comes. `listed` is the Uncommitted list, or null when another is shown or none was read.
 */
export function useDiscarding(listed: ReadChanges | null, { place, drafts, allowed, onDiscarded }: DiscardAccess) {
	const [area, setArea] = useState<ChangeArea | null>(null);
	const [held, setHeld] = useState<DiscardSheetPlan | null>(null);
	const [running, setRunning] = useState(false);
	const live = area === null || listed === null ? null : discardSheet(place, area, listed, drafts.filesIn(place));
	const sheet = shownDiscard(held, live, running);
	// A list that no longer has the group's files takes the sheet away.
	const gone = area !== null && sheet === null;
	useEffect(() => {
		if (gone) setArea(null);
	}, [gone]);
	const close = () => {
		setArea(null);
		setHeld(null);
		setRunning(false);
	};
	const hold = (plan: DiscardSheetPlan | null) => {
		setRunning(plan !== null);
		if (plan !== null) setHeld(plan);
	};
	const discarded = () => {
		close();
		onDiscarded();
	};
	return { ...discardOffer(listed, allowed), sheet, open: setArea, hold, close, discarded };
}
