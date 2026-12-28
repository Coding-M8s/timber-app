import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { isSaveKey, saveDiffFile } from "../src/mainview/components/DiffEditing";
import { drawnRowAt, editorRowAt, hostHandlers, hostsByLine, notedPlace, underLines } from "../src/mainview/components/diff-editor-events";
import { lineBeside, noHosts, planDiff } from "../src/mainview/diff-plan";
import { mockPatch } from "../src/mainview/engine/mock-patch";
import { fileLines, shownSections } from "../src/mainview/diff-unchanged";
import { parseDiff } from "../src/shared/file-changes";
import type { ReviewNote } from "../src/shared/review";
import { type TinyElement, installTinyDocument, tiny } from "./support/tiny-document";

/** What the line numbers of a diff that is edited do, where its notes go, and its save, without a window. */

const BEFORE = Array.from({ length: 20 }, (_, at) => `line ${at + 1}`);
const AFTER = BEFORE.map((text, at) => at === 9 ? "line ten" : text);
const text = (lines: readonly string[]) => `${lines.join("\n")}\n`;
const SECTIONS = shownSections(parseDiff(mockPatch("a.ts", text(BEFORE), text(AFTER))), fileLines(text(AFTER)), () => false);
const LINES = SECTIONS[0]!.hunks[1]!.lines;
const note = (id: string, ...at: number[]) => ({ id, lines: at.map(index => LINES[index]!) }) as unknown as ReviewNote;

let uninstall = () => {};
beforeAll(() => {
	uninstall = installTinyDocument();
});
afterAll(() => uninstall());

/** A line's number button in its line, with the `+` in it. */
function numbered(line: string, side?: "old" | "new", top = 0) {
	const plus = tiny("diff-note-plus", "+");
	const button = tiny("diff-note-target", plus, "7");
	button.dataset.line = line;
	if (side) button.dataset.side = side;
	const row = tiny("diff-line", button);
	row.box = { top, bottom: top + 10 };
	return { plus, button, row };
}

function handlers({ dragged = false } = {}) {
	const heard: unknown[] = [];
	const noting = {
		choose: (section: number, _: unknown, hunk: number, line: number, extend: boolean, side: unknown) => heard.push(["choose", section, hunk, line, extend, side]),
		startDrag: (_event: unknown, section: number, _: unknown, hunk: number, line: number, side: unknown) => heard.push(["drag", section, hunk, line, side]),
		expand: (from: number, section: number, hunk: number) => heard.push(["expand", from, section, hunk]),
		afterDrag: () => dragged,
	} as unknown as Parameters<typeof hostHandlers>[0]["noting"];
	return { heard, on: hostHandlers({ noting, sections: SECTIONS }) };
}
const event = (target: TinyElement, also: object = {}) => ({ target, button: 0, shiftKey: false, altKey: false, key: "", preventDefault() {}, ...also }) as never;

describe("a line number's events", () => {
	test("a click starts a note, with Shift stretches one, and does nothing right after a drag or elsewhere", () => {
		const { on, heard } = handlers();
		const { button, row } = numbered("0-1-3", "old");
		on.onClick(event(button));
		on.onClick(event(button, { shiftKey: true }));
		on.onClick(event(row));
		expect(heard).toEqual([["choose", 0, 1, 3, false, "old"], ["choose", 0, 1, 3, true, "old"]]);
		const after = handlers({ dragged: true });
		after.on.onClick(event(button));
		expect(after.heard).toEqual([]);
	});

	test("a click on a row of unchanged lines shows them", () => {
		const { on, heard } = handlers();
		const gap = tiny("diff-gap", "Show 7 unchanged lines");
		gap.dataset.gap = "14";
		on.onClick(event(gap));
		expect(heard).toEqual([["expand", 14, 0, 2]]);
	});

	test("only a press of the left button on the + starts a drag", () => {
		const { on, heard } = handlers();
		const { plus, button } = numbered("0-1-3");
		for (const press of [event(button), event(plus, { button: 2 }), event(plus, { shiftKey: true })]) on.onPointerDown(press);
		expect(heard).toEqual([]);
		on.onPointerDown(event(plus));
		expect(heard).toEqual([["drag", 0, 1, 3, null]]);
	});

	test("Shift+Enter stretches the note; other keys, and keys in the text, are left alone", () => {
		const { on, heard } = handlers();
		const { button, row } = numbered("0-1-3");
		const prevented: string[] = [];
		const press = (target: TinyElement, key: string, shiftKey: boolean) => on.onKeyDown(event(target, { key, shiftKey, preventDefault: () => prevented.push(key) }));
		press(button, "Enter", true);
		press(button, "Enter", false);
		press(button, "x", true);
		press(row, "Enter", true);
		expect(heard).toEqual([["choose", 0, 1, 3, true, null]]);
		expect(prevented).toEqual(["Enter"]);
	});
});

