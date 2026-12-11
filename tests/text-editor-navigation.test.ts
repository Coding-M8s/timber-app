import { describe, expect, test } from "bun:test";
import { EditorState } from "@codemirror/state";
import {
	type NavigationSetup, type NavigationView, findReferences, goBack, goToDefinition, isDefinitionClick, nameAtPlace, navigationKeys, placeOf,
} from "../src/mainview/components/text-editor-navigation";
import { pickLanguage } from "../src/mainview/editor-language";
import type { BackStep, DefinitionAnswer, DefinitionRequest } from "../src/mainview/store/editor-jumps";
import type { SearchFilesStart } from "../src/mainview/store/state";
import type { AppStore } from "../src/mainview/store/store";

/**
 * The text editor's side of finding a name (issue 754) without a window:
 * the name at a place, the caret's place, which press is a Ctrl+click, and
 * the keys. The keys working in the editor are tried in a real browser
 * (text-editor-navigation-browser.test.ts).
 */

const click = (extra: Partial<Record<"ctrlKey" | "metaKey" | "altKey" | "shiftKey", boolean>>, button = 0) =>
	({ button, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...extra });

describe("the editor's navigation", () => {
	test("Ctrl+click is the main button with Ctrl, or Cmd on macOS, and nothing else held", () => {
		expect(isDefinitionClick(click({ ctrlKey: true }), false)).toBe(true);
		expect(isDefinitionClick(click({ metaKey: true }), false)).toBe(false);
		expect(isDefinitionClick(click({ metaKey: true }), true)).toBe(true);
		expect(isDefinitionClick(click({ ctrlKey: true }), true)).toBe(false);
		expect(isDefinitionClick(click({ ctrlKey: true, shiftKey: true }), false)).toBe(false);
		expect(isDefinitionClick(click({ ctrlKey: true, altKey: true }), false)).toBe(false);
		expect(isDefinitionClick(click({ ctrlKey: true }, 2), false)).toBe(false);
	});

	test("the caret's place counts lines and columns from 1", () => {
		const state = EditorState.create({ doc: "one\ntwo three\n", selection: { anchor: 8 } });
		expect(placeOf(state, "a.txt")).toEqual({ path: "a.txt", line: 2, column: 5 });
		expect(placeOf(state, "a.txt", 0)).toEqual({ path: "a.txt", line: 1, column: 1 });
	});

	test("the name at a place is the word there in plain text, and the syntax tree's leaf in code", async () => {
		const plain = EditorState.create({ doc: "call helper now. 12" });
		expect(nameAtPlace(plain, 7)?.name).toBe("helper");
		expect(nameAtPlace(plain, 16)).toBeNull();
		expect(nameAtPlace(plain, 18)).toBeNull();

		const php = pickLanguage("a.php", { lines: 1, length: 1 });
		if (php.kind !== "colored") throw new Error("PHP is not colored");
		const code = EditorState.create({ doc: "<?php echo $count; // note", extensions: [await php.description.load()] });
		expect(nameAtPlace(code, code.doc.toString().indexOf("count"))?.name).toBe("$count");
		expect(nameAtPlace(code, code.doc.toString().indexOf("note"))).toBeNull();

		const markdown = pickLanguage("a.md", { lines: 1, length: 1 });
		if (markdown.kind !== "colored") throw new Error("Markdown is not colored");
		const notes = EditorState.create({ doc: "# Notes\n\nSee helper here.\n", extensions: [await markdown.description.load()] });
		expect(nameAtPlace(notes, notes.doc.toString().indexOf("helper") + 1)?.name).toBe("helper");
	});

	test("F12, Shift+F12, and Alt+Left (Ctrl+- on macOS) are taken ahead of the editor's own keys", () => {
		const keys = navigationKeys({ store: {} as AppStore, worktreeId: "w", path: "a.ts", language: null, say: () => {} });
		expect(keys.map(key => [key.key, key.mac])).toEqual([["F12", undefined], ["Shift-F12", undefined], ["Alt-ArrowLeft", "Ctrl--"]]);
	});
});

/** An editor without a window: its state, changed by what is dispatched. */
function viewOf(state: EditorState): NavigationView & { readonly head: number } {
	let current = state;
	return {
		get state() {
			return current;
		},
		get head() {
			return current.selection.main.head;
		},
		dispatch: ((spec: Parameters<EditorState["update"]>[0]) => {
			current = current.update(spec).state;
		}) as NavigationView["dispatch"],
		focus: () => {},
	};
}

