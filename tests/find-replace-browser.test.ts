import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { sampleSpreadEdit } from "../src/mainview/engine/mock-file-changes";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Find and replace in a real browser, over the mock engine (issue 1661): the
 * editor's replace row and keys, the same bar over an Uncommitted diff, the
 * side panel's Search view from the rail, Ctrl+Shift+F, and Shift+F12, its
 * groups and preview, replacing one match, one file, and everything, and the
 * setting off. The rules are tested without a window (search-view.test.ts,
 * worktree-text-replace.test.ts). Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const FEATURE = `${STORE}.getState().repositories[0].worktrees[1]`;
const CONTENT = `document.querySelector(".cm-content")`;
const DOC = `${CONTENT}.cmTile.view.state.doc.toString()`;
const FIND = `document.querySelector(".text-editor-find-field")`;
const REPLACE = `document.querySelector('.text-editor-replace-row input')`;
const ARROW = `document.querySelector(".text-editor-find-bar .replace-arrow")`;
const FOCUSED = `(document.activeElement?.getAttribute("aria-label") ?? null)`;
const PANEL = `document.querySelector('.side-panel[data-view="search"]')`;
const SUMMARY = `(${PANEL}?.querySelector(".search-view-summary")?.textContent ?? "")`;
const FILES = `[...document.querySelectorAll(".search-view-name")].map(row => row.title + " " + row.querySelector(".search-view-count").textContent).join(",")`;
const WINDOW_FITS = "document.scrollingElement.scrollHeight <= innerHeight && document.body.scrollHeight <= innerHeight";
const DIALOG = `document.querySelector("dialog[open]")`;
const onDisk = (path: string) => `${ENGINE}.readWorktreeFileNow(${FEATURE}.path, ${JSON.stringify(path)})`;
const button = (scope: string, text: string) => `[...${scope}.querySelectorAll("button")].find(found => found.textContent === ${JSON.stringify(text)})`;

const TEXT = "const needle = 1;\nneedle(needle);\n";
const OTHER = "// a needle here\n";

