import { describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath } from "./support/browser";
import { ACTIVE, CARET_SHOWS, DOC_LENGTH, ENGINE, KEYWORD_COLOR, LONG, STATUS, STORE, UNSAVED, VIEW, openEditorPage } from "./support/text-editor";

/**
 * The File tab's editor in a real browser, over the mock engine, on a
 * TypeScript file of 10,000 lines, from the keyboard: brackets and comments,
 * typing stays quick, undo and redo, Tab and Enter, and no focus outline
 * around the text. Opening a file, its colors, and links are in
 * ./text-editor-browser.test.ts, and search, Save, and the window's own keys
 * in ./text-editor-search-browser.test.ts (split for CI time, issue 584).
 * Skipped where no browser is installed.
 */

/** The outline around the editor and around its text, which CodeMirror would ring by itself. */
const EDITOR_OUTLINE = `["cm-editor", "cm-content"].map(name => getComputedStyle(document.querySelector("." + name)).outlineStyle).join(" ")`;
const RENDERED_OUTLINE = `getComputedStyle(document.querySelector(".file-viewer-rendered")).outlineStyle`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("the editor in a real browser, from the keyboard", () => {
	let page: BrowserPage;
	openEditorPage(opened => (page = opened));

	/** Presses Tab, a few times at most, until the element with this class name has the keyboard. */
	async function tabTo(className: string) {
		for (let step = 0; step < 40 && await page.evaluate<string>(ACTIVE) !== className; step++) await page.press("Tab");
		expect(await page.evaluate<string>(ACTIVE)).toBe(className);
	}

	/** Opens a Markdown file, which shows rendered, in a theme so the focus colors are set. */
	async function openMarkdown() {
		// The saved choice may already be dark, and saving it again changes nothing; light first puts a theme on.
		await page.evaluate(`${STORE}.savePreferences({ theme: { mode: "fixed", theme: "timber-light" } })`);
		await page.evaluate(`${STORE}.savePreferences({ theme: { mode: "fixed", theme: "timber-dark" } })`);
		await page.until(`getComputedStyle(document.documentElement).getPropertyValue("--focus") !== ""`, "the theme was put on");
		await page.evaluate(`(() => {
			const feature = ${STORE}.getState().repositories[0].worktrees[1];
			${ENGINE}.setWorktreeFile(feature.path, "notes.md", "# Notes\\n\\nA line to read.\\n");
			${STORE}.openFile(feature.id, "notes.md");
		})()`);
		await page.until(`document.querySelector(".file-viewer-rendered") !== null`, "the Markdown file showed rendered");
	}

	test("marks the matching bracket, closes brackets and quotes, and Ctrl+/ toggles a line comment", async () => {
		// The caret just before "(" in "compute(5000, ...)".
		await page.evaluate(`(() => {
			const view = ${VIEW};
			const line = view.state.doc.line(5000);
			view.dispatch({ selection: { anchor: line.from + line.text.indexOf("(") } });
		})()`);
		await page.until(`document.querySelectorAll(".cm-matchingBracket").length === 2`, "both brackets were marked");

		await page.evaluate(`(() => {
			const view = ${VIEW};
			view.dispatch({ selection: { anchor: view.state.doc.line(5000).to } });
		})()`);
		await page.type("(");
		await page.until(`${VIEW}.state.doc.line(5000).text.endsWith(";()")`, "the bracket was closed");
		await page.type('"');
		await page.until(`${VIEW}.state.doc.line(5000).text.endsWith(';("")')`, "the quote was closed");

		await page.press("/", "ctrl");
		await page.until(`${VIEW}.state.doc.line(5000).text.startsWith("\t// const value5000")`, "Ctrl+/ commented the line");
		await page.press("/", "ctrl");
		await page.until(`${VIEW}.state.doc.line(5000).text.startsWith("\tconst value5000")`, "Ctrl+/ took the comment away");
	}, 30_000);

	test("types quickly in a colored file of 10,000 lines, and the file turns unsaved", async () => {
		await page.until(`${KEYWORD_COLOR} !== "none" && document.querySelector(".text-editor-language").textContent === "TypeScript"`, "the file was colored");
		expect(await page.evaluate<string>(`document.querySelector(".text-editor-status").textContent`)).toContain("10,001 lines");
		const keystrokes = 100;
		const started = performance.now();
		for (let index = 0; index < keystrokes; index++) await page.type("x");
		const perKeystroke = (performance.now() - started) / keystrokes;
		// Each keystroke here also waits on the browser's answer; a plain text box took about 450 ms.
		expect(perKeystroke).toBeLessThan(50);
		await page.until(UNSAVED, "the file showed as unsaved");
		expect(await page.evaluate<string>(STATUS)).toBe("Ln 5,000, Col 102");
		expect(await page.evaluate<number>(DOC_LENGTH)).toBe(LONG.length + keystrokes);
	}, 60_000);

	test("undoes and redoes, and undoing everything leaves nothing unsaved", async () => {
		await page.type("abc");
		await page.until(UNSAVED, "the file showed as unsaved");
		await page.press("Z", "ctrl");
		await page.until(`${DOC_LENGTH} === ${LONG.length}`, "undo took the typing away");
		await page.until(`!(${UNSAVED})`, "nothing showed as unsaved");
		await page.press("Z", "ctrlShift");
		await page.until(`${DOC_LENGTH} === ${LONG.length + 3}`, "Ctrl+Shift+Z did it again");
		await page.press("Z", "ctrl");
		await page.press("Y", "ctrl");
		await page.until(`${DOC_LENGTH} === ${LONG.length + 3}`, "Ctrl+Y did it again");
	}, 30_000);

	test("Tab indents the line as the file does, and Enter keeps the indent", async () => {
		await page.press("Tab");
		await page.until(`${VIEW}.state.doc.line(5000).text.startsWith("\\t\\tconst value5000")`, "Tab indented the line with a tab");
		await page.press("Enter");
		await page.until(`${VIEW}.state.doc.line(5001).text === "\\t\\tconst value5000 = compute(5000, \\"a line of the long file\\");"`, "the new line kept the indent");
	}, 30_000);

	test("draws no outline around the editor, clicked or tabbed into, in either theme; the caret and its line show where typing goes", async () => {
		for (const theme of ["timber-light", "timber-dark"]) {
			await page.evaluate(`${STORE}.savePreferences({ theme: { mode: "fixed", theme: "${theme}" } })`);
			// The text of 10,000 lines is far taller than the window, so its middle can sit at the editor's very edge
			// or past it; the middle of the editor's visible part always lands on text.
			await page.clickAt(await page.evaluate<{ x: number; y: number }>(`(() => {
				const box = ${VIEW}.scrollDOM.getBoundingClientRect();
				return { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
			})()`));
			await page.until(`document.querySelector(".cm-editor").classList.contains("cm-focused")`, "the click gave the editor the keyboard");
			expect(await page.evaluate<string>(EDITOR_OUTLINE)).toBe("none none");
			expect(await page.evaluate<boolean>(CARET_SHOWS)).toBe(true);
			// Back to the title line, then Tab until the text has the keyboard again.
			await page.click(".file-viewer-title button");
			await tabTo("cm-content");
			await page.until(`document.querySelector(".cm-editor").classList.contains("cm-focused")`, "Tab gave the editor the keyboard");
			expect(await page.evaluate<string>(EDITOR_OUTLINE)).toBe("none none");
			expect(await page.evaluate<boolean>(CARET_SHOWS)).toBe(true);
		}
	}, 30_000);

	test("Markdown's read-only Source draws no outline either, and marks the caret's line", async () => {
		await openMarkdown();
		await page.evaluate(`${STORE}.showFileAs(${STORE}.getState().shownDocs[${STORE}.getState().selection.worktree], "source")`);
		await page.until(`document.querySelector(".cm-content") !== null`, "Source showed the editor");
		await page.click(".cm-content");
		await page.until(`document.querySelector(".cm-editor").classList.contains("cm-focused")`, "the click gave Source the keyboard");
		expect(await page.evaluate<string>(EDITOR_OUTLINE)).toBe("none none");
		expect(await page.evaluate<boolean>(CARET_SHOWS)).toBe(true);
	}, 30_000);

	test("rendered Markdown shows a focus outline when tabbed to, and none when clicked", async () => {
		await openMarkdown();
		await page.click(".file-viewer-rendered");
		expect(await page.evaluate<string>(ACTIVE)).toBe("file-viewer-body file-viewer-rendered");
		expect(await page.evaluate<string>(RENDERED_OUTLINE)).toBe("none");
		// Back to the title line, on its path rather than a button, such as Open in editor, which may open Settings.
		await page.click(".file-viewer-title .diff-path");
		await tabTo("file-viewer-body file-viewer-rendered");
		expect(await page.evaluate<boolean>(`document.activeElement.matches(":focus-visible")`)).toBe(true);
		expect(await page.evaluate<string>(RENDERED_OUTLINE)).toBe("solid");
	}, 30_000);
});
