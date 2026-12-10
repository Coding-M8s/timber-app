import { type Token, type Tokens, Lexer } from "marked";
import { webLink } from "../shared/terminal";
import { isCompletePath, normalCompletePath, worktreeRelativePath } from "../shared/worktree-files";

/**
 * The Markdown reader's rules. Pure, so they can be tested without a window.
 *
 * A Markdown file is only ever turned into data here (`markdownTokens`) and
 * then into React elements (see components/MarkdownView.tsx). No HTML string
 * from the file reaches the page: HTML written in the file shows as text, and
 * nothing in the file can run a script, load a page, or load an image.
 */

/** The parts of a Markdown text, as GitHub reads it: tables, task lists, struck text, and bare web addresses included. */
export function markdownTokens(text: string): Token[] {
	return Lexer.lex(text, { gfm: true, breaks: false });
}

/** The parts a part holds: its own parts, a list's items, and a table's cells. */
function innerTokens(token: Token): readonly Token[] {
	if (token.type === "list") return (token as Tokens.List).items;
	if (token.type === "table") {
		const table = token as Tokens.Table;
		return [...table.header, ...table.rows.flat()].flatMap(cell => cell.tokens);
	}
	return "tokens" in token && Array.isArray(token.tokens) ? token.tokens : [];
}

/** The check boxes of the tasks in some parts, in the order they show: a task's own box before those of the tasks under it. */
export function taskBoxes(tokens: readonly Token[]): Tokens.Checkbox[] {
	return tokens.flatMap(token => token.type === "checkbox" ? [token as Tokens.Checkbox] : taskBoxes(innerTokens(token)));
}

/** Whether each task of a Markdown text is done, in order. */
export function taskStates(text: string): boolean[] {
	return taskBoxes(markdownTokens(text)).map(box => box.checked);
}

/** What could be a task's mark: `[ ]`, `[x]`, or `[X]`. Which ones are, the reader says. */
const TASK_MARK = /\[[ xX]\]/g;

/** What comes before a task's mark on its line: indentation, quote marks, and list markers, nothing else. */
const TASK_LEAD = /^[ \t>]*(?:(?:[-+*]|\d{1,9}[.)])[ \t]+[ \t>]*)*$/;

/**
 * The top-level part of the text that holds task `n`: where it starts and
 * ends in `text` (with plain new lines), and which task of the part it is.
 * The whole text when the parts do not add up to it.
 */
function taskBlock(text: string, tokens: readonly Token[], n: number): { start: number; end: number; local: number } {
	let offset = 0;
	let before = 0;
	for (const token of tokens) {
		const end = offset + token.raw.length;
		const boxes = taskBoxes([token]).length;
		if (n < before + boxes && text.slice(offset, end) === token.raw) return { start: offset, end, local: n - before };
		offset = end;
		before += boxes;
	}
	return { start: 0, end: text.length, local: n };
}

/** The text with the mark at `index` flipped: `[ ]` to `[x]`, and `[x]` or `[X]` to `[ ]`. */
function flippedAt(text: string, index: number): string {
	return `${text.slice(0, index + 1)}${text[index + 1] === " " ? "x" : " "}${text.slice(index + 2)}`;
}

/** Whether the task states `after` are `before` with only task `n` flipped. */
function onlyFlipped(before: readonly boolean[], after: readonly boolean[], n: number): boolean {
	return after.length === before.length && after.every((done, index) => done === (index === n ? !before[index] : before[index]));
}

/**
 * Where task `local`'s mark is in `block`, a top-level part of a text, or
 * -1. Only marks led on their line by indentation, quote marks, and list
 * markers can be one, and every task before it has its own mark before it.
 */
function taskMarkIn(block: string, local: number): number {
	const states = taskStates(block);
	const marks = [...block.matchAll(TASK_MARK)].map(match => match.index).filter(index => TASK_LEAD.test(block.slice(block.lastIndexOf("\n", index - 1) + 1, index)));
	return marks.slice(local).find(index => onlyFlipped(states, taskStates(flippedAt(block, index)), local)) ?? -1;
}

/**
 * The text with task `n` (counted from 0, in the order the tasks show)
 * ticked or unticked, or null when there is no such task, or when `done`
 * is given and the task is not that. Only the character between the task's
 * brackets changes; every other byte, line endings included, stays as it
 * was.
 *
 * The reader, not a pattern, says which `[ ]` is the task's: a place that
 * could be its mark is flipped, and taken when the top-level part of the
 * text that holds the task then reads as the same tasks with only this one
 * flipped. A `[ ]` in a code block or in a sentence is never taken, and only
 * that part is read again, so a long file is not read many times over.
 */
export function toggleTask(text: string, n: number, done?: boolean): string | null {
	// The reader reads every line ending as a new line, so the places it counts are those of this text.
	const plain = text.replace(/\r\n?/g, "\n");
	const tokens = markdownTokens(plain);
	const state = taskBoxes(tokens)[n]?.checked;
	if (state === undefined || (done !== undefined && done !== state)) return null;
	const block = taskBlock(plain, tokens, n);
	const at = taskMarkIn(plain.slice(block.start, block.end), block.local);
	if (at < 0) return null;
	// Line endings take no part in a mark, so the mark is the same one of the original text.
	const which = [...plain.slice(0, block.start + at).matchAll(TASK_MARK)].length;
	return flippedAt(text, [...text.matchAll(TASK_MARK)][which]!.index);
}

