import { MAX_LENT_COLUMNS } from "../shared/phone/methods";

/**
 * The phone turned sideways (issue 862). One query, which styles.css repeats
 * word for word, so that the page's looks and the columns a Terminal lends
 * change together (a test holds them equal). min-width keeps an upright phone
 * out of it when its keyboard leaves the page wider than tall.
 */
export const SIDEWAYS_QUERY = "(orientation: landscape) and (max-height: 500px) and (min-width: 560px)";

/**
 * The columns that fit a pane: the width left after the host's own side padding, in whole cells. Null where the
 * cell is not measured yet. Never fewer than one, never more than a phone may lend.
 */
export function fittingColumns(measure: { paneWidth: number; hostPadding: number; cellWidth: number }): number | null {
	const { paneWidth, hostPadding, cellWidth } = measure;
	if (!(cellWidth > 0) || !(paneWidth > 0)) return null;
	return Math.min(MAX_LENT_COLUMNS, Math.max(1, Math.floor((paneWidth - hostPadding) / cellWidth)));
}

/** What a Terminal screen needs for it to give columns: turned sideways, or with its own width wanted however it is held (`fits`, issue 1161), and the session followed and taking input. */
export const wantsToLend = (sideways: boolean, takesInput: boolean, fits = false): boolean => (sideways || fits) && takesInput;
