import { afterEach, describe, expect, test } from "bun:test";
import { chipTitle } from "../src/mainview/components/DocTabs";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { modifiedSample } from "../src/mainview/engine/mock-file-changes";
import { focusedTabs, shownAfterClose, visibleTabs } from "../src/mainview/store/panes";
import { createAppStore } from "../src/mainview/store/store";
import { leaf, single, splitLeaf } from "../src/mainview/tiling/layout";
import { getLayout, host, setLayout, splitTab } from "../src/mainview/tiling/layout-state";

/**
 * File and diff tabs in the Workspace panes (issue 746): a single click opens
 * a preview tab that the next single click replaces; a double click, typing,
 * a double click on the tab, or a drag to another pane keeps it. Several kept
 * tabs stay open together, opening one that is open shows it, and closing a
 * file with unsaved edits asks first.
 */

const settle = () => Bun.sleep(0);
const TIMBER = sampleRepositories[0]!.path;
const FEATURE = sampleRepositories[0]!.worktrees[1]!;
// The layout tests use the primary checkout, whose layout no other store test here sets.
const PRIMARY = sampleRepositories[0]!.worktrees[0]!;

function engineWithFiles() {
	const engine = createMockEngine();
	for (const worktree of [FEATURE, PRIMARY]) {
		engine.setWorktreeFile(worktree.path, "a.md", "# A\n");
		engine.setWorktreeFile(worktree.path, "b.txt", "b\n");
		engine.setWorktreeFile(worktree.path, "c.txt", "c\n");
	}
	return engine;
}

async function started(engine = engineWithFiles()) {
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	store.select(FEATURE.id);
	return store;
}

type Store = Awaited<ReturnType<typeof started>>;

/** The worktree's file tabs as `path` or `path (preview)`, oldest first. */
const fileTabs = (store: Store, worktree = FEATURE.id) =>
	Object.values(store.getState().files)
		.filter(view => view.worktree === worktree)
		.map(view => `${view.path}${view.preview ? " (preview)" : ""}`);

/** The id of the worktree's open file tab of `path`. */
const idOf = (store: Store, path: string, worktree = FEATURE.id) => Object.values(store.getState().files).find(view => view.worktree === worktree && view.path === path)!.id;

const shownPath = (store: Store, worktree = FEATURE.id) => store.getState().files[store.getState().shownDocs[worktree] ?? ""]?.path ?? null;

afterEach(() => {
	host.keep = null;
	host.worktree = null;
});

describe("a preview tab", () => {
	test("a single-click open shows a preview tab, and the next one replaces it in the same tab", async () => {
		const store = await started();
		store.openFile(FEATURE.id, "a.md");
		await settle();
		const preview = idOf(store, "a.md");
		expect(fileTabs(store)).toEqual(["a.md (preview)"]);
		expect(shownPath(store)).toBe("a.md");

		store.openFile(FEATURE.id, "b.txt");
		await settle();
		expect(fileTabs(store)).toEqual(["b.txt (preview)"]);
		expect(idOf(store, "b.txt")).toBe(preview);
		expect(shownPath(store)).toBe("b.txt");
	});

	test("a double-click open is kept: the next single click opens a preview beside it", async () => {
		const store = await started();
		store.openFile(FEATURE.id, "a.md", undefined, undefined, { sticky: true });
		await settle();
		store.openFile(FEATURE.id, "b.txt");
		await settle();
		expect(fileTabs(store)).toEqual(["a.md", "b.txt (preview)"]);
		// A double click on a preview's name in Files keeps the preview that shows it.
		store.openFile(FEATURE.id, "b.txt", undefined, undefined, { sticky: true });
		expect(fileTabs(store)).toEqual(["a.md", "b.txt"]);
	});

	test("a double click on the preview tab keeps it", async () => {
		const store = await started();
		store.openFile(FEATURE.id, "a.md");
		await settle();
		store.keepTab(idOf(store, "a.md"));
		store.openFile(FEATURE.id, "b.txt");
		await settle();
		expect(fileTabs(store)).toEqual(["a.md", "b.txt (preview)"]);
	});

	test("typing in a preview keeps it, so a single-click open never replaces unsaved edits", async () => {
		const store = await started();
		store.openFile(FEATURE.id, "b.txt");
		await settle();
		const typed = idOf(store, "b.txt");
		store.editFile(typed);
		// Opening the editor alone keeps nothing.
		expect(store.getState().files[typed]?.preview).toBe(true);
		store.changeDraft(typed, "b, edited\n");
		expect(store.getState().files[typed]?.preview).toBe(false);

		store.openFile(FEATURE.id, "c.txt");
		await settle();
		expect(store.getState().dialog).toBeNull();
		expect(fileTabs(store)).toEqual(["b.txt", "c.txt (preview)"]);
		expect(store.getState().files[typed]?.draft).toBe("b, edited\n");
	});

	test("a preview dragged to another pane is kept", async () => {
		const store = await started();
		store.select(PRIMARY.id);
		store.openFile(PRIMARY.id, "a.md", undefined, undefined, { sticky: true });
		await settle();
		store.openFile(PRIMARY.id, "b.txt");
		await settle();
		const [kept, preview] = [idOf(store, "a.md", PRIMARY.id), idOf(store, "b.txt", PRIMARY.id)];
		host.worktree = PRIMARY.id;
		host.keep = id => store.keepTab(id);
		setLayout(PRIMARY.id, single("g1", [kept, preview], preview));
		splitTab(preview, "right");
		expect(store.getState().files[preview]?.preview).toBe(false);
		expect(fileTabs(store, PRIMARY.id)).toEqual(["a.md", "b.txt"]);
	});
});

