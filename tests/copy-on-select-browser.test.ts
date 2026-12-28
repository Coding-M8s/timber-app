import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Copy on select (issue 415) in a real browser, over the mock engine, whose
 * clipboard the test reads: a drag, a double click, and a triple click copy
 * on release in a terminal, the File tab (Edit, Rendered, and Source, while
 * copying in file tabs is on too, issue 997), the diff tab, the Pull
 * request tab, and the Review tab; nothing is copied for a selection of
 * white space, one made by search, one outside the workspace center, while
 * a program in the terminal takes the mouse (unless Shift is held), or with
 * the setting off, nor in a file tab with copying there off, so pasting over
 * a selected word replaces it. The copy keys still copy, and Ctrl+C and
 * Ctrl+V in a terminal copy and paste while their setting is on (issue 901).
 * A program's own copy (OSC 52, issue 1125) is here too, for its clipboard. The rules are tested without a
 * window in ./copy-on-select.test.ts. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
/** What the clipboard holds before each test, so a test that copies nothing can tell. */
const BEFORE = "on the clipboard before";
const CLIPBOARD = `${ENGINE}.readClipboard()`;

type Point = { x: number; y: number };

/**
 * Where the text `text` starts and ends on screen, inside the first element
 * `root` names, scrolled into view first: just inside its first and its last
 * character, halfway down their lines. The text may run over several
 * elements, as highlighted code does.
 */
const textAt = (root: string, text: string) => `(() => {
	const root = ${root};
	if (!root) return null;
	const nodes = [];
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node);
	const at = nodes.map(node => node.data).join("").indexOf(${JSON.stringify(text)});
	if (at < 0) return null;
	/** The text node and offset of a character of the joined text. */
	const place = index => {
		let start = 0;
		for (const node of nodes) {
			if (index < start + node.data.length) return [node, index - start];
			start += node.data.length;
		}
		return null;
	};
	const [first, firstOffset] = place(at);
	const [last, lastOffset] = place(at + ${text.length} - 1);
	first.parentElement.scrollIntoView({ block: "nearest" });
	const box = (node, offset) => {
		const range = document.createRange();
		range.setStart(node, offset);
		range.setEnd(node, offset + 1);
		return range.getClientRects()[0];
	};
	const start = box(first, firstOffset);
	const end = box(last, lastOffset);
	return { from: { x: start.left + 1, y: start.top + start.height / 2 }, to: { x: end.right - 1, y: end.top + end.height / 2 } };
})()`;

const OPEN_SESSION = `(async () => {
	const store = ${STORE};
	const { repository, worktree } = store.getState().selection;
	const path = store.getState().repositories.find(candidate => candidate.path === repository).worktrees.find(candidate => candidate.id === worktree).path;
	const session = await store.openTerminal({ repository, worktree: path, cols: 80, rows: 24 });
	return session?.id ?? store.getState().terminals.at(-1).id;
})()`;

