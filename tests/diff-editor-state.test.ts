import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { EditorState } from "@codemirror/state";
import type { Decoration, DecorationSet, EditorView } from "@codemirror/view";
import { firstTabStop } from "../src/mainview/components/diff-view-parts";
import { type DiffEditorModel, diffDrawing, drawnLines, gapsAfter, showModel } from "../src/mainview/components/diff-editor-state";
import { fromDisk } from "../src/mainview/components/text-editor-core";
import { mockPatch } from "../src/mainview/engine/mock-patch";
import { fileLines, shownSections } from "../src/mainview/diff-unchanged";
import { parseDiff } from "../src/shared/file-changes";
import type { DiffLayout } from "../src/shared/layout";
import { type TinyElement, installTinyDocument } from "./support/tiny-document";

/** What the diff's text editor draws around its text, from the editor's state, without a window; see ./diff-edit-browser.test.ts for the real one. */

const BEFORE = Array.from({ length: 20 }, (_, at) => `line ${at + 1}`);
const AFTER = BEFORE.map((text, at) => at === 9 ? "line ten" : text);
const text = (lines: readonly string[]) => `${lines.join("\n")}\n`;
const SECTIONS = (open: readonly number[] = []) => shownSections(parseDiff(mockPatch("a.ts", text(BEFORE), text(AFTER))), fileLines(text(AFTER)), gap => open.includes(gap.from));

function modelOf({ layout = "unified", open = [], ...rest }: { layout?: DiffLayout; open?: number[] } & Partial<DiffEditorModel> = {}): DiffEditorModel {
	const sections = SECTIONS(open);
	return {
		input: { sections, base: text(AFTER).split("\n"), layout, hostsAt: ({ index }) => index === 0 ? ["note-1"] : [] },
		marks: { colors: null, words: sections.map(section => section.hunks.map(hunk => hunk.lines.map(({ kind }) => kind === "removed" ? { from: 5, to: 7 } : kind === "added" ? { from: 5, to: 8 } : null))) },
		notStaged: new Set([10]), tabStop: firstTabStop(sections, layout), find: null, current: null,
		toneOf: ({ index }) => ({ noting: index === 1, dragAnchor: false, shown: false }),
		...rest,
	};
}

/** An editor's state with the diff drawn in it, and what it told the window. */
function drawn(model = modelOf()) {
	const opened: number[][] = [];
	const hosts: string[] = [];
	const drawing = diffDrawing({ places: { add: key => void hosts.push(key), remove: key => void hosts.push(`-${key}`) }, onOpen: gaps => void opened.push([...gaps]) });
	const state = EditorState.create({ doc: text(AFTER), extensions: drawing.extension }).update({ effects: showModel.of(model) }).state;
	return { drawing, state, opened, hosts };
}

function each(set: DecorationSet): { from: number; to: number; spec: Decoration["spec"] }[] {
	const found = [];
	for (const at = set.iter(); at.value !== null; at.next()) found.push({ from: at.from, to: at.to, spec: at.value.spec });
	return found;
}
const dom = (spec: Decoration["spec"]) => spec.widget.toDOM({} as EditorView) as unknown as TinyElement;
const blocksOf = ({ drawing, state }: ReturnType<typeof drawn>) => each(state.field(drawing.drawn).blocks).map(({ spec }) => dom(spec));
const linesOf = ({ drawing, state }: ReturnType<typeof drawn>) => drawnLines(state.field(drawing.drawn), state.doc, 1, state.doc.lines);

let uninstall = () => {};
beforeAll(() => {
	uninstall = installTinyDocument();
});
afterAll(() => uninstall());