/** The worktree's diff tabs as `path` or `path (preview)`, oldest first. */
const diffTabs = (store: Store) =>
	Object.values(store.getState().diffs)
		.filter(diff => diff.worktree === FEATURE.id)
		.map(diff => `${diff.file.path}${diff.preview ? " (preview)" : ""}`);

async function startedWithChanges() {
	const engine = engineWithFiles();
	engine.setFileChanges(FEATURE.path, [modifiedSample("a.md"), modifiedSample("b.txt")]);
	const store = await started(engine);
	await store.readChanges(TIMBER, FEATURE.id);
	await store.compareChanges("uncommitted");
	return store;
}

describe("Opening a file (issue 910)", () => {
	test("Replace the preview tab, the default, changes nothing: a single click replaces, a double click keeps", async () => {
		const store = await started();
		expect(store.getState().preferences.fileOpensIn).toBe("preview");
		store.openFile(FEATURE.id, "a.md");
		store.openFile(FEATURE.id, "b.txt");
		expect(fileTabs(store)).toEqual(["b.txt (preview)"]);
		store.openFile(FEATURE.id, "c.txt", undefined, undefined, { sticky: true });
		expect(fileTabs(store)).toEqual(["b.txt (preview)", "c.txt"]);
	});

	test("Always open a new tab: files from Files and quick open each keep a tab, and a file with a tab shows it", async () => {
		const store = await started();
		await store.savePreferences({ fileOpensIn: "tab" });
		store.openFile(FEATURE.id, "a.md");
		store.openFile(FEATURE.id, "b.txt", { line: 1 });
		expect(fileTabs(store)).toEqual(["a.md", "b.txt"]);
		store.openFile(FEATURE.id, "a.md");
		expect(fileTabs(store)).toEqual(["a.md", "b.txt"]);
		expect(shownPath(store)).toBe("a.md");
		store.openFile(FEATURE.id, "c.txt", undefined, undefined, { sticky: true });
		expect(fileTabs(store)).toEqual(["a.md", "b.txt", "c.txt"]);
	});

	test("Always open a new tab: a file's diff from Changes keeps a tab, and one with a tab shows it", async () => {
		const store = await startedWithChanges();
		await store.savePreferences({ fileOpensIn: "tab" });
		const [first, second] = store.getState().changes!.files!;
		await store.selectChangedFile(first!);
		await store.selectChangedFile(second!);
		expect(diffTabs(store)).toEqual(["a.md", "b.txt"]);
		await store.selectChangedFile(first!);
		expect(diffTabs(store)).toEqual(["a.md", "b.txt"]);
		expect(store.getState().diffs[store.getState().shownDocs[FEATURE.id]!]?.file.path).toBe("a.md");
	});

	test("Always open a new tab: a preview diff left from before stays one when its tab is shown again, or shows once another closes", async () => {
		const store = await startedWithChanges();
		const [first, second] = store.getState().changes!.files!;
		await store.selectChangedFile(first!);
		await store.savePreferences({ fileOpensIn: "tab" });
		await store.selectChangedFile(second!);
		const idOf = (path: string) => Object.values(store.getState().diffs).find(diff => diff.file.path === path)!.id;
		store.showSession(idOf("a.md"));
		expect(diffTabs(store)).toEqual(["a.md (preview)", "b.txt"]);
		store.showSession(idOf("b.txt"));
		store.closeDiff(idOf("b.txt"));
		expect(diffTabs(store)).toEqual(["a.md (preview)"]);
		await store.selectChangedFile(first!);
		expect(diffTabs(store)).toEqual(["a.md"]);
	});

	test("Always open a new tab: a step to the next changed file stays in its tab", async () => {
		const store = await startedWithChanges();
		await store.savePreferences({ fileOpensIn: "tab" });
		await store.selectChangedFile(store.getState().changes!.files![0]!);
		await store.stepChangedFile(1);
		expect(diffTabs(store)).toEqual(["b.txt"]);
	});

	test("Replace the preview tab: Changes replaces the preview diff tab, as before", async () => {
		const store = await startedWithChanges();
		const [first, second] = store.getState().changes!.files!;
		await store.selectChangedFile(first!);
		await store.selectChangedFile(second!);
		expect(diffTabs(store)).toEqual(["b.txt (preview)"]);
	});

	test("a preview's tooltip says the next file replaces it only while it does", () => {
		const look = { name: "a.md", title: "a.md", preview: true, unsaved: false, diff: false };
		expect(chipTitle(look, "preview")).toBe("a.md. Preview: the next file opened with one click replaces it. Double-click to keep it. Delete closes.");
		expect(chipTitle(look, "tab")).toBe("a.md. Preview. Double-click to keep it. Delete closes.");
		expect(chipTitle({ ...look, preview: false }, "tab")).toBe("a.md. Delete closes.");
	});

	test("switching the setting with tabs open changes only the next file: a preview stays one until it is opened again", async () => {
		const store = await started();
		store.openFile(FEATURE.id, "a.md");
		await store.savePreferences({ fileOpensIn: "tab" });
		expect(fileTabs(store)).toEqual(["a.md (preview)"]);
		store.openFile(FEATURE.id, "b.txt");
		expect(fileTabs(store)).toEqual(["a.md (preview)", "b.txt"]);
		store.openFile(FEATURE.id, "a.md");
		expect(fileTabs(store)).toEqual(["a.md", "b.txt"]);
		await store.savePreferences({ fileOpensIn: "preview" });
		store.openFile(FEATURE.id, "c.txt");
		store.openFile(FEATURE.id, "a.md");
		expect(fileTabs(store)).toEqual(["a.md", "b.txt", "c.txt (preview)"]);
		store.openFile(FEATURE.id, "c.txt");
		expect(fileTabs(store)).toEqual(["a.md", "b.txt", "c.txt (preview)"]);
	});
});

