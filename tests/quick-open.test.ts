import { describe, expect, test } from "bun:test";
import { quickOpenStep } from "../src/mainview/components/quick-open-parts";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { NO_WORKTREE_SELECTED, paletteEntries } from "../src/mainview/palette";
import {
	QUICK_OPEN_LIMIT, describeQuickOpenRow, findFiles, parseQuickOpenQuery, quickOpenBlockedReason, quickOpenModel, quickOpenRowClass, takesQuickOpenKey,
} from "../src/mainview/quick-open-format";
import { terminalLeavesToApp } from "../src/mainview/terminal-app-keys";
import { createAppStore } from "../src/mainview/store/store";
import { type ListedFile, MAX_QUICK_OPEN_FILES } from "../src/shared/worktree-file-list";

/**
 * Quick open without a window: reading a query, ranking the files, what
 * the box says, when Ctrl+P is taken, and the store opening a file at a
 * line. The box itself is tried in a real browser (quick-open-browser.test.ts).
 */

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};
const FEATURE = sampleRepositories[0]!.worktrees[1]!;
const key = (key: string, modifiers: Partial<Record<"ctrlKey" | "shiftKey" | "metaKey" | "altKey", boolean>> = {}) =>
	({ type: "keydown", key, ctrlKey: false, shiftKey: false, metaKey: false, altKey: false, ...modifiers });
const CTRL_P = key("p", { ctrlKey: true });
const files = (...paths: string[]): ListedFile[] => paths.map(path => ({ path, ignored: path.startsWith("node_modules/") }));
const paths = (rows: { path: string }[]) => rows.map(row => row.path);

async function startedStore() {
	const engine = createMockEngine();
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	return { engine, store };
}

describe("reading a query", () => {
	test("a query ending in :line, or :line:column, opens there, and the rest is searched", () => {
		expect(parseQuickOpenQuery("store.ts")).toEqual({ search: "store.ts", at: null });
		expect(parseQuickOpenQuery(" store.ts:120 ")).toEqual({ search: "store.ts", at: { line: 120, column: null } });
		expect(parseQuickOpenQuery("src/store.ts:120:5")).toEqual({ search: "src/store.ts", at: { line: 120, column: 5 } });
		// Typed as far as the colon of a column: still the line.
		expect(parseQuickOpenQuery("store.ts:120:")).toEqual({ search: "store.ts", at: { line: 120, column: null } });
		expect(parseQuickOpenQuery(":12")).toEqual({ search: "", at: { line: 12, column: null } });
	});

	test("a line of 0 is no place, and a colon without digits is part of the search", () => {
		expect(parseQuickOpenQuery("store.ts:0")).toEqual({ search: "store.ts", at: null });
		expect(parseQuickOpenQuery("store.ts:4:0")).toEqual({ search: "store.ts", at: { line: 4, column: null } });
		expect(parseQuickOpenQuery("C:")).toEqual({ search: "C:", at: null });
		expect(parseQuickOpenQuery("a:b")).toEqual({ search: "a:b", at: null });
	});
});

