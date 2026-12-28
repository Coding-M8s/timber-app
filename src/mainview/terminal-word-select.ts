/** Option+Shift+Left and Right select by word in a terminal on macOS, as macOS text does (issue 1379). */

/** xterm's default, used when the terminal does not name its own. */
const DEFAULT_WORD_SEPARATOR = " ()[]{}',\"`";

export interface WordSelectKey {
	type: string;
	key: string;
	altKey: boolean;
	shiftKey: boolean;
	ctrlKey: boolean;
	metaKey: boolean;
}

interface WordSelectLine {
	length: number;
	getCell(column: number): { getChars(): string; getWidth(): number } | undefined;
}

/** The terminal a word selection reads and changes. Columns and rows are 0-based, and a selection's end is exclusive. */
export interface WordSelectTerminal {
	buffer: { active: { baseY: number; cursorY: number; cursorX: number; getLine(index: number): WordSelectLine | undefined } };
	options: { wordSeparator?: string };
	hasSelection(): boolean;
	getSelectionPosition(): { start: { x: number; y: number }; end: { x: number; y: number } } | undefined;
	select(column: number, row: number, length: number): void;
	clearSelection(): void;
}

/** Whether this key is Option+Shift+Left or Option+Shift+Right on macOS. */
export function wordSelectKey(event: WordSelectKey, mac: boolean): boolean {
	return mac && event.type === "keydown" && event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey && (event.key === "ArrowLeft" || event.key === "ArrowRight");
}

function separator(chars: string, wordSeparator: string): boolean {
	return chars === "" || chars === " " || wordSeparator.includes(chars);
}

/** The column a word move lands on. `chars` holds one entry per column of the used part of the line. */
export function wordBoundary(chars: readonly string[], index: number, direction: "left" | "right", wordSeparator: string): number {
	const sep = (at: number) => separator(chars[at] ?? "", wordSeparator);
	let at = Math.max(0, Math.min(index, chars.length));
	if (direction === "left") {
		while (at > 0 && sep(at - 1)) at--;
		while (at > 0 && !sep(at - 1)) at--;
		return at;
	}
	while (at < chars.length && !sep(at)) at++;
	while (at < chars.length && sep(at)) at++;
	return at;
}

/** One entry per column, stopping after the last cell that holds a character. A wide character's second column is empty. */
export function lineColumns(line: WordSelectLine): string[] {
	const chars: string[] = [];
	let used = 0;
	for (let column = 0; column < line.length; column++) {
		const cell = line.getCell(column);
		const text = cell?.getChars() ?? "";
		chars.push(text);
		if (text !== "" || cell?.getWidth() === 0) used = column + 1;
	}
	return chars.slice(0, used);
}

/** The end of the selection that moves, or the anchor when this press starts the selection. */
function movingEnd(terminal: WordSelectTerminal, anchor: { row: number; col: number }, row: number): number {
	const selected = terminal.hasSelection() ? terminal.getSelectionPosition() : undefined;
	if (!selected || selected.start.y !== row || selected.end.y !== row) return anchor.col;
	return selected.start.x === anchor.col ? selected.end.x : selected.start.x;
}

function showRange(terminal: WordSelectTerminal, row: number, anchor: number, focus: number): void {
	const from = Math.min(anchor, focus);
	const to = Math.max(anchor, focus);
	if (to > from) terminal.select(from, row, to - from);
	else terminal.clearSelection();
}

/**
 * Selects by word on the cursor's line. The anchor stays where the selection started,
 * and each press moves the other end by a word. Answers whether the key was taken.
 */
export function createWordSelect(): (terminal: WordSelectTerminal, event: WordSelectKey, mac: boolean) => boolean {
	let anchor: { row: number; col: number } | null = null;
	return (terminal, event, mac) => {
		if (!wordSelectKey(event, mac)) return false;
		const buffer = terminal.buffer.active;
		const row = buffer.baseY + buffer.cursorY;
		const line = buffer.getLine(row);
		if (!line) return false;
		const chars = lineColumns(line);
		const cursor = Math.max(0, Math.min(buffer.cursorX, chars.length));
		const continuing = anchor?.row === row && terminal.hasSelection();
		const held = continuing && anchor ? anchor : { row, col: cursor };
		anchor = held;
		const focus = continuing ? movingEnd(terminal, held, row) : held.col;
		const direction = event.key === "ArrowLeft" ? "left" : "right";
		const next = wordBoundary(chars, focus, direction, terminal.options.wordSeparator ?? DEFAULT_WORD_SEPARATOR);
		showRange(terminal, row, held.col, next);
		return true;
	};
}
