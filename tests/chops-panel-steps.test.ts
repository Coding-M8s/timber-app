import { describe, expect, test } from "bun:test";
import { blankChopForm, chopDraftsOf, chopRenamesUndone, chopsSectionSave, editChopDraft } from "../src/mainview/chop-format";
import {
	type Editing, arrangementToSave, besideDeleted, chopOpening, chopRunRepository, chopSaveStep, customSoundOf, keyboardFree, moreStartsOpen, moreStartsOpenFor, openedFrom, plainRowKey, pressDrags, sameDrag, savedChopOrder, searchBoxKey, soundSaveSaid, startsSearch,
} from "../src/mainview/chops-panel-steps";
import type { ChopArrangements } from "../src/shared/chop-order";
import type { ListedChop, PersonalChop } from "../src/shared/chops";
import type { SavePreferencesResult } from "../src/shared/model";

const REPO = "/work/timber";
const repository = { path: REPO, name: "timber" };
const lint: PersonalChop = { name: "Lint", kind: "command", text: "bun run lint", description: "", agent: null, repository: REPO, sound: null };
const listed = (name: string, source: ListedChop["source"]) => ({ name, kind: "command", text: "x", description: "", agent: null, source, sound: null }) as ListedChop;

const newForm: Editing = { mode: "new", repository, form: blankChopForm("command", REPO) };
const editForm: Extract<Editing, { mode: "edit" }> = { mode: "edit", repository, target: { name: "Lint", repository: REPO }, form: { ...lint }, at: "Lint" };
const view: Editing = { mode: "view", repository, name: "Test", at: "recent\nTest" };

describe("opening a form or a view in the chops panel", () => {
	test("a changed chop's own sound file is the form's to go back to", () => {
		expect(customSoundOf(newForm)).toBeUndefined();
		expect(customSoundOf(editForm)).toBeUndefined();
		expect(customSoundOf({ ...editForm, form: { ...editForm.form, sound: { kind: "custom", path: "/sounds/ding.wav" } } })).toBe("/sounds/ding.wav");
	});

	test("More options starts open only with a description or a sound", () => {
		expect(moreStartsOpen(lint)).toBe(false);
		expect(moreStartsOpen({ ...lint, description: "Lints" })).toBe(true);
		expect(moreStartsOpen({ ...lint, sound: { kind: "bundled", name: "ping" } })).toBe(true);
	});

	test("More options of what opens goes by the form, or by the file's chop as listed", () => {
		const file = listed("Test", "repository-file");
		expect(moreStartsOpenFor(newForm, [])).toBe(false);
		expect(moreStartsOpenFor({ ...editForm, form: { ...editForm.form, description: "Lints" } }, [])).toBe(true);
		expect(moreStartsOpenFor(view, [file])).toBe(false);
		expect(moreStartsOpenFor(view, [{ ...file, description: "Tests" }])).toBe(true);
		expect(moreStartsOpenFor(view, [])).toBe(false);
	});

	test("after a delete the keyboard moves only when nothing else took it", () => {
		expect(keyboardFree("nothing", "Lint")).toBe(true);
		expect(keyboardFree({ row: "Lint" }, "Lint")).toBe(true);
		expect(keyboardFree({ row: "Test" }, "Lint")).toBe(false);
		expect(keyboardFree({ row: undefined }, "Lint")).toBe(false);
	});

	test("a chop from the repository file opens as a view, also while saves are blocked", () => {
		expect(chopOpening(listed("Test", "repository-file"), repository, "blocked", [])).toEqual({ mode: "view", repository, name: "Test", at: "Test" });
		expect(chopOpening(listed("Test", "repository-file"), repository, null, [], "recent\nTest")).toEqual(view);
	});

	test("the person's own chop opens in a form, and nothing opens while blocked or once it is gone", () => {
		const chop = listed("Lint", "personal-repository");
		expect(chopOpening(chop, repository, null, [lint])).toEqual(editForm);
		expect(chopOpening(chop, repository, "Your settings could not be read.", [lint])).toBeNull();
		expect(chopOpening(chop, repository, null, [])).toBeNull();
	});

	test("going back goes to the row it was opened from", () => {
		expect(openedFrom(editForm)).toEqual({ key: "Lint", name: "Lint" });
		expect(openedFrom(view)).toEqual({ key: "recent\nTest", name: "Test" });
		expect(openedFrom(newForm)).toBeNull();
	});

	test("once a chop is deleted the keyboard goes to the next one, else the one before, never to its other row", () => {
		const drawn = [["recent\nB", "B"], ["A", "A"], ["B", "B"]].map(([key, name]) => ({ key: key!, row: { chop: { name: name! } } }));
		expect(besideDeleted(drawn, "recent\nB", "B")).toEqual({ key: "A", name: "A" });
		expect(besideDeleted(drawn, "B", "B")).toEqual({ key: "A", name: "A" });
		expect(besideDeleted(drawn.slice(2), "B", "B")).toBeNull();
	});
});

