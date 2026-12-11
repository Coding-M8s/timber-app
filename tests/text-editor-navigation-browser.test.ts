import { describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPageForEach } from "./support/browser";

/**
 * Finding a name from the text editor in a real browser, over the mock
 * engine (issue 754): F12 to a definition in the same file and in another,
 * Ctrl+click, Shift+F12 for references as whole words, and Alt+Left back
 * across files. The rules are tested without a window
 * (definition-lookup.test.ts, definition-patterns.test.ts, editor-jumps.test.ts).
 * Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const VIEW = `document.querySelector(".cm-content").cmTile.view`;
const OPEN_FILE = `(() => { const state = ${STORE}.getState(); const id = state.selection?.worktree; return state.tab === "workspace" && id ? state.files[state.shownDocs[id]]?.path ?? null : null; })()`;
/** The caret's line and column, counted from 1. */
const CARET = `(() => { const view = ${VIEW}; const head = view.state.selection.main.head; const line = view.state.doc.lineAt(head); return line.number + ":" + (head - line.from + 1); })()`;
const HINT = `document.querySelector(".text-editor-hint").textContent`;
const BOX = `document.querySelector('dialog.search-files[open]')`;
const ROWS = `[...document.querySelectorAll("dialog.search-files .search-files-row")].map(row => row.querySelector(".search-files-place").textContent).join(",")`;
const WHOLE_WORD = `${BOX}?.querySelector(".search-files-word input").checked`;

/** A keyword of the open file drawn in a color of its own, so its grammar has loaded. */
const COLORED = `[...document.querySelectorAll(".cm-line span")].some(span => span.textContent === "function")`;

