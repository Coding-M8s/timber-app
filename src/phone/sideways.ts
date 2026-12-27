/**
 * The phone turned sideways (issue 862). One query, which styles.css repeats
 * word for word, so that the page's looks and what the screens do sideways
 * change together (a test holds them equal). min-width keeps an upright phone
 * out of it when its keyboard leaves the page wider than tall.
 */
export const SIDEWAYS_QUERY = "(orientation: landscape) and (max-height: 500px) and (min-width: 560px)";

/**
 * The columns that fit a pane: the width left after the host's own side padding, in whole cells. Null where the
 * cell is not measured yet. Never fewer than one.
 */
export function fittingColumns(measure: { paneWidth: number; hostPadding: number; cellWidth: number }): number | null {
	const { paneWidth, hostPadding, cellWidth } = measure;
	if (!(cellWidth > 0) || !(paneWidth > 0)) return null;
	return Math.max(1, Math.floor((paneWidth - hostPadding) / cellWidth));
}