describe("saving a chop from the panel", () => {
	const now = { saved: [lint], repositories: [{ path: REPO }] };

	test("a form with a problem says it as an alert", () => {
		expect(chopSaveStep(now, null, newForm as Extract<Editing, { mode: "new" }>)).toEqual({ ok: false, change: { tried: true } });
	});

	test("a chop for a repository that left the list is not saved", () => {
		const form = { ...newForm, form: { ...blankChopForm("command", "/work/gone"), name: "Build", text: "bun run build" } } as Extract<Editing, { mode: "new" }>;
		expect(chopSaveStep(now, null, form)).toEqual({ ok: false, change: { failure: "timber is no longer in the list. Choose Every repository, or cancel.", more: true } });
	});

	test("a good form gives the chops to save and the chop as saved", () => {
		const form = { ...newForm, form: { ...blankChopForm("command", null), name: "Build", text: "bun run build" } } as Extract<Editing, { mode: "new" }>;
		const step = chopSaveStep(now, null, form);
		expect(step.ok).toBe(true);
		if (!step.ok) return;
		expect(step.chops.map(chop => chop.name)).toEqual(["Lint", "Build"]);
		expect(step.chop.name).toBe("Build");
	});

	test("a renamed chop keeps its place and star in the order on screen; a new or unrenamed one saves no order", () => {
		const order: ChopArrangements = { [REPO]: { favorites: ["Lint"], rest: ["Test"] } };
		const check = { ...lint, name: "Check" };
		const renamed = savedChopOrder(order, { name: "Lint", repository: REPO }, [check], check);
		expect(renamed.renames).toEqual([{ repository: REPO, from: "Lint", to: "Check" }]);
		expect(renamed.renamed?.[REPO]).toEqual({ favorites: ["Check"], rest: ["Test"] });
		expect(savedChopOrder(order, null, [check], check)).toEqual({ renames: [], renamed: null });
		expect(savedChopOrder(order, { name: "Lint", repository: REPO }, [lint], lint)).toEqual({ renames: [], renamed: null });
	});

	test("a move saves the listed arrangement under the new names of a chop renamed but not read again", () => {
		const arrangement = { favorites: ["Lint"], rest: ["Test"] };
		expect(arrangementToSave(arrangement, REPO, [])).toBe(arrangement);
		expect(arrangementToSave(arrangement, REPO, [{ repository: REPO, from: "Lint", to: "Check" }])).toEqual({ favorites: ["Check"], rest: ["Test"] });
	});
});

describe("the panel's drag, sound, and run steps", () => {
	test("a drag landing where it did is the same drag", () => {
		const drag = { key: "Lint", name: "Lint", place: { favorite: true, before: "Test" } };
		expect(sameDrag(drag, { key: "Lint", name: "Lint", place: { favorite: true, before: "Test" } })).toBe(true);
		expect(sameDrag(null, drag)).toBe(false);
		expect(sameDrag(drag, { ...drag, key: "Test", name: "Test" })).toBe(false);
		expect(sameDrag(drag, { key: "Lint", name: "Lint", place: { favorite: false, before: "Test" } })).toBe(false);
		expect(sameDrag(drag, { key: "Lint", name: "Lint", place: { favorite: true, before: null } })).toBe(false);
		expect(sameDrag(drag, { ...drag, place: null })).toBe(false);
		expect(sameDrag({ ...drag, place: null }, { ...drag, place: null })).toBe(true);
	});

	test("a sound save's failure is said only in the view it was saved from", () => {
		const failed = { outcome: "failed", message: "disk full" } as const;
		expect(soundSaveSaid(failed, true)).toEqual({ soundProblem: "Not saved: disk full" });
		expect(soundSaveSaid(failed, false)).toEqual({});
		expect(soundSaveSaid({ outcome: "saved" } as SavePreferencesResult, true)).toEqual({});
	});

	test("a chop runs on a first click in the listed repository, not while a session starts", () => {
		expect(chopRunRepository({ blocked: null }, REPO, 1)).toBe(REPO);
		expect(chopRunRepository({ blocked: null }, REPO, 2)).toBeNull();
		expect(chopRunRepository({ blocked: "A session is starting." }, REPO, 1)).toBeNull();
		expect(chopRunRepository({ blocked: null }, null, 1)).toBeNull();
	});
});

