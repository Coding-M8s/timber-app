import { describe, expect, test } from "bun:test";
import { type FileSelection, NO_SELECTION, describeSelection, filesActions, keyFiles, rowFiles, sameAction, selectBy, selectFile, selectionKey, settleSelection } from "../src/mainview/changes-selection";
import { fileMenu } from "../src/mainview/components/changes-file-menu-parts";
import { rowKeyWrite } from "../src/mainview/components/changes-list-parts";
import { chooseFromFileMenu } from "../src/mainview/components/ChangesFileMenu";
import type { FileMenuId } from "../src/mainview/components/changes-file-menu-parts";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { samplePatch } from "../src/mainview/engine/mock-file-changes";
import { createAppStore } from "../src/mainview/store/store";
import type { FileChange } from "../src/shared/file-changes";

/** The rules of selecting several changed files (issue 1606), as VS Code's list has them. */

const ORDER = ["a", "b", "c", "d", "e"];
const now = (more: Partial<FileSelection>): FileSelection => ({ ...NO_SELECTION, ...more });
const sorted = (selection: FileSelection) => [...selection.keys].sort().join("");

describe("clicks with a modifier", () => {
	test("Ctrl, or Cmd on a Mac, adds and removes; Shift takes a range; a plain click selects nothing", () => {
		const keys = { shiftKey: false, ctrlKey: false, metaKey: false };
		expect(selectBy(keys, false)).toBeNull();
		expect(selectBy({ ...keys, ctrlKey: true }, false)).toBe("toggle");
		expect(selectBy({ ...keys, ctrlKey: true }, true)).toBeNull();
		expect(selectBy({ ...keys, metaKey: true }, true)).toBe("toggle");
		expect(selectBy({ ...keys, shiftKey: true }, false)).toBe("range");
	});

	test("Ctrl+click starts from the open file, which is the one marked, unless the filter hides it", () => {
		expect(sorted(selectFile(now({ open: "a" }), ORDER, "c", "toggle"))).toBe("ac");
		expect(sorted(selectFile(now({ open: "hidden" }), ORDER, "c", "toggle"))).toBe("c");
		expect(sorted(selectFile(now({}), ORDER, "c", "toggle"))).toBe("c");
	});

	test("Ctrl+click on a selected file takes it out", () => {
		expect(sorted(selectFile(now({ keys: ["a", "c"] }), ORDER, "a", "toggle"))).toBe("c");
	});

	test("Shift+click takes the files from the last one clicked, in either direction, and again from the same one", () => {
		const down = selectFile(now({ anchor: "c" }), ORDER, "e", "range");
		expect(sorted(down)).toBe("cde");
		// The range is replaced, not added to.
		expect(sorted(selectFile(down, ORDER, "b", "range"))).toBe("bc");
	});

	test("Shift+click starts at the open file when nothing was clicked, and at the clicked one when none is open", () => {
		expect(sorted(selectFile(now({ open: "b" }), ORDER, "d", "range"))).toBe("bcd");
		expect(sorted(selectFile(now({}), ORDER, "d", "range"))).toBe("d");
	});

	test("a range leaves a file selected apart from it", () => {
		const apart = selectFile(now({ keys: ["a"] }), ORDER, "d", "toggle");
		expect(sorted(selectFile(apart, ORDER, "e", "range"))).toBe("ade");
	});
});

describe("the list read again", () => {
	test("files still listed stay selected, the others go, and nothing changed is the same object", () => {
		const selection = now({ keys: ["a", "b"], anchor: "b", open: "a" });
		expect(settleSelection(selection, ORDER, "a")).toBe(selection);
		expect(settleSelection(selection, null, "a")).toBe(selection);
		expect(settleSelection(selection, ["b", "c"], "a")).toEqual({ keys: ["b"], anchor: "b", open: "a" });
		expect(settleSelection(selection, [], "a").keys).toEqual([]);
	});

	test("another diff opened starts the next range there", () => {
		expect(settleSelection(now({ anchor: "b", open: "b" }), ORDER, "d")).toEqual({ keys: [], anchor: null, open: "d" });
	});
});