describe("what the diff's editor draws", () => {
	test("in Unified: the rows of unchanged lines, the hunk's header, the removed line with its word, and the notes' places", () => {
		const shown = drawn();
		const blocks = blocksOf(shown);
		expect(blocks.map(block => [block.className, block.textContent])).toEqual([
			["diff-gap", "Show 6 unchanged lines"], ["diff-hunk-header", "@@ -7,7 +7,7 @@"], ["diff-host", ""], ["diff-rows", "+10-line 10"], ["diff-gap", "Show 7 unchanged lines"],
		]);
		expect(shown.hosts).toEqual(["note-1"]);
		const removed = blocks[3]!;
		expect(removed.querySelector(".diff-word")!.textContent).toBe("10");
		expect(removed.querySelector(".diff-note-target")!.attributes["aria-label"]).toBe("Add a note on removed line 10");
		expect(blocks[4]!.dataset.gap).toBe("14");
	});

	test("each line of the hunk has its numbers, its background, and its changed word; closed lines have none", () => {
		const { lines, marks } = linesOf(drawn());
		const leads = each(lines).filter(({ spec }) => spec.widget).map(({ spec }) => dom(spec));
		expect(leads.map(lead => lead.querySelectorAll(".diff-number").map(number => number.textContent).join(" "))).toEqual(["7 7", "8 8", "9 9", " 10", "11 11", "12 12", "13 13"]);
		// The first line that takes a note is the one tab stop.
		expect(leads.filter(lead => (lead.querySelector(".diff-note-target") as unknown as { tabIndex: number }).tabIndex === 0)).toHaveLength(1);
		const classes = each(lines).flatMap(({ spec }) => spec.attributes ? [spec.attributes.class as string] : []);
		expect(classes[1]).toContain("noting");
		expect(classes[3]).toBe("diff-line added notable not-staged");
		expect(classes.filter(name => name.includes("not-staged"))).toHaveLength(1);
		expect(each(marks).map(({ from, to, spec }) => [text(AFTER).slice(from, to), spec.class])).toEqual([["ten", "diff-word"]]);
	});

	test("in Split the old line is in front of the line it became", () => {
		const shown = drawn(modelOf({ layout: "split" }));
		const lines = each(linesOf(shown).lines);
		const edited = lines.filter(({ spec }) => spec.widget).map(({ spec }) => dom(spec))[3]!;
		expect(edited.querySelector(".diff-cell")!.textContent).toBe("+10-line 10");
		expect(edited.querySelector(".diff-cell")!.dataset.side).toBe("old");
		expect(lines[0]!.spec.attributes).toMatchObject({ "data-side": "new" });
	});

	test("in Split a line taken out leaves its old line beside an empty cell, and a line typed has an empty left cell", () => {
		const shown = drawn(modelOf({ layout: "split" }));
		const at = text(AFTER).indexOf("line 12");
		const state = shown.state.update({ changes: [{ from: at, to: at + 8 }, { from: text(AFTER).indexOf("line 9"), insert: "typed\n" }] }).state;
		const rows = blocksOf({ ...shown, state }).filter(block => block.className === "diff-rows");
		expect(rows.map(row => [row.textContent, row.querySelectorAll(".diff-cell-empty").length])).toEqual([["+12line 12", 1]]);
		const leads = each(linesOf({ ...shown, state }).lines).filter(({ spec }) => spec.widget).map(({ spec }) => dom(spec));
		expect(leads.filter(lead => lead.querySelector(".diff-cell-empty") !== null)).toHaveLength(1);
	});

	test("the search's matches are marked in the text and in removed lines, and the one stepped to stands out", () => {
		const find = { query: "line 1", caseSensitive: true };
		const shown = drawn(modelOf({ find, current: { kind: "diff", key: "0-1-3", from: 0 } }));
		const removed = blocksOf(shown).find(block => block.className === "diff-rows")!;
		expect(removed.querySelector("mark")!.className).toBe("diff-match current");
		expect(removed.querySelector("mark")!.textContent).toBe("line 1");
		expect(each(linesOf(shown).marks).filter(({ spec }) => spec.tagName === "mark").map(({ spec }) => spec.class)).toEqual(Array(3).fill("diff-match"));
		const stepped = drawn(modelOf({ find, current: { kind: "text", line: 10, from: 0 } }));
		expect(each(linesOf(stepped).marks).filter(({ spec }) => spec.class === "diff-match current")).toHaveLength(1);
	});

	test("a widget drawn again in the same place keeps its elements while only how notes mark it changes", () => {
		const rows = (model: DiffEditorModel) => {
			const { drawing, state } = drawn(model);
			return each(state.field(drawing.drawn).blocks).map(({ spec }) => spec.widget).find(widget => widget.shape !== undefined)!;
		};
		const before = rows(modelOf());
		const element = before.toDOM({} as EditorView);
		const after = rows(modelOf({ toneOf: () => ({ noting: true, dragAnchor: false, shown: false }) }));
		expect(after.eq(before)).toBe(false);
		expect(after.updateDOM(element, {} as EditorView, before)).toBe(true);
		expect((element as unknown as TinyElement).querySelector("[data-piece]")!.className).toContain("noting");
		expect(rows(modelOf()).eq(before)).toBe(true);
	});
});

describe("unchanged lines that are not shown", () => {
	test("an edit that reaches them changes nothing, and asks for them to show; one elsewhere, or from disk, goes through", async () => {
		const { state, opened } = drawn();
		const end = text(AFTER).indexOf("line 13") + "line 13".length;
		expect(state.update({ changes: { from: end, to: end + 1 } }).state.doc.eq(state.doc)).toBe(true);
		await Promise.resolve();
		expect(opened).toEqual([[14]]);
		expect(state.update({ changes: { from: end - 1, insert: "x" } }).state.doc.lineAt(end).text).toBe("line 1x3");
		expect(state.update({ changes: { from: 0, insert: "x" }, annotations: fromDisk.of(true) }).state.doc.line(1).text).toBe("xline 1");
	});

	test("what showed stays shown when the diff is read again, and folds again when the text was read again from disk", () => {
		const open = drawn(modelOf({ open: [1] }));
		const before = open.state.field(open.drawing.drawn);
		const again = open.state.update({ effects: showModel.of(modelOf()) }).state.field(open.drawing.drawn);
		expect(gapsAfter(before, again, { reloaded: false, caret: null })).toEqual([1]);
		expect(gapsAfter(before, again, { reloaded: true, caret: null })).toEqual([]);
		expect(gapsAfter(before, again, { reloaded: true, caret: 15 })).toEqual([14]);
	});
});
