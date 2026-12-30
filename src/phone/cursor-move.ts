import { type RowKey } from "./terminal-keys";

/**
 * Which arrow keys take a program's cursor to where a finger tapped (issue 1161, see docs/phone.md), as plain decisions
 * over the rows on screen so they are tested without a page. No program says where its text is, so it is read from what
 * it drew, and wherever that is not certain the answer is no keys at all: a wrong arrow could take a suggestion or
 * leave the prompt.
 */

/** One column of a row. The second column of a wide character has no width. */
export interface DrawnCell {
	/** The character, or "" for none. */
	text: string;
	width: number;
	/** How it is colored, as any text that is the same for the same look: a shell's suggestion is typed text's own letters in another color. */
	look: string;
}

/** A place between two characters: before the cell at `col`. */
export interface CellPlace {
	row: number;
	col: number;
}

/** The screen as the program drew it. */
export interface Drawn {
	rows: readonly (readonly DrawnCell[])[];
	/** Whether the row goes on from the one above it: the terminal wrapped it, not the program. */
	wrapped: readonly boolean[];
	cursor: CellPlace;
}

/** The rows that hold what is typed. */
export interface Typing {
	/** A prompt between two rules, as Claude Code and Codex draw it, which wraps its own rows; or one line that the terminal wrapped. */
	kind: "box" | "line";
	first: number;
	last: number;
	/** The first column of every row's text. */
	left: number;
}

const isBlank = (cell: DrawnCell | undefined): boolean => cell === undefined || cell.text.trim() === "";

/** How many cells a rule starts with at least. A name may stand further along it. */
const RULE_STARTS = 5;
const isRule = (row: readonly DrawnCell[] | undefined): boolean => row !== undefined && row.length >= RULE_STARTS && row.slice(0, RULE_STARTS).every(cell => cell.text === "─");

/** What stands before the first row of a prompt: Claude Code's own mark, its mark for a shell command, and Codex's. */
const PROMPT_MARKS = ["❯", "›", ">", "!"];
const BOX_LEFT = 2;
const isFirst = (row: readonly DrawnCell[]): boolean => PROMPT_MARKS.includes(row[0]?.text ?? "") && isBlank(row[1]);
const isNext = (row: readonly DrawnCell[]): boolean => isBlank(row[0]) && isBlank(row[1]);

/** The prompt between two rules that the cursor is in, or null. A menu has a mark too, but no rule right above and below. */
export function boxAround({ rows, cursor }: Drawn): Typing | null {
	let first = cursor.row;
	while (first >= 0 && rows[first] !== undefined && isNext(rows[first]!)) first -= 1;
	if (rows[first] === undefined || !isFirst(rows[first]!) || !isRule(rows[first - 1])) return null;
	let last = cursor.row;
	while (rows[last + 1] !== undefined && isNext(rows[last + 1]!)) last += 1;
	return isRule(rows[last + 1]) && cursor.col >= BOX_LEFT ? { kind: "box", first, last, left: BOX_LEFT } : null;
}

/** The line the cursor is on, over all the rows the terminal wrapped it to. */
export function lineAround({ rows, wrapped, cursor }: Drawn): Typing {
	let first = cursor.row;
	while (first > 0 && wrapped[first] === true) first -= 1;
	let last = cursor.row;
	while (last + 1 < rows.length && wrapped[last + 1] === true) last += 1;
	return { kind: "line", first, last, left: 0 };
}

/**
 * The text before the cursor in what is being typed (issue 1491), for the line shown while its own row is out of view.
 * In an agent's prompt the rows are read from the box, so the rule above it is never taken for text; elsewhere they are
 * the rows the terminal wrapped.
 */
export function typedText(drawn: Drawn): string {
	const { rows, cursor } = drawn;
	const { kind, first, left } = boxAround(drawn) ?? lineAround(drawn);
	const box = kind === "box";
	return rows.slice(first, cursor.row + 1).map((cells, at) => {
		const last = first + at === cursor.row;
		const text = cells.slice(box && at > 0 ? left : 0, last ? cursor.col : undefined).filter(cell => cell.width > 0).map(cell => cell.text || " ").join("");
		return box && !last ? text.trimEnd() : text;
	}).join(box ? " " : "");
}

const isBefore = (one: CellPlace, other: CellPlace): boolean => one.row < other.row || (one.row === other.row && one.col < other.col);

interface Letter {
	at: CellPlace;
	text: string;
	look: string;
}

/** Every letter of the text, in order, without the blanks, which a prompt moves about as it wraps. */
function letters({ rows }: Drawn, typing: Typing): Letter[] {
	const found: Letter[] = [];
	for (let row = typing.first; row <= typing.last; row += 1) {
		rows[row]?.forEach((cell, col) => {
			if (col >= typing.left && !isBlank(cell)) found.push({ at: { row, col }, text: cell.text, look: cell.look });
		});
	}
	return found;
}

/** The text that is known to be typed, not suggested: all before the cursor, and what it was seen to stand behind. */
export interface Known {
	before: number;
	typed: readonly Pick<Letter, "text" | "look">[];
}

