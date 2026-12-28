import { describe, expect, test } from "bun:test";
import { fileLines, shownSections } from "../src/mainview/diff-unchanged";
import { type PlanItem, type PlanLine, foundPlace, liveDiff, noHosts, pairLines, planDiff } from "../src/mainview/diff-plan";
import { diffMatches } from "../src/mainview/diff-search";
import { mockPatch } from "../src/mainview/engine/mock-patch";
import type { DiffLayout } from "../src/shared/layout";
import { parseDiff } from "../src/shared/file-changes";

const BEFORE = Array.from({ length: 30 }, (_, line) => `line ${line + 1}`);
const AFTER = BEFORE.flatMap((line, index) => index === 9 ? ["ten"] : index === 19 ? [line, "new"] : index === 20 ? [] : [line]);
const text = (lines: readonly string[]) => `${lines.join("\n")}\n`;

/** The diff from `BEFORE` to `AFTER`, with the gaps `open`, laid out over `doc`. */
function plan(doc: readonly string[] = AFTER, { layout = "unified", open = [] }: { layout?: DiffLayout; open?: number[] } = {}, hostsAt = noHosts as Parameters<typeof planDiff>[0]["hostsAt"]) {
	const sections = shownSections(parseDiff(mockPatch("a.ts", text(BEFORE), text(AFTER))), fileLines(text(AFTER)), gap => open.includes(gap.from));
	const input = { sections, base: text(AFTER).split("\n"), layout, hostsAt };
	const lines = text(doc).split("\n");
	return { input, lines, plan: planDiff(input, lines) };
}

type Planned = ReturnType<typeof plan>;

/** The text of a line of the diff, or nothing for an empty cell. */
const textAt = ({ input }: Planned, hunk: number, index: number | null) => index === null ? "" : input.sections[0]!.hunks[hunk]!.lines[index]!.text;

/** What goes before a line, as one word a row. */
function itemWord(planned: Planned, item: PlanItem): string {
	if (item.kind === "row") return `- ${textAt(planned, item.hunk, item.old)}`;
	if (item.kind === "host") return `[${item.key}]`;
	return item.kind === "hunk-header" ? "@@" : item.kind;
}

/** A line of the text with its marker, and in Split the line it was edited from. */
function lineWord(planned: Planned, line: PlanLine, text: string): string {
	if (line.kind !== "added") return `${line.tail ? "~" : " "} ${text}`;
	const beside = planned.input.layout === "split" && line.left !== null;
	return beside ? `+ ${text} < ${textAt(planned, line.hunk, line.left)}` : `+ ${text}`;
}

/** The plan as it draws, one word a row. */
function drawn(planned: Planned): string[] {
	const { lines, plan: { lines: shown, before, closed } } = planned;
	return Array.from({ length: shown.length + 1 }, (_, at) => [
		...(before.get(at) ?? []).map(item => itemWord(planned, item)),
		...closed.filter(gap => gap.from === at).map(gap => `... ${gap.count}`),
		...[shown[at]].flatMap(line => line ? [lineWord(planned, line, lines[at]!)] : []),
	]).flat();
}

describe("pairLines", () => {
	test("an edited line keeps the line it was edited from, and a typed one has none", () => {
		expect(pairLines(["a", "b", "c"], ["a", "B", "new", "c"])).toEqual([{ base: 0, same: true }, { base: 1, same: false }, { base: null, same: false }, { base: 2, same: true }]);
		expect(pairLines(["a", "b", "c"], ["a", "c"])).toEqual([{ base: 0, same: true }, { base: 2, same: true }]);
		expect(pairLines(["a"], [])).toEqual([]);
	});
});

