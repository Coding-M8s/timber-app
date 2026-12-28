import { afterEach, describe, expect, test } from "bun:test";
import { changesWanted } from "../src/mainview/changes-panel-format";
import { fileDiffEntry } from "../src/mainview/components/file-viewer-parts";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { fileSteps } from "../src/mainview/file-order";
import { onScreen } from "../src/mainview/on-screen";
import { createAppStore } from "../src/mainview/store/store";
import { host } from "../src/mainview/tiling/layout-state";

/*
 * Previous file, Next file, and Diff of a file tab (issue 1419): the steps go
 * through the list the file was opened from, in the same tab unless it holds
 * something a step would lose.
 */

const settle = () => Bun.sleep(0);
const FEATURE = sampleRepositories[0]!.worktrees[1]!;
const PATHS = ["a.md", "b.txt", "c.txt"];
const ORDER = PATHS.map(path => ({ path, line: null }));

function engineWithFiles() {
	const engine = createMockEngine();
	engine.setWorktreeFile(FEATURE.path, "a.md", "- [ ] one\n");
	engine.setWorktreeFile(FEATURE.path, "b.txt", "b\n");
	engine.setWorktreeFile(FEATURE.path, "c.txt", "c\n");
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

async function open(store: Store, path: string, how: { sticky?: boolean; listed?: boolean } = { listed: true }) {
	store.openFile(FEATURE.id, path, undefined, undefined, { ...(how.sticky ? { sticky: true } : {}), ...(how.listed === false ? {} : { from: { order: ORDER, path } }) });
	await settle();
}

const shown = (store: Store) => store.getState().files[store.getState().shownDocs[FEATURE.id] ?? ""]!;
/** The file tabs, not a file open only in its diff. */
const tabs = (store: Store) => Object.values(store.getState().files).filter(view => view.diffOnly !== true).map(view => `${view.path}${view.preview ? " (preview)" : ""}`);
async function step(store: Store, by: 1 | -1) {
	store.stepFile(shown(store).id, by);
	await settle();
}

afterEach(() => {
	host.keep = null;
	host.worktree = null;
});

describe("stepping through the list a file was opened from", () => {
	test("moves on in the same tab, which stays a preview or kept, and stops at both ends", async () => {
		const store = await started();
		await open(store, "a.md");
		const id = shown(store).id;
		await step(store, -1);
		expect(tabs(store)).toEqual(["a.md (preview)"]);
		await step(store, 1);
		await step(store, 1);
		await step(store, 1);
		expect(tabs(store)).toEqual(["c.txt (preview)"]);
		expect(shown(store).id).toBe(id);
		store.keepTab(id);
		await step(store, -1);
		expect(tabs(store)).toEqual(["b.txt"]);
		expect(shown(store).id).toBe(id);
	});

	test("goes to the matched line of a text result", async () => {
		const store = await started();
		const order = [{ path: "a.md", line: 1 }, { path: "b.txt", line: 1 }];
		store.openFile(FEATURE.id, "a.md", { line: 1 }, undefined, { from: { order, path: "a.md" } });
		await settle();
		await step(store, 1);
		expect(shown(store).goTo).toEqual({ line: 1, column: null });
	});

	test("leaves a tab with unsaved edits, and its draft, where it is, and comes back to it", async () => {
		const store = await started();
		await open(store, "b.txt");
		const typed = shown(store).id;
		store.editFile(typed);
		store.changeDraft(typed, "b, edited\n");
		await step(store, 1);
		expect(tabs(store)).toEqual(["b.txt", "c.txt (preview)"]);
		expect(store.getState().dialog).toBeNull();
		await step(store, -1);
		expect(shown(store).id).toBe(typed);
		expect(shown(store).draft).toBe("b, edited\n");
		expect(tabs(store)).toEqual(["b.txt", "c.txt (preview)"]);
	});

	test("leaves a tab that is saving, so a save that fails keeps its text", async () => {
		const engine = engineWithFiles();
		const answers: (() => void)[] = [];
		engine.writeWorktreeFile = () => new Promise(resolve => answers.push(() => resolve({ outcome: "failed", message: "The disk is full." })));
		const store = await started(engine);
		await open(store, "a.md");
		const id = shown(store).id;
		const ticked = store.toggleTask(id, 0, false);
		await step(store, 1);
		expect(shown(store).id).not.toBe(id);
		// Nor does an ordinary open replace it.
		await open(store, "c.txt", { listed: false });
		expect(store.getState().files[id]?.path).toBe("a.md");
		answers[0]!();
		expect(await ticked).toBe(false);
		expect(store.getState().files[id]?.draft).toBe("- [x] one\n");
		expect(store.getState().files[id]?.saveProblem?.message).toBe("The disk is full.");
	});

	test("keeps its list when opened again from no list, and has none when never listed", async () => {
		const store = await started();
		await open(store, "a.md", { listed: false });
		expect(shown(store).from).toBeUndefined();
		await step(store, 1);
		expect(shown(store).path).toBe("a.md");
		await open(store, "b.txt");
		await open(store, "b.txt", { listed: false });
		expect(shown(store).from?.path).toBe("b.txt");
		// Another file opened from no list into the same preview has none.
		await open(store, "c.txt", { listed: false });
		expect(shown(store).from).toBeUndefined();
	});

	test("steps a link that leads out by the path it is listed under", async () => {
		const engine = engineWithFiles();
		engine.setWorktreeFile(FEATURE.path, "out.txt", { kind: "link", target: `${sampleRepositories[0]!.worktrees[0]!.path}/README.md` });
		const store = await started(engine);
		const order = [...ORDER, { path: "out.txt", line: null }];
		store.openFile(FEATURE.id, "out.txt", undefined, undefined, { from: { order, path: "out.txt" } });
		await settle();
		const view = shown(store);
		expect(view.outside).toBe(true);
		expect(fileSteps(view.from!.order, view.from!.path)?.previous?.path).toBe("c.txt");
	});

	test("tells the tab a step showed it, once", async () => {
		const store = await started();
		await open(store, "a.md");
		const id = shown(store).id;
		expect(store.takeFileStep(id)).toBe(false);
		await step(store, 1);
		expect(store.takeFileStep(id)).toBe(true);
		expect(store.takeFileStep(id)).toBe(false);
	});
});

describe("Diff of a file tab", () => {
	test("reads the changes while a file of the worktree shows, and offers Diff only for a changed one", async () => {
		const store = await started();
		const wanted = () => changesWanted(store.getState(), onScreen(store.getState()));
		expect(wanted()).toBe(false);
		await open(store, "src/changed-1.ts", { listed: false });
		expect(wanted()).toBe(true);
		await store.readChanges(sampleRepositories[0]!.path, FEATURE.id);
		expect(fileDiffEntry(store.getState().changes, shown(store))?.path).toBe("src/changed-1.ts");
		expect(fileDiffEntry(store.getState().changes, { ...shown(store), path: "b.txt" })).toBeNull();
		expect(fileDiffEntry(store.getState().changes, { ...shown(store), outside: true })).toBeNull();
		expect(fileDiffEntry(store.getState().changes, { ...shown(store), worktree: "another" })).toBeNull();
		expect(fileDiffEntry(null, shown(store))).toBeNull();
	});

	test("replaces a preview file tab with the diff, and leaves one with unsaved edits", async () => {
		const store = await started();
		await store.readChanges(sampleRepositories[0]!.path, FEATURE.id);
		const change = (path: string) => store.getState().changes!.files!.find(file => file.path === path)!;
		await open(store, "src/changed-1.ts", { listed: false });
		await store.selectChangedFile(change("src/changed-1.ts"));
		expect(tabs(store)).toEqual([]);
		await open(store, "src/changed-2.ts", { listed: false });
		const typed = shown(store).id;
		store.editFile(typed);
		store.changeDraft(typed, "edited\n");
		await store.selectChangedFile(change("src/changed-2.ts"));
		expect(store.getState().files[typed]?.draft).toBe("edited\n");
		expect(Object.values(store.getState().diffs).map(tab => tab.file.path)).toEqual(["src/changed-2.ts"]);
	});

	test("does not read the changes for a file outside the worktree, and does for one shown in another pane", async () => {
		const store = await started();
		await open(store, "/elsewhere/notes.txt", { listed: false });
		expect(changesWanted(store.getState(), onScreen(store.getState()))).toBe(false);
		await open(store, "b.txt", { sticky: true, listed: false });
		const inside = shown(store).id;
		const state = { ...store.getState(), shownDocs: {} };
		expect(changesWanted(state, onScreen(store.getState()))).toBe(false);
		expect(changesWanted(state, onScreen(store.getState()), [inside])).toBe(true);
	});
});