test("the keys that select: Ctrl+A, Ctrl+Space, Shift with a moving key, and Escape only with a selection", () => {
	const key = (name: string, more: Partial<Record<"altKey" | "shiftKey" | "ctrlKey" | "metaKey", boolean>> = {}) => ({ key: name, altKey: false, shiftKey: false, ctrlKey: false, metaKey: false, ...more });
	expect(selectionKey(key("a", { ctrlKey: true }), false, false)).toBe("all");
	expect(selectionKey(key("a", { metaKey: true }), true, false)).toBe("all");
	expect(selectionKey(key("a", { ctrlKey: true }), true, false)).toBeNull();
	expect(selectionKey(key(" ", { ctrlKey: true }), false, false)).toBe("toggle");
	expect(selectionKey(key("ArrowDown", { shiftKey: true }), false, false)).toBe("extend");
	expect(selectionKey(key("End", { shiftKey: true }), false, false)).toBe("extend");
	expect(selectionKey(key("ArrowDown"), false, true)).toBeNull();
	expect(selectionKey(key("ArrowDown", { altKey: true, shiftKey: true }), false, true)).toBeNull();
	expect(selectionKey(key("ArrowDown", { ctrlKey: true }), false, true)).toBeNull();
	expect(selectionKey(key("Escape"), false, true)).toBe("clear");
	expect(selectionKey(key("Escape"), false, false)).toBeNull();
	expect(selectionKey(key(" "), false, true)).toBeNull();
});

const change = (area: FileChange["area"], path: string): FileChange => ({ area, kind: area === "untracked" ? "untracked" : area === "conflicted" ? "conflicted" : "modified", path, previousPath: null, added: null, removed: null, version: "" });
const CONFLICT = change("conflicted", "src/rates.ts");
const STAGED = change("staged", "src/rules.ts");
const UNSTAGED = change("unstaged", "src/rules.ts");
const TOTAL = change("unstaged", "src/total.ts");
const NEW = change("untracked", "notes/todo.md");
const NESTED = change("untracked", "nested/");
const ALL = [CONFLICT, STAGED, UNSTAGED, TOTAL, NEW, NESTED];

describe("what the selected files take", () => {
	test("a row's button and menu take the selection only from a selected row; the same path in another group is another file", () => {
		expect(rowFiles([STAGED, NEW], STAGED)).toEqual([STAGED, NEW]);
		expect(rowFiles([STAGED, NEW], UNSTAGED)).toEqual([UNSTAGED]);
		expect(rowFiles([], NEW)).toEqual([NEW]);
	});

	test("a key takes the selection wherever the keyboard is, its own file first", () => {
		expect(keyFiles([], NEW)).toEqual([NEW]);
		expect(keyFiles([STAGED, NEW], NEW)).toEqual([NEW, STAGED]);
		expect(keyFiles([STAGED, NEW], TOTAL)).toEqual([STAGED, NEW]);
	});

	test("each action leaves out what it cannot take: conflicts are only marked resolved, a nested repository has none", () => {
		const actions = filesActions(ALL, true);
		expect(actions.stage).toEqual([UNSTAGED, TOTAL, NEW]);
		expect(actions.unstage).toEqual([STAGED]);
		expect(actions.resolve).toEqual([CONFLICT]);
		expect(actions.discard).toEqual([STAGED, UNSTAGED, TOTAL, NEW]);
		expect(filesActions(ALL, false).discard).toEqual([UNSTAGED, TOTAL, NEW]);
		expect(sameAction(ALL, TOTAL)).toEqual([UNSTAGED, TOTAL, NEW]);
		expect(sameAction(ALL, NESTED)).toEqual([]);
	});

	test("the selection is spoken", () => {
		expect([0, 1, 3].map(describeSelection)).toEqual(["", "1 file selected", "3 files selected"]);
	});
});