describe("finding a file", () => {
	const listed = files("README.md", "docs/plan.md", "src/mainview/palette.ts", "src/mainview/store/store.ts", "src/shared/store-format.ts", "tests/store.test.ts", "node_modules/store/index.js");

	test("with nothing typed, the files in the listing's order, at most the limit", () => {
		expect(paths(findFiles(listed, ""))).toEqual(paths(listed));
		const many = files(...Array.from({ length: 80 }, (_, index) => `f${index}.ts`));
		expect(findFiles(many, "").length).toBe(QUICK_OPEN_LIMIT);
		expect(findFiles(many, "f").length).toBe(QUICK_OPEN_LIMIT);
	});

	test("a file whose name has the letters comes before one whose folder has them, and an ignored one after the rest", () => {
		expect(paths(findFiles(listed, "store"))).toEqual(["src/mainview/store/store.ts", "tests/store.test.ts", "src/shared/store-format.ts", "node_modules/store/index.js"]);
	});

	test("letters scattered through a name are found, case and spaces ignored, and marked in the name", () => {
		const [row] = findFiles(listed, "PAL ts");
		expect(row).toMatchObject({ path: "src/mainview/palette.ts", name: "palette.ts", folder: "src/mainview", folderPositions: [] });
		expect(row!.namePositions).toEqual([0, 1, 2, 4, 9]);
	});

	test("a query with a slash is matched against the whole path, marked in the folder and the name", () => {
		const [row] = findFiles(listed, "view/pal");
		expect(row!.path).toBe("src/mainview/palette.ts");
		expect(row!.folderPositions).toEqual([8, 9, 10, 11]);
		expect(row!.namePositions).toEqual([0, 1, 2]);
	});

	test("a file at the top has no folder, and nothing matching finds nothing", () => {
		expect(findFiles(listed, "readme")[0]).toMatchObject({ name: "README.md", folder: "", namePositions: [0, 1, 2, 3, 4, 5] });
		expect(findFiles(listed, "zzz")).toEqual([]);
	});

	test("ties go to the shorter path", () => {
		expect(paths(findFiles(files("a/b/c/app.ts", "app.ts", "x/app.ts"), "app.ts"))).toEqual(["app.ts", "x/app.ts", "a/b/c/app.ts"]);
	});
});

describe("what quick open says", () => {
	test("while listing, after a failure, with no files, and with no match", () => {
		expect(quickOpenModel({ outcome: "listing" }, "", "feat/x").empty).toBe("Listing the files of feat/x...");
		expect(quickOpenModel({ outcome: "failed", message: "Git could not list the files." }, "", "feat/x").empty).toBe("Git could not list the files.");
		expect(quickOpenModel({ outcome: "listed", files: [], complete: true }, "", "feat/x").empty).toBe("feat/x has no files.");
		expect(quickOpenModel({ outcome: "listed", files: files("a.ts"), complete: true }, "zz:4", "feat/x")).toMatchObject({ rows: [], empty: `No files match "zz".`, at: { line: 4, column: null } });
	});

	test("a cut listing says only the first files are searched", () => {
		expect(quickOpenModel({ outcome: "listed", files: files("a.ts"), complete: false }, "", "feat/x").note).toBe(`Only the first ${MAX_QUICK_OPEN_FILES.toLocaleString("en-US")} files are searched.`);
		expect(quickOpenModel({ outcome: "listed", files: files("a.ts"), complete: true }, "", "feat/x").note).toBeNull();
	});

	test("the footer says where Enter opens the file", () => {
		const [row] = findFiles(files("src/a.ts"), "a");
		expect(describeQuickOpenRow(row, null)).toBe("Enter opens src/a.ts.");
		expect(describeQuickOpenRow(row, { line: 12, column: null })).toBe("Enter opens src/a.ts at line 12.");
		expect(describeQuickOpenRow(row, { line: 12, column: 3 })).toBe("Enter opens src/a.ts at line 12, column 3.");
		expect(describeQuickOpenRow(undefined, null)).toBe("");
	});

	test("a row is marked when highlighted, and when Git ignores its file", () => {
		const [row] = findFiles(files("src/a.ts"), "a");
		expect(quickOpenRowClass(row!, false)).toBe("palette-row quick-open-row");
		expect(quickOpenRowClass(row!, true)).toBe("palette-row quick-open-row active");
		expect(quickOpenRowClass({ ...row!, ignored: true }, true)).toBe("palette-row quick-open-row active ignored");
	});
});