const sameText = (one: readonly Pick<Letter, "text">[], other: readonly Pick<Letter, "text">[]) => one.length <= other.length && one.every((letter, at) => letter.text === other[at]!.text);
const sameLook = (one: readonly Pick<Letter, "look">[], other: readonly Pick<Letter, "look">[]) => one.every((letter, at) => letter.look === other[at]?.look);

/**
 * What is known now, from what was known before. A shell or an agent draws a suggestion behind the cursor, and Right at
 * the end of the typed text would take it. Nothing on screen says which is which, so text behind the cursor counts only
 * when the cursor was past it, and it still looks the same.
 */
export function nowKnown(was: Known | null, drawn: Drawn, typing: Typing): Known {
	const all = letters(drawn, typing);
	const before = all.filter(letter => isBefore(letter.at, drawn.cursor)).length;
	const only = { before, typed: all.slice(0, before) };
	if (was === null) return only;
	const behind = all.slice(before);
	// The cursor went back in the same text.
	const kept = was.typed.slice(before);
	if (sameText(was.typed, all) && sameLook(kept, behind)) return { before, typed: all.slice(0, Math.max(before, was.typed.length)) };
	// Something was typed or erased at the cursor, and what stood behind it still does.
	const after = was.typed.slice(was.before);
	if (sameText(after, behind) && sameLook(after, behind)) return { before, typed: all.slice(0, before + after.length) };
	return only;
}

/** The end of the text that is known: behind its last letter, or the cursor where nothing behind it is. */
function knownEnd(drawn: Drawn, typing: Typing, known: Known): CellPlace {
	const last = known.typed.length > known.before ? letters(drawn, typing)[known.typed.length - 1] : undefined;
	if (last === undefined) return drawn.cursor;
	return { row: last.at.row, col: last.at.col + (drawn.rows[last.at.row]![last.at.col]!.width || 1) };
}

/** Behind the row's last letter, or its first column when it has none. */
function rowEnd(row: readonly DrawnCell[], left: number): number {
	for (let col = row.length - 1; col >= left; col -= 1) if (!isBlank(row[col])) return col + Math.max(1, row[col]!.width);
	return left;
}

/** The place in the text nearest to a tap, or null for a tap outside it. */
function aimed(drawn: Drawn, typing: Typing, known: Known, tap: CellPlace): CellPlace | null {
	if (tap.row < typing.first || tap.row > typing.last) return null;
	const row = drawn.rows[tap.row]!;
	let col = Math.max(typing.left, tap.col);
	if (typing.kind === "box") col = Math.min(col, Math.max(rowEnd(row, typing.left), tap.row === drawn.cursor.row ? Math.min(col, drawn.cursor.col) : typing.left));
	// Never into the middle of a wide character.
	if (row[col]?.width === 0) col -= 1;
	const end = knownEnd(drawn, typing, known);
	const spot = { row: tap.row, col };
	return isBefore(end, spot) ? end : spot;
}

/** The cells from one place to another further on, over the rows between. */
function cellsBetween({ rows }: Drawn, from: CellPlace, to: CellPlace): DrawnCell[] {
	return rows.slice(from.row, to.row + 1).flatMap((cells, at) => cells.slice(at === 0 ? from.col : 0, from.row + at === to.row ? to.col : undefined));
}

const charactersBetween = (drawn: Drawn, from: CellPlace, to: CellPlace): number => cellsBetween(drawn, from, to).filter(cell => cell.width > 0).length;

