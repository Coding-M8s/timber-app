/**
 * How long a command has run, as a dialog shows it beside its progress bar
 * (issue 781): minutes and seconds, such as "0:07 elapsed" or "12:03
 * elapsed". Pure, so it can be tested without a window. A time before the
 * start counts as none.
 */
export function describeElapsed(milliseconds: number): string {
	const seconds = Math.max(0, Math.floor(milliseconds / 1000));
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} elapsed`;
}
