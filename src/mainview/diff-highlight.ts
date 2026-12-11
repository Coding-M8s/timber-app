import type { Language } from "@codemirror/language";
import { highlightTree } from "@lezer/highlight";
import type { DiffLine, DiffSection } from "../shared/file-changes";
import type { WordRange } from "./diff-words";
import { type EditorLanguage, codeHighlightStyle, languageHooks, pickLanguage, tokenClass } from "./editor-language";

/**
 * How the Changes tab colors a diff: as the File tab's editor colors the
 * file, with the same language, parser, and colors, but no editor. Each
 * hunk's old side (context and removed lines) and new side (context and
 * added lines) is parsed as one piece of code. A hunk that starts inside a
 * multi-line comment or string is parsed from where it starts, so it may be
 * colored wrongly. A template language such as PHP reads a hunk without its
 * opening tag as code, through its hooks in `editor-language.ts`. Pure but
 * for loading the language's parser.
 */

/** A stretch of a line's text with the class that colors it. */
export interface CodeSpan {
	from: number;
	to: number;
	className: string;
}

/** The spans of every line, by section, hunk, and line, as the diff holds them. */
export type DiffColors = CodeSpan[][][][];

/** The spans of each line of one hunk. Git's notes get none. */
export function colorHunk(language: Language, lines: readonly DiffLine[]): CodeSpan[][] {
	const spans: CodeSpan[][] = lines.map(() => []);
	for (const side of ["removed", "added"] as const) {
		const members = sideMembers(lines, side);
		if (members === null) continue;
		const starts = lineStarts(lines, members);
		const text = members.map(index => lines[index]!.text).join("\n");
		placeTokens(codeTokens(language, text), { lines, members, starts, side }, spans);
	}
	return spans;
}

/** The lines of a hunk that one side holds, by index: its own and the context. Null for an old side with no removed line. */
export function sideMembers(lines: readonly DiffLine[], side: "removed" | "added"): number[] | null {
	const members = lines.flatMap((line, index) => line.kind === side || line.kind === "context" ? [index] : []);
	if (!members.some(index => lines[index]!.kind === side) && side === "removed") return null;
	return members;
}

/** Where each of the `members` lines starts in their text joined with newlines. */
function lineStarts(lines: readonly DiffLine[], members: readonly number[]): number[] {
	const starts: number[] = [];
	let length = 0;
	for (const index of members) {
		starts.push(length);
		length += lines[index]!.text.length + 1;
	}
	return starts;
}

/** The colored tokens of a piece of code, with the language's own extra tokens laid over the parser's. */
function codeTokens(language: Language, text: string): CodeSpan[] {
	const hooks = languageHooks(language);
	const reader = hooks?.hunkCode?.isCode(text) ? hooks.hunkCode.language(language) : language;
	const tree = reader.parser.parse(text);
	const tokens: CodeSpan[] = [];
	highlightTree(tree, codeHighlightStyle, (from, to, className) => tokens.push({ from, to, className }));
	const extra = (hooks?.tokenTags?.(tree, (from, to) => text.slice(from, to), 0, text.length) ?? []).flatMap(token => {
		const className = tokenClass(token.tag);
		return className === null ? [] : [{ from: token.from, to: token.to, className }];
	});
	return overlay(tokens, extra);
}

/** One side of a hunk as parsed: its lines, which of them it holds, and where each starts in its text. */
export interface HunkSide {
	lines: readonly DiffLine[];
	members: readonly number[];
	starts: readonly number[];
	side: "removed" | "added";
}

/** Each token of a side's text cut into the lines it covers, onto `spans`, for the lines that take their colors from this side. */
export function placeTokens(tokens: readonly CodeSpan[], { lines, members, starts, side }: HunkSide, spans: CodeSpan[][]): void {
	// Context lines are parsed with both sides, and take their colors from the new one.
	const keeps = (index: number) => lines[index]!.kind === side || side === "added";
	let at = 0;
	for (const { from, to, className } of tokens) {
		while (at + 1 < starts.length && starts[at + 1]! <= from) at++;
		// A token can run over several lines: it is cut at each line's end.
		for (let line = at; line < starts.length && starts[line]! < to; line++) {
			const start = starts[line]!;
			const end = start + lines[members[line]!]!.text.length;
			const piece = { from: Math.max(from, start) - start, to: Math.min(to, end) - start, className };
			if (piece.to > piece.from && keeps(members[line]!)) spans[members[line]!]!.push(piece);
		}
	}
}