describe.skipIf(browserPath === null || process.platform === "win32")("copy on select in the workspace center", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.evaluate(`${ENGINE}.writeClipboard(${JSON.stringify(BEFORE)})`);
	});

	const clipboard = () => page.evaluate<string | null>(CLIPBOARD);

	/** Wait for the clipboard to hold `text`. */
	const copied = (text: string) => page.until(`${CLIPBOARD}.then(held => held === ${JSON.stringify(text)})`, `${JSON.stringify(text)} was copied`);

	/** Drag over `text` in `root` and let go, with `modifier` held throughout when given. */
	const dragOver = async (root: string, text: string, modifier?: "shift") => {
		const at = await page.evaluate<{ from: Point; to: Point } | null>(textAt(root, text));
		if (at === null) throw new Error(`${text} is not on screen`);
		await page.dragTo(at.from, at.to, modifier);
		await page.release(modifier);
	};

	/** Click the middle of `text` in `root` `count` times, as a double or a triple click. */
	const clickOn = async (root: string, text: string, count: number) => {
		const at = await page.evaluate<{ from: Point; to: Point } | null>(textAt(root, text));
		if (at === null) throw new Error(`${text} is not on screen`);
		await page.clickAt({ x: (at.from.x + at.to.x) / 2, y: at.from.y }, count);
	};

	/** Load the page again, whose engine starts with an empty clipboard, and put the text from before on it. */
	const reload = async () => {
		await page.reload();
		await page.until(`${STORE}.getState().selection !== null`, "a worktree was selected");
		await page.evaluate(`${ENGINE}.writeClipboard(${JSON.stringify(BEFORE)})`);
	};

	/** Give a press time to copy, so that nothing on the clipboard means nothing was copied. */
	const settle = () => Bun.sleep(150);

	describe("in a terminal", () => {
		let session: string;
		const SCREEN = `document.querySelector(".terminal-screen .xterm-screen")`;

		beforeAll(async () => {
			await reload();
			session = await page.evaluate<string>(OPEN_SESSION);
			await page.until(`${SCREEN} !== null`, "the session's terminal showed");
		}, 60_000);

		const print = (text: string) => page.evaluate(`${ENGINE}.printInto(${JSON.stringify(session)}, ${JSON.stringify(text)})`);

		/** Where a cell is on screen, by column (from 1) and row (from 0): its middle, or just inside its right edge with `edge`. */
		const cellAt = async (column: number, row: number, edge = false): Promise<Point> => {
			const size = await page.evaluate<{ cols: number; rows: number }>(`${ENGINE}.terminalSize(${JSON.stringify(session)})`);
			const box = await page.evaluate<{ left: number; top: number; width: number; height: number }>(`(() => {
				const { left, top, width, height } = ${SCREEN}.getBoundingClientRect();
				return { left, top, width, height };
			})()`);
			return { x: box.left + (column - (edge ? 0.1 : 0.5)) * (box.width / size.cols), y: box.top + (row + 0.5) * (box.height / size.rows) };
		};

		/** A cleared screen with `first words` on row 0 and nothing below, read by the terminal once a drag over it copies. */
		const showLine = async () => {
			await print("\x1b[?1000l\x1b[2J\x1b[Hfirst words on the row\r\n");
			for (const deadline = Date.now() + 5_000; Date.now() < deadline;) {
				await page.dragTo(await cellAt(1, 0), await cellAt(5, 0, true));
				await page.release();
				await settle();
				if (await clipboard() === "first") break;
			}
			expect(await clipboard()).toBe("first");
			await page.evaluate(`${ENGINE}.writeClipboard(${JSON.stringify(BEFORE)})`);
		};

		test("a drag copies once the button is released, not while it is held", async () => {
			await showLine();
			await page.dragTo(await cellAt(1, 0), await cellAt(11, 0, true));
			await settle();
			expect(await clipboard()).toBe(BEFORE);
			await page.release();
			await copied("first words");
		}, 30_000);

		test("a double click copies the word and a triple click the line", async () => {
			await showLine();
			await page.clickAt(await cellAt(8, 0), 2);
			await copied("words");
			await page.clickAt(await cellAt(8, 0), 3);
			await copied("first words on the row");
		}, 30_000);

		test("a click after a selection leaves what was copied since alone", async () => {
			await showLine();
			await page.dragTo(await cellAt(1, 0), await cellAt(5, 0, true));
			await page.release();
			await copied("first");
			await page.evaluate(`${ENGINE}.writeClipboard(${JSON.stringify(BEFORE)})`);
			await page.clickAt(await cellAt(20, 3));
			await settle();
			expect(await clipboard()).toBe(BEFORE);
		}, 30_000);

		test("a selection of nothing but blank cells copies nothing", async () => {
			await showLine();
			await page.dragTo(await cellAt(10, 5), await cellAt(30, 7));
			await page.release();
			await settle();
			expect(await clipboard()).toBe(BEFORE);
		}, 30_000);

		test("while a program takes the mouse, a plain drag writes nothing and Shift+drag copies", async () => {
			await showLine();
			await print("\x1b[?1000h");
			await page.dragTo(await cellAt(1, 0), await cellAt(11, 0, true));
			await page.release();
			await settle();
			expect(await clipboard()).toBe(BEFORE);
			await page.dragTo(await cellAt(1, 0), await cellAt(11, 0, true), "shift");
			await page.release("shift");
			await copied("first words");
			await print("\x1b[?1000l");
		}, 30_000);

		test("with the setting off a drag copies nothing, and Ctrl+Shift+C still copies", async () => {
			await showLine();
			await page.evaluate(`${STORE}.savePreferences({ copyOnSelect: false })`);
			await page.until(`${STORE}.getState().preferences.copyOnSelect === false`, "the setting was saved off");
			try {
				await page.dragTo(await cellAt(1, 0), await cellAt(11, 0, true));
				await page.release();
				await settle();
				expect(await clipboard()).toBe(BEFORE);
				await page.press("C", "ctrlShift");
				await copied("first words");
			} finally {
				await page.evaluate(`${STORE}.savePreferences({ copyOnSelect: true })`);
			}
		}, 30_000);

		describe("Ctrl+C and Ctrl+V (issue 901)", () => {
			const TYPED = () => `${ENGINE}.typedInto(${JSON.stringify(session)})`;
			/** Set the setting, and answer how to wait for exactly `text` to have reached the program since. */
			const start = async (on: boolean) => {
				await page.evaluate(`${STORE}.savePreferences({ terminalCtrlCopyPaste: ${on} })`);
				await page.until(`${STORE}.getState().preferences.terminalCtrlCopyPaste === ${on}`, "the setting was saved");
				const before = (await page.evaluate<string>(TYPED())).length;
				return (text: string) => page.until(`${TYPED()}.slice(${before}) === ${JSON.stringify(text)}`, `the program got ${JSON.stringify(text)}`);
			};

			afterAll(async () => {
				await page.evaluate(`${STORE}.savePreferences({ terminalCtrlCopyPaste: false })`);
			});

			test("on, Ctrl+C copies the selection, and with nothing selected it reaches the program", async () => {
				// "first" is selected, and the clipboard holds what it held before.
				await showLine();
				const got = await start(true);
				await page.press("C", "ctrl");
				await copied("first");
				await got("");
				await page.press("C", "ctrl");
				await got("\x03");
			}, 30_000);

			test("on, Ctrl+V pastes text, and with no text on the clipboard it reaches the program", async () => {
				await showLine();
				const got = await start(true);
				await page.press("V", "ctrl");
				await got(BEFORE);
				await page.evaluate(`${ENGINE}.writeClipboard("")`);
				await page.press("V", "ctrl");
				await got(`${BEFORE}\x16`);
			}, 30_000);

			test("off, both reach the program and nothing is copied or pasted", async () => {
				await showLine();
				const got = await start(false);
				await page.press("C", "ctrl");
				await got("\x03");
				await page.press("V", "ctrl");
				await got("\x03\x16");
				expect(await clipboard()).toBe(BEFORE);
			}, 30_000);

			test("on or off, Ctrl+Shift+C and Ctrl+Shift+V copy and paste", async () => {
				for (const on of [true, false]) {
					await showLine();
					const got = await start(on);
					await page.press("C", "ctrlShift");
					await copied("first");
					await page.press("V", "ctrlShift");
					await got("first");
				}
			}, 30_000);
		});

		describe("a program's own copy, OSC 52 (issue 1125)", () => {
			const copyOf = (text: string) => `\x1b]52;c;${Buffer.from(text).toString("base64")}\x07`;
			const allow = async (on: boolean) => {
				await page.evaluate(`${STORE}.savePreferences({ terminalProgramCopy: ${on} })`);
				await page.until(`${STORE}.getState().preferences.terminalProgramCopy === ${on}`, "the setting was saved");
			};

			afterAll(async () => {
				await allow(false);
			});

			test("on, the text is on the clipboard, and a read is not answered", async () => {
				await showLine();
				await allow(true);
				const typed = `${ENGINE}.typedInto(${JSON.stringify(session)})`;
				const before = await page.evaluate<string>(typed);
				await print(`\x1b]52;c;?\x07${copyOf("from the program")}`);
				await copied("from the program");
				await settle();
				expect(await page.evaluate<string>(typed)).toBe(before);
			}, 30_000);

			test("off, nothing is copied", async () => {
				await showLine();
				await allow(false);
				await print(copyOf("from the program"));
				await settle();
				expect(await clipboard()).toBe(BEFORE);
			}, 30_000);

			test("on, a hidden session copies nothing, also once it shows again", async () => {
				await showLine();
				await allow(true);
				const other = await page.evaluate<string>(OPEN_SESSION);
				const shows = (id: string) => page.until(`${STORE}.getState().terminals.some(one => one.id === ${JSON.stringify(id)}) && Object.values(${STORE}.getState().shownSessions).includes(${JSON.stringify(id)})`, "the session showed");
				await page.evaluate(`${STORE}.showSession(${JSON.stringify(other)})`);
				await shows(other);
				await settle();
				await print(copyOf("hidden"));
				await settle();
				expect(await clipboard()).toBe(BEFORE);
				await page.evaluate(`${STORE}.showSession(${JSON.stringify(session)})`);
				await shows(session);
				await settle();
				expect(await clipboard()).toBe(BEFORE);
				// It draws again: what it copies now is copied.
				await print(copyOf("shown"));
				await copied("shown");
			}, 30_000);
		});
	});

	describe("in the File tab", () => {
		const TEXT = "export const greeting = \"hello there\";\nexport const farewell = \"goodbye\";\n";
		const MARKDOWN = "# Notes\n\nA paragraph of plain words.\n";
		const CONTENT = `document.querySelector(".cm-content")`;

		/**
		 * Open `path` of the feature worktree, holding `text`, in the File tab,
		 * with copying in file tabs on or off. The mock engine forgets the
		 * preferences on reload, so it is set after.
		 */
		const openFile = async (path: string, text: string, inFiles = true) => {
			await reload();
			await page.evaluate(`${STORE}.savePreferences({ copyOnSelectInFiles: ${inFiles} })`);
			await page.until(`${STORE}.getState().preferences.copyOnSelectInFiles === ${inFiles}`, "copying in file tabs was set");
			await page.evaluate(`(() => {
				const feature = ${STORE}.getState().repositories[0].worktrees[1];
				${ENGINE}.setWorktreeFile(feature.path, ${JSON.stringify(path)}, ${JSON.stringify(text)});
				${STORE}.select(feature.id);
				${STORE}.openFile(feature.id, ${JSON.stringify(path)});
			})()`);
			await page.until(`${STORE}.getState().files[${STORE}.getState().shownDocs[${STORE}.getState().selection.worktree]]?.result?.outcome === "read"`, "the file was read");
		};

		test("a drag, a double click, and a triple click in the editor copy what they select", async () => {
			await openFile("src/greeting.ts", TEXT);
			await page.until(`${CONTENT} !== null`, "the editor showed");
			await dragOver(CONTENT, "greeting = ");
			await copied("greeting = ");
			await clickOn(CONTENT, "farewell", 2);
			await copied("farewell");
			await clickOn(CONTENT, "farewell", 3);
			await copied("export const farewell = \"goodbye\";\n");
		}, 30_000);

		test("with the setting off a drag in the editor copies nothing", async () => {
			await openFile("src/greeting.ts", TEXT);
			await page.until(`${CONTENT} !== null`, "the editor showed");
			await page.evaluate(`${STORE}.savePreferences({ copyOnSelect: false })`);
			await page.until(`${STORE}.getState().preferences.copyOnSelect === false`, "the setting was saved off");
			try {
				await dragOver(CONTENT, "greeting = ");
				await settle();
				expect(await clipboard()).toBe(BEFORE);
			} finally {
				await page.evaluate(`${STORE}.savePreferences({ copyOnSelect: true })`);
			}
		}, 30_000);

		test("a match found by search copies nothing, nor does a click on the search bar's buttons", async () => {
			await openFile("src/greeting.ts", TEXT);
			await page.until(`${CONTENT} === document.activeElement`, "the editor took the keyboard");
			await page.press("F", "ctrl");
			await page.until(`document.activeElement?.closest(".cm-panels") != null`, "the search bar showed");
			await page.type("const");
			await page.press("Enter");
			await page.until(`${CONTENT}.cmTile.view.state.selection.main.empty === false`, "search selected a match");
			await page.click(".cm-panels button[title^='Next match']");
			await settle();
			expect(await clipboard()).toBe(BEFORE);
		}, 30_000);

		test("with copying in file tabs off, a drag, a double click, and a triple click in the editor copy nothing (issue 997)", async () => {
			await openFile("src/greeting.ts", TEXT, false);
			await page.until(`${CONTENT} !== null`, "the editor showed");
			await dragOver(CONTENT, "greeting = ");
			await clickOn(CONTENT, "farewell", 2);
			await clickOn(CONTENT, "farewell", 3);
			await settle();
			expect(await clipboard()).toBe(BEFORE);
			// Turned on while the tab is open, the next press copies, with no restart.
			await page.evaluate(`${STORE}.savePreferences({ copyOnSelectInFiles: true })`);
			await page.until(`${STORE}.getState().preferences.copyOnSelectInFiles === true`, "copying in file tabs was turned on");
			await dragOver(CONTENT, "greeting = ");
			await copied("greeting = ");
		}, 30_000);

		test("with copying in file tabs off, pasting over a word selected in the editor replaces it with what was copied before (issue 997)", async () => {
			await openFile("src/greeting.ts", TEXT, false);
			await page.until(`${CONTENT} !== null`, "the editor showed");
			await clickOn(CONTENT, "farewell", 2);
			await page.until(`${CONTENT}.cmTile.view.state.sliceDoc(${CONTENT}.cmTile.view.state.selection.main.from, ${CONTENT}.cmTile.view.state.selection.main.to) === "farewell"`, "the word was selected");
			await settle();
			expect(await clipboard()).toBe(BEFORE);
			// CodeMirror pastes from the paste event; the mock engine's clipboard stands in for the system's.
			await page.evaluate(`(async () => {
				const data = new DataTransfer();
				data.setData("text/plain", await ${CLIPBOARD});
				${CONTENT}.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
			})()`);
			await page.until(`${CONTENT}.cmTile.view.state.doc.toString().includes("export const ${BEFORE} = ")`, "the paste replaced the word");
		}, 30_000);

		test("with copying in file tabs off, a drag in Rendered or in Source copies nothing (issue 997)", async () => {
			await openFile("notes.md", MARKDOWN, false);
			await page.until(`document.querySelector(".markdown-body") !== null`, "Rendered showed");
			await dragOver(`document.querySelector(".markdown-body")`, "plain words");
			await settle();
			expect(await clipboard()).toBe(BEFORE);
			await page.evaluate(`[...document.querySelectorAll(".mode-option")].find(option => option.textContent === "Source").querySelector("input").click()`);
			await page.until(`${CONTENT} !== null`, "Source showed");
			await dragOver(CONTENT, "A paragraph");
			await settle();
			expect(await clipboard()).toBe(BEFORE);
		}, 30_000);

		test("Markdown copies from Rendered and from Source", async () => {
			await openFile("notes.md", MARKDOWN);
			await page.until(`document.querySelector(".markdown-body") !== null`, "Rendered showed");
			await dragOver(`document.querySelector(".markdown-body")`, "plain words");
			await copied("plain words");
			await page.evaluate(`[...document.querySelectorAll(".mode-option")].find(option => option.textContent === "Source").querySelector("input").click()`);
			await page.until(`${CONTENT} !== null`, "Source showed");
			await dragOver(CONTENT, "A paragraph");
			await copied("A paragraph");
		}, 30_000);

		test("in Rendered, a click after a selection leaves what was copied since alone, and a drag that ends outside the center copies nothing", async () => {
			await openFile("notes.md", MARKDOWN);
			await page.until(`document.querySelector(".markdown-body") !== null`, "Rendered showed");
			await dragOver(`document.querySelector(".markdown-body")`, "plain words");
			await copied("plain words");
			await page.evaluate(`${ENGINE}.writeClipboard(${JSON.stringify(BEFORE)})`);
			await clickOn(`document.querySelector(".markdown-body")`, "paragraph", 1);
			await settle();
			expect(await clipboard()).toBe(BEFORE);
			const from = await page.evaluate<{ from: Point; to: Point }>(textAt(`document.querySelector(".markdown-body")`, "plain words"));
			const sidebar = await page.middle(".group-header");
			await page.dragTo(from.from, sidebar);
			await page.release();
			await settle();
			expect(await clipboard()).toBe(BEFORE);
		}, 30_000);

		test("with the setting off a drag in Rendered copies nothing", async () => {
			await openFile("notes.md", MARKDOWN);
			await page.until(`document.querySelector(".markdown-body") !== null`, "Rendered showed");
			await page.evaluate(`${STORE}.savePreferences({ copyOnSelect: false })`);
			await page.until(`${STORE}.getState().preferences.copyOnSelect === false`, "the setting was saved off");
			try {
				await dragOver(`document.querySelector(".markdown-body")`, "plain words");
				await settle();
				expect(await clipboard()).toBe(BEFORE);
			} finally {
				await page.evaluate(`${STORE}.savePreferences({ copyOnSelect: true })`);
			}
		}, 30_000);
	});

	describe("in the diff tab and the Pull request tab", () => {
		const PATH = "src/split.ts";
		const PATCH = [
			`diff --git a/${PATH} b/${PATH}`,
			"index 1111111..2222222 100644",
			`--- a/${PATH}`,
			`+++ b/${PATH}`,
			"@@ -1,2 +1,2 @@",
			" export const keep = 0;",
			"-export const retries = 3;",
			"+export const retries = 5;",
			"",
		].join("\n");
		const HUNK = `document.querySelector('[data-hunk="0-1"]')`;
		/** Whether the hunk's code is colored, apart from its changed words. */
		const COLORED = `${HUNK}.querySelector('.diff-text span:not([class="diff-word"])') !== null`;

		/** Load the page again and open the diff of `PATH`, running `first` before it. */
		const openDiff = async (first?: string) => {
			await reload();
			if (first !== undefined) await page.evaluate(first);
			await page.evaluate(`(async () => {
				const repository = ${STORE}.getState().repositories[0];
				const feature = repository.worktrees[1];
				${ENGINE}.setFileChanges(feature.path, [{ change: { area: "base", kind: "modified", path: ${JSON.stringify(PATH)}, previousPath: null }, patch: ${JSON.stringify(PATCH)} }]);
				${STORE}.select(feature.id);
				${STORE}.showSidePanel("changes");
				await ${STORE}.readChanges(repository.path, feature.id);
			})()`);
			await page.until(`${STORE}.getState().changes?.compared != null`, "the changes were read");
			// Only copy on select counts here, whatever copying in file tabs says.
			expect(await page.evaluate<boolean>(`${STORE}.getState().preferences.copyOnSelectInFiles`)).toBe(false);
			// Compared with the base, where a diff is read-only and drawn line by line; a diff under Uncommitted is edited (./diff-edit-browser.test.ts).
			await page.evaluate(`${STORE}.compareChanges("base")`);
			await page.until(`[...document.querySelectorAll(".change-file")].some(button => button.title === ${JSON.stringify(PATH)})`, "the file was listed");
			await page.evaluate(`[...document.querySelectorAll(".change-file")].find(button => button.title === ${JSON.stringify(PATH)}).click()`);
			await page.until(`document.querySelectorAll('[data-hunk="0-1"] > .diff-line').length >= 3`, "the diff showed");
		};

		test("a drag over a diff's line copies it", async () => {
			await openDiff();
			await dragOver(`document.querySelector('[data-hunk="0-1"]')`, "retries = 5");
			await copied("retries = 5");
			// The Changes list beside it is outside the center.
			await page.evaluate(`${ENGINE}.writeClipboard(${JSON.stringify(BEFORE)})`);
			await dragOver(`document.querySelector(".change-file")`, "split");
			await settle();
			expect(await clipboard()).toBe(BEFORE);
		}, 30_000);

		test("colors that arrive during a drag wait for it, so it still selects and copies (issue 1377)", async () => {
			const FRAMES = "new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))";
			await openDiff(`void (window.parser = window.timberTestHoldParser(${JSON.stringify(PATH)}))`);
			const at = await page.evaluate<{ from: Point; to: Point }>(textAt(HUNK, "retries = 5"));
			await page.dragTo(at.from, at.to);
			await page.until("window.parser.loaded()", "the parser loaded");
			// The diff is read again during the drag, and draws again with the parser there.
			await page.evaluate(`(async () => {
				const { repository, worktree } = ${STORE}.getState().selection;
				const path = ${STORE}.getState().repositories[0].worktrees[1].path;
				${ENGINE}.setFileChanges(path, [{ change: { area: "unstaged", kind: "modified", path: ${JSON.stringify(PATH)}, previousPath: null }, patch: ${JSON.stringify(PATCH.replace("keep = 0", "keep = 1"))} }]);
				await ${STORE}.readChanges(repository, worktree);
			})()`);
			await page.until(`${HUNK}.textContent.includes("keep = 1")`, "the diff was read again");
			await page.evaluate("window.parser.release()");
			await page.evaluate(FRAMES);
			expect(await page.evaluate<boolean>(COLORED)).toBe(false);
			await page.release();
			await copied("retries = 5");
			await settle();
			// The selection made stays, and the diff stays plain while it does.
			expect(await page.evaluate<string>("getSelection().toString()")).toBe("retries = 5");
			expect(await page.evaluate<boolean>(COLORED)).toBe(false);
			await clickOn(HUNK, "keep", 1);
			await page.until(COLORED, "the diff was colored once nothing was selected");
		}, 30_000);

		test("a press right after the colors are released selects the colored text (issue 1435)", async () => {
			await openDiff(`void (window.parser = window.timberTestHoldParser(${JSON.stringify(PATH)}))`);
			await page.until("window.parser.loaded()", "the parser loaded");
			// One script, so no task runs between the release and the press. The press is made by
			// hand: its events, and the selection the browser would start on the text under it.
			const seen = await page.evaluate<{ colored: boolean; held: string }>(`(async () => {
				window.parser.release();
				// Enough for the load to be answered. More are harmless: none of them lets a task in.
				for (let tick = 0; tick < 50; tick++) await null;
				const colored = ${COLORED};
				const line = [...${HUNK}.querySelectorAll(".diff-text")].find(element => element.textContent.includes("retries = 5"));
				const press = type => line.dispatchEvent(new (type.startsWith("pointer") ? PointerEvent : MouseEvent)(type, { button: 0, bubbles: true }));
				press("pointerdown");
				press("mousedown");
				const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
				const nodes = [];
				for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node);
				const place = index => {
					for (const node of nodes) {
						if (index <= node.data.length) return [node, index];
						index -= node.data.length;
					}
				};
				const at = line.textContent.indexOf("retries = 5");
				getSelection().setBaseAndExtent(...place(at), ...place(at + "retries = 5".length));
				await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
				const held = getSelection().toString();
				press("pointerup");
				press("mouseup");
				return { colored, held };
			})()`);
			expect(seen).toEqual({ colored: true, held: "retries = 5" });
			await copied("retries = 5");
		}, 30_000);

		test("a drag over the Pull request tab's text copies it", async () => {
			await reload();
			await page.evaluate(`(() => {
				${STORE}.select(${STORE}.getState().repositories[0].worktrees[1].id);
				${STORE}.showTab("pull-request");
			})()`);
			await page.until(`document.querySelector(".pull-tab") !== null`, "the Pull request tab showed");
			expect(await page.evaluate<boolean>(`${STORE}.getState().preferences.copyOnSelectInFiles`)).toBe(false);
			const words = await page.evaluate<string>(`(() => {
				const text = [...document.querySelectorAll(".pull-tab p, .pull-tab h3, .pull-tab .pull-tab-line")].map(element => element.textContent.trim()).find(text => /^[A-Za-z]+ [A-Za-z]+/.test(text));
				return text.match(/^[A-Za-z]+ [A-Za-z]+/)[0];
			})()`);
			await dragOver(`document.querySelector(".pull-tab")`, words);
			await copied(words);
		}, 30_000);
	});

	describe("in the Review tab", () => {
		test("a drag over a finding's title copies it", async () => {
			await reload();
			await page.evaluate(`${STORE}.select(${STORE}.getState().repositories.flatMap(repository => repository.worktrees).find(worktree => worktree.path === "/work/timber-worktrees/feat-github-issue-lookup").id)`);
			await page.until(`document.querySelector("#tab-review") != null`, "the Review tab showed");
			await page.click("#tab-review");
			await page.until(`document.querySelector(".report-finding-title") != null`, "the review showed");
			expect(await page.evaluate<boolean>(`${STORE}.getState().preferences.copyOnSelectInFiles`)).toBe(false);
			await dragOver(`document.querySelector(".report-finding-title")`, "Backoff without");
			await copied("Backoff without");
		}, 30_000);
	});

	describe("outside the workspace center", () => {
		beforeAll(async () => {
			await reload();
		}, 60_000);

		test("a drag over the sidebar copies nothing", async () => {
			const name = await page.evaluate<string>(`document.createTreeWalker(document.querySelector(".group-header"), NodeFilter.SHOW_TEXT, { acceptNode: node => node.data.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP }).nextNode().data.trim().split(/\\s+/)[0]`);
			await dragOver(`document.querySelector(".group-header")`, name);
			await settle();
			expect(await clipboard()).toBe(BEFORE);
		}, 30_000);

		test("a drag over a dialog copies nothing", async () => {
			await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "layout" })`);
			await page.until(`document.querySelector(".settings-panel:not([hidden])") !== null`, "Settings showed");
			await dragOver(`document.querySelector(".settings-panel:not([hidden])")`, "Sidebar side");
			await settle();
			expect(await clipboard()).toBe(BEFORE);
			await page.evaluate(`${STORE}.closeDialog()`);
		}, 30_000);

		test("a drag over the palette copies nothing", async () => {
			await page.evaluate(`${STORE}.openPalette()`);
			await page.until(`document.querySelector(".palette-label") !== null`, "the palette showed");
			const label = await page.evaluate<string>(`document.querySelector(".palette-label").textContent.trim().split(/\\s+/)[0]`);
			await dragOver(`document.querySelector(".palette-label")`, label);
			await settle();
			expect(await clipboard()).toBe(BEFORE);
			await page.press("Escape");
		}, 30_000);
	});
});