describe.skipIf(browserPath === null || process.platform === "win32")("find and replace in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.resize(1500, 600);
		await page.reload();
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		await page.evaluate(`(async () => {
			await ${STORE}.savePreferences({ findAndReplace: true });
			const feature = ${FEATURE};
			${ENGINE}.setWorktreeFile(feature.path, "src/one.ts", ${JSON.stringify(TEXT)});
			${ENGINE}.setWorktreeFile(feature.path, "src/two.ts", ${JSON.stringify(OTHER)});
			${STORE}.select(feature.id);
		})()`);
	}, 30_000);

	const openFile = async (text?: string) => {
		if (text !== undefined) await page.evaluate(`${ENGINE}.setWorktreeFile(${FEATURE}.path, "src/one.ts", ${JSON.stringify(text)})`);
		await page.evaluate(`${STORE}.openFile(${FEATURE}.id, "src/one.ts")`);
		await page.until(`${CONTENT} === document.activeElement`, "the editor took the keyboard");
	};

	test("Ctrl+F finds, Ctrl+H adds the replace row, and the keys and arrow switch, keeping the text", async () => {
		await openFile();
		await page.press("F", "ctrl");
		await page.until(`document.activeElement === ${FIND}`, "the find field took the keyboard");
		expect(await page.evaluate<boolean>(`${REPLACE} === null`)).toBe(true);
		await page.type("needle");
		await page.press("H", "ctrl");
		await page.until(`${REPLACE} !== null`, "Ctrl+H showed the replace row");
		await page.evaluate(`${REPLACE}.focus()`);
		await page.type("pin");
		await page.press("F", "ctrl");
		await page.until(`${REPLACE} === null`, "Ctrl+F hid the replace row");
		// From the text, with a match selected, the panel is asked again: the replacement stays.
		await page.press("Enter");
		await page.evaluate(`${CONTENT}.focus()`);
		await page.press("F", "ctrl");
		await page.press("H", "ctrl");
		await page.until(`${REPLACE}?.value === "pin"`, "the replacement was kept");
		expect(await page.evaluate<string>(`${FIND}.value`)).toBe("needle");
		await page.evaluate(`${ARROW}.click()`);
		await page.until(`${REPLACE} === null`, "the arrow hid the row");
		await page.evaluate(`${ARROW}.click()`);
		await page.until(`${REPLACE}?.value === "pin"`, "the arrow showed it again");
	}, 30_000);

	test("Enter replaces the match and moves on, and one undo takes back a Replace all", async () => {
		await openFile();
		await page.press("H", "ctrl");
		await page.until(`document.activeElement === ${FIND}`, "the find field took the keyboard");
		await page.type("needle");
		await page.evaluate(`${REPLACE}.focus()`);
		await page.type("pin");
		await page.press("Enter");
		await page.press("Enter");
		await page.until(`${DOC} === ${JSON.stringify("const pin = 1;\nneedle(needle);\n")}`, "Enter replaced the first match");
		await page.evaluate(`document.querySelector('.text-editor-find-bar [aria-label="Replace all"]').click()`);
		await page.until(`${DOC} === ${JSON.stringify("const pin = 1;\npin(pin);\n")}`, "Replace all replaced the rest");
		await page.evaluate(`${CONTENT}.focus()`);
		await page.press("Z", "ctrl");
		await page.until(`${DOC} === ${JSON.stringify("const pin = 1;\nneedle(needle);\n")}`, "one undo took it back");
		// Unsaved text only: the file on disk is as it was.
		expect(await page.evaluate<string>(onDisk("src/one.ts"))).toBe(TEXT);
	}, 30_000);

	test("a read-only file offers no replace", async () => {
		await page.evaluate(`${ENGINE}.setWorktreeFile(${FEATURE}.path, "src/mixed.ts", "needle\\r\\nneedle\\n")`);
		await page.evaluate(`${STORE}.openFile(${FEATURE}.id, "src/mixed.ts")`);
		await page.until(`${CONTENT} !== null && ${CONTENT}.cmTile.view.state.readOnly`, "the file showed read-only");
		await page.evaluate(`${CONTENT}.focus()`);
		await page.press("H", "ctrl");
		await page.until(`${FIND} !== null`, "the bar opened");
		expect(await page.evaluate<boolean>(`${REPLACE} === null && ${ARROW} === null`)).toBe(true);
	}, 30_000);

	test("Whole word, a regular expression with its groups, and Preserve case replace in a file tab, by button and by key", async () => {
		await openFile("add Add added\n");
		await page.press("H", "ctrl");
		await page.until(`${REPLACE} !== null`, "the widget opened");
		await page.type("(ad)d");
		await page.click(`.find-widget [aria-label="Use regular expression"]`);
		await page.click(`.find-widget [aria-label="Whole word"]`);
		await page.click(`.find-widget [aria-label="Preserve case"]`);
		await page.evaluate(`${REPLACE}.focus()`);
		await page.type("su$1");
		await page.until(`document.querySelector(".text-editor-find-count").textContent === "? of 2"`, "the two whole words were counted");
		await page.click(`.find-widget [aria-label="Replace all"]`);
		await page.until(`${DOC} === "suad SuAd added\\n"`, "each match was replaced in its capitals");
	});

	test("Find in selection replaces only inside the text selected", async () => {
		await openFile("one\none\none\n");
		await page.press("H", "ctrl");
		await page.until(`${REPLACE} !== null`, "the widget opened");
		await page.type("one");
		await page.evaluate(`${REPLACE}.focus()`);
		await page.type("two");
		const selection = `.find-widget [aria-label="Find in selection"]`;
		expect(await page.evaluate<boolean>(`document.querySelector('${selection}').disabled`)).toBe(true);
		await page.evaluate(`document.querySelectorAll(".find-widget [aria-label='Next match']")[0].click()`);
		await page.until(`!document.querySelector('${selection}').disabled`, "a match was selected");
		await page.click(selection);
		await page.until(`document.querySelector(".text-editor-find-count").textContent === "1 of 1"`, "only the selection was searched");
		await page.click(`.find-widget [aria-label="Replace all"]`);
		await page.until(`${DOC} === "two\\none\\none\\n"`, "only the selected match was replaced");
	});

	test("the Uncommitted diff's editor has the same bar, and one undo takes back its Replace all", async () => {
		const spread = sampleSpreadEdit("src/spread.ts", 60, [6, 24]);
		await page.evaluate(`(async () => {
			const repository = ${STORE}.getState().repositories[0];
			const feature = ${FEATURE};
			${ENGINE}.setFileChanges(feature.path, ${JSON.stringify([spread])});
			${STORE}.showSidePanel("changes");
			await ${STORE}.readChanges(repository.path, feature.id);
			await ${STORE}.compareChanges("uncommitted");
		})()`);
		await page.until(`document.querySelectorAll(".change-file").length === 1`, "the file was listed");
		await page.click(`.change-file[title="src/spread.ts"]`);
		await page.until(`document.querySelector(".diff-text-editor .cm-content") !== null`, "the diff showed its editor");
		const before = await page.evaluate<string>(DOC);
		await page.press("H", "ctrl");
		await page.until(`document.activeElement === document.querySelector(".diff-find-bar .text-editor-find-field")`, "the diff's bar opened");
		await page.type("export");
		await page.evaluate(`${REPLACE}.focus()`);
		await page.type("public");
		await page.press("Enter");
		await page.press("Enter");
		await page.until(`${DOC}.split("public").length === 2`, "one match was replaced");
		await page.press("Enter");
		await page.until(`${DOC}.split("public").length === 3`, "the next one was");
		await page.evaluate(`document.querySelector('.diff-find-bar [aria-label="Replace all"]').click()`);
		await page.until(`!${DOC}.includes("export")`, "every line of the file was replaced, folded ones too");
		await page.evaluate(`${CONTENT}.focus()`);
		await page.press("Z", "ctrl");
		await page.until(`${DOC}.split("public").length === 3`, "one undo took back the Replace all");
		// The lines it changed stay shown.
		expect(await page.evaluate<boolean>(`document.querySelector(".diff-text-editor .cm-content").textContent.includes("line45")`)).toBe(true);
		expect(before.includes("public")).toBe(false);
	}, 30_000);

	const openView = async () => {
		await page.press("F", "ctrlShift");
		await page.until(`${PANEL} !== null && ${FOCUSED} === "Search"`, "the Search view took the keyboard");
	};

	test("the Uncommitted diff's bar has the same switches: a regular expression, inside the lines selected", async () => {
		const spread = sampleSpreadEdit("src/spread.ts", 60, [6, 24]);
		await page.evaluate(`(async () => {
			const repository = ${STORE}.getState().repositories[0];
			const feature = ${FEATURE};
			${ENGINE}.setFileChanges(feature.path, ${JSON.stringify([spread])});
			${STORE}.showSidePanel("changes");
			await ${STORE}.readChanges(repository.path, feature.id);
			await ${STORE}.compareChanges("uncommitted");
		})()`);
		await page.until(`document.querySelectorAll(".change-file").length === 1`, "the file was listed");
		await page.click(`.change-file[title="src/spread.ts"]`);
		await page.until(`document.querySelector(".diff-text-editor .cm-content") !== null`, "the diff showed its editor");
		const view = `document.querySelector(".diff-text-editor .cm-content").cmTile.view`;
		await page.press("H", "ctrl");
		await page.until(`document.activeElement === document.querySelector(".diff-find-bar .text-editor-find-field")`, "the diff's bar opened");
		await page.type("line(\\d+)");
		await page.click(`.diff-find-bar [aria-label="Use regular expression"]`);
		// The editable diff marks what the pattern finds.
		await page.until(`document.querySelectorAll(".diff-text-editor .diff-match").length > 2`, "the pattern was marked");
		await page.evaluate(`${REPLACE}.focus()`);
		await page.type("row$1");
		// Lines 3 and 4 of the file, selected.
		await page.evaluate(`(() => { const editor = ${view}; editor.dispatch({ selection: { anchor: editor.state.doc.line(3).from, head: editor.state.doc.line(4).to } }); })()`);
		await page.click(`.diff-find-bar [aria-label="Find in selection"]`);
		await page.until(`document.querySelector(".diff-find-bar .text-editor-find-count").textContent === "? of 2"`, "only the selection was searched");
		await page.until(`document.querySelectorAll(".diff-text-editor .diff-match").length === 2`, "only the selection was marked");
		await page.click(`.diff-find-bar [aria-label="Replace all"]`);
		await page.until(`${view}.state.doc.toString().includes("row3 = 3;\\nexport const row4 = 4;\\nexport const line5")`, "only the selected lines changed");
			await page.click(`.diff-find-bar [aria-label="Close"]`);
		await page.press("F", "ctrl");
		await page.until(`document.querySelector('.diff-find-bar [aria-label="Find in selection"]')?.getAttribute("aria-pressed") === "false"`, "the whole file was searched again");
	});

	test("turning the setting off leaves a plain bar that searches the text as typed", async () => {
		await openFile("a.a axa\n");
		await page.press("F", "ctrl");
		await page.until(`document.querySelector(".find-widget") !== null`, "the widget opened");
		await page.type("a.a");
		await page.click(`.find-widget [aria-label="Use regular expression"]`);
		await page.until(`document.querySelector(".text-editor-find-count").textContent === "? of 2"`, "the pattern found both");
		await page.evaluate(`${STORE}.savePreferences({ findAndReplace: false })`);
		await page.until(`document.querySelector(".find-widget") === null && document.querySelector(".text-editor-find-count")?.textContent === "1 match"`, "the plain bar found the text alone");
	});

	test("Ctrl+Shift+F opens the view, which groups matches by file and keeps them after one is opened", async () => {
		await openView();
		await page.type("needle");
		await page.until(`${SUMMARY}.startsWith("4 results in 2 files")`, "the matches were listed");
		expect(await page.evaluate<string>(FILES)).toBe("src/one.ts 3,src/two.ts 1");
		await page.evaluate(`document.querySelectorAll(".search-view-line")[2].click()`);
		await page.until(`${CONTENT} !== null && ${CONTENT} === document.activeElement`, "the file opened");
		expect(await page.evaluate<string>(`document.querySelector(".text-editor-status span").textContent`)).toBe("Ln 2, Col 8");
		expect(await page.evaluate<string>(FILES)).toBe("src/one.ts 3,src/two.ts 1");
		// Hidden and shown again: the same rows, not searched again.
		const asked = await page.evaluate<number>(`${ENGINE}.textSearches().queries.length`);
		await page.evaluate(`${STORE}.toggleSidePanel("search")`);
		await page.until(`${PANEL} === null`, "the panel was hidden");
		await page.evaluate(`${STORE}.toggleSidePanel("search")`);
		await page.until(`${FILES} === "src/one.ts 3,src/two.ts 1"`, "the results came back");
		await Bun.sleep(300);
		expect(await page.evaluate<number>(`${ENGINE}.textSearches().queries.length`)).toBe(asked);
	}, 30_000);

	test("shows the replacement beside the struck text, and replaces one match, one file, and everything after asking", async () => {
		await openView();
		await page.type("needle");
		await page.until(`${SUMMARY}.startsWith("4 results in 2 files")`, "the matches were listed");
		await page.evaluate(`${PANEL}.querySelector(".replace-arrow").click()`);
		await page.evaluate(`${PANEL}.querySelector('input[aria-label="Replace"]').focus()`);
		await page.type("pin");
		await page.until(`document.querySelector(".search-view-old")?.textContent === "needle" && document.querySelector(".search-view-new")?.textContent === "pin"`, "the preview showed both");

		await page.evaluate(`document.querySelectorAll(".search-view-match .search-view-replace")[1].click()`);
		await page.until(`${SUMMARY}.startsWith("3 results in 2 files")`, "one match was replaced and searched again");
		expect(await page.evaluate<string>(onDisk("src/one.ts"))).toBe("const needle = 1;\npin(needle);\n");

		await page.evaluate(`document.querySelector('button[aria-label="Replace all in src/one.ts"]').click()`);
		await page.until(`${SUMMARY}.startsWith("1 result in 1 file")`, "the file's matches were replaced");
		expect(await page.evaluate<string>(onDisk("src/one.ts"))).toBe("const pin = 1;\npin(pin);\n");

		await page.evaluate(`${PANEL}.querySelector('button[aria-label="Replace all"]').click()`);
		await page.until(`${DIALOG} !== null`, "replacing everything asked first");
		expect(await page.evaluate<string>(`${DIALOG}.textContent`)).toContain("Replace 1 match in 1 file?");
		expect(await page.evaluate<string>(onDisk("src/two.ts"))).toBe(OTHER);
		await page.evaluate(`${button(DIALOG, "Replace")}.click()`);
		await page.until(`${SUMMARY}.includes("Replaced 1 match in 1 file.")`, "it said what was replaced");
		expect(await page.evaluate<string>(onDisk("src/two.ts"))).toBe("// a pin here\n");
	}, 30_000);

	test("skips and names a file with unsaved edits", async () => {
		await openFile();
		await page.type("x");
		await openView();
		await page.type("needle");
		await page.until(`${SUMMARY}.startsWith("4 results in 2 files")`, "the matches were listed");
		await page.evaluate(`${PANEL}.querySelector(".replace-arrow").click()`);
		await page.evaluate(`${PANEL}.querySelector('button[aria-label="Replace all"]').click()`);
		await page.until(`${DIALOG} !== null`, "it asked");
		await page.evaluate(`${button(DIALOG, "Replace")}.click()`);
		await page.until(`${SUMMARY}.includes("Skipped src/one.ts (unsaved edits).")`, "the unsaved file was named");
		expect(await page.evaluate<string>(onDisk("src/one.ts"))).toBe(TEXT);
		expect(await page.evaluate<string>(onDisk("src/two.ts"))).toBe("// a  here\n");
	}, 30_000);

	test("Shift+F12 shows a name's references in the view, and the list scrolls inside the panel", async () => {
		await page.evaluate(`${ENGINE}.setWorktreeFile(${FEATURE}.path, "src/many.ts", "needle;\\n".repeat(200))`);
		await openFile();
		await page.evaluate(`(() => { const view = ${CONTENT}.cmTile.view; view.dispatch({ selection: { anchor: 8 } }); })()`);
		await page.press("F12", "shift");
		await page.until(`${PANEL} !== null && ${SUMMARY}.startsWith("204 results in 3 files")`, "the references were listed");
		expect(await page.evaluate<boolean>(`${PANEL}.querySelector('[aria-label="Match case"]').getAttribute("aria-pressed") === "true"`)).toBe(true);
		expect(await page.evaluate<boolean>(WINDOW_FITS)).toBe(true);
		expect(await page.evaluate<boolean>(`(() => { const body = ${PANEL}.querySelector(".side-panel-body"); return body.scrollHeight > body.clientHeight && getComputedStyle(body).position === "relative"; })()`)).toBe(true);
	}, 30_000);

	test("asked for by a key again, words are searched again, over lines a definition showed too", async () => {
		await page.evaluate(`(() => {
			const path = ${FEATURE}.path;
			${ENGINE}.setWorktreeFile(path, "src/a.ts", "export function widget() {}\\n");
			${ENGINE}.setWorktreeFile(path, "src/b.ts", "export function widget() {}\\n");
			${ENGINE}.setWorktreeFile(path, "src/use.ts", "widget();\\n");
			${STORE}.openFile(${FEATURE}.id, "src/use.ts");
		})()`);
		await page.until(`${CONTENT} !== null && ${CONTENT} === document.activeElement`, "the editor took the keyboard");
		// F12 reads the file's syntax tree, so its language has to be there.
		await page.until(`document.querySelector(".text-editor-status")?.textContent.includes("TypeScript") === true`, "the language loaded");
		const atName = `${CONTENT}.cmTile.view.dispatch({ selection: { anchor: 2 } })`;
		await page.evaluate(atName);
		await page.press("F12");
		await page.until(`${SUMMARY}.startsWith("2 results in 2 files")`, "the definitions were listed");
		await page.evaluate(`${CONTENT}.focus()`);
		await page.evaluate(atName);
		await page.press("F12", "shift");
		await page.until(`${SUMMARY}.startsWith("3 results in 3 files")`, "the references were searched");
		await page.evaluate(`${ENGINE}.setWorktreeFile(${FEATURE}.path, "src/more.ts", "widget();\\n")`);
		await page.evaluate(`${STORE}.toggleSearchFiles({ query: "widget" })`);
		await page.until(`${SUMMARY}.startsWith("4 results in 4 files")`, "the same words were searched again");
	}, 30_000);

	test("says a stopped search was, and Enter runs it again", async () => {
		await page.evaluate(`(() => {
			const search = ${ENGINE}.searchWorktreeText;
			${ENGINE}.searchWorktreeText = async () => {
				${ENGINE}.searchWorktreeText = search;
				return { outcome: "stopped" };
			};
		})()`);
		await openView();
		await page.type("needle");
		await page.until(`${SUMMARY}.includes("The search was stopped.")`, "it said so");
		await page.press("Enter");
		await page.until(`${SUMMARY}.startsWith("4 results in 2 files")`, "Enter searched again");
	}, 30_000);

	test("replaces one match after another from the keyboard, and drops the report once the words change", async () => {
		await openView();
		await page.type("needle");
		await page.until(`${SUMMARY}.startsWith("4 results in 2 files")`, "the matches were listed");
		await page.evaluate(`${PANEL}.querySelector(".replace-arrow").click()`);
		await page.evaluate(`document.querySelector(".search-view-match .search-view-replace").focus()`);
		const atRow = `document.activeElement?.matches(".search-view-match .search-view-replace") === true && document.activeElement.getAttribute("aria-disabled") === "false"`;
		await page.press("Enter");
		await page.until(`${SUMMARY}.startsWith("3 results in 2 files") && ${atRow}`, "the next row's button took the keyboard");
		await page.press("Enter");
		await page.until(`${SUMMARY}.startsWith("2 results in 2 files") && ${atRow}`, "and again");
		expect(await page.evaluate<boolean>(`${SUMMARY}.includes("Replaced 1 match")`)).toBe(true);
		await page.evaluate(`${PANEL}.querySelector(".side-panel-search input").select()`);
		await page.evaluate(`${PANEL}.querySelector(".side-panel-search input").focus()`);
		await page.type("here");
		await page.until(`${SUMMARY}.startsWith("1 result in 1 file")`, "the new words were searched");
		expect(await page.evaluate<boolean>(`${SUMMARY}.includes("Replaced")`)).toBe(false);
	}, 30_000);

	test("a replace from a row leaves the keyboard where the person went meanwhile", async () => {
		await openFile();
		await openView();
		await page.type("needle");
		await page.until(`${SUMMARY}.startsWith("4 results in 2 files")`, "the matches were listed");
		await page.evaluate(`${PANEL}.querySelector(".replace-arrow").click()`);
		await page.evaluate(`${ENGINE}.holdTextSearch("needle")`);
		await page.evaluate(`(() => { const button = document.querySelectorAll(".search-view-match .search-view-replace")[3]; button.focus(); button.click(); })()`);
		await page.until(`${SUMMARY}.startsWith("Searching")`, "the search after the replace was under way");
		await page.evaluate(`${CONTENT}.focus()`);
		await page.evaluate(`${ENGINE}.releaseTextSearch("needle")`);
		await page.until(`${SUMMARY}.startsWith("3 results in 1 file")`, "the answer came");
		await Bun.sleep(100);
		expect(await page.evaluate<boolean>(`document.activeElement === ${CONTENT}`)).toBe(true);
	}, 30_000);

	test("the palette opens the view with the keyboard in it", async () => {
		await openFile();
		await page.press("P", "ctrlShift");
		await page.until(`document.querySelector("dialog.command-palette[open], dialog[open] .palette-input") !== null`, "the palette opened");
		await page.type("search in files");
		await page.press("Enter");
		await page.until(`document.querySelector("dialog[open]") === null && ${PANEL} !== null && ${FOCUSED} === "Search"`, "the view took the keyboard");
	}, 30_000);

	test("the rail has a Search button only while the setting is on, and off, the keys do as before", async () => {
		expect(await page.evaluate<boolean>(`document.getElementById("side-panel-rail-search") !== null`)).toBe(true);
		await page.evaluate(`${STORE}.savePreferences({ findAndReplace: false })`);
		await page.until(`document.getElementById("side-panel-rail-search") === null`, "the button went");
		await page.press("F", "ctrlShift");
		await page.until(`document.querySelector("dialog.search-files[open]") !== null`, "the box opened");
		await page.press("Escape");
		await openFile();
		await page.press("H", "ctrl");
		await page.press("F", "ctrl");
		await page.until(`${FIND} !== null`, "the bar opened");
		expect(await page.evaluate<boolean>(`${ARROW} === null && ${REPLACE} === null`)).toBe(true);
	}, 30_000);
});