describe("the files opened lately", () => {
	const listed = { outcome: "listed" as const, files: files("README.md", "docs/plan.md", "src/app.ts", "src/palette.ts"), complete: true };
	const recorded = (store: ReturnType<typeof createAppStore>) => store.getState().layout.recentFiles;

	test("with nothing typed they head the list, newest first, and a gone one is not shown", () => {
		const model = quickOpenModel(listed, "", "feat/x", ["src/palette.ts", "gone.ts", "docs/plan.md"]);
		expect(paths(model.rows)).toEqual(["src/palette.ts", "docs/plan.md", "README.md", "src/app.ts"]);
		expect(model.recentRows).toBe(2);
		// A line to go to is nothing typed too.
		expect(quickOpenModel(listed, ":12", "feat/x", ["src/app.ts"])).toMatchObject({ recentRows: 1, at: { line: 12, column: null } });
		expect(quickOpenModel(listed, "", "feat/x", ["gone.ts"]).recentRows).toBe(0);
		expect(quickOpenModel(listed, "", "feat/x").recentRows).toBe(0);
	});

	test("while typing the recent matches come first, with no heading", () => {
		expect(paths(quickOpenModel(listed, "p", "feat/x").rows)[0]).not.toBe("src/app.ts");
		const model = quickOpenModel(listed, "p", "feat/x", ["src/app.ts", "README.md"]);
		expect(paths(model.rows)[0]).toBe("src/app.ts");
		expect(paths(model.rows)).not.toContain("README.md");
		expect(model.recentRows).toBe(0);
	});

	test("opening a file of the worktree records it, and it is there after a restart", async () => {
		const { engine, store } = await startedStore();
		store.select(FEATURE.id);
		store.openFile(FEATURE.id, "README.md");
		store.openFile(FEATURE.id, `${FEATURE.path}/report.txt`);
		// Open already: it is still the one opened last.
		store.openFile(FEATURE.id, "README.md");
		// Outside the worktree: not one of its files.
		store.openFile(FEATURE.id, "/etc/hosts");
		await settle();
		expect(recorded(store)).toEqual([[FEATURE.path, ["README.md", "report.txt"]]]);

		const again = createAppStore(engine, () => () => {});
		again.start();
		await settle();
		expect(recorded(again)).toEqual([[FEATURE.path, ["README.md", "report.txt"]]]);
	});

	test("a file opened before the saved layout was read saves nothing over it", async () => {
		const engine = createMockEngine();
		engine.loadLayout = () => new Promise<never>(() => {});
		let saves = 0;
		engine.saveLayout = async () => {
			saves += 1;
			return { outcome: "saved" };
		};
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		store.select(FEATURE.id);
		store.openFile(FEATURE.id, "README.md");
		await settle();
		expect(recorded(store)).toEqual([]);
		expect(saves).toBe(0);
	});
});

describe("the keys in quick open's box", () => {
	test("Enter alone opens, once for a held key, and not while an input method composes", () => {
		expect(quickOpenStep(key("Enter"), "a", 3, 0)).toEqual({ kind: "open" });
		expect(quickOpenStep({ ...key("Enter"), repeat: true }, "a", 3, 0)).toBeNull();
		expect(quickOpenStep({ ...key("Enter"), isComposing: true }, "a", 3, 0)).toBeNull();
		expect(quickOpenStep(key("Enter", { shiftKey: true }), "a", 3, 0)).toBeNull();
		expect(quickOpenStep(key("Enter", { ctrlKey: true }), "a", 3, 0)).toBeNull();
	});

	test("the arrows move the highlight; Home and End move the caret until the box is empty", () => {
		expect(quickOpenStep(key("ArrowDown"), "a", 3, 0)).toEqual({ kind: "move", index: 1 });
		expect(quickOpenStep(key("ArrowUp"), "a", 3, 0)).toEqual({ kind: "move", index: 2 });
		expect(quickOpenStep(key("End"), "a", 3, 0)).toBeNull();
		expect(quickOpenStep(key("End"), "", 3, 0)).toEqual({ kind: "move", index: 2 });
		expect(quickOpenStep(key("x"), "a", 3, 0)).toBeNull();
	});
});