describe("the rows a drag is measured by", () => {
	test("only those of its hunk and side count, by their place in its track", () => {
		const rows = [numbered("0-1-2", "new", 0), numbered("0-1-3", "old", 10), numbered("0-1-4", "new", 10), numbered("0-1-5", "new", 30), numbered("0-2-0", "new", 40)].map(({ row }) => row);
		const body = tiny("diff-body", tiny("diff-text-editor", ...rows)) as unknown as HTMLElement;
		const at = editorRowAt(body, { section: 0, hunk: 1, side: "new" }, [0, 1, 2, 4, 5])!;
		expect([-5, 5, 15, 25, 35, 50].map(at)).toEqual([1, 2, 3, 3, 4, 5]);
	});

	test("without an editor there are none to measure, and with no row drawn nothing is over a line", () => {
		expect(editorRowAt(null, { section: 0, hunk: 1, side: null }, [])).toBeNull();
		expect(editorRowAt(tiny("diff-body") as unknown as HTMLElement, { section: 0, hunk: 1, side: null }, [])).toBeNull();
		expect(drawnRowAt([], 5)).toBe(-1);
	});
});

describe("what goes under a line", () => {
	test("each note under its last line, and the field under the end of its range, after the notes there", () => {
		const under = underLines(SECTIONS, [note("a", 1, 2), note("b", 2), note("gone")].filter(({ lines }) => lines.length > 0), { section: 0, hunk: 1, anchor: 2, end: 0 });
		expect(hostsByLine(under)).toEqual([["0-1-2", ["note-a", "note-b", "draft"]]]);
		expect(underLines(SECTIONS, [], null)).toEqual([]);
	});

	test("a note's place is its last line's, and one whose line left the diff has none", () => {
		expect(notedPlace(SECTIONS, note("a", 1, 4))).toEqual({ section: 0, hunk: 1, index: 4 });
		expect(notedPlace(SECTIONS, { id: "x", lines: [{ kind: "added", text: "nowhere", oldLine: null, newLine: 99 }] } as unknown as ReviewNote)).toBeNull();
	});

	test("a line of the diff is found in the text: itself, or the line it is drawn above or beside", () => {
		const lines = text(AFTER).split("\n");
		const planOf = (layout: "unified" | "split") => planDiff({ sections: SECTIONS, base: lines, layout, hostsAt: noHosts }, lines);
		expect([0, 3, 4].map(index => lineBeside(planOf("unified"), { section: 0, hunk: 1, index }))).toEqual([6, 9, 9]);
		expect(lineBeside(planOf("split"), { section: 0, hunk: 1, index: 3 })).toBe(9);
		expect(lineBeside(planOf("split"), { section: 3, hunk: 1, index: 3 })).toBe(0);
	});
});

describe("saving from the diff", () => {
	test("Ctrl+S and Cmd+S are its keys, with no other held", () => {
		const key = (also: object) => isSaveKey({ key: "s", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...also });
		expect([key({ ctrlKey: true }), key({ metaKey: true }), key({ ctrlKey: true, key: "S" })]).toEqual([true, true, true]);
		expect([key({}), key({ ctrlKey: true, shiftKey: true }), key({ ctrlKey: true, altKey: true }), key({ ctrlKey: true, key: "d" })]).toEqual([false, false, false, false]);
	});

	test("the text typed last is given first, and nothing is saved while there is nothing to save or a save runs", () => {
		const saved: string[] = [];
		const run = (view: object, edited = true, over = false) => {
			const store = { getState: () => ({ files: { f: { id: "f", result: { outcome: "read", content: { kind: "text", text: "a\n" } }, saving: false, ...view } } }), saveFile: async (id: string, options?: { overwrite: boolean }) => void saved.push(options?.overwrite ? `${id} over` : id) };
			let given = 0;
			saveDiffFile(store as never, { edited: edited ? { view: { id: "f" } } : null } as never, { current: { commit: () => void given++ } } as never, over ? { overwrite: true } : undefined);
			return given;
		};
		expect([run({ draft: null }), run({ draft: "b\n", saving: true }), run({ draft: "b\n" }, false)]).toEqual([1, 1, 0]);
		expect(saved).toEqual([]);
		run({ draft: "b\n" });
		run({ draft: "b\n" }, true, true);
		expect(saved).toEqual(["f", "f over"]);
	});
});