/** A store that records what the lookups ask of it, answering as told. */
function setupWith(language: string | null, answers: { definition?: DefinitionAnswer; back?: BackStep } = {}) {
	const asked = { jumps: [] as unknown[], definitions: [] as DefinitionRequest[], searches: [] as SearchFilesStart[], said: [] as (string | null)[] };
	const store = {
		jumpedInFile: (_worktree: string, place: unknown) => asked.jumps.push(place),
		findDefinitionElsewhere: async (_worktree: string, request: DefinitionRequest) => {
			asked.definitions.push(request);
			return answers.definition ?? { kind: "shown" };
		},
		toggleSearchFiles: (start: SearchFilesStart) => asked.searches.push(start),
		goBack: () => answers.back ?? { kind: "none" },
	} as unknown as AppStore;
	const setup: NavigationSetup = { store, worktreeId: "w", path: "src/a.ts", language, say: message => asked.said.push(message) };
	return { setup, asked };
}

async function typescript(doc: string, anchor: number): Promise<EditorState> {
	const picked = pickLanguage("a.ts", { lines: 1, length: 1 });
	if (picked.kind !== "colored") throw new Error("TypeScript is not colored");
	return EditorState.create({ doc, selection: { anchor }, extensions: [await picked.description.load()] });
}

describe("the lookups, driven without a window", () => {
	const DOC = "function local() {}\nlocal();\nhelper();\n";

	test("F12 on a name defined in the file keeps the caret's place and moves there", async () => {
		const view = viewOf(await typescript(DOC, DOC.indexOf("local();") + 1));
		const { setup, asked } = setupWith("TypeScript");
		expect(goToDefinition(view, setup)).toBe(true);
		expect(view.head).toBe(DOC.indexOf("local"));
		expect(asked.jumps).toEqual([{ path: "src/a.ts", line: 2, column: 2 }]);
		expect(asked.definitions).toEqual([]);
	});

	test("F12 on a name defined elsewhere asks the store, keeps the caret, and says its answer", async () => {
		const at = DOC.indexOf("helper");
		const view = viewOf(await typescript(DOC, 0));
		const { setup, asked } = setupWith("TypeScript", { definition: { kind: "said", message: "No definition found for helper" } });
		goToDefinition(view, setup, at);
		await Bun.sleep(0);
		expect(view.head).toBe(0);
		expect(asked.definitions).toEqual([{ name: "helper", language: "TypeScript", from: { path: "src/a.ts", line: 1, column: 1 }, asked: { path: "src/a.ts", line: 3, column: 1 } }]);
		expect(asked.said).toEqual(["Looking for the definition of helper...", "No definition found for helper"]);
	});

	test("a lookup that showed something clears the status line; plain text asks the store too", async () => {
		const view = viewOf(EditorState.create({ doc: "see helper", selection: { anchor: 5 } }));
		const { setup, asked } = setupWith(null);
		goToDefinition(view, setup);
		await Bun.sleep(0);
		expect(asked.definitions.map(request => [request.name, request.language])).toEqual([["helper", null]]);
		expect(asked.said.at(-1)).toBeNull();
	});

	test("before the file's grammar has loaded, F12 says so rather than looking elsewhere", () => {
		const view = viewOf(EditorState.create({ doc: "function f(count) { return count; }", selection: { anchor: 28 } }));
		const { setup, asked } = setupWith("TypeScript");
		goToDefinition(view, setup);
		expect(asked.said).toEqual(["The TypeScript syntax is still loading; press F12 again in a moment"]);
		expect(asked.definitions).toEqual([]);
	});

	test("no name at the cursor says so, for F12 and Shift+F12", () => {
		const view = viewOf(EditorState.create({ doc: "  ;  " }));
		const { setup, asked } = setupWith(null);
		goToDefinition(view, setup);
		findReferences(view, setup);
		expect(asked.said).toEqual(["No name at the cursor", "No name at the cursor"]);
		expect(asked.searches).toEqual([]);
	});

	test("Shift+F12 opens search in files on the name, whole words, from the caret", () => {
		const view = viewOf(EditorState.create({ doc: "a helper", selection: { anchor: 4 } }));
		const { setup, asked } = setupWith(null);
		findReferences(view, setup);
		expect(asked.searches).toEqual([{ query: "helper", wholeWord: true, from: { path: "src/a.ts", line: 1, column: 5 } }]);
	});

	test("go back moves the caret in the file, says when there is nowhere to go, and leaves an opening file alone", () => {
		const here = viewOf(EditorState.create({ doc: "one\ntwo\n" }));
		goBack(here, setupWith(null, { back: { kind: "here", place: { path: "src/a.ts", line: 2, column: 2 } } }).setup);
		expect(here.head).toBe(5);
		const none = setupWith(null, { back: { kind: "none" } });
		goBack(here, none.setup);
		expect(none.asked.said).toEqual(["Nothing to go back to"]);
		const opening = setupWith(null, { back: { kind: "opening" } });
		goBack(here, opening.setup);
		expect([opening.asked.said, here.head]).toEqual([[], 5]);
	});
});
