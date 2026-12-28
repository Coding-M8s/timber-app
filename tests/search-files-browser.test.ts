import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

type Point = { x: number; y: number };

/**
 * Search in files in a real browser, over the mock engine: Ctrl+Shift+F
 * from anywhere, a focused terminal, and the text editor, typing, the marked
 * matches, opening a line with Enter and a click, a stale answer that comes
 * late, a file with unsaved edits, a long list in a short window, the
 * palette's row, the key set in Settings, Shortcuts, and the text the box
 * starts with: what is selected in the editor, a diff, a terminal, or
 * rendered Markdown, or the word at the editor's cursor (issue 760). Its
 * words and marks are tested without a window (search-files.test.ts,
 * search-files-start.test.ts). Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const BOX = `document.querySelector('dialog.search-files[open]')`;
const OPEN = `${BOX} !== null`;
const CLOSED = `${BOX} === null`;
const ROWS = `[...document.querySelectorAll("dialog.search-files .search-files-row")].map(row => row.querySelector(".search-files-place").textContent).join(",")`;
const ROW_COUNT = `document.querySelectorAll("dialog.search-files .search-files-row").length`;
const IN_BOX = `document.activeElement?.classList.contains("palette-input") === true && ${BOX}?.contains(document.activeElement) === true`;
const OPEN_FILE = `(() => { const state = ${STORE}.getState(); const id = state.selection?.worktree; return state.tab === "workspace" && id ? state.files[state.shownDocs[id]]?.path ?? null : null; })()`;
const STATUS = `document.querySelector(".text-editor-status span")?.textContent ?? null`;
const UNSAVED = `document.querySelector(".file-unsaved") !== null`;
const FEATURE = `${STORE}.getState().repositories[0].worktrees[1].id`;
const INPUT = `${BOX}.querySelector(".palette-input")`;
/** The box's text and the part of it selected. */
const BOX_TEXT = `(() => { const input = ${INPUT}; return { value: input.value, selected: input.value.slice(input.selectionStart, input.selectionEnd) }; })()`;
const CONTENT = `document.querySelector(".cm-content")`;
const VIEW = `${CONTENT}.cmTile.view`;
const NOTES = "# Notes\n\nA paragraph of plain words.\nAnother line.\n";

