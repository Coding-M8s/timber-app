import { describe, expect, test } from "bun:test";
import { blankChopForm } from "../src/mainview/chop-format";
import type { ChopsPanelModel, ChopsPanelRow } from "../src/mainview/chops-panel-format";
import { formEditing } from "../src/mainview/chops-panel-steps";
import { editedParts, offersEmptyNew, rowClass, rowContextMenuAction, rowKeyAction, rowParts, saidText, underBox } from "../src/mainview/components/ChopsPanel";
import type { PersonalChop } from "../src/shared/chops";

type Editing = NonNullable<Parameters<typeof formEditing>[0]>;

const REPO = "/work/timber";
const repository = { path: REPO, name: "timber" };
const saved: PersonalChop = { name: "Lint", kind: "command", text: "bun run lint", description: "", agent: null, repository: REPO, sound: null };
const row = (name: string, favorite = false, source: ChopsPanelRow["chop"]["source"] = "personal-repository") =>
	({ chop: { name, kind: "command", text: "x", description: "", agent: null, source, sound: null }, favorite }) as ChopsPanelRow;

const newForm: Editing = { mode: "new", repository, form: blankChopForm("command", REPO) };
const editForm: Editing = { mode: "edit", repository, target: { name: "Lint", repository: REPO }, form: { ...blankChopForm("command", REPO), name: "Lint", text: "bun run lint" } };
const view: Editing = { mode: "view", repository, name: "Test" };
const remove: Editing = { mode: "delete", repository, target: { name: "Lint", repository: REPO } };

describe("the chops panel's parts", () => {
	test("only a new chop's or a changed chop's form counts as a form", () => {
		expect(formEditing(null)).toBeNull();
		expect(formEditing(newForm)).toBe(newForm);
		expect(formEditing(editForm)).toBe(editForm);
		expect(formEditing(view)).toBeNull();
		expect(formEditing(remove)).toBeNull();
	});

	test("with nothing open, no form, no problem, and no row is taken", () => {
		expect(editedParts(null, [saved], { rows: [row("Lint")], repository: REPO })).toEqual({ formOpen: false, original: null, problem: null, editedIndex: -1, editorOnTop: false });
	});

	test("a new chop's form goes above the list and says what its chop lacks", () => {
		const parts = editedParts(newForm, [saved], { rows: [row("Lint")], repository: REPO });
		expect(parts).toMatchObject({ formOpen: true, original: null, editedIndex: -1, editorOnTop: true });
		expect(parts.problem).not.toBeNull();
	});

	test("a changed chop's form takes its row's place and keeps what it changes", () => {
		const parts = editedParts(editForm, [saved], { rows: [row("Test"), row("Lint")], repository: REPO });
		expect(parts).toEqual({ formOpen: true, original: { name: "Lint", repository: REPO }, problem: null, editedIndex: 1, editorOnTop: false });
	});

	test("a delete asked for a chop of another repository's list goes above the list", () => {
		expect(editedParts(remove, [saved], { rows: [row("Lint")], repository: "/work/other" })).toMatchObject({ formOpen: false, editedIndex: -1, editorOnTop: true });
	});

	test("the rows split into favorites and the rest, and a drag after the rest's heading needs the rest empty", () => {
		const rows = [row("A", true), row("B")];
		const parts = rowParts(rows, null);
		expect(parts.favoriteRows.map(each => each.chop.name)).toEqual(["A"]);
		expect(parts.otherRows.map(each => each.chop.name)).toEqual(["B"]);
		expect(parts.dropAfterHeading).toBe(false);
		const toRest = { name: "A", place: { favorite: false, before: null } };
		expect(rowParts(rows, toRest).dropAfterHeading).toBe(false);
		expect(rowParts([row("A", true)], toRest).dropAfterHeading).toBe(true);
		expect(rowParts([row("A", true)], { name: "A", place: { favorite: true, before: null } }).dropAfterHeading).toBe(false);
	});

	test("while searching the rows are one list, best match first, with the favorites among them", () => {
		const parts = rowParts([row("B"), row("A", true)], null, true);
		expect(parts.favoriteRows).toEqual([]);
		expect(parts.otherRows.map(each => each.chop.name)).toEqual(["B", "A"]);
	});

	test("a row's class marks the chop dragged and where it would land", () => {
		const favoriteRows = [row("A", true), row("B", true)];
		const otherRows = [row("C")];
		const at = (favorite: boolean, before: string | null) => ({ favoriteRows, otherRows, drag: { name: "A", place: { favorite, before } } });
		expect(rowClass({ favoriteRows, otherRows, drag: null }, favoriteRows[0]!)).toBe("chops-panel-item");
		expect(rowClass(at(true, "b"), favoriteRows[0]!)).toBe("chops-panel-item dragging");
		expect(rowClass(at(true, "b"), favoriteRows[1]!)).toBe("chops-panel-item drop-before");
		expect(rowClass(at(true, null), favoriteRows[1]!)).toBe("chops-panel-item drop-after");
		expect(rowClass(at(false, null), otherRows[0]!)).toBe("chops-panel-item drop-after");
		expect(rowClass(at(false, null), favoriteRows[1]!)).toBe("chops-panel-item");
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
		expect(rowContextMenuAction(true, { name: "Lint", byKey: true }, "Lint")).toBe("none");
	});

	test("keeps the menu Shift+F10 opened on the same row", () => {
		expect(rowContextMenuAction(false, { name: "Lint", byKey: true }, "Lint")).toBe("keep");
	});

	test("opens the menu at the pointer otherwise", () => {
		expect(rowContextMenuAction(false, null, "Lint")).toBe("open");
		expect(rowContextMenuAction(false, { name: "Lint", byKey: false }, "Lint")).toBe("open");
		expect(rowContextMenuAction(false, { name: "Test", byKey: true }, "Lint")).toBe("open");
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
