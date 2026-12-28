import { describe, expect, test } from "bun:test";
import { blankChopForm } from "../src/mainview/chop-format";
import type { ChopsPanelModel } from "../src/mainview/chops-panel-format";
import { formEditing } from "../src/mainview/chops-panel-steps";
import { editedParts, offersEmptyNew, rowClass, rowContextMenuAction, rowKeyAction, saidText, underBox } from "../src/mainview/components/ChopsPanel";
import type { PersonalChop } from "../src/shared/chops";

type Editing = NonNullable<Parameters<typeof formEditing>[0]>;

const REPO = "/work/timber";
const repository = { path: REPO, name: "timber" };
const saved: PersonalChop = { name: "Lint", kind: "command", text: "bun run lint", description: "", agent: null, repository: REPO, sound: null };

const newForm: Editing = { mode: "new", repository, form: blankChopForm("command", REPO) };
const editForm: Editing = { mode: "edit", repository, target: { name: "Lint", repository: REPO }, form: { ...blankChopForm("command", REPO), name: "Lint", text: "bun run lint" }, at: "Lint" };
const view: Editing = { mode: "view", repository, name: "Test", at: "Test" };

describe("the chops panel's parts", () => {
	test("only a new chop's or a changed chop's form counts as a form", () => {
		expect(formEditing(null)).toBeNull();
		expect(formEditing(newForm)).toBe(newForm);
		expect(formEditing(editForm)).toBe(editForm);
		expect(formEditing(view)).toBeNull();
	});

	test("with nothing open there is no problem and nothing changed", () => {
		expect(editedParts(null, [saved])).toEqual({ original: null, problem: null });
		expect(editedParts(view, [saved])).toEqual({ original: null, problem: null });
	});

	test("a new chop's form says what its chop lacks, and a changed chop's keeps what it changes", () => {
		expect(editedParts(newForm, [saved])).toMatchObject({ original: null, problem: expect.any(String) });
		expect(editedParts(editForm, [saved])).toEqual({ original: { name: "Lint", repository: REPO }, problem: null });
	});

	test("a row's class marks the chop dragged and where a drag would land", () => {
		const drag = { key: "A", name: "A", place: { favorite: true, before: "b" } };
		const none = { drag: null, dropMark: null };
		expect(rowClass(none, "A")).toBe("chops-panel-item");
		expect(rowClass({ ...none, drag }, "A")).toBe("chops-panel-item dragging");
		expect(rowClass({ ...none, drag, dropMark: { key: "b", side: "before" } }, "B")).toBe("chops-panel-item drop-before");
		expect(rowClass({ ...none, drag, dropMark: { key: "B", side: "after" } }, "B")).toBe("chops-panel-item drop-after");
		expect(rowClass({ ...none, drag, dropMark: { heading: true } }, "B")).toBe("chops-panel-item");
	});

	test("the empty panel offers New chop only when nothing is read or blocked", () => {
		const model = (empty: string | null, reading = false) => ({ empty, reading }) as ChopsPanelModel;
		expect(offersEmptyNew({ model: model("None yet."), newBlocked: null })).toBe(true);
		expect(offersEmptyNew({ model: model(null), newBlocked: null })).toBe(false);
		expect(offersEmptyNew({ model: model("Reading.", true), newBlocked: null })).toBe(false);
		expect(offersEmptyNew({ model: model("None yet."), newBlocked: "Blocked." })).toBe(false);
	});

	test("the live region ends every other change with a no-break space, and says nothing until something is said", () => {
		expect(saidText({ text: "", odd: true })).toBe("");
		expect(saidText({ text: "Moved.", odd: true })).toBe("Moved.\u00a0");
		expect(saidText({ text: "Moved.", odd: false })).toBe("Moved.");
	});
});

describe("what a row does with a contextmenu event", () => {
	test("keeps the menu Shift+F10 opened on the same row", () => {
		expect(rowContextMenuAction({ key: "Lint", byKey: true }, "Lint")).toBe("keep");
	});

	test("opens the menu at the pointer otherwise", () => {
		expect(rowContextMenuAction(null, "Lint")).toBe("open");
		expect(rowContextMenuAction({ key: "Lint", byKey: false }, "Lint")).toBe("open");
		expect(rowContextMenuAction({ key: "Test", byKey: true }, "Lint")).toBe("open");
	});
});

describe("what a key on a row does", () => {
	test("a move step comes before the menu", () => {
		expect(rowKeyAction(-1, true)).toEqual({ kind: "step", step: -1 });
		expect(rowKeyAction(1, false)).toEqual({ kind: "step", step: 1 });
	});

	test("opens the menu on its key, and nothing on any other", () => {
		expect(rowKeyAction(0, true)).toEqual({ kind: "menu" });
		expect(rowKeyAction(0, false)).toEqual({ kind: "none" });
	});

	test("the menu goes under its control, or at the corner when the control is not drawn", () => {
		expect(underBox({ left: 12, bottom: 40 })).toEqual({ left: 12, top: 40 });
		expect(underBox(undefined)).toEqual({ left: 0, top: 0 });
	});
});
