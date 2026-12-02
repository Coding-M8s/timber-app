import { isSprintList } from "../../shared/issue-lists";
import { LIST_NOT_READ, describeFilterSummary, describeListFailure, describeListSummary } from "../issue-board-format";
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
export function boardSummary({ good, tracker, list, filter }: Pick<BoardView, "good" | "tracker" | "list" | "filter">): string | null {
	if (good === null || tracker === null || list === null) return null;
	if (filter !== null) {
		const found = good.result.outcome === "found" ? good.result : null;
		return describeFilterSummary(found?.filter?.name ?? filter.name, list, found?.sprint ?? null, found?.issues.length ?? 0, found?.truncated ?? false);
	}
	if (good.result.outcome === "found") {
		return describeListSummary(list, tracker, good.result.sprint, good.result.issues.length, good.result.truncated, good.result.partial === true);
	}
	return isSprintList(list) ? `No current sprint in ${TRACKER_NAMES[tracker]}` : describeListSummary(list, tracker, null, 0, false);
}
