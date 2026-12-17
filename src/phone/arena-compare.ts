import type { ArenaRows } from "../mainview/arena-format";
import type { FileChange, FileChangeTarget, FileChangesResult } from "../shared/file-changes";
import type { FileNeighbors } from "./diff-neighbors";
import type { Read } from "./use-read";

/**
 * What the Compare screen of an arena works out (issue 920): which attempts it
 * can offer, the one list of every file either of two attempts changed since
 * the arena's base, what each says of a file, and the files before and after
 * one. Files are joined by path alone: a path may be listed twice in one
 * attempt's list (staged and then edited again, when the list is the
 * uncommitted one), and each side keeps its own entries. Pure, so it is
 * tested without a page.
 */

/** An attempt the screen can read and show: its worktree is listed. */
export interface Choice {
	label: string;
	/** The attempt's worktree folder, which the file reads name. */
	worktree: string;
}

/** The attempts to choose from, in the arena's order: those whose worktree is still there. One that is gone is not offered. */
export function attemptChoices(arena: Pick<ArenaRows, "rows"> | undefined): Choice[] {
	return (arena?.rows ?? []).map(({ attempt, worktree }) => ({ label: attempt.label, worktree: worktree.path }));
}

/** The two attempts shown first: the first two offered, or the one there is with nothing to compare it with. */
export function firstPair(choices: readonly Choice[]): { a: string | null; b: string | null } {
	return { a: choices[0]?.label ?? null, b: choices[1]?.label ?? null };
}

/**
 * The attempts to show after the choices changed: a chosen one that is gone is replaced by the first one offered that
 * the other side does not show, and the sides never show the same attempt while two are offered.
 */
export function keepPair(choices: readonly Choice[], shown: { a: string | null; b: string | null }): { a: string | null; b: string | null } {
	const has = (label: string | null): label is string => label !== null && choices.some(choice => choice.label === label);
	const a = has(shown.a) ? shown.a : null;
	const b = has(shown.b) && shown.b !== a ? shown.b : null;
	const free = (taken: string | null) => choices.find(choice => choice.label !== taken)?.label ?? null;
	const nextA = a ?? free(b);
	return { a: nextA, b: b ?? free(nextA) };
}

/** The files one attempt changed, as its list answered. */
export interface SideList {
	/** The files, or null while the list is not read or could not be. */
	files: readonly FileChange[] | null;
	/** What the list was compared with: "uncommitted" when Base was asked for and could not be used. Null while not read. */
	compared: "base" | "uncommitted" | null;
}

/** A list as it was read, with the worktree it is of: the screen keeps the last answer while it reads another attempt's. */
export interface ReadSide {
	worktree: string | null;
	result: FileChangesResult | null;
}

/**
 * What was read of the attempt chosen now. An answer that is another attempt's, from before the choice changed, is
 * not this one's: nothing is read yet, or the reason its own read failed shows.
 */
export function sideRead(read: Read<ReadSide>, worktree: string | null): Read<FileChangesResult> {
	if (worktree === null) return { result: null, problem: null, reading: false };
	const own = read.result !== null && read.result.worktree === worktree;
	return { result: own ? read.result!.result : null, problem: own || !read.reading ? read.problem : null, reading: read.reading };
}

/** The side's answer in a sentence when it is not a list: why there is none, or null while it is read and when no attempt is chosen. */
export function sideProblem(label: string, read: Read<FileChangesResult>): string | null {
	if (read.result?.outcome === "read") return null;
	if (read.result !== null) return `${label}: ${read.result.message}`;
	return read.problem === null ? null : `${label}: ${read.problem}`;
}

/** What a list came to, as the Compare screen draws it. */
export function sideListOf(result: FileChangesResult | null): SideList {
	return result?.outcome === "read" ? { files: result.files, compared: result.compared } : { files: null, compared: null };
}

/** One file as the two attempts changed it: each side's entries for it, none when that attempt did not change it. */
export interface CompareRow {
	path: string;
	a: readonly FileChange[];
	b: readonly FileChange[];
}