describe("Save in Settings, Chops", () => {
	const saved: PersonalChop[] = [lint, { ...lint, name: "Test", text: "bun test" }];
	const order: ChopArrangements = { [REPO]: { favorites: ["Lint"], rest: ["Test"] } };

	test("a renamed row sends the order on screen with its new name, and the renames it makes", () => {
		const savedDrafts = chopDraftsOf(saved);
		const drafts = editChopDraft(savedDrafts, savedDrafts[0]!.key, { name: "Check" });
		const pending = { chops: [{ ...lint, name: "Check" }, saved[1]!] };
		const { change, renames } = chopsSectionSave(pending, order, saved, savedDrafts, drafts);
		expect(renames).toEqual([{ repository: REPO, from: "Lint", to: "Check" }]);
		expect(change).toEqual({ ...pending, chopOrder: { [REPO]: { favorites: ["Check"], rest: ["Test"] } } });
	});

	test("with no rows to save, or a rename the order does not hold, only the change is sent", () => {
		const savedDrafts = chopDraftsOf(saved);
		const switchOnly: { useChops?: boolean; chops?: PersonalChop[] } = { useChops: false };
		expect(chopsSectionSave(switchOnly, order, saved, savedDrafts, savedDrafts)).toEqual({ change: { useChops: false }, renames: [] });
		const drafts = editChopDraft(savedDrafts, savedDrafts[0]!.key, { name: "Check" });
		const pending = { chops: [{ ...lint, name: "Check" }, saved[1]!] };
		const { change, renames } = chopsSectionSave(pending, {}, saved, savedDrafts, drafts);
		expect(renames).toHaveLength(1);
		expect(change).toEqual(pending);
		// Its place among the recent chops goes with it, and a deleted one's goes away.
		expect(chopsSectionSave(pending, {}, saved, savedDrafts, drafts, { [REPO]: ["Lint", "Test"] }).change).toEqual({ ...pending, recentChops: { [REPO]: ["Check", "Test"] } });
		expect(chopsSectionSave({ chops: [saved[1]!] }, {}, saved, savedDrafts, savedDrafts.slice(1), { [REPO]: ["Lint", "Test"] }).change).toMatchObject({ recentChops: { [REPO]: ["Test"] } });
	});

	test("renames count as undone only when the chops saved now are not the ones sent", () => {
		const rename = [{ repository: REPO, from: "Lint", to: "Check" }];
		expect(chopRenamesUndone(rename, saved, { chops: saved })).toBe(false);
		expect(chopRenamesUndone(rename, saved, { chops: [lint] })).toBe(true);
		expect(chopRenamesUndone(rename, saved, {})).toBe(true);
		expect(chopRenamesUndone([], saved, { chops: [lint] })).toBe(false);
	});
});

describe("a press and a key on a row (issue 1451)", () => {
	test("a row drags by the main button of a mouse or a pen, not by a finger, from its buttons, or while chops cannot be saved", () => {
		expect(pressDrags({ button: 0, pointerType: "mouse" }, false, false)).toBe(true);
		expect(pressDrags({ button: 0, pointerType: "pen" }, false, false)).toBe(true);
		expect(pressDrags({ button: 2, pointerType: "mouse" }, false, false)).toBe(false);
		expect(pressDrags({ button: 0, pointerType: "touch" }, false, false)).toBe(false);
		expect(pressDrags({ button: 0, pointerType: "mouse" }, true, false)).toBe(false);
		expect(pressDrags({ button: 0, pointerType: "mouse" }, false, true)).toBe(false);
	});

	test("Space shows the card, Enter runs once however long it is held, and a key with a modifier is not the row's", () => {
		const press = (key: string, more = {}) => plainRowKey({ key, repeat: false, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...more });
		expect([press(" "), press("Enter"), press("Enter", { repeat: true }), press("ArrowDown")]).toEqual(["card", "run", "nothing", "move"]);
		for (const modifier of ["altKey", "ctrlKey", "metaKey", "shiftKey"]) expect(press("Enter", { [modifier]: true })).toBe("nothing");
	});

	test("in the search box the arrows pick, Enter runs once however long it is held, and with nothing typed only Down leaves it", () => {
		const press = (key: string, searching: boolean, more = {}) => searchBoxKey({ key, repeat: false, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...more }, searching);
		expect([press("ArrowDown", true), press("ArrowUp", true), press("Enter", true), press("Enter", true, { repeat: true })]).toEqual(["next", "previous", "run", "nothing"]);
		expect([press("ArrowDown", false), press("ArrowUp", false), press("Enter", false)]).toEqual(["list", "nothing", "nothing"]);
		for (const key of ["a", " ", "Home", "End", "ArrowLeft", "Escape"]) expect(press(key, true)).toBe("nothing");
		for (const modifier of ["altKey", "ctrlKey", "metaKey", "shiftKey"]) expect(press("Enter", true, { [modifier]: true })).toBe("nothing");
	});

	test("a character typed on the list starts a search, also a capital or one AltGr makes; Space, a shortcut, and a key with a name do not", () => {
		const starts = (key: string, more = {}, how = {}) => startsSearch({ key, altKey: false, ctrlKey: false, metaKey: false, ...more }, { taken: false, altGraph: false, ...how });
		expect([starts("d"), starts("D"), starts("5"), starts("ł", { altKey: true, ctrlKey: true }, { altGraph: true })]).toEqual([true, true, true, true]);
		expect([starts(" "), starts("Enter"), starts("Dead"), starts("F2")]).toEqual([false, false, false, false]);
		for (const modifier of ["altKey", "ctrlKey", "metaKey"]) expect(starts("d", { [modifier]: true })).toBe(false);
		expect(starts("d", {}, { taken: true })).toBe(false);
	});
});