describe("several file and diff tabs", () => {
	test("stay open together, and opening one that is open shows its tab and keeps its edits", async () => {
		const store = await started();
		for (const path of ["a.md", "b.txt", "c.txt"]) {
			store.openFile(FEATURE.id, path, undefined, undefined, { sticky: true });
			await settle();
		}
		expect(fileTabs(store)).toEqual(["a.md", "b.txt", "c.txt"]);
		const b = idOf(store, "b.txt");
		store.editFile(b);
		store.changeDraft(b, "mine\n");
		store.openFile(FEATURE.id, "a.md");
		expect(shownPath(store)).toBe("a.md");

		store.openFile(FEATURE.id, "b.txt");
		expect(store.getState().shownDocs[FEATURE.id]).toBe(b);
		expect(store.getState().files[b]?.draft).toBe("mine\n");
		expect(fileTabs(store)).toEqual(["a.md", "b.txt", "c.txt"]);
	});

	test("each worktree has its own, and coming back shows the one that showed", async () => {
		const store = await started();
		store.openFile(FEATURE.id, "a.md");
		await settle();
		store.select(PRIMARY.id);
		expect(store.getState().shownDocs[PRIMARY.id]).toBeUndefined();
		store.select(FEATURE.id);
		expect(shownPath(store)).toBe("a.md");
	});

	test("next and previous file step through the diffs in the diff's own tab", async () => {
		const engine = engineWithFiles();
		engine.setFileChanges(FEATURE.path, [modifiedSample("a.md"), modifiedSample("b.txt")]);
		const store = await started(engine);
		await store.readChanges(TIMBER, FEATURE.id);
		await store.compareChanges("uncommitted");
		await store.selectChangedFile(store.getState().changes!.files![0]!, true);
		const [tab] = Object.keys(store.getState().diffs);
		const first = store.getState().diffs[tab!]!.file.path;
		await store.stepChangedFile(1);
		expect(Object.keys(store.getState().diffs)).toEqual([tab!]);
		expect(store.getState().diffs[tab!]!.file.path).not.toBe(first);
		expect(store.getState().changes?.selected?.path).toBe(store.getState().diffs[tab!]!.file.path);
		await store.stepChangedFile(-1);
		expect(store.getState().diffs[tab!]!.file.path).toBe(first);
	});
});

