import { type MarkedRun, type SearchFilesRow, searchFilesRow } from "../mainview/text-matches";
import type { TextMatch } from "../shared/worktree-text-search";

/**
 * The phone's text search results (issue 915) as the screen draws them: the matching lines grouped by file, and the
 * line over them that counts them. Pure, so it is tested without a page.
 */

/** The matching lines of one file. */
export interface MatchGroup {
	path: string;
	/** The file's own name, the last part of its path. */
	name: string;
	/** The folder it is in, relative to the worktree, or "" at the top. */
	folder: string;
	/** Its lines, ready to draw, in the order the search found them. */
	lines: SearchFilesRow[];
}

/** A match that starts further into its line than this is brought into view, since a row is one line with an ellipsis. */
export const FAR_MATCH = 24;
/** How many characters before the match stay when its line is cut at the front. */
export const LEAD = 12;

/**
 * The runs of a line, cut at the front and started with "…" when the first marked run begins further in than
 * `FAR_MATCH` characters, so the match shows in a row that ends in an ellipsis. `LEAD` characters before it stay. The
 * cut is by whole characters, never inside a surrogate pair. A line with no match, or a near one, is as it was.
 */
export function bringMatchIn(runs: readonly MarkedRun[]): readonly MarkedRun[] {
	let start = 0;
	let found = false;
	for (const run of runs) {
		if (run.marked) {
			found = true;
			break;
		}
		start += [...run.text].length;
	}
	if (!found || start <= FAR_MATCH) return runs;
	let skip = start - LEAD;
	const cut: MarkedRun[] = [];
	for (const run of runs) {
		const chars = [...run.text];
		if (skip >= chars.length) {
			skip -= chars.length;
			continue;
		}
		cut.push({ text: `${cut.length === 0 ? "\u2026" : ""}${chars.slice(skip).join("")}`, marked: run.marked });
		skip = 0;
	}
	return cut;
}

/**
 * The matches grouped by file, the files in the order each first appears, and each file's lines in the order they
 * come. Each line's key is unique in the whole list, and a match far into its line has the front of the line cut
 * (`bringMatchIn`).
 */
export function groupMatches(matches: readonly TextMatch[], query: string, wholeWord: boolean): MatchGroup[] {
	const groups = new Map<string, MatchGroup>();
	matches.forEach((match, index) => {
		let group = groups.get(match.path);
		if (group === undefined) {
			const slash = match.path.lastIndexOf("/");
			group = { path: match.path, name: match.path.slice(slash + 1), folder: slash < 0 ? "" : match.path.slice(0, slash), lines: [] };
			groups.set(match.path, group);
		}
		const row = searchFilesRow(match, query, index, wholeWord);
		group.lines.push({ ...row, runs: bringMatchIn(row.runs) });
	});
	return [...groups.values()];
}

const plural = (count: number, one: string, many: string): string => `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;

/** What the line over the results says: "3 matches in 2 files", "1 match in 1 file", or "No matches". */
export function describeMatches(groups: readonly MatchGroup[]): string {
	const lines = groups.reduce((sum, group) => sum + group.lines.length, 0);
	if (lines === 0) return "No matches";
	return `${plural(lines, "match", "matches")} in ${plural(groups.length, "file", "files")}`;
}