describe("the quick open shortcut and the store", () => {
	test("Ctrl+P is taken only with a worktree selected and no other dialog open, and then from a terminal too", async () => {
		const { store } = await startedStore();
		const none = { ...store.getState(), selection: null };
		expect(quickOpenBlockedReason(none)).toBe(NO_WORKTREE_SELECTED);
		expect(takesQuickOpenKey(CTRL_P, none, false)).toBe(false);
		expect(terminalLeavesToApp(CTRL_P, none, false)).toBe(false);
		// Its folder gone: a shell keeps the key.
		const gone = { ...store.getState(), selection: { repository: sampleRepositories[0]!.path, worktree: FEATURE.id } };
		const missing = { ...gone, repositories: gone.repositories.map(repository => ({ ...repository, worktrees: repository.worktrees.map(worktree => worktree.id === FEATURE.id ? { ...worktree, pathExists: false } : worktree) })) };
		expect(quickOpenBlockedReason(missing)).toBe(`The folder of ${FEATURE.branch} is missing.`);
		expect(takesQuickOpenKey(CTRL_P, missing, false)).toBe(false);
		store.select(FEATURE.id);
		expect(takesQuickOpenKey(CTRL_P, store.getState(), false)).toBe(true);
		expect(terminalLeavesToApp(CTRL_P, store.getState(), false)).toBe(true);
		// On macOS it is Cmd+P, and the program in a terminal keeps Ctrl+P.
		expect(takesQuickOpenKey(key("p", { metaKey: true }), store.getState(), true)).toBe(true);
		expect(takesQuickOpenKey(CTRL_P, store.getState(), true)).toBe(false);
		store.openDialog({ kind: "settings" });
		expect(takesQuickOpenKey(CTRL_P, store.getState(), false)).toBe(false);
	});

	test("toggleQuickOpen opens it over the selected worktree and closes it again; nothing opens with another dialog open", async () => {
		const { store } = await startedStore();
		store.select(FEATURE.id);
		store.toggleQuickOpen();
		expect(store.getState().dialog).toEqual({ kind: "quick-open", worktree: FEATURE.id });
		expect(takesQuickOpenKey(CTRL_P, store.getState(), false)).toBe(true);
		store.toggleQuickOpen();
		expect(store.getState().dialog).toBeNull();
		store.openDialog({ kind: "settings" });
		store.toggleQuickOpen();
		expect(store.getState().dialog?.kind).toBe("settings");
	});

	test("lists the worktree's files, the ignored ones while Show ignored files is on, as it is by default", async () => {
		const { store } = await startedStore();
		const listed = async () => {
			const answer = await store.listWorktreeFiles(FEATURE.id);
			return answer.outcome === "listed" ? answer.files.map(file => file.path) : [answer.message];
		};
		expect(await listed()).toContain("report.txt");
		expect((await listed()).slice(-2)).toEqual(["debug.log", "node_modules/left-pad/index.js"]);
		await store.savePreferences({ showIgnoredFiles: false });
		expect(await listed()).not.toContain("debug.log");
		expect(await listed()).toContain("report.txt");
		expect(await store.listWorktreeFiles("no such worktree")).toMatchObject({ outcome: "not-listed" });
	});

	test("the palette lists it with its key, and says why it cannot run with no worktree selected", async () => {
		const { store } = await startedStore();
		const entry = () => paletteEntries(store.getState(), false).find(candidate => candidate.id === "action:quick-open");
		const none = paletteEntries({ ...store.getState(), selection: null }, false).find(candidate => candidate.id === "action:quick-open");
		expect(none).toMatchObject({ label: "Quick open a file", disabledReason: NO_WORKTREE_SELECTED, shortcut: "Ctrl+P" });
		store.select(FEATURE.id);
		expect(entry()).toMatchObject({ disabledReason: null, shortcut: "Ctrl+P", action: { kind: "dialog", request: { kind: "quick-open", worktree: FEATURE.id } } });
		expect(paletteEntries(store.getState(), true).find(candidate => candidate.id === "action:quick-open")?.shortcut).toBe("Cmd+P");
	});
});