/** Where a link in a Markdown file leads, and so what a click on it does. */
export type MarkdownLink =
	/** A web page, opened in the person's browser. */
	| { kind: "web"; url: string }
	/** Another file, opened in the File tab. Relative to the worktree, or a complete path when read from a file outside it. */
	| { kind: "file"; path: string }
	/** A heading of the same file, scrolled to. */
	| { kind: "heading"; id: string }
	/** Anything else, such as `javascript:`, `file:`, or `mailto:`, or a path out of the worktree. Not followed. */
	| { kind: "none" };

/**
 * Where a link's address leads, read from the file at `from` (relative to
 * the worktree, or a complete path for a file outside it). Only web
 * addresses, files of the same worktree, and headings of the same file are
 * followed; everything else is shown and not followed. From a file outside
 * the worktree, a path leads beside that file, as a complete path, which
 * opens read-only.
 */
export function markdownLink(href: string, from: string): MarkdownLink {
	const address = href.trim();
	if (address === "") return { kind: "none" };
	if (address.startsWith("#")) return address.length > 1 ? { kind: "heading", id: headingId(decoded(address.slice(1))) } : { kind: "none" };
	const web = webLink(address);
	if (web !== null) return { kind: "web", url: web };
	if (namesOtherPlace(address)) return { kind: "none" };
	const bare = decoded(address.replace(/[?#].*$/, ""));
	if (bare === "") return { kind: "none" };
	return isCompletePath(from) ? outsideFileLink(bare, from) : worktreeFileLink(bare, from);
}

/** Whether an address that is not a web page names a place no file of this worktree is at. */
export function namesOtherPlace(address: string): boolean {
	// Any other scheme, and an address that names a host (`//host/page`), is not a file of this worktree.
	return /^[A-Za-z][A-Za-z0-9+.-]*:/.test(address) || address.startsWith("//") || address.startsWith("\\\\");
}

/** Where the path `bare` leads from a file outside the worktree at the complete path `from`: beside that file, as a complete path. */
export function outsideFileLink(bare: string, from: string): MarkdownLink {
	const complete = isCompletePath(bare) ? normalCompletePath(bare) : normalCompletePath(`${from.slice(0, Math.max(from.lastIndexOf("/"), from.lastIndexOf("\\")))}/${bare}`);
	return complete === null ? { kind: "none" } : { kind: "file", path: complete };
}

/** Where the path `bare` leads from the worktree file `from`, or nowhere when it goes out of the worktree. */
export function worktreeFileLink(bare: string, from: string): MarkdownLink {
	const folder = from.includes("/") ? from.slice(0, from.lastIndexOf("/")) : "";
	// A path starting with / is from the top of the worktree, as GitHub reads it in a repository.
	const joined = bare.startsWith("/") ? bare.replace(/^\/+/, "") : folder === "" ? bare : `${folder}/${bare}`;
	const path = worktreeRelativePath("", joined);
	return path === null ? { kind: "none" } : { kind: "file", path };
}

const decoded = (text: string) => {
	try {
		return decodeURIComponent(text);
	} catch {
		return text;
	}
};

/**
 * The id a heading's text gets, as GitHub makes it: lower case, spaces as
 * hyphens, and other punctuation dropped. Prefixed, so it never matches an
 * id of the app itself.
 */
export function headingId(text: string): string {
	const slug = text.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
	return `markdown-${slug}`;
}

/** Ids for headings in order, where a repeated one gets -1, -2, and so on, as GitHub does. */
export function headingIds(): (text: string) => string {
	const seen = new Map<string, number>();
	return text => {
		const id = headingId(text);
		const count = seen.get(id) ?? 0;
		seen.set(id, count + 1);
		return count === 0 ? id : `${id}-${count}`;
	};
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", copy: "©", reg: "®", hellip: "…" };

/**
 * Text with the character references a browser would read in it written as
 * characters, as `&amp;` for `&`. The reader shows text, never HTML, so it
 * reads them itself. Unknown names stay as they are.
 */
export function decodeEntities(text: string): string {
	return text.replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z]{2,8});/gi, (whole, name: string) => {
		if (name.startsWith("#")) {
			const code = name[1] === "x" || name[1] === "X" ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10);
			return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "�";
		}
		return NAMED[name.toLowerCase()] ?? whole;
	});
}

/** The plain text of some parts, as a heading's id and an image's description are made from. */
export function plainText(tokens: readonly Token[] | undefined): string {
	if (!tokens) return "";
	return tokens.map(token => {
		if ("tokens" in token && Array.isArray(token.tokens) && token.type !== "codespan") return plainText(token.tokens);
		if (token.type === "codespan") return String(token.text ?? "");
		if (token.type === "text" || token.type === "escape") return decodeEntities(String(token.text ?? ""));
		return "";
	}).join("");
}