const USE = "import { helper } from \"./helper\";\n\nfunction local(count: number) {\n\treturn count + 1;\n}\n\nlocal(helper(2));\nhelperish();\n";
const HELPER = "// helper and helperish\nexport function helper(n: number) {\n\treturn n;\n}\n";

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("finding a name from the editor in a real browser", () => {
	let page: BrowserPage;
	openSidebarPageForEach(opened => (page = opened), async opened => {
		await opened.reload();
		await opened.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		await opened.evaluate(`(() => {
			const feature = ${STORE}.getState().repositories[0].worktrees[1];
			${ENGINE}.setWorktreeFile(feature.path, "src/use.ts", ${JSON.stringify(USE)});
			${ENGINE}.setWorktreeFile(feature.path, "src/helper.ts", ${JSON.stringify(HELPER)});
			${STORE}.select(feature.id);
			${STORE}.openFile(feature.id, "src/use.ts");
		})()`);
		await opened.until(`document.querySelector(".cm-content") === document.activeElement`, "the editor took the keyboard");
		// F12 reads the syntax tree, which comes once TypeScript's grammar has loaded, as its coloring shows.
		await opened.until(COLORED, "TypeScript's coloring loaded");
	});

	/** Put the caret in the text, at a line and a column counted from 1. */
	const caretAt = (line: number, column: number) => page.evaluate(`(() => {
		const view = ${VIEW};
		view.dispatch({ selection: { anchor: view.state.doc.line(${line}).from + ${column - 1} } });
		view.focus();
	})()`);

	test("F12 goes to a definition in the same file, and Alt+Left comes back", async () => {
		// On "count" in "return count + 1": its parameter.
		await caretAt(4, 10);
		await page.press("F12");
		await page.until(`${CARET} === "3:16"`, "the caret went to the parameter");
		// On "local" in the last call: the function.
		await caretAt(7, 2);
		await page.press("F12");
		await page.until(`${CARET} === "3:10"`, "the caret went to the function");
		await page.press("ArrowLeft", "alt");
		await page.until(`${CARET} === "7:2"`, "the caret came back to the call");
		await page.press("ArrowLeft", "alt");
		await page.until(`${CARET} === "4:10"`, "the caret came back to the first jump's start");
		await page.press("ArrowLeft", "alt");
		await page.until(`${HINT} === "Nothing to go back to"`, "the status line said there was nothing to go back to");
	});

	test("F12 on an import goes on to the other file, and Alt+Left comes back across files", async () => {
		// On "helper" in the call: the import, then, from the import, the other file.
		await caretAt(7, 8);
		await page.press("F12");
		await page.until(`${CARET} === "1:10"`, "the caret went to the import");
		await page.press("F12");
		await page.until(`${OPEN_FILE} === "src/helper.ts"`, "the other file opened");
		await page.until(`document.querySelector(".cm-content") === document.activeElement && ${CARET} === "2:17"`, "the caret is at the function");
		await page.press("ArrowLeft", "alt");
		await page.until(`${OPEN_FILE} === "src/use.ts"`, "the first file opened again");
		await page.until(`document.querySelector(".cm-content") === document.activeElement && ${CARET} === "1:10"`, "the caret is back at the import");
	});

	test("a name defined nowhere leaves the caret and says so", async () => {
		await caretAt(8, 3);
		await page.press("F12");
		await page.until(`${HINT} === "No definition found for helperish"`, "the status line said no definition was found");
		expect(await page.evaluate<string>(CARET)).toBe("8:3");
		expect(await page.evaluate<string | null>(OPEN_FILE)).toBe("src/use.ts");
	});

	test("several definitions elsewhere show in search in files from the one search, and a picked one is a jump to come back from", async () => {
		await page.evaluate(`${ENGINE}.setWorktreeFile(${STORE}.getState().repositories[0].worktrees[1].path, "src/other.ts", "export function helper() {}\\n")`);
		const searchesBefore = await page.evaluate<number>(`${ENGINE}.textSearches().queries.length`);
		// On the import, which goes on to the other files.
		await caretAt(1, 10);
		await page.press("F12");
		await page.until(`${BOX} !== null && ${ROWS} === "src/helper.ts:2,src/other.ts:1"`, "the two definitions showed");
		expect(await page.evaluate<string>(`${BOX}.querySelector(".palette-hint").textContent`)).toBe("2 places that look like where helper is defined.");
		expect(await page.evaluate<number>(`${ENGINE}.textSearches().queries.length`)).toBe(searchesBefore + 1);
		await page.press("ArrowDown");
		await page.press("Enter");
		await page.until(`${OPEN_FILE} === "src/other.ts" && ${CARET} === "1:17"`, "the picked definition opened");
		expect(await page.evaluate<number>(`${ENGINE}.textSearches().queries.length`)).toBe(searchesBefore + 1);
		await page.until(`document.querySelector(".cm-content") === document.activeElement`, "the editor took the keyboard");
		await page.press("ArrowLeft", "alt");
		await page.until(`${OPEN_FILE} === "src/use.ts" && ${CARET} === "1:10"`, "the caret came back to the import");
	});

	test("Ctrl+click on a definition, away from the caret, says what F12 there says", async () => {
		const at = await page.evaluate<{ x: number; y: number }>(`(() => {
			const view = ${VIEW};
			const box = view.coordsAtPos(view.state.doc.line(3).from + 10);
			return { x: box.left + 2, y: (box.top + box.bottom) / 2 };
		})()`);
		await caretAt(8, 1);
		await page.clickAt(at, 1, "ctrl");
		await page.until(`${HINT} === "No definition found for local"`, "the status line said no other definition was found");
		expect(await page.evaluate<string>(CARET)).toBe("8:1");
	});

	test("Ctrl+click on a name does what F12 does", async () => {
		const at = await page.evaluate<{ x: number; y: number }>(`(() => {
			const view = ${VIEW};
			const box = view.coordsAtPos(view.state.doc.line(7).from + 2);
			return { x: box.left + 2, y: (box.top + box.bottom) / 2 };
		})()`);
		await caretAt(1, 1);
		await page.clickAt(at, 1, "ctrl");
		await page.until(`${CARET} === "3:10"`, "the caret went to the function");
		await page.press("ArrowLeft", "alt");
		await page.until(`${CARET} === "1:1"`, "the caret came back to where it was before the click");
	});

	test("Shift+F12 searches for the name as a whole word, Alt+W switches that, and a picked line is a jump to come back from", async () => {
		await caretAt(7, 8);
		await page.press("F12", "shift");
		await page.until(`${BOX} !== null && ${ROWS} === "src/helper.ts:1,src/helper.ts:2,src/use.ts:1,src/use.ts:7"`, "the whole-word matches showed");
		expect(await page.evaluate<boolean>(WHOLE_WORD)).toBe(true);
		await page.press("W", "alt");
		await page.until(`${WHOLE_WORD} === false && ${ROWS}.split(",").length === 5`, "every match showed with whole words off");
		await page.press("W", "alt");
		await page.until(`${WHOLE_WORD} === true && ${ROWS}.split(",").length === 4`, "whole words came back");
		await page.press("ArrowDown");
		await page.press("Enter");
		await page.until(`${OPEN_FILE} === "src/helper.ts"`, "the picked line opened");
		await page.until(`${CARET} === "2:17"`, "the caret is at the picked line's match");
		await page.until(`document.querySelector(".cm-content") === document.activeElement`, "the editor took the keyboard");
		await page.press("ArrowLeft", "alt");
		await page.until(`${OPEN_FILE} === "src/use.ts"`, "the first file opened again");
		await page.until(`${CARET} === "7:8"`, "the caret is back where Shift+F12 was pressed");
	});
});