/** Spans in order with `top` laid over `base`: where they meet, `top`'s class wins. */
function overlay(base: readonly CodeSpan[], top: readonly CodeSpan[]): CodeSpan[] {
	if (top.length === 0) return [...base];
	const covers = [...top].sort((one, other) => one.from - other.from);
	const pieces: CodeSpan[] = [...top];
	for (const span of base) {
		let from = span.from;
		for (const cover of covers) {
			if (cover.to <= from || cover.from >= span.to) continue;
			if (cover.from > from) pieces.push({ from, to: cover.from, className: span.className });
			from = Math.max(from, cover.to);
		}
		if (from < span.to) pieces.push({ from, to: span.to, className: span.className });
	}
	return pieces.sort((one, other) => one.from - other.from);
}

/**
 * The language to color a diff in, or why it stays plain: a kind of file the
 * editor does not color, or one over the editor's limits, measured by the
 * highest line number the diff shows and the length of its text.
 */
export function diffLanguage(path: string, sections: readonly DiffSection[]): EditorLanguage {
	let lines = 0;
	let length = 0;
	for (const section of sections) {
		for (const hunk of section.hunks) {
			for (const line of hunk.lines) {
				lines = Math.max(lines, line.oldLine ?? 0, line.newLine ?? 0);
				length += line.text.length + 1;
			}
		}
	}
	return pickLanguage(path, { lines, length });
}

/** The colors of every hunk of a diff, in a language already loaded. */
export function colorDiff(language: Language, sections: readonly DiffSection[]): DiffColors {
	return sections.map(section => section.hunks.map(hunk => colorHunk(language, hunk.lines)));
}

/** The colors of a diff, loading its language's parser first, or null when it stays plain. */
export async function highlightDiff(path: string, sections: readonly DiffSection[]): Promise<DiffColors | null> {
	const picked = diffLanguage(path, sections);
	if (picked.kind !== "colored") return null;
	const { language } = await picked.description.load();
	return colorDiff(language, sections);
}

/** One piece of a line as it is drawn: its text, the class that colors it, whether it is a changed word, and whether the diff's search found it. */
export interface LineSegment {
	text: string;
	className: string | null;
	word: boolean;
	/** The index in `found` of the search's match the piece is in, so one mark can go around the match's pieces. Null outside any. */
	found: number | null;
}

/** The index of the search's match a piece from `from` to `to` lies in, or null. */
function foundAt(found: readonly { from: number; to: number }[], from: number, to: number): number | null {
	const index = found.findIndex(candidate => from >= candidate.from && to <= candidate.to);
	return index < 0 ? null : index;
}

/** A line cut into pieces wherever its color, its changed words, or a match of the diff's search begin or end. */
export function lineSegments(text: string, spans: readonly CodeSpan[], word: WordRange | null, found: readonly { from: number; to: number }[] = []): LineSegment[] {
	const cuts = new Set<number>([0, text.length]);
	for (const range of [...spans, ...(word === null ? [] : [word]), ...found]) {
		cuts.add(range.from);
		cuts.add(range.to);
	}
	const points = [...cuts].filter(point => point >= 0 && point <= text.length).sort((one, other) => one - other);
	const segments: LineSegment[] = [];
	let span = 0;
	for (let index = 0; index + 1 < points.length; index++) {
		const from = points[index]!;
		const to = points[index + 1]!;
		while (span < spans.length && spans[span]!.to <= from) span++;
		const color = span < spans.length && spans[span]!.from <= from ? spans[span]!.className : null;
		const changed = word !== null && from >= word.from && to <= word.to;
		const match = foundAt(found, from, to);
		const last = segments[segments.length - 1];
		if (last !== undefined && last.className === color && last.word === changed && last.found === match) last.text += text.slice(from, to);
		else segments.push({ text: text.slice(from, to), className: color, word: changed, found: match });
	}
	return segments;
}
