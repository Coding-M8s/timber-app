import { describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath } from "./support/browser";
import { BUILT_IN_THEMES, DEFAULT_DARK_THEME, DEFAULT_LIGHT_THEME } from "../src/shared/builtin-themes";
import { parseColor } from "../src/shared/color";
import { writeTheme } from "../src/shared/theme";
import { ACTIVE, CARET_SHOWS, DOC_LENGTH, ENGINE, KEYWORD_COLOR, LONG, STATUS, STORE, UNSAVED, VIEW, openEditorPage } from "./support/text-editor";

/**
 * The File tab's editor in a real browser, over the mock engine, on a
 * TypeScript file of 10,000 lines: it opens straight in the editor, colored,
 * with colors that follow the theme, an edit on disk shows in place, and a
 * link's line and column put the caret there. Typing, undo and redo, Tab and
 * Enter, brackets, comments, and focus outlines are in
 * ./text-editor-keyboard-browser.test.ts, and search and Save in
 * ./text-editor-search-browser.test.ts (split for CI time, issue 584). The
 * rest is tested without a window. Skipped where no browser is installed.
 */

/** The caret's line is about the middle of the editor's view. */
const CARET_LINE_CENTERED = `(() => {
	const line = document.querySelector(".cm-activeLine");
	if (line === null) return false;
	const at = line.getBoundingClientRect();
	const view = ${VIEW}.scrollDOM.getBoundingClientRect();
	return Math.abs((at.top + at.bottom) / 2 - (view.top + view.bottom) / 2) <= at.height * 2;
})()`;
const rgb = (color: string) => {
	const { r, g, b } = parseColor(color)!;
	return `rgb(${r}, ${g}, ${b})`;
};

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("the editor in a real browser", () => {
	let page: BrowserPage;
	openEditorPage(opened => (page = opened));

	test("opens a code file straight in the editor, colored, with no Source / Edit switch", async () => {
		expect(await page.evaluate<boolean>(`document.querySelector('[role="radiogroup"]') === null`)).toBe(true);
		await page.until(`document.querySelector(".text-editor-language").textContent === "TypeScript"`, "the status line named the language");
		// The test page starts with no theme on it, as main.tsx is not there to put one; saving one puts it on.
		await page.evaluate(`${STORE}.savePreferences({ theme: { mode: "fixed", theme: "timber-light" } })`);
		await page.until(`${KEYWORD_COLOR} === ${JSON.stringify(rgb(DEFAULT_LIGHT_THEME.terminal.magenta))}`, "keywords were drawn in the theme's magenta");
		// Strings in green, from the same palette.
		const stringColor = await page.evaluate<string>(`(() => {
			const text = [...document.querySelectorAll(".cm-line span")].find(span => span.textContent === '"a line of the long file"');
			return text ? getComputedStyle(text).color : "none";
		})()`);
		expect(stringColor).toBe(rgb(DEFAULT_LIGHT_THEME.terminal.green));
		await page.evaluate(`${STORE}.savePreferences({ theme: { mode: "fixed", theme: "timber-dark" } })`);
	}, 30_000);

	test("colors PHP's $this and self as keywords, class and namespace names as types, and parameters as definitions, in either theme", async () => {
		const php = "<?php\nnamespace App\\Models;\n\nclass User extends Model implements HasName\n{\n    public function greet(string $who): string\n    {\n        return self::format($this->name, $who);\n    }\n}\n";
		await page.evaluate(`(() => {
			const feature = ${STORE}.getState().repositories[0].worktrees[1];
			${ENGINE}.setWorktreeFile(feature.path, "src/User.php", ${JSON.stringify(php)});
			${STORE}.openFile(feature.id, "src/User.php");
		})()`);
		await page.until(`document.querySelector(".text-editor-language")?.textContent === "PHP"`, "the status line named PHP");
		/** The color of the innermost piece of the line drawn with exactly this text. */
		const colorOf = (text: string, nth = 0) => `(() => {
			const pieces = [...document.querySelectorAll(".cm-line span")].filter(span => span.textContent === ${JSON.stringify(text)} && span.children.length === 0);
			return pieces[${nth}] ? getComputedStyle(pieces[${nth}]).color : "none";
		})()`;
		for (const theme of [DEFAULT_LIGHT_THEME, DEFAULT_DARK_THEME]) {
			await page.evaluate(`${STORE}.savePreferences({ theme: { mode: "fixed", theme: ${JSON.stringify(theme.id)} } })`);
			const { magenta, yellow, red, foreground } = theme.terminal;
			await page.until(`${colorOf("$this")} === ${JSON.stringify(rgb(magenta))}`, `$this took ${theme.name}'s keyword color`);
			expect({
				self: await page.evaluate<string>(colorOf("self")),
				App: await page.evaluate<string>(colorOf("App")),
				Models: await page.evaluate<string>(colorOf("Models")),
				Model: await page.evaluate<string>(colorOf("Model")),
				HasName: await page.evaluate<string>(colorOf("HasName")),
				parameter: await page.evaluate<string>(colorOf("$who", 0)),
				use: await page.evaluate<string>(colorOf("$who", 1)),
			}).toEqual({ self: rgb(magenta), App: rgb(yellow), Models: rgb(yellow), Model: rgb(yellow), HasName: rgb(yellow), parameter: rgb(red), use: rgb(foreground) });
		}
		await page.evaluate(`${STORE}.savePreferences({ theme: { mode: "fixed", theme: "timber-dark" } })`);
	}, 30_000);

	test("changing the theme, to a built-in one or a custom one, recolors the open file", async () => {
		await page.until(`${KEYWORD_COLOR} !== "none"`, "the file was colored");
		const nord = BUILT_IN_THEMES.find(theme => theme.id === "nord")!;
		await page.evaluate(`${STORE}.savePreferences({ theme: { mode: "fixed", theme: "nord" } })`);
		await page.until(`${KEYWORD_COLOR} === ${JSON.stringify(rgb(nord.terminal.magenta))}`, "keywords took Nord's magenta");
		const custom = writeTheme({ ...DEFAULT_DARK_THEME, id: "custom-loud", name: "Loud", terminal: { ...DEFAULT_DARK_THEME.terminal, magenta: "#ff0000" } });
		await page.evaluate(`${STORE}.savePreferences({ customThemes: [${JSON.stringify(custom)}], theme: { mode: "fixed", theme: "custom-loud" } })`);
		await page.until(`${KEYWORD_COLOR} === "rgb(255, 0, 0)"`, "keywords took the custom theme's magenta");
		await page.evaluate(`${STORE}.savePreferences({ customThemes: [], theme: { mode: "fixed", theme: "timber-dark" } })`);
	}, 30_000);

	test("an edit on disk shows by itself, in place: the caret line, scroll, and open search stay, and undo does not bring the old text back", async () => {
		const feature = `${STORE}.getState().repositories[0].worktrees[1].path`;
		await page.evaluate(`${VIEW}.dispatch({ selection: { anchor: ${VIEW}.state.doc.line(5000).from + 3 } })`);
		// A key typed and taken away again: nothing unsaved, but a step in the history, recorded against the old text.
		await page.type("q");
		await page.evaluate(`(() => {
			const view = ${VIEW};
			const head = view.state.selection.main.head;
			view.dispatch({ changes: { from: head - 1, to: head }, userEvent: "delete.backward" });
		})()`);
		await page.until(`!(${UNSAVED})`, "the file was as on disk again");
		await page.press("F", "ctrl");
		await page.until(`document.querySelector(".text-editor-find-field") !== null`, "the search bar showed");
		await page.evaluate(`${VIEW}.focus()`);
		const scrollBefore = await page.evaluate<number>(`${VIEW}.scrollDOM.scrollTop`);
		expect(scrollBefore).toBeGreaterThan(1000);
		// An agent puts a line at the top and changes line 4,000.
		const changed = LONG.split("\n");
		changed[3999] = "\tconst changed = 1;";
		const tellShown = `(() => { const w = ${ENGINE}.watchedShownFiles(); if (w) for (const file of w.files) ${ENGINE}.tellShownFile({ ask: w.ask, file }); })()`;
		await page.evaluate(`${ENGINE}.setWorktreeFile(${feature}, "src/long.ts", ${JSON.stringify(`// header\n${changed.join("\n")}`)})`);
		await page.evaluate(tellShown);
		await page.until(`${VIEW}.state.doc.line(1).text === "// header"`, "the new text showed with no button pressed");
		expect(await page.evaluate<string>(STATUS)).toBe("Ln 5,000, Col 4");
		expect(Math.abs(await page.evaluate<number>(`${VIEW}.scrollDOM.scrollTop`) - scrollBefore)).toBeLessThan(40);
		expect(await page.evaluate<boolean>(`document.querySelector(".text-editor-find-field") !== null`)).toBe(true);
		expect(await page.evaluate<boolean>(UNSAVED)).toBe(false);
		expect(await page.evaluate<boolean>(`[...document.querySelectorAll(".file-viewer-title button")].some(button => button.textContent === "Read again")`)).toBe(false);
		// Undo has nothing from before the new text.
		const reloaded = await page.evaluate<string>(`${VIEW}.state.doc.toString()`);
		await page.evaluate(`${VIEW}.focus()`);
		await page.press("Z", "ctrl");
		await page.press("Z", "ctrl");
		expect(await page.evaluate<string>(`${VIEW}.state.doc.toString()`) === reloaded).toBe(true);
		expect(await page.evaluate<boolean>(UNSAVED)).toBe(false);

		// With unsaved edits, the text stays, and the note offers Load from disk, which asks first.
		await page.type("x");
		await page.until(UNSAVED, "the file showed as unsaved");
		await page.evaluate(`${ENGINE}.setWorktreeFile(${feature}, "src/long.ts", "const fresh = 1;\\n")`);
		await page.evaluate(tellShown);
		await page.until(`document.querySelector(".file-disk-change") !== null`, "the note said the file changed on disk");
		expect(await page.evaluate<string>(`${VIEW}.state.doc.line(1).text`)).toBe("// header");
		await page.evaluate(`[...document.querySelectorAll(".file-disk-change button")].find(button => button.textContent === "Load from disk").click()`);
		await page.until(`document.querySelector('[role="alertdialog"]')?.textContent.includes("Loading it from disk drops them") === true`, "Load from disk asked first");
		await page.evaluate(`[...document.querySelectorAll('[role="alertdialog"] button')].find(button => button.textContent === "Discard").click()`);
		await page.until(`${VIEW}.state.doc.toString() === "const fresh = 1;\\n"`, "the editor showed the text on disk");
		await page.type("x");
		await page.press("S", "ctrl");
		await page.until(`!(${UNSAVED})`, "the file was saved");
		const saved = await page.evaluate<string>(`${ENGINE}.readWorktreeFileNow(${feature}, "src/long.ts")`);
		expect(saved.length).toBe("const fresh = 1;\n".length + 1);
	}, 60_000);

	/** Opens a file of the worktree at a place, as a terminal link with a line does. */
	async function openAt(path: string, at: string) {
		await page.evaluate(`(() => {
			const feature = ${STORE}.getState().repositories[0].worktrees[1];
			${STORE}.openFile(feature.id, ${JSON.stringify(path)}, ${at});
		})()`);
	}

	test("a link's line and column put the caret there, its line in the middle of the view, with the keyboard in the text", async () => {
		// A theme on, so the caret's line is marked in a color; light first, as the saved choice may already be dark.
		await page.evaluate(`${STORE}.savePreferences({ theme: { mode: "fixed", theme: "timber-light" } })`);
		await page.evaluate(`${STORE}.savePreferences({ theme: { mode: "fixed", theme: "timber-dark" } })`);
		await page.evaluate(`${STORE}.showTab("workspace")`);
		await openAt("src/long.ts", "{ line: 8000, column: 4 }");
		await page.until(`${STATUS} === "Ln 8,000, Col 4"`, "the caret went to line 8,000, column 4");
		await page.until(CARET_LINE_CENTERED, "the caret's line was in the middle of the view");
		expect(await page.evaluate<string>(ACTIVE)).toBe("cm-content");
		expect(await page.evaluate<boolean>(CARET_SHOWS)).toBe(true);
		expect(await page.evaluate<boolean>(`${STORE}.getState().files[${STORE}.getState().shownDocs[${STORE}.getState().selection.worktree]].goTo === null`)).toBe(true);

		// Asked again while the File tab shows, the editor that is there goes.
		await openAt("src/long.ts", "{ line: 120 }");
		await page.until(`${STATUS} === "Ln 120, Col 1"`, "the caret went to line 120");
		await page.until(CARET_LINE_CENTERED, "line 120 was in the middle of the view");
		expect(await page.evaluate<string>(ACTIVE)).toBe("cm-content");
	}, 30_000);

	test("a second link into the open file moves the caret and keeps unsaved edits", async () => {
		await page.type("abc");
		await page.until(UNSAVED, "the file showed as unsaved");
		await page.evaluate(`${STORE}.showTab("workspace")`);
		await openAt("src/long.ts", "{ line: 20, column: 2 }");
		await page.until(`${STATUS} === "Ln 20, Col 2"`, "the caret went to line 20, column 2");
		expect(await page.evaluate<boolean>(`${STORE}.getState().dialog === null`)).toBe(true);
		expect(await page.evaluate<boolean>(UNSAVED)).toBe(true);
		expect(await page.evaluate<number>(DOC_LENGTH)).toBe(LONG.length + 3);
		// The undo history came along too.
		await page.press("Z", "ctrl");
		await page.until(`${DOC_LENGTH} === ${LONG.length}`, "undo took the typing away");
	}, 30_000);

	test("a line past the end goes to the last line, and a column past a line's end to its end", async () => {
		await page.evaluate(`${STORE}.showTab("workspace")`);
		await openAt("src/long.ts", "{ line: 99999, column: 7 }");
		await page.until(`${STATUS} === "Ln 10,001, Col 1"`, "the caret went to the last line");
		await openAt("src/long.ts", "{ line: 3, column: 999 }");
		const end = LONG.split("\n")[2]!.length + 1;
		await page.until(`${STATUS} === "Ln 3, Col ${end}"`, "the caret went to the end of line 3");
	}, 30_000);

	test("Markdown with a line opens in Source, read-only, at that line", async () => {
		const notes = Array.from({ length: 200 }, (_, index) => `Line ${index + 1} of the notes.`).join("\n") + "\n";
		await page.evaluate(`(() => {
			const feature = ${STORE}.getState().repositories[0].worktrees[1];
			${ENGINE}.setWorktreeFile(feature.path, "docs/design.md", ${JSON.stringify(notes)});
		})()`);
		await openAt("docs/design.md", "{ line: 120 }");
		await page.until(`${STATUS} === "Ln 120, Col 1"`, "the caret went to line 120 of the source");
		expect(await page.evaluate<string>(`document.querySelector(".file-viewer .mode-option.selected")?.textContent ?? "none"`)).toBe("Source");
		expect(await page.evaluate<string>(`document.querySelector(".text-editor-hint").textContent`)).toStartWith("Read-only.");
		expect(await page.evaluate<string>(ACTIVE)).toBe("cm-content");
		await page.until(CARET_LINE_CENTERED, "line 120 was in the middle of the view");
	}, 30_000);
});
