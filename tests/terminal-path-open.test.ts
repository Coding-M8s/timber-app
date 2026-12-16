import { describe, expect, test } from "bun:test";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { MOCK_NOTES_FOLDER } from "../src/mainview/engine/mock-worktree-files";
import { choiceList, quickOpenModel, quickOpenWords } from "../src/mainview/quick-open-format";
import { createAppStore } from "../src/mainview/store/store";
import type { Engine } from "../src/shared/engine";
import { fileShows, fileTabOf } from "./support/doc-tabs";

/**
 * A path clicked in a terminal, through the store over the mock engine
 * (issue 535): a bare file name opens the one file it names, several ask
 * which in quick open, none opens as before, and the shell's folder from
 * OSC 7 comes after the top of the worktree. Which file a path means is
 * tested without a store in terminal-path-target.test.ts, and a click in a
 * real terminal in terminal-bare-path-browser.test.ts.
 */

const settle = () => Bun.sleep(0);
const FEATURE = sampleRepositories[0]!.worktrees[1]!;

function withTests() {
	const engine = createMockEngine();
	const lines = (count: number) => Array.from({ length: count }, (_, index) => `line ${index + 1}`).join("\n") + "\n";
	engine.setWorktreeFile(FEATURE.path, "tests/Feature/RegisterTest.php", lines(40));
	engine.setWorktreeFile(FEATURE.path, "tests/Feature/LoginTest.php", lines(10));
	engine.setWorktreeFile(FEATURE.path, "tests/Unit/LoginTest.php", lines(10));
	return engine;
}

async function started(engine: Engine) {
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	return store;
}

const opened = (store: Awaited<ReturnType<typeof started>>) => fileTabOf(store.getState(), FEATURE.id);

describe("a terminal path that is not at the top of the worktree", () => {
	test("RegisterTest.php:25 opens tests/Feature/RegisterTest.php at line 25", async () => {
		const store = await started(withTests());
		await store.openTerminalPath(FEATURE.id, "RegisterTest.php", { line: 25, column: null }, null);
		await settle();
		expect(opened(store)).toMatchObject({ path: "tests/Feature/RegisterTest.php", goTo: { line: 25, column: null }, result: { outcome: "read" } });
		expect(fileShows(store.getState(), store.getState().selection!.worktree)).toBe(true);
		expect(store.getState().dialog).toBeNull();
	});

	test("a name several files have opens quick open over just them, and a pick opens at the link's line", async () => {
		const store = await started(withTests());
		await store.openTerminalPath(FEATURE.id, "LoginTest.php", { line: 7, column: 2 }, null);
		const dialog = store.getState().dialog;
		expect(dialog).toEqual({
			kind: "quick-open",
			worktree: FEATURE.id,
			choice: {
				path: "LoginTest.php",
				files: [{ path: "tests/Feature/LoginTest.php", ignored: false }, { path: "tests/Unit/LoginTest.php", ignored: false }],
				at: { line: 7, column: 2 },
			},
		});
		expect(opened(store)).toBeUndefined();
		if (dialog?.kind !== "quick-open" || dialog.choice === undefined) throw new Error("no choice");
		// What the box shows for it: only those files, and words that say why.
		expect(quickOpenModel(choiceList(dialog.choice), "", "feature").rows.map(row => row.path)).toEqual(["tests/Feature/LoginTest.php", "tests/Unit/LoginTest.php"]);
		expect(quickOpenModel(choiceList(dialog.choice), "unit", "feature").rows.map(row => row.path)).toEqual(["tests/Unit/LoginTest.php"]);
		expect(quickOpenWords(dialog.choice)).toEqual({ label: "Choose a file", placeholder: "2 files end in LoginTest.php. Pick one, or type to narrow them" });
		expect(quickOpenWords(undefined).label).toBe("Quick open");
	});

	test("a name no file has opens as before, and the File tab says it is missing", async () => {
		const store = await started(withTests());
		await store.openTerminalPath(FEATURE.id, "Missing.php", { line: 3, column: null }, null);
		await settle();
		expect(opened(store)).toMatchObject({ path: "Missing.php", result: { outcome: "missing" } });
		expect(store.getState().dialog).toBeNull();
	});

	test("the shell's folder from OSC 7 picks the file among several", async () => {
		const store = await started(withTests());
		await store.openTerminalPath(FEATURE.id, "LoginTest.php", undefined, `${FEATURE.path}/tests/Unit`);
		await settle();
		expect(opened(store)).toMatchObject({ path: "tests/Unit/LoginTest.php", result: { outcome: "read" } });
		expect(store.getState().dialog).toBeNull();
	});

	test("a shell folder outside the worktree is not used", async () => {
		const store = await started(withTests());
		await store.openTerminalPath(FEATURE.id, "LoginTest.php", undefined, MOCK_NOTES_FOLDER);
		expect(store.getState().dialog).toMatchObject({ kind: "quick-open", choice: { path: "LoginTest.php" } });
	});

	test("a path at the top of the worktree, and a complete one outside it, open as before", async () => {
		const store = await started(withTests());
		await store.openTerminalPath(FEATURE.id, "README.md", undefined, `${FEATURE.path}/tests`);
		await settle();
		expect(opened(store)).toMatchObject({ path: "README.md", outside: false });
		await store.openTerminalPath(FEATURE.id, `${MOCK_NOTES_FOLDER}/plan.md`, undefined, null);
		await settle();
		expect(opened(store)).toMatchObject({ path: `${MOCK_NOTES_FOLDER}/plan.md`, outside: true, result: { outcome: "read" } });
		await store.openTerminalPath(FEATURE.id, "../outside.md", undefined, null);
		await settle();
		expect(opened(store)).toMatchObject({ path: "../outside.md", result: { outcome: "outside" } });
	});

	test("only the last click opens anything", async () => {
		const store = await started(withTests());
		const first = store.openTerminalPath(FEATURE.id, "RegisterTest.php", undefined, null);
		const second = store.openTerminalPath(FEATURE.id, "README.md", undefined, null);
		await Promise.all([first, second]);
		await settle();
		expect(opened(store)).toMatchObject({ path: "README.md" });
	});

	test("files that could not be listed open the path as written", async () => {
		const engine = withTests();
		engine.listWorktreeFiles = async () => ({ outcome: "failed", message: "gone" });
		const store = await started(engine);
		await store.openTerminalPath(FEATURE.id, "RegisterTest.php", undefined, null);
		await settle();
		expect(opened(store)).toMatchObject({ path: "RegisterTest.php", result: { outcome: "missing" } });
	});
});
