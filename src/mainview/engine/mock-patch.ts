import { parseDiff } from "../../shared/file-changes";
import { fileLines, trailingGap, unchangedGaps } from "../diff-unchanged";
import { matchLines } from "../line-match";
import type { MockFileChange } from "./mock-file-changes";

/*
 * The mock engine's patches: the text on either side of one, and the patch
 * between two texts, so a save shows in the diff as Git would show it.
 */

/** The new side of a changed file, from the text `git diff` would print for it. Null for a deleted or binary one. */
export function newSideOf(change: MockFileChange): string | null {
	if (change.change.kind === "deleted" || change.patch.includes("Binary files")) return null;
	if (change.text !== undefined) return change.text;
	const lines = change.patch.split("\n");
	const start = lines.findIndex(line => line.startsWith("@@"));
	if (start === -1) return null;
	const kept = lines.slice(start).filter(line => !line.startsWith("@@") && !line.startsWith("-") && !line.startsWith("\\") && line !== "");
	return kept.map(line => line.slice(1)).join("\n") + "\n";
}

/** The old side of a patch whose new side is `text`: what was there before the edit. */
export function oldSide(patch: string, text: string): string {
	const diff = parseDiff(patch);
	const section = diff.kind === "text" ? diff.sections[0] : undefined;
	if (section === undefined || section.hunks.length === 0) return text;
	const lines = fileLines(text);
	const between = (gap: { from: number; to: number } | null | undefined) => (gap ? lines.slice(gap.from - 1, gap.to) : []);
	const gaps = unchangedGaps(section);
	const old = section.hunks.flatMap((hunk, index) => [...between(gaps[index]), ...hunk.lines.filter(line => line.oldLine !== null).map(line => line.text)]);
	const all = [...old, ...between(trailingGap(section, lines.length))];
	return all.length === 0 ? "" : `${all.join("\n")}\n`;
}

/** The lines of context Git prints around an edit. */
const CONTEXT = 3;

/** The patch from `before` to `after` as `git diff` prints it, or of a new file with `before` null. Empty for the same text. */
export function mockPatch(path: string, before: string | null, after: string): string {
	const [old, now] = [fileLines(before ?? ""), fileLines(after)];
	const rows: { sign: " " | "-" | "+"; text: string; old: number; now: number }[] = [];
	const matched = matchLines(old, now);
	let at = 0;
	const removedTo = (end: number, index: number) => {
		for (; at < end; at++) rows.push({ sign: "-", text: old[at]!, old: at, now: index });
	};
	now.forEach((text, index) => {
		const line = matched[index]!;
		// Removed lines go above the added ones that took their place.
		const next = matched.slice(index).find(candidate => candidate !== null) ?? old.length;
		removedTo(next, index);
		rows.push({ sign: line === null ? "+" : " ", text, old: at, now: index });
		if (line !== null) at++;
	});
	removedTo(old.length, now.length);
	const edited = rows.flatMap((row, index) => (row.sign === " " ? [] : [index]));
	if (edited.length === 0) return "";
	const ranges: [number, number][] = [];
	for (const index of edited) {
		const last = ranges.at(-1);
		if (last && index - CONTEXT <= last[1] + 1) last[1] = Math.min(rows.length - 1, index + CONTEXT);
		else ranges.push([Math.max(0, index - CONTEXT), Math.min(rows.length - 1, index + CONTEXT)]);
	}
	const hunks = ranges.flatMap(([from, to]) => {
		const lines = rows.slice(from, to + 1);
		const [oldCount, newCount] = [lines.filter(row => row.sign !== "+").length, lines.filter(row => row.sign !== "-").length];
		const start = (first: number, count: number) => (count === 0 ? first : first + 1);
		return [`@@ -${start(lines[0]!.old, oldCount)},${oldCount} +${start(lines[0]!.now, newCount)},${newCount} @@`, ...lines.map(row => row.sign + row.text)];
	});
	return [`diff --git a/${path} b/${path}`, ...(before === null ? ["new file mode 100644"] : []), "index 2c3d4e5..6f7a8b9 100644", before === null ? "--- /dev/null" : `--- a/${path}`, `+++ b/${path}`, ...hunks, ""].join("\n");
}
