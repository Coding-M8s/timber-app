import { describe, expect, test } from "bun:test";
import { blankChopForm } from "../src/mainview/chop-format";
import type { ChopsPanelModel, ChopsPanelRow } from "../src/mainview/chops-panel-format";
import { formEditing } from "../src/mainview/chops-panel-steps";
import { editedParts, offersEmptyNew, rowClass, rowContextMenuAction, rowKeyAction, saidText, underBox } from "../src/mainview/components/ChopsPanel";
import type { PlacedChop } from "../src/mainview/chops-panel-layout";
import type { PersonalChop } from "../src/shared/chops";

type Editing = NonNullable<Parameters<typeof formEditing>[0]>;

const REPO = "/work/timber";
const repository = { path: REPO, name: "timber" };
const saved: PersonalChop = { name: "Lint", kind: "command", text: "bun run lint", description: "", agent: null, repository: REPO, sound: null };
const row = (name: string, favorite = false, source: ChopsPanelRow["chop"]["source"] = "personal-repository") =>
	({ chop: { name, kind: "command", text: "x", description: "", agent: null, source, sound: null }, favorite }) as ChopsPanelRow;

const newForm: Editing = { mode: "new", repository, form: blankChopForm("command", REPO) };
const editForm: Editing = { mode: "edit", repository, target: { name: "Lint", repository: REPO }, form: { ...blankChopForm("command", REPO), name: "Lint", text: "bun run lint" }, at: "Lint" };
const view: Editing = { mode: "view", repository, name: "Test", at: "Test" };
const remove: Editing = { mode: "delete", repository, target: { name: "Lint", repository: REPO }, at: "Lint" };
/** Rows as drawn, each in its place. */
const drawn = (...rows: ChopsPanelRow[]): PlacedChop[] => rows.map(each => ({ key: each.chop.name, row: each, part: "other", shared: 0 }));

