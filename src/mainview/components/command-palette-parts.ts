import { type PaletteEntry, type PaletteGroup, type PointerAt, pointerMoved, rowAfterKey } from "../palette";

/** What a key in the palette's box does: run the highlighted entry, widen the scope, highlight another row, or nothing. */
export type PaletteKeyAction = { kind: "choose" } | { kind: "widen" } | { kind: "move"; next: number };

export function paletteKeyAction(key: string, { query, scoped, rows, current }: { query: string; scoped: boolean; rows: number; current: number }): PaletteKeyAction | null {
	if (key === "Enter") return { kind: "choose" };
	if (key === "Backspace" && query === "" && scoped) return { kind: "widen" };
	// Home and End move the caret in the box until the box is empty, then they move the list.
	if ((key === "Home" || key === "End") && query !== "") return null;
	const next = rowAfterKey(rows, current, key);
	return next === null ? null : { kind: "move", next };
}

/** Keeps where the pointer is on the screen, and says whether it moved since the last time, so a list scrolling under a still pointer highlights nothing. */
export function followPointer(pointer: { current: PointerAt | null }, event: { screenX: number; screenY: number }): boolean {
	const at = { x: event.screenX, y: event.screenY };
	const moved = pointerMoved(pointer.current, at);
	pointer.current = at;
	return moved;
}

/** The index in the whole list of each group's first row, as the rows are numbered across headings. */
export function groupStarts(groups: readonly PaletteGroup[]): number[] {
	const starts: number[] = [];
	let position = 0;
	for (const group of groups) {
		starts.push(position);
		position += group.matches.length;
	}
	return starts;
}

/** How a row of the list looks: highlighted, off with a reason, and a worktree's label. */
export function paletteRowLook(entry: Pick<PaletteEntry, "disabledReason" | "kind">, active: boolean): { className: string; disabled: true | undefined; labelClassName: string } {
	const off = entry.disabledReason !== null;
	return {
		className: `palette-row${active ? " active" : ""}${off ? " disabled" : ""}`,
		disabled: off ? true : undefined,
		labelClassName: `palette-label${entry.kind === "worktree" ? " worktree" : ""}`,
	};
}
