/**
 * What the Terminal screen shows of the typing while its row is out of view (issue 1491), as plain decisions so they
 * are tested without a page.
 */

interface TypedLineParts {
	/** The pane follows the last lines, so the cursor is kept in view. */
	following(): boolean;
	/** The cursor's cell is in the pane. */
	inView(): boolean;
	/** The text before the cursor. */
	text(): string;
	/** Hears the line to show, or null for none, each time it changes. */
	tell(line: string | null): void;
}

export interface TypedLine {
	/** Something was typed while the pane does not follow. */
	typed(): void;
	/** Looks again, after the view or the output moved. */
	show(): void;
}

export function createTypedLine({ following, inView, text, tell }: TypedLineParts): TypedLine {
	let away = false;
	let told: string | null = null;
	function show(): void {
		// Back at the last lines, what was typed is in sight again until more is typed away from them.
		if (following()) away = false;
		const line = away && !inView() ? text() : null;
		if (line === told) return;
		told = line;
		tell(line);
	}
	return {
		show,
		typed() {
			away = true;
			show();
		},
	};
}