describe("closing a file or diff tab", () => {
	test("with unsaved edits asks Save, Discard, or Keep editing", async () => {
		const engine = engineWithFiles();
		const store = await started(engine);
		store.openFile(FEATURE.id, "b.txt");
		await settle();
		const id = idOf(store, "b.txt");
		store.editFile(id);
		store.changeDraft(id, "mine\n");

		store.closeFile(id);
		expect(store.getState().dialog).toEqual({ kind: "unsaved-file", file: id, then: { kind: "close" } });
		await store.answerUnsavedFile("keep");
		expect(store.getState().files[id]?.draft).toBe("mine\n");

		store.closeFile(id);
		await store.answerUnsavedFile("discard");
		expect(store.getState().files[id]).toBeUndefined();
		expect(engine.readWorktreeFileNow(FEATURE.path, "b.txt")).toBe("b\n");

		store.openFile(FEATURE.id, "b.txt");
		await settle();
		const again = idOf(store, "b.txt");
		store.editFile(again);
		store.changeDraft(again, "saved\n");
		store.closeFile(again);
		await store.answerUnsavedFile("save");
		await settle();
		expect(store.getState().files[again]).toBeUndefined();
		expect(engine.readWorktreeFileNow(FEATURE.path, "b.txt")).toBe("saved\n");
	});

	test("that shows, shows the tab of its pane used before it", async () => {
		const store = await started();
		store.select(PRIMARY.id);
		for (const path of ["a.md", "b.txt"]) {
			store.openFile(PRIMARY.id, path, undefined, undefined, { sticky: true });
			await settle();
		}
		const [a, b] = [idOf(store, "a.md", PRIMARY.id), idOf(store, "b.txt", PRIMARY.id)];
		setLayout(PRIMARY.id, { tree: { ...leaf("g1", [a, b], b), recent: [a, b] }, focus: "g1" });
		store.closeFile(b);
		expect(store.getState().shownDocs[PRIMARY.id]).toBe(a);
	});
});