/** How the agents draw a picture or a long pasted text in the prompt: many letters that one arrow key steps over. The blanks are left out, since the row may end at one. */
const CHIP = /\[(Image#|Pasted|\.\.\.Truncated)/i;
const hasChip = (drawn: Drawn, typing: Typing): boolean => CHIP.test(letters(drawn, typing).map(letter => letter.text).join(""));

/** Whether a line has a cell between two places that may be no character of its own: blanks side by side may be one tab, and a wide character that did not fit leaves the row's last cell empty. */
function mayHoldTab(drawn: Drawn, from: CellPlace, to: CellPlace): boolean {
	const cells = cellsBetween(drawn, from, to);
	return cells.some((cell, at) => cell.width > 0 && isBlank(cell) && (cell.text === "" || (at + 1 < cells.length && cells[at + 1]!.width > 0 && isBlank(cells[at + 1]))));
}

type Arrow = Extract<RowKey, "up" | "down" | "left" | "right">;
/** One arrow key, so many times. */
export type Arrows = readonly [key: Arrow, times: number][];

/** What an agent opens a list for as it is typed, where Up and Down go through the list. */
const LIST_MARKS = ["/", "@", "$", "#"];

/** Whether the word before the cursor is one that an agent may show a list for. */
function mayShowList({ rows, cursor }: Drawn, left: number): boolean {
	const row = rows[cursor.row]!;
	let start = cursor.col;
	while (start > left && !isBlank(row[start - 1])) start -= 1;
	return start < cursor.col && LIST_MARKS.includes(row[start]!.text);
}

/** More keys than any prompt on a phone needs, and well under what one request may type. */
const MOST_KEYS = 2000;

/** Along one line: every character is one key, on whatever row it is. */
function along(drawn: Drawn, to: CellPlace): Arrows {
	return isBefore(to, drawn.cursor) ? [["left", charactersBetween(drawn, to, drawn.cursor)]] : [["right", charactersBetween(drawn, drawn.cursor, to)]];
}

/**
 * To another row of a prompt: to the row's first column, up or down, and along. Up and Down go by the rows as drawn, and
 * keep to the column the cursor was in before, which at the first column is every row's first. Already there, one key
 * there and back makes the program forget an older column.
 */
function across(drawn: Drawn, left: number, to: CellPlace): Arrows {
	const { cursor } = drawn;
	const back = charactersBetween(drawn, { row: cursor.row, col: left }, cursor);
	const up = to.row < cursor.row;
	const start: Arrows = back > 0 ? [["left", back]] : up ? [["left", 1], ["right", 1]] : [["right", 1], ["left", 1]];
	return [...start, [up ? "up" : "down", Math.abs(to.row - cursor.row)], ["right", charactersBetween(drawn, { row: to.row, col: left }, to)]];
}

/** What an agent keeps as one piece once it was picked from a list: a command and a skill, which one arrow key steps over in Codex. */
const PIECE_MARKS = ["/", "$"];

/** Whether a word that may be one piece stands, whole or in part, between two columns of a row. */
function crossesPiece(row: readonly DrawnCell[], left: number, from: number, to: number): boolean {
	let start = from;
	while (start > left && !isBlank(row[start]) && !isBlank(row[start - 1])) start -= 1;
	return row.slice(start, to).some((cell, at) => PIECE_MARKS.includes(cell.text) && (start + at === left || isBlank(row[start + at - 1])));
}

/** Whether the way in a prompt crosses such a word: along the row, or to the first column and along the other row. */
function meetsPiece({ rows, cursor }: Drawn, left: number, to: CellPlace): boolean {
	if (to.row === cursor.row) return crossesPiece(rows[to.row]!, left, Math.min(to.col, cursor.col), Math.max(to.col, cursor.col));
	return crossesPiece(rows[cursor.row]!, left, left, cursor.col) || crossesPiece(rows[to.row]!, left, left, to.col);
}

/** Whether every character on the way is one key. */
function isCountable(drawn: Drawn, typing: Typing, to: CellPlace): boolean {
	if (typing.kind === "box") return !hasChip(drawn, typing) && !meetsPiece(drawn, typing.left, to);
	const [from, end] = isBefore(to, drawn.cursor) ? [to, drawn.cursor] : [drawn.cursor, to];
	return !mayHoldTab(drawn, from, end);
}

/** The arrow keys that take the cursor to a tap, or null for a tap outside the text or on the cursor. */
export function arrowsTo(drawn: Drawn, typing: Typing, known: Known, tap: CellPlace): Arrows | null {
	const to = aimed(drawn, typing, known, tap);
	if (to === null) return null;
	const sameLine = typing.kind === "line" || to.row === drawn.cursor.row;
	if (!isCountable(drawn, typing, to) || (!sameLine && mayShowList(drawn, typing.left))) return null;
	const keys = (sameLine ? along(drawn, to) : across(drawn, typing.left, to)).filter(([, times]) => times > 0);
	const all = keys.reduce((sum, [, times]) => sum + times, 0);
	return all === 0 || all > MOST_KEYS ? null : keys;
}

/** What the program is like, as xterm read it from the output, and whether an agent runs in the session. */
export interface Prompt {
	agent: boolean;
	/** Bracketed paste is on: a shell's line editor turns it on at its prompt and off while a command runs, which would print an arrow key as text. */
	bracketed: boolean;
	/** The program took the whole screen. */
	alternate: boolean;
	cursorShown: boolean;
}

/**
 * Where the text being typed is, or null where a tap must not move the cursor. The prompt of Claude Code or Codex is
 * known by its look. Of another agent's nothing is known. Anything else is a line editor, such as a shell's.
 */
export function typingIn(drawn: Drawn, { agent, bracketed, alternate, cursorShown }: Prompt): Typing | null {
	const box = boxAround(drawn);
	if (box !== null) return bracketed ? box : null;
	if (agent || !bracketed || alternate || !cursorShown) return null;
	const line = lineAround(drawn);
	// Below the line a shell shows what Tab may complete, and there an arrow picks another completion. No text there, no list.
	return drawn.rows.slice(line.last + 1).every(row => row.every(isBlank)) ? line : null;
}

/**
 * A tap, with the arrows that take the cursor there. They are worked out as the finger goes down and again as it lifts,
 * and go only when both are the same: the text may have moved under the finger.
 */
export function tapTo(onTap: (arrows: Arrows | null) => void, aim: () => Arrows | null): () => void {
	const down = JSON.stringify(aim());
	return () => {
		const lifted = aim();
		onTap(JSON.stringify(lifted) === down ? lifted : null);
	};
}