/** Every file either list holds, once, by path, in path order. A side whose list is not read holds none. */
export function joinChanges(a: readonly FileChange[] | null, b: readonly FileChange[] | null): CompareRow[] {
	const rows = new Map<string, { a: FileChange[]; b: FileChange[] }>();
	const row = (path: string) => {
		const found = rows.get(path) ?? { a: [], b: [] };
		rows.set(path, found);
		return found;
	};
	for (const file of a ?? []) row(file.path).a.push(file);
	for (const file of b ?? []) row(file.path).b.push(file);
	return [...rows.entries()].sort(([one], [other]) => (one < other ? -1 : one > other ? 1 : 0)).map(([path, sides]) => ({ path, ...sides }));
}

export type Side = "a" | "b";

/** The other side. */
export const otherSide = (side: Side): Side => (side === "a" ? "b" : "a");

/** The file a side's diff opens: its first entry for the path, or null when that attempt did not change it. */
export function targetIn(row: CompareRow, side: Side): FileChangeTarget | null {
	const file = row[side][0];
	return file === undefined ? null : { area: file.area, path: file.path, previousPath: file.previousPath };
}

/** What a side says of a file in the list: "not changed", "+12 -3", or "changed" when Git counted no lines (a binary file). */
export function describeSideChange(entries: readonly FileChange[]): string {
	if (entries.length === 0) return "not changed";
	let added = 0;
	let removed = 0;
	for (const file of entries) {
		if (file.added === null || file.removed === null) return "changed";
		added += file.added;
		removed += file.removed;
	}
	return `+${added} -${removed}`;
}

/** The row of a path, or undefined. */
export const rowAt = (rows: readonly CompareRow[], path: string): CompareRow | undefined => rows.find(row => row.path === path);

/**
 * The files before and after `path` in the joined list, for the diff's Previous file and Next file, or null when the
 * list holds one file or not this one. Each is shown as the first entry either side has, which only names the path.
 */
export function rowNeighbors(rows: readonly CompareRow[], path: string): FileNeighbors | null {
	const index = rows.findIndex(row => row.path === path);
	if (index < 0 || rows.length < 2) return null;
	const named = (row: CompareRow | undefined): FileChange | null => (row === undefined ? null : row.a[0] ?? row.b[0] ?? null);
	return { previous: named(rows[index - 1]), next: named(rows[index + 1]), position: index + 1, total: rows.length };
}

/** Why a side's list is not the whole of what the attempt did since the base, or null when it is. */
export function uncommittedOnlyNote(label: string, side: SideList): string | null {
	return side.compared === "uncommitted" ? `Timber could not compare ${label} with the arena's base, so only its uncommitted changes are listed: work it committed is not.` : null;
}

/** What the Compare screen says of the two lists: those that are not the whole, those that could not be read, and whether one is still read. A side with no attempt says nothing. */
export function comparisonNotes(
	sides: Record<Side, Choice | null>, reads: Record<Side, Read<FileChangesResult>>, lists: Record<Side, SideList>,
): { notes: string[]; problems: string[]; reading: boolean } {
	const shown = (["a", "b"] as const).flatMap(side => {
		const choice = sides[side];
		return choice === null ? [] : [{ list: lists[side], note: uncommittedOnlyNote(choice.label, lists[side]), problem: sideProblem(choice.label, reads[side]) }];
	});
	const problems = shown.flatMap(side => side.problem ?? []);
	return { notes: shown.flatMap(side => side.note ?? []), problems, reading: problems.length === 0 && shown.some(side => side.list.files === null) };
}

/** What stands where a diff would, for a file the shown attempt did not change. */
export const notChangedNote = (label: string, other: string): string => `${label} did not change this file. ${other} did.`;

/** The file that is open, and the attempt whose diff shows. */
export interface OpenedFile {
	path: string;
	side: Side;
}

/** The attempt a file opens for: A when it changed the file or is the only one, else B. */
export const sideToOpen = (row: CompareRow, b: Choice | null): Side => (row.a.length > 0 || b === null ? "a" : "b");

/** Whether the open file left both lists, as when it was committed away. Not known while either list is not read. */
export const openedIsGone = (opened: OpenedFile | null, rows: readonly CompareRow[], lists: Record<Side, SideList>): boolean =>
	opened !== null && lists.a.files !== null && lists.b.files !== null && rowAt(rows, opened.path) === undefined;

/** The pair once one side shows another attempt. Choosing the one the other side shows swaps the two. */
export const choosePair = (pair: Record<Side, string | null>, side: Side, label: string): Record<Side, string | null> =>
	pair[otherSide(side)] === label ? { a: pair.b, b: pair.a } : { ...pair, [side]: label };