describe("closing tabs across panes (issue 746 review)", () => {
	test("the last tab of a pane gives way to a file tab another pane shows", async () => {
		const store = await started();
		store.select(PRIMARY.id);
		for (const path of ["a.md", "b.txt"]) {
			store.openFile(PRIMARY.id, path, undefined, undefined, { sticky: true });
			await settle();
		}
		const [a, b] = [idOf(store, "a.md", PRIMARY.id), idOf(store, "b.txt", PRIMARY.id)];
		const tree = splitLeaf(leaf("g1", [a]), "g1", "row", "after", leaf("g2", [b]), "s1");
		setLayout(PRIMARY.id, { tree, focus: "g2" });
		store.closeFile(b);
		expect(store.getState().shownDocs[PRIMARY.id]).toBe(a);
	});

	test("closing several diff tabs at once shows what their pane used before all of them", async () => {
		const engine = engineWithFiles();
		engine.setFileChanges(PRIMARY.path, [modifiedSample("a.md"), modifiedSample("b.txt")]);
		const store = await started(engine);
		store.select(PRIMARY.id);
		store.openFile(PRIMARY.id, "c.txt", undefined, undefined, { sticky: true });
		await settle();
		await store.readChanges(TIMBER, PRIMARY.id);
		await store.compareChanges("uncommitted");
		for (const file of store.getState().changes!.files!) await store.selectChangedFile(file, true);
		const c = idOf(store, "c.txt", PRIMARY.id);
		const [d1, d2] = Object.keys(store.getState().diffs);
		expect(store.getState().shownDocs[PRIMARY.id]).toBe(d2);
		setLayout(PRIMARY.id, { tree: { ...leaf("g1", [c, d1!, d2!], d2), recent: [c, d1!, d2!] }, focus: "g1" });
		await store.compareChanges("base");
		expect(store.getState().diffs).toEqual({});
		expect(store.getState().shownDocs[PRIMARY.id]).toBe(c);
	});

	test("a diff tab in sight is read once the one read goes out of sight", async () => {
		const engine = engineWithFiles();
		engine.setFileChanges(PRIMARY.path, [modifiedSample("a.md"), modifiedSample("b.txt")]);
		const store = await started(engine);
		store.select(PRIMARY.id);
		store.openFile(PRIMARY.id, "c.txt", undefined, undefined, { sticky: true });
		await settle();
		await store.readChanges(TIMBER, PRIMARY.id);
		await store.compareChanges("uncommitted");
		const [first, second] = store.getState().changes!.files!;
		await store.selectChangedFile(first!, true);
		await store.selectChangedFile(second!, true);
		const [d1, d2] = Object.keys(store.getState().diffs);
		const c = idOf(store, "c.txt", PRIMARY.id);
		// d1 shows in g1; d2, whose diff is read, goes behind c.txt in g2, the focused pane, as a click on its chip does.
		store.showSession(c);
		setLayout(PRIMARY.id, { tree: splitLeaf(leaf("g1", [d1!]), "g1", "row", "after", leaf("g2", [d2!, c], c), "s1"), focus: "g2" });
		await settle();
		await settle();
		expect(store.getState().changes?.selected?.path).toBe(store.getState().diffs[d1!]!.file.path);
	});
});

describe("what the store reads of the panes", () => {
	test("with no layout, a worktree is one pane holding every tab, and nothing shows after a close", () => {
		expect(focusedTabs("no-layout", ["x", "y"])).toEqual(["x", "y"]);
		expect(visibleTabs("no-layout")).toEqual([]);
		expect(shownAfterClose("no-layout", "x")).toBeNull();
	});

	test("the focused pane's tabs, each pane's shown tab, and the tab used before the closed one", () => {
		const worktree = "panes-test";
		const tree = splitLeaf(leaf("g1", ["a", "b", "c"], "c"), "g1", "row", "after", leaf("g2", ["d"]), "s1");
		const recent = { ...leaf("g1", ["a", "b", "c"], "c"), recent: ["b", "a", "c"] };
		setLayout(worktree, { tree: tree.kind === "split" ? { ...tree, children: [recent, tree.children[1]!] } : tree, focus: "g2" });
		expect(focusedTabs(worktree, [])).toEqual(["d"]);
		expect(visibleTabs(worktree)).toEqual(["c", "d"]);
		// The most recent before it, not the next in the strip.
		expect(shownAfterClose(worktree, "c")).toBe("a");
		// A tab that does not show leaves the pane as it is.
		expect(shownAfterClose(worktree, "b")).toBeNull();
		expect(getLayout(worktree)).toBeDefined();
	});
});