/** Select `text` in the first element `root` names with a page range, its first match, across elements if need be, and leave no element focused. */
const selectText = (root: string, text: string, through?: string) => `(() => {
	const root = ${root};
	const nodes = [];
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node);
	const joined = nodes.map(node => node.data).join("");
	const from = joined.indexOf(${JSON.stringify(text)});
	const to = ${through === undefined ? `from + ${text.length}` : `joined.indexOf(${JSON.stringify(through)}) + ${through.length}`};
	const place = index => {
		let start = 0;
		for (const node of nodes) {
			if (index <= start + node.data.length) return [node, index - start];
			start += node.data.length;
		}
		return null;
	};
	const range = document.createRange();
	range.setStart(...place(from));
	range.setEnd(...place(to));
	document.activeElement?.blur();
	getSelection().removeAllRanges();
	getSelection().addRange(range);
	return getSelection().toString();
})()`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("search in files in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		await page.evaluate(`${STORE}.select(${FEATURE})`);
	}, 30_000);

	const openBox = async () => {
		await page.press("F", "ctrlShift");
		await page.until(OPEN, "search in files opened");
		await page.until(IN_BOX, "the box took the keyboard");
	};

	test("Ctrl+Shift+F opens it from anywhere, named for the worktree, and closes it again, giving the keyboard back; so does Escape", async () => {
		await page.evaluate(`document.querySelector(".group-header").focus()`);
		const before = await page.evaluate<string>(`document.activeElement.className`);
		await openBox();
		expect(await page.evaluate<string>(`${BOX}.querySelector(".quick-open-where").textContent`)).toBe(`in ${await page.evaluate<string>(`${STORE}.getState().repositories[0].worktrees[1].branch`)}`);
		await page.press("F", "ctrlShift");
		await page.until(CLOSED, "search in files closed");
		expect(await page.evaluate<string>(`document.activeElement.className`)).toBe(before);
		await openBox();
		await page.press("Escape");
		await page.until(CLOSED, "Escape closed it");
	}, 30_000);

	test("typing finds the matching lines with their file and line, the text marked; Enter opens the file at the line", async () => {
		await openBox();
		await page.type("retry five");
		await page.until(`${ROWS} === "docs/plan.md:6"`, "the search found docs/plan.md line 6");
		expect(await page.evaluate<string>(`[...${BOX}.querySelectorAll(".search-files-row.active mark")].map(mark => mark.textContent).join("")`)).toBe("Retry five");
		expect(await page.evaluate<string>(`${BOX}.querySelector(".search-files-text").textContent`)).toBe("2. Retry five times, 250 ms apart.");
		expect(await page.evaluate<string>(`${BOX}.querySelector(".palette-hint").textContent`)).toBe("Enter opens docs/plan.md at line 6.");
		await page.press("Enter");
		await page.until(CLOSED, "search in files closed");
		await page.until(`${OPEN_FILE} === "docs/plan.md"`, "the file opened in the File tab");
		await page.until(`${STATUS} === "Ln 6, Col 4"`, "the caret went to the match");
	}, 30_000);

	test("an arrow key pressed the moment new rows show moves the highlight, and it stays there (issue 1130)", async () => {
		await openBox();
		await page.type("expect(chec");
		await page.until(`${ROW_COUNT} === 2`, "both lines were found");
		// Pressed by the page itself as the marked text changes, before the browser has drawn it: a key sent from here comes later.
		await page.evaluate(`(() => {
			window.arrowPressed = false;
			new MutationObserver((_, watch) => {
				if (${BOX}.querySelector("mark")?.textContent !== "expect(check") return;
				watch.disconnect();
				${INPUT}.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
				window.arrowPressed = true;
			}).observe(${BOX}.querySelector(".search-files-list"), { subtree: true, childList: true, characterData: true });
		})()`);
		await page.type("k");
		await page.until(`window.arrowPressed`, "the new rows showed and the arrow key was pressed");
		await page.evaluate(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))`);
		expect(await page.evaluate<string>(`${BOX}.querySelector(".search-files-row.active .search-files-place").textContent`)).toBe("tests/unit/login.test.ts:3");
	}, 30_000);

	test("a click opens the line clicked, and a capital letter minds case", async () => {
		await openBox();
		await page.type("expect(check");
		await page.until(`${ROWS} === "tests/unit/login.test.ts:2,tests/unit/login.test.ts:3"`, "both lines were found");
		await page.click(`dialog.search-files .search-files-row:nth-child(2)`);
		await page.until(`${OPEN_FILE} === "tests/unit/login.test.ts"`, "the file opened");
		await page.until(`${STATUS} === "Ln 3, Col 2"`, "the caret went to the clicked line");
		await openBox();
		await page.type("Checked");
		await page.until(`document.querySelector("dialog.search-files .palette-empty")?.textContent === 'No file holds "Checked".'`, "nothing matched with a capital C");
	}, 30_000);

	test("each keystroke stops the search still running, and a stale answer that comes late never replaces newer results", async () => {
		await page.evaluate(`${ENGINE}.holdTextSearch("line 1")`);
		await openBox();
		await page.type("line 1");
		await page.until(`${ENGINE}.textSearches().queries.includes("line 1")`, "the first search started");
		const stops = await page.evaluate<number>(`${ENGINE}.textSearches().stops`);
		await page.type("2");
		await page.until(`${ROWS} === "report.txt:12,report.txt:120"`, "the newer search showed");
		expect(await page.evaluate<number>(`${ENGINE}.textSearches().stops`)).toBeGreaterThan(stops);
		await page.evaluate(`${ENGINE}.releaseTextSearch("line 1")`);
		// Time for the late answer to arrive and be drawn, were it kept.
		await page.evaluate(`new Promise(resolve => setTimeout(resolve, 300))`);
		expect(await page.evaluate<string>(ROWS)).toBe("report.txt:12,report.txt:120");
	}, 30_000);

	test("Ctrl+Shift+F from a focused terminal and from the text editor opens it, and the editor's own search does not", async () => {
		await page.press("T", "ctrl");
		await page.until(`document.activeElement?.classList.contains("xterm-helper-textarea") === true`, "the terminal took the keyboard");
		await openBox();
		await page.press("Escape");
		await page.until(CLOSED, "search in files closed");
		await page.evaluate(`${STORE}.openFile(${FEATURE}, "report.txt")`);
		await page.until(`document.querySelector(".cm-content") !== null`, "the editor showed");
		await page.evaluate(`document.querySelector(".cm-content").focus()`);
		await openBox();
		expect(await page.evaluate<boolean>(`document.querySelector(".cm-search") === null`)).toBe(true);
	}, 30_000);

	test("a file with unsaved edits keeps its tab, and the palette's row opens it with its key shown", async () => {
		await page.evaluate(`${STORE}.openFile(${FEATURE}, "report.txt")`);
		await page.until(`document.querySelector(".cm-content") !== null`, "the editor showed");
		await page.evaluate(`document.querySelector(".cm-content").focus()`);
		await page.type("x");
		await page.until(UNSAVED, "the file showed as unsaved");
		await openBox();
		await page.type("retry five");
		await page.until(`${ROWS} === "docs/plan.md:6"`, "the search found docs/plan.md");
		await page.press("Enter");
		// Typing kept report.txt's tab, so the file opens in a tab of its own and the edits stay, unasked (issue 746).
		await page.until(`${OPEN_FILE} === "docs/plan.md"`, "docs/plan.md opened in a tab of its own");
		expect(await page.evaluate<string | null>(`${STORE}.getState().dialog?.kind ?? null`)).toBeNull();
		expect(await page.evaluate<string[]>(`Object.values(${STORE}.getState().files).filter(view => view.draft !== null).map(view => view.path)`)).toEqual(["report.txt"]);

		await page.press("P", "ctrlShift");
		await page.until(`document.querySelector("dialog.palette[open] .palette-input") !== null`, "the palette opened");
		await page.type("search in files");
		const ROW = `[...document.querySelectorAll("dialog.palette .palette-row")].find(row => row.textContent.includes("Search in files"))`;
		await page.until(`${ROW} !== undefined`, "the palette found search in files");
		expect(await page.evaluate<string>(`${ROW}.querySelector(".palette-shortcut").textContent`)).toBe("Ctrl+Shift+F");
		await page.press("Enter");
		await page.until(OPEN, "the palette opened search in files");
	}, 30_000);

	test("many matches scroll inside the box in a short window, the page staying the window's height, and the line under the list says only the first are shown", async () => {
		const [width, height] = await page.evaluate<[number, number]>("[innerWidth, innerHeight]");
		await page.resize(1270, 480);
		try {
			await openBox();
			await page.type("compute(");
			await page.until(`${ROW_COUNT} === 500`, "the first 500 matches showed");
			expect(await page.evaluate<string>(`${BOX}.querySelector(".palette-hint").textContent`)).toBe("Only the first 500 matches are shown.");
			for (let step = 0; step < 30; step++) await page.press("ArrowUp");
			const sizes = await page.evaluate<{ page: number; window: number; list: boolean; position: string }>(`({
				page: document.documentElement.scrollHeight, window: innerHeight,
				list: ${BOX}.querySelector(".search-files-list").scrollHeight > ${BOX}.querySelector(".search-files-list").clientHeight,
				position: getComputedStyle(${BOX}.querySelector(".search-files-list")).position,
			})`);
			expect(sizes).toEqual({ page: 480, window: 480, list: true, position: "relative" });
		} finally {
			await page.resize(width, height);
		}
	}, 30_000);

	describe("the text it starts with", () => {
		/** Open `path` of the feature worktree, holding `text`, in the File tab. */
		const openFile = async (path: string, text: string) => {
			await page.evaluate(`(() => {
				const feature = ${STORE}.getState().repositories[0].worktrees[1];
				${ENGINE}.setWorktreeFile(feature.path, ${JSON.stringify(path)}, ${JSON.stringify(text)});
				${STORE}.openFile(feature.id, ${JSON.stringify(path)});
			})()`);
			await page.until(`${STORE}.getState().files[${STORE}.getState().shownDocs[${FEATURE}]]?.result?.outcome === "read"`, "the file was read");
		};

		const CODE = "export const retryBudget = 5;\n\nexport function computeTotal(items) {\n\treturn items.length;\n}\n";
		/** Open src/budget.ts, holding `CODE`, in the editor. */
		const openPlan = async () => {
			await openFile("src/budget.ts", CODE);
			await page.until(`${CONTENT} !== null`, "the editor showed");
		};
		/** Give the editor the keyboard, and set its selection from `anchor` to `head`, counted in the text. */
		const editorSelects = async (anchor: number, head = anchor) => {
			await page.evaluate(`(() => { ${CONTENT}.focus(); ${VIEW}.dispatch({ selection: { anchor: ${anchor}, head: ${head} } }); })()`);
			await page.until(`${CONTENT} === document.activeElement`, "the editor took the keyboard");
		};
		/** Where `text` starts in src/budget.ts, opened in the editor. */
		const inPlan = async (text: string) => {
			await openPlan();
			return page.evaluate<number>(`${VIEW}.state.doc.toString().indexOf(${JSON.stringify(text)})`);
		};

		test("a selection on one line in the editor fills the box, selected, and searches it; typing replaces it", async () => {
			const at = await inPlan("retryBudget = 5");
			await editorSelects(at, at + "retryBudget = 5".length);
			await openBox();
			expect(await page.evaluate(BOX_TEXT)).toEqual({ value: "retryBudget = 5", selected: "retryBudget = 5" });
			await page.until(`${ROWS} === "src/budget.ts:1"`, "the search found src/budget.ts line 1");
			await page.type("plans");
			expect(await page.evaluate(BOX_TEXT)).toEqual({ value: "plans", selected: "" });
		}, 30_000);

		test("in the editor with nothing selected, the word at the cursor; with no word there, an empty box", async () => {
			await editorSelects(await inPlan("computeTotal") + 4);
			await openBox();
			expect(await page.evaluate(BOX_TEXT)).toEqual({ value: "computeTotal", selected: "computeTotal" });
			await page.until(`${ROWS} === "src/budget.ts:3"`, "the search found src/budget.ts line 3");
			await page.press("Escape");
			await page.until(CLOSED, "search in files closed");
			await openPlan();
			const blank = await page.evaluate<number>(`${VIEW}.state.doc.toString().indexOf("\\n\\n") + 1`);
			expect(blank).toBeGreaterThan(0);
			await editorSelects(blank);
			await openBox();
			expect(await page.evaluate(BOX_TEXT)).toEqual({ value: "", selected: "" });
		}, 30_000);

		test("a selection across lines in the editor opens an empty box", async () => {
			const at = await inPlan("retryBudget");
			await editorSelects(at, at + 40);
			expect(await page.evaluate<string>(`(() => { const { from, to } = ${VIEW}.state.selection.main; return ${VIEW}.state.sliceDoc(from, to); })()`)).toContain("\n");
			await openBox();
			expect(await page.evaluate(BOX_TEXT)).toEqual({ value: "", selected: "" });
		}, 30_000);

		test("rendered Markdown: one line fills the box, a selection across lines does not, and the palette opens it empty", async () => {
			await openFile("notes.md", NOTES);
			await page.until(`document.querySelector(".markdown-body") !== null`, "Rendered showed");
			expect(await page.evaluate<string>(selectText(`document.querySelector(".markdown-body")`, "plain words"))).toBe("plain words");
			await openBox();
			expect(await page.evaluate(BOX_TEXT)).toEqual({ value: "plain words", selected: "plain words" });
			await page.until(`${ROWS} === "notes.md:3"`, "the search found notes.md line 3");
			await page.press("Escape");
			await page.until(CLOSED, "search in files closed");

			expect(await page.evaluate<string>(selectText(`document.querySelector(".markdown-body")`, "Notes", "plain"))).toContain("\n");
			await openBox();
			expect(await page.evaluate(BOX_TEXT)).toEqual({ value: "", selected: "" });
			await page.press("Escape");
			await page.until(CLOSED, "search in files closed");

			await page.evaluate(selectText(`document.querySelector(".markdown-body")`, "plain words"));
			await page.evaluate(`${STORE}.openDialog({ kind: "search-files", worktree: ${FEATURE} })`);
			await page.until(IN_BOX, "the box took the keyboard");
			expect(await page.evaluate(BOX_TEXT)).toEqual({ value: "", selected: "" });
		}, 30_000);

		test("a selection on a diff's line fills the box", async () => {
			const PATH = "src/split.ts";
			const PATCH = [
				`diff --git a/${PATH} b/${PATH}`, "index 1111111..2222222 100644", `--- a/${PATH}`, `+++ b/${PATH}`,
				"@@ -1,2 +1,2 @@", " export const keep = 0;", "-export const retries = 3;", "+export const retries = 5;", "",
			].join("\n");
			await page.evaluate(`(async () => {
				const repository = ${STORE}.getState().repositories[0];
				const feature = repository.worktrees[1];
				${ENGINE}.setFileChanges(feature.path, [{ change: { area: "base", kind: "modified", path: ${JSON.stringify(PATH)}, previousPath: null }, patch: ${JSON.stringify(PATCH)} }]);
				${STORE}.showSidePanel("changes");
				await ${STORE}.readChanges(repository.path, feature.id);
			})()`);
			await page.until(`${STORE}.getState().changes?.compared != null`, "the changes were read");
			// Read-only against the base; the text of a diff that is edited is tested in ./diff-edit-browser.test.ts.
			await page.evaluate(`${STORE}.compareChanges("base")`);
			await page.until(`[...document.querySelectorAll(".change-file")].some(button => button.title === ${JSON.stringify(PATH)})`, "the file was listed");
			await page.evaluate(`[...document.querySelectorAll(".change-file")].find(button => button.title === ${JSON.stringify(PATH)}).click()`);
			await page.until(`document.querySelectorAll('[data-hunk="0-1"] > .diff-line').length >= 3`, "the diff showed");
			// The language's colors load after the diff shows and draw its text again, which drops a selection made before.
			// The mark of a changed word (diff-word) is there from the start, so it does not tell that they loaded.
			await page.until(`document.querySelectorAll('[data-hunk="0-1"] .diff-text span[class]:not(.diff-word)').length > 0`, "the diff was colored");
			// Select until it stays.
			const stays = `(() => { ${selectText(`document.querySelector('[data-hunk="0-1"]')`, "retries = 5")}; return new Promise(resolve => setTimeout(() => resolve(getSelection().toString() === "retries = 5"), 200)); })()`;
			let stayed = false;
			for (const deadline = Date.now() + 5_000; !stayed && Date.now() < deadline;) stayed = await page.evaluate<boolean>(stays);
			expect(stayed).toBe(true);
			await openBox();
			expect(await page.evaluate(BOX_TEXT)).toEqual({ value: "retries = 5", selected: "retries = 5" });
			await page.until(`${ENGINE}.textSearches().queries.includes("retries = 5")`, "the search ran");
		}, 30_000);

		test("a selection in a focused terminal fills the box", async () => {
			const session = await page.evaluate<string>(`(async () => {
				const store = ${STORE};
				const { repository, worktree } = store.getState().selection;
				const path = store.getState().repositories.find(candidate => candidate.path === repository).worktrees.find(candidate => candidate.id === worktree).path;
				const session = await store.openTerminal({ repository, worktree: path, cols: 80, rows: 24 });
				return session?.id ?? store.getState().terminals.at(-1).id;
			})()`);
			const SCREEN = `document.querySelector(".terminal-screen .xterm-screen")`;
			await page.until(`${SCREEN} !== null`, "the session's terminal showed");
			const cellAt = async (column: number, row: number, edge = false): Promise<Point> => {
				const size = await page.evaluate<{ cols: number; rows: number }>(`${ENGINE}.terminalSize(${JSON.stringify(session)})`);
				const box = await page.evaluate<{ left: number; top: number; width: number; height: number }>(`(() => {
					const { left, top, width, height } = ${SCREEN}.getBoundingClientRect();
					return { left, top, width, height };
				})()`);
				return { x: box.left + (column - (edge ? 0.1 : 0.5)) * (box.width / size.cols), y: box.top + (row + 0.5) * (box.height / size.rows) };
			};
			await page.evaluate(`${ENGINE}.printInto(${JSON.stringify(session)}, ${JSON.stringify("\x1b[?1000l\x1b[2J\x1b[Hfirst words on the row\r\n")})`);
			// The terminal draws what it was sent in its own time: drag again until the box starts with the word.
			let value = "";
			for (const deadline = Date.now() + 5_000; Date.now() < deadline && value !== "first";) {
				await page.dragTo(await cellAt(1, 0), await cellAt(5, 0, true));
				await page.release();
				await page.until(`document.activeElement?.classList.contains("xterm-helper-textarea") === true`, "the terminal took the keyboard");
				await openBox();
				value = await page.evaluate<string>(`${INPUT}.value`);
				await page.press("Escape");
				await page.until(CLOSED, "search in files closed");
			}
			expect(value).toBe("first");
		}, 30_000);
	});

	test("Settings, Shortcuts lists it and takes a new key, and the new key opens it while Ctrl+Shift+F no longer does", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "shortcuts" })`);
		const FIELD = `document.querySelector('.shortcut-field[data-shortcut="search-files"]')`;
		await page.until(`${FIELD} !== null`, "the shortcut field showed");
		expect(await page.evaluate<string>(`${FIELD}.textContent`)).toContain("Search the text of every file in the selected worktree");
		expect(await page.evaluate<string>(`${FIELD}.querySelector("input").value`)).toBe("Ctrl+Shift+F");
		await page.evaluate(`${FIELD}.querySelector("input").focus()`);
		await page.press("Q", "ctrlShift");
		await page.until(`${FIELD}.querySelector("input").value === "Ctrl+Shift+Q"`, "the new key showed");
		await page.evaluate(`${FIELD}.closest("form").querySelector('button[type="submit"]').click()`);
		await page.until(`${STORE}.getState().preferences.shortcuts["search-files"] === "Ctrl+Shift+Q"`, "the key was saved");
		await page.evaluate(`${STORE}.closeDialog()`);
		await page.until(`${STORE}.getState().dialog === null`, "Settings closed");
		await page.press("F", "ctrlShift");
		expect(await page.evaluate<boolean>(CLOSED)).toBe(true);
		await page.press("Q", "ctrlShift");
		await page.until(OPEN, "the new key opened search in files");
		// Back as it was, for the other tests.
		await page.evaluate(`${STORE}.savePreferences({ shortcuts: {} })`);
	}, 30_000);
});