describe("the chops panel's parts", () => {
	test("only a new chop's or a changed chop's form counts as a form", () => {
		expect(formEditing(null)).toBeNull();
		expect(formEditing(newForm)).toBe(newForm);
		expect(formEditing(editForm)).toBe(editForm);
		expect(formEditing(view)).toBeNull();
		expect(formEditing(remove)).toBeNull();
	});

	test("with nothing open, no form, no problem, and no row is taken", () => {
		expect(editedParts(null, [saved], { repository: REPO }, drawn(row("Lint")))).toEqual({ formOpen: false, original: null, problem: null, editedKey: null, editorOnTop: false });
	});

	test("a new chop's form goes above the list and says what its chop lacks", () => {
		const parts = editedParts(newForm, [saved], { repository: REPO }, drawn(row("Lint")));
		expect(parts).toMatchObject({ formOpen: true, original: null, editedKey: null, editorOnTop: true });
		expect(parts.problem).not.toBeNull();
	});

	test("a changed chop's form takes its row's place and keeps what it changes", () => {
		const parts = editedParts(editForm, [saved], { repository: REPO }, drawn(row("Test"), row("Lint")));
		expect(parts).toEqual({ formOpen: true, original: { name: "Lint", repository: REPO }, problem: null, editedKey: "Lint", editorOnTop: false });
	});

	test("a delete asked for a chop of another repository's list goes above the list", () => {
		expect(editedParts(remove, [saved], { repository: "/work/other" }, drawn(row("Lint")))).toMatchObject({ formOpen: false, editedKey: null, editorOnTop: true });
	});

	test("a recent chop, drawn twice, is changed where it was opened, or in its place once that is not drawn", () => {
		const placed = drawn(row("Lint"));
		const recent: PlacedChop = { ...placed[0]!, key: "recent\nLint", part: "recent" };
		expect(editedParts(editForm, [saved], { repository: REPO }, [recent, ...placed]).editedKey).toBe("Lint");
		expect(editedParts({ ...editForm, at: recent.key }, [saved], { repository: REPO }, [recent, ...placed]).editedKey).toBe(recent.key);
		expect(editedParts({ ...editForm, at: recent.key }, [saved], { repository: REPO }, placed).editedKey).toBe("Lint");
	});

	test("a row's class marks the chop dragged, the one changed, and where a drag would land", () => {
		const drag = { key: "A", name: "A", place: { favorite: true, before: "b" } };
		const none = { drag: null, dropMark: null, editedKey: null };
		expect(rowClass(none, "A")).toBe("chops-panel-item");
		expect(rowClass({ ...none, editedKey: "A" }, "A")).toBe("chops-panel-item editing");
		expect(rowClass({ ...none, drag }, "A")).toBe("chops-panel-item dragging");
		expect(rowClass({ ...none, drag, dropMark: { key: "b", side: "before" } }, "B")).toBe("chops-panel-item drop-before");
		expect(rowClass({ ...none, drag, dropMark: { key: "B", side: "after" } }, "B")).toBe("chops-panel-item drop-after");
		expect(rowClass({ ...none, drag, dropMark: { heading: true } }, "B")).toBe("chops-panel-item");
	});

	test("the empty panel offers New chop only when nothing is read, blocked, or open", () => {
		const model = (empty: string | null, reading = false) => ({ empty, reading }) as ChopsPanelModel;
		expect(offersEmptyNew({ model: model("None yet."), newBlocked: null, editing: null })).toBe(true);
		expect(offersEmptyNew({ model: model(null), newBlocked: null, editing: null })).toBe(false);
		expect(offersEmptyNew({ model: model("Reading.", true), newBlocked: null, editing: null })).toBe(false);
		expect(offersEmptyNew({ model: model("None yet."), newBlocked: "Blocked.", editing: null })).toBe(false);
		expect(offersEmptyNew({ model: model("None yet."), newBlocked: null, editing: newForm })).toBe(false);
	});

	test("the live region ends every other change with a no-break space, and says nothing until something is said", () => {
		expect(saidText({ text: "", odd: true })).toBe("");
		expect(saidText({ text: "Moved.", odd: true })).toBe("Moved.\u00a0");
		expect(saidText({ text: "Moved.", odd: false })).toBe("Moved.");
	});
});

describe("what a row does with a contextmenu event", () => {
	test("nothing on the row being edited", () => {
		expect(rowContextMenuAction(true, null, "Lint")).toBe("none");
		expect(rowContextMenuAction(true, { key: "Lint", byKey: true }, "Lint")).toBe("none");
	});

	test("keeps the menu Shift+F10 opened on the same row", () => {
		expect(rowContextMenuAction(false, { key: "Lint", byKey: true }, "Lint")).toBe("keep");
	});

	test("opens the menu at the pointer otherwise", () => {
		expect(rowContextMenuAction(false, null, "Lint")).toBe("open");
		expect(rowContextMenuAction(false, { key: "Lint", byKey: false }, "Lint")).toBe("open");
		expect(rowContextMenuAction(false, { key: "Test", byKey: true }, "Lint")).toBe("open");
	});
});

describe("what a key on a row does", () => {
	test("nothing on the row being edited", () => {
		expect(rowKeyAction(true, 1, true)).toEqual({ kind: "none" });
	});

	test("a move step comes before the menu", () => {
		expect(rowKeyAction(false, -1, true)).toEqual({ kind: "step", step: -1 });
		expect(rowKeyAction(false, 1, false)).toEqual({ kind: "step", step: 1 });
	});

	test("opens the menu on its key, and nothing on any other", () => {
		expect(rowKeyAction(false, 0, true)).toEqual({ kind: "menu" });
		expect(rowKeyAction(false, 0, false)).toEqual({ kind: "none" });
	});

	test("the menu goes under its control, or at the corner when the control is not drawn", () => {
		expect(underBox({ left: 12, bottom: 40 })).toEqual({ left: 12, top: 40 });
		expect(underBox(undefined)).toEqual({ left: 0, top: 0 });
	});
});