describe("planDiff", () => {
	test("lays the whole file out as the diff draws it, with unchanged lines closed", () => {
		expect(drawn(plan())).toEqual([
			"... 6", "@@", "  line 7", "  line 8", "  line 9", "- line 10", "+ ten", "  line 11", "  line 12", "  line 13",
			"... 4", "@@", "  line 18", "  line 19", "  line 20", "- line 21", "+ new", "  line 22", "  line 23", "  line 24", "... 6",
		]);
	});

	test("in Split a removed line is beside what it became", () => {
		expect(drawn(plan(AFTER, { layout: "split" }))).toContain("+ ten < line 10");
	});

	test("typed lines follow the line above them, before the removed lines and headers after it", () => {
		const doc = AFTER.flatMap(line => line === "line 9" || line === "line 13" ? [line, `after ${line}`] : [line]);
		const rows = drawn(plan(doc));
		expect(rows.slice(4, 7)).toEqual(["  line 9", "+ after line 9", "- line 10"]);
		expect(rows.slice(10, 13)).toEqual(["  line 13", "+ after line 13", "... 4"]);
	});

	test("an edited line keeps its kind and old number, and takes no note until it is saved", () => {
		const { plan: planned } = plan(AFTER.map(line => line === "line 8" ? "edited" : line));
		expect(planned.lines[7]).toMatchObject({ kind: "context", oldLine: 8, same: false });
		expect(planned.lines[8]).toMatchObject({ kind: "context", oldLine: 9, same: true });
	});

	test("closed lines edited since, as by undo, show: their gap cannot stay closed", () => {
		const { plan: planned } = plan(AFTER.map(line => line === "line 15" ? "edited" : line));
		expect(planned.forced).toEqual([14]);
		expect(planned.closed.map(gap => gap.gap)).toEqual([1, 25]);
		expect(planned.lines.slice(13, 17).every(line => line !== null)).toBe(true);
	});

	test("the empty line after the file's end shows only where the lines before it do", () => {
		expect(drawn(plan(AFTER, { open: [25] })).at(-1)).toBe("~ ");
		const { plan: planned } = plan();
		expect(planned.closed.at(-1)).toMatchObject({ count: 6, from: 24, to: 30 });
	});

	test("notes go under their line, also when it was deleted", () => {
		const hosts = ({ hunk, index }: { hunk: number; index: number }) => hunk === 1 && index === 1 ? ["note"] : [];
		expect(drawn(plan(AFTER, {}, hosts)).slice(2, 5)).toEqual(["  line 7", "  line 8", "[note]"]);
		expect(drawn(plan(AFTER.filter(line => line !== "line 8"), {}, hosts)).slice(2, 5)).toEqual(["  line 7", "[note]", "  line 9"]);
	});

	test("every line of the text is laid out once, whatever was typed", () => {
		const docs = [[], ["x"], AFTER.slice(5), AFTER.slice(0, 5), [...AFTER, "end"], AFTER.toReversed(), BEFORE, AFTER.flatMap(line => [line, line])];
		for (const doc of docs) for (const layout of ["unified", "split"] as const) for (const open of [[], [1], [14, 25]]) {
			const { plan: planned, lines } = plan(doc, { layout, open });
			expect(planned.lines).toHaveLength(lines.length);
			for (const gap of planned.closed) expect(planned.lines.slice(gap.from, gap.to + 1).every(line => line === null)).toBe(true);
		}
	});

	test("without a diff to compare with, every line shows as it is", () => {
		expect(planDiff({ sections: [], base: [], layout: "unified", hostsAt: noHosts }, ["a", ""]).lines).toMatchObject([{ kind: "context", tail: false }, { tail: true }]);
	});
});

describe("searching the text being edited", () => {
	const find = (doc: readonly string[], query: string, layout: DiffLayout = "unified") => {
		const { input, lines, plan: planned } = plan(doc, { layout });
		const live = liveDiff(input, planned, lines);
		return diffMatches(live.sections, layout, query, false).map(match => foundPlace(live, match));
	};

	test("finds what was typed, and removed lines, each where it is drawn", () => {
		const doc = AFTER.map(line => line === "line 8" ? "typed here" : line);
		expect(find(doc, "typed")).toEqual([{ kind: "text", line: 7, from: 0 }]);
		expect(find(doc, "line 8")).toEqual([]);
		expect(find(doc, "line 10")).toEqual([{ kind: "diff", key: "0-1-3", from: 0 }]);
	});

	test("in Split both sides are searched", () => {
		expect(find(AFTER, "line 7", "split")).toEqual([{ kind: "diff", key: "0-1-0", from: 0 }, { kind: "text", line: 6, from: 0 }]);
		expect(find(AFTER, "line 10", "split")).toEqual([{ kind: "diff", key: "0-1-3", from: 0 }]);
	});
});
