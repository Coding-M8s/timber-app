import { isSprintList } from "../../shared/issue-lists";
import { LIST_NOT_READ, describeListFailure, describeListSummary } from "../issue-board-format";
import { TRACKER_NAMES } from "../issue-format";
import type { BoardView } from "../store/issue-board";

/**
 * The quiet word beside the board's title: the latest read failed, and the
 * last good list stays on screen. Null when there is nothing to say. Pure, so
 * the board's words can be tested without a window.
 */
export function boardWord({ good, latest, tracker }: Pick<BoardView, "good" | "latest" | "tracker">): { text: string; title: string } | null {
	if (good === null || latest === null || latest === good || tracker === null) return null;
	if (latest.result.ok && latest.result.outcome === "failed") return { text: describeListFailure(latest.result.reason, tracker).word, title: latest.result.diagnostic };
	if (!latest.result.ok) return { text: LIST_NOT_READ, title: latest.result.message };
	return null;
}

/** The line under the board's title about the list shown, or null while no good list is known. */
export function boardSummary({ good, tracker, list, filters, savedFilters }: Pick<BoardView, "good" | "tracker" | "list" | "filters" | "savedFilters">): string | null {
	if (good === null || tracker === null || list === null) return null;
	// Named as Timber named the filters it applied, else as ticked.
	const found = good.result.outcome === "found" ? good.result : null;
	const names = (found?.boardFilters ?? filters).map(filter => filter.name);
	const savedNames = (found?.savedFilters ?? savedFilters).map(filter => filter.name);
	if (found !== null) {
		return describeListSummary(list, tracker, found.sprint, found.issues.length, found.truncated, found.partial === true, names, savedNames);
	}
	return isSprintList(list) ? `No current sprint in ${TRACKER_NAMES[tracker]}` : describeListSummary(list, tracker, null, 0, false, false, names, savedNames);
}