describe("the menu of files", () => {
	const labels = (files: FileChange[]) => fileMenu(files, { hasCommit: true, files: ALL }).items.map(item => item.label);

	test("Stash can run with no conflict and a commit, and says why not otherwise", () => {
		const stash = (files: FileChange[], hasCommit: boolean) => fileMenu([TOTAL], { hasCommit, files }).items.find(item => item.id === "stash");
		expect(stash([TOTAL], true)).toMatchObject({ disabled: false, note: null });
		expect(stash([TOTAL, CONFLICT], true)).toMatchObject({ disabled: true, note: "Git cannot stash while a file is in conflict. Resolve the conflicts first." });
		expect(stash([TOTAL], false)).toMatchObject({ disabled: true, note: "Git cannot stash before the first commit." });
	});

	test("one file's own menu", () => {
		expect(labels([TOTAL])).toEqual(["Open diff", "Stage", "Stash…", "Discard…"]);
		expect(labels([STAGED])).toEqual(["Open diff", "Unstage", "Stash…", "Discard…"]);
		// The list these are read from has a conflict, so Stash is there and says why it cannot run.
		expect(labels([CONFLICT])).toEqual(["Open diff", "Mark resolved", "Stash…"]);
		expect(labels([NESTED])).toEqual(["Open diff"]);
		expect(fileMenu([TOTAL], { hasCommit: true, files: ALL }).label).toBe("Actions for src/total.ts");
	});

	test("the selected files' menu says how many files each entry takes, and its tooltip every command", () => {
		const menu = fileMenu(ALL, { hasCommit: true, files: ALL });
		expect(menu.label).toBe("Actions for 6 files");
		expect(menu.items.map(item => item.label)).toEqual(["Stage 3 files", "Unstage 1 file", "Mark 1 file resolved", "Stash 5 files…", "Discard 4 files…", "Clear selection"]);
		expect(menu.items.find(item => item.id === "stage")?.tooltip).toBe("Runs git add -- src/rules.ts src/total.ts notes/todo.md");
		expect(menu.items.find(item => item.id === "discard")?.tooltip)
			.toBe("Runs git restore --worktree -- src/rules.ts src/total.ts, then git clean -f -- notes/todo.md, then git restore --staged --worktree --source=HEAD -- src/rules.ts");
	});
});

test("Space takes the files with the first one's action, Delete those that can be discarded, and other keys nothing", () => {
	const key = (name: string, shiftKey = false) => ({ key: name, altKey: false, ctrlKey: false, metaKey: false, shiftKey });
	expect(rowKeyWrite(key(" "), [TOTAL, STAGED, NEW], true)).toEqual({ action: "stage", files: [TOTAL, NEW] });
	expect(rowKeyWrite(key(" "), [STAGED, TOTAL], true)).toEqual({ action: "unstage", files: [STAGED] });
	expect(rowKeyWrite(key("Delete"), [CONFLICT, STAGED, NEW], true)).toEqual({ action: "discard", files: [STAGED, NEW] });
	expect(rowKeyWrite(key("Delete"), [CONFLICT], true)).toBeNull();
	expect(rowKeyWrite(key(" "), [NESTED], true)).toBeNull();
	expect(rowKeyWrite(key("Enter"), [TOTAL], true)).toBeNull();
	expect(rowKeyWrite(key(" ", true), [TOTAL], true)).toBeNull();
});

test("each entry of the menu does what it says to the files it can take", async () => {
	const settle = async () => {
		for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
	};
	const feature = sampleRepositories[0]!.worktrees[1]!;
	/** Choose `id` for all the files of a fresh list; what ran, what was asked, and whether the selection was cleared. */
	const choose = async (id: FileMenuId, files: readonly FileChange[] = ALL) => {
		const engine = createMockEngine();
		engine.setFileChanges(feature.path, ALL.map(file => ({ change: file, patch: samplePatch(file.path) })));
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		store.select(feature.id);
		store.showSidePanel("changes");
		await store.readChanges(sampleRepositories[0]!.path, feature.id);
		let cleared = false;
		chooseFromFileMenu(store, store.getState().changes!, files, id, () => {
			cleared = true;
		});
		await settle();
		const { dialog, changes } = store.getState();
		return { ran: engine.indexWrites().map(write => write.command), asked: dialog?.kind === "discard-files" ? dialog.files.map(file => file.area) : null, open: changes?.selected?.path ?? null, cleared };
	};
	const nothing = { ran: [], asked: null, open: null, cleared: false };
	expect(await choose("stage")).toEqual({ ...nothing, ran: ["git add -- src/rules.ts src/total.ts notes/todo.md"] });
	expect(await choose("unstage")).toEqual({ ...nothing, ran: ["git restore --staged -- src/rules.ts"] });
	expect(await choose("resolve")).toEqual({ ...nothing, ran: ["git add -- src/rates.ts"] });
	expect(await choose("discard")).toEqual({ ...nothing, asked: ["staged", "unstaged", "unstaged", "untracked"] });
	expect(await choose("clear")).toEqual({ ...nothing, cleared: true });
	expect(await choose("open", [TOTAL])).toEqual({ ...nothing, open: "src/total.ts" });
	// Nothing to stage: nothing is sent.
	expect(await choose("stage", [STAGED])).toEqual(nothing);
});
