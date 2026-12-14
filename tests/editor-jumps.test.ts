import { describe, expect, test } from "bun:test";
import { definitionStep } from "../src/mainview/definition-patterns";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { MAX_JUMPS, withJump } from "../src/mainview/jump-history";
import { createAppStore } from "../src/mainview/store/store";
import type { TextMatch } from "../src/shared/worktree-text-search";
import { fileIdOf, fileTabOf } from "./support/doc-tabs";

/**
 * Go to definition in other files, and go back, through the store and the
 * mock engine (issue 754): what opens, what lists, what says nothing was
 * found, and the places jumped from, kept only once a file opens. The
 * editor's keys are tried in a real browser (text-editor-navigation-browser.test.ts).
 */

const settle = async () => {
	for (let round = 0; round < 8; round += 1) await Bun.sleep(0);
};
const FEATURE = sampleRepositories[0]!.worktrees[1]!;
const USE = "src/use-helper.ts";
const from = (line = 1, column = 1) => ({ path: USE, line, column });

async function storeWith(files: Record<string, string>) {
	const engine = createMockEngine();
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	for (const [path, text] of Object.entries(files)) engine.setWorktreeFile(FEATURE.path, path, text);
	store.select(FEATURE.id);
	store.openFile(FEATURE.id, USE);
	await settle();
	return { engine, store };
}

const shown = (store: Awaited<ReturnType<typeof storeWith>>["store"]) => {
	const view = fileTabOf(store.getState(), FEATURE.id);
	return view === undefined ? null : { path: view.path, goTo: view.goTo };
};

describe("go to definition in other files", () => {
	test("one definition opens its file at it, and go back returns to the place it was asked from", async () => {
		const { store } = await storeWith({ [USE]: "const x = helper();\n", "src/helper.ts": "// helper is used below\nexport function helper() {}\n" });
		expect(await store.findDefinitionElsewhere(FEATURE.id, { name: "helper", language: "TypeScript", from: from(1, 11) })).toEqual({ kind: "shown" });
		expect(shown(store)).toEqual({ path: "src/helper.ts", goTo: { line: 2, column: 17 } });

		expect(store.goBack(FEATURE.id, "src/helper.ts")).toEqual({ kind: "opening" });
		expect(shown(store)).toEqual({ path: USE, goTo: { line: 1, column: 11 } });
		expect(store.goBack(FEATURE.id, USE)).toEqual({ kind: "none" });
	});

	test("several show in search in files, whole words, with the place asked from; none says so and opens nothing", async () => {
		const { store } = await storeWith({ [USE]: "helper();\n", "src/a.ts": "export function helper() {}\n", "src/b.py": "def helper():\n    pass\n", "src/c.ts": "function helper() {}\n" });
		await store.findDefinitionElsewhere(FEATURE.id, { name: "helper", language: "TypeScript", from: from() });
		const dialog = store.getState().dialog;
		expect(dialog?.kind === "search-files" && { query: dialog.query, wholeWord: dialog.wholeWord, from: dialog.from, paths: dialog.preset?.matches.map(match => match.path), about: dialog.preset?.about })
			.toEqual({ query: "helper", wholeWord: true, from: from(), paths: ["src/a.ts", "src/c.ts"], about: "2 places that look like where helper is defined." });
		store.closeDialog();

		expect(await store.findDefinitionElsewhere(FEATURE.id, { name: "nowhere", language: "TypeScript", from: from() })).toEqual({ kind: "said", message: "No definition found for nowhere" });
		expect(shown(store)?.path).toBe(USE);
	});

	test("the line looked up, as a Ctrl+click away from the caret, is no definition of its own name", async () => {
		const { store } = await storeWith({ [USE]: "function local() {}\nlocal();\n" });
		const asked = { path: USE, line: 1, column: 10 };
		expect(await store.findDefinitionElsewhere(FEATURE.id, { name: "local", language: "TypeScript", from: from(2, 1), asked })).toEqual({ kind: "said", message: "No definition found for local" });
		expect(store.goBack(FEATURE.id, USE)).toEqual({ kind: "none" });
	});

	test("an answer that comes after the file was left, or a dialog opened, does nothing", async () => {
		const { store } = await storeWith({ [USE]: "helper();\n", "src/helper.ts": "export function helper() {}\n" });
		const asked = store.findDefinitionElsewhere(FEATURE.id, { name: "helper", language: "TypeScript", from: from() });
		store.openDialog({ kind: "settings" });
		expect(await asked).toEqual({ kind: "shown" });
		expect(shown(store)?.path).toBe(USE);
		expect(store.goBack(FEATURE.id, USE)).toEqual({ kind: "none" });
	});

	test("an answer that comes while the issues board covers the file does nothing", async () => {
		const { store } = await storeWith({ [USE]: "helper();\n", "src/helper.ts": "export function helper() {}\n" });
		const asked = store.findDefinitionElsewhere(FEATURE.id, { name: "helper", language: "TypeScript", from: from() });
		store.openBoard(sampleRepositories[0]!.path);
		expect(await asked).toEqual({ kind: "shown" });
		expect(shown(store)?.path).toBe(USE);
		expect(store.goBack(FEATURE.id, USE)).toEqual({ kind: "none" });
	});

	test("with unsaved edits, the definition opens in a tab of its own, and go back returns to the edited file (issue 746)", async () => {
		const { store } = await storeWith({ [USE]: "helper();\n", "src/helper.ts": "export function helper() {}\n" });
		const use = fileIdOf(store.getState(), FEATURE.id);
		store.editFile(use);
		store.changeDraft(use, "helper(); // edited\n");
		await store.findDefinitionElsewhere(FEATURE.id, { name: "helper", language: "TypeScript", from: from() });
		await settle();
		expect(store.getState().dialog).toBeNull();
		expect(shown(store)?.path).toBe("src/helper.ts");
		expect(store.getState().files[use]).toMatchObject({ path: USE, draft: "helper(); // edited\n" });
		expect(store.goBack(FEATURE.id, "src/helper.ts")).toEqual({ kind: "opening" });
		expect(store.getState().shownDocs[FEATURE.id]).toBe(use);
	});

	test("a jump within the file goes back in the same file, newest first", async () => {
		const { store } = await storeWith({ [USE]: "a\nb\nc\n" });
		store.jumpedInFile(FEATURE.id, from(1));
		store.jumpedInFile(FEATURE.id, from(2));
		expect(store.goBack(FEATURE.id, USE)).toEqual({ kind: "here", place: from(2) });
		expect(store.goBack(FEATURE.id, USE)).toEqual({ kind: "here", place: from(1) });
		expect(store.goBack(FEATURE.id, USE)).toEqual({ kind: "none" });
	});
});

