import { describe, expect, test } from "bun:test";
import { createMockEngine } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";

/**
 * Copy path and Show in the file manager in the store (issue 336), over the
 * mock engine. Open terminal here is `openTerminalIn`, which RebaseDialog
 * uses too; the menus' clicks are in tests/folder-actions-browser.test.ts.
 */

const TIMBER = "/work/timber";
const LOOKUP = "/work/timber-worktrees/feat-github-issue-lookup";
const settle = async () => {
	for (let round = 0; round < 16; round++) await Bun.sleep(0);
};

async function started(engine = createMockEngine()) {
	const store = createAppStore(engine);
	store.start();
	await settle();
	return { engine, store };
}
const toasts = (store: ReturnType<typeof createAppStore>) => store.getState().toasts.map(toast => ({ text: toast.text, problem: toast.problem ?? false }));

describe("Copy path", () => {
	test("puts the worktree's registered path on the clipboard and says so", async () => {
		const { engine, store } = await started();
		await store.copyWorktreePath(TIMBER, LOOKUP);
		expect(await engine.readClipboard()).toBe(LOOKUP);
		expect(toasts(store)).toEqual([{ text: expect.stringMatching(/^Copied the path of /), problem: false }]);
	});

	test("copies nothing for a worktree the app does not list", async () => {
		const { engine, store } = await started();
		await engine.writeClipboard("before");
		await store.copyWorktreePath(TIMBER, "/work/elsewhere");
		expect(await engine.readClipboard()).toBe("before");
		expect(toasts(store)).toEqual([]);
	});

	test("says so as a problem when the clipboard refuses", async () => {
		const engine = createMockEngine();
		engine.writeClipboard = async () => {
			throw new Error("no clipboard");
		};
		const { store } = await started(engine);
		await store.copyWorktreePath(TIMBER, LOOKUP);
		expect(toasts(store)).toEqual([{ text: expect.stringMatching(/could not be put on the clipboard\.$/), problem: true }]);
	});
});

describe("Show in the file manager", () => {
	test("asks the engine to show the worktree's folder, with no toast when it does", async () => {
		const { engine, store } = await started();
		await store.showInFileManager(TIMBER, LOOKUP);
		expect(engine.shownFolders()).toEqual([LOOKUP]);
		expect(toasts(store)).toEqual([]);
	});

	test("shows the engine's reason as a problem when it is not shown, or when the answer never came", async () => {
		const engine = createMockEngine();
		const { store } = await started(engine);
		engine.showInFileManager = async () => ({ outcome: "failed", message: "Could not start xdg-open." });
		await store.showInFileManager(TIMBER, LOOKUP);
		engine.showInFileManager = async () => {
			throw new Error("gone");
		};
		await store.showInFileManager(TIMBER, LOOKUP);
		const [refused, unheard] = toasts(store);
		expect(refused).toEqual({ text: "Could not start xdg-open.", problem: true });
		expect(unheard!.problem).toBe(true);
		expect(unheard!.text).toContain("whether the file manager opened");
	});

	test("asks nothing for a worktree the app does not list, or while Timber removes it", async () => {
		const { engine, store } = await started();
		await store.showInFileManager(TIMBER, "/work/elsewhere");
		const worktree = store.getState().repositories.flatMap(repository => repository.worktrees).find(entry => entry.path === LOOKUP)!;
		const state = store.getState();
		state.removals = [{ repository: TIMBER, worktree, toast: "", status: { kind: "running" } }];
		await store.showInFileManager(TIMBER, LOOKUP);
		expect(engine.shownFolders()).toEqual([]);
	});
});