describe("what a whole-word search for a name comes to", () => {
	const match = (path: string, line: number, text: string): TextMatch => ({ path, line, column: 1, text, cutBefore: false, cutAfter: false });

	test("without patterns for the language, every other use of the name counts", () => {
		const matches = [match("a.md", 1, "see foo"), match("b.md", 2, "foo again")];
		expect(definitionStep("Markdown", "foo", { matches, cut: null }, { path: "a.md", line: 1 })).toEqual({ kind: "open", match: matches[1]! });
		expect(definitionStep(null, "foo", { matches, cut: null }, null)).toMatchObject({ kind: "list", about: "No definition patterns for this file: every use of foo." });
	});

	test("with none among the lines but the search cut short, every line found is listed instead", () => {
		const matches = [match("a.ts", 1, "foo();")];
		expect(definitionStep("TypeScript", "foo", { matches, cut: "matches" }, null)).toMatchObject({ kind: "list", matches });
		expect(definitionStep("TypeScript", "foo", { matches, cut: null }, null)).toEqual({ kind: "none", message: "No definition found for foo" });
	});
});

describe("the places jumped from", () => {
	test("keeps the newest last, not the same place twice in a row, and at most a few", () => {
		const place = (line: number) => ({ path: "a.ts", line, column: 1 });
		expect(withJump(withJump([], place(1)), place(1))).toEqual([place(1)]);
		let list = [place(0)];
		for (let line = 1; line <= MAX_JUMPS + 5; line++) list = withJump(list, place(line));
		expect(list).toHaveLength(MAX_JUMPS);
		expect(list.at(-1)).toEqual(place(MAX_JUMPS + 5));
		expect(list[0]).toEqual(place(6));
	});
});
