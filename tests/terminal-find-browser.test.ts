import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Finding text in a terminal (issue 1126) in a real browser over the mock
 * engine: the bar opens from the key and the pane's menu, steps through the
 * matches in the scrollback, closes with Escape, and takes nothing from the
 * program while the switch is off. The rules without a window are in
 * ./terminal-find.test.ts.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const FIELD = `document.querySelector(".terminal-find-bar input[type=search]")`;
const COUNT = `document.querySelector(".terminal-find-bar [role=status]")?.textContent`;
const IN_TERMINAL = `document.activeElement?.classList.contains("xterm-helper-textarea") === true`;
const MENU_FIND = `[...document.querySelectorAll("[role=menuitem]")].find(item => item.textContent === "Find")`;

describe.skipIf(browserPath === null || process.platform === "win32")("finding text in a terminal", () => {
	let page: BrowserPage;
	let session: string;
	let id: string;

	/** An expression over the session's xterm Terminal. */
	const view = (expression: string) => `(terminal => ${expression})(window.timberTestWebgl.sessionTerminal(${id}))`;
	/** The text on the rows on screen, read from the buffer, since WebGL draws no text elements. */
	const SHOWN = () => view(`Array.from({ length: terminal.rows }, (_, row) => terminal.buffer.active.getLine(terminal.buffer.active.viewportY + row)?.translateToString(true) ?? "")`);

	const print = (text: string) => page.evaluate(`${ENGINE}.printInto(${id}, ${JSON.stringify(text)})`);
	const typed = () => page.evaluate<string>(`${ENGINE}.typedInto(${id})`);
	const turn = async (on: boolean) => {
		await page.evaluate(`${STORE}.savePreferences({ terminalFind: ${on} })`);
		await page.until(`${STORE}.getState().preferences.terminalFind === ${on}`, "the switch was saved");
	};
	const focusTerminal = async () => {
		await page.evaluate(`document.querySelector(".terminal-screen .xterm-helper-textarea").focus()`);
		await page.until(IN_TERMINAL, "the terminal had the keyboard");
	};
	const count = (text: string) => page.until(`${COUNT} === ${JSON.stringify(text)}`, `the bar said ${JSON.stringify(text)}`);
	const openWithKey = async () => {
		await focusTerminal();
		await page.press("F", "ctrl");
		await page.until(`${FIELD} !== null && document.activeElement === ${FIELD}`, "the bar's field had the keyboard");
	};
	const search = async (text: string) => {
		await page.evaluate(`${FIELD}.select()`);
		await page.type(text);
	};

	beforeAll(async () => {
		// The page that puts the drawn terminals on the window.
		page = await openSidebarPage("webgl-contexts-page.tsx");
		await page.until(`${STORE}.getState().selection !== null`, "a worktree was selected");
		session = await page.evaluate<string>(`(async () => {
			const store = ${STORE};
			const { repository, worktree } = store.getState().selection;
			const path = store.getState().repositories.find(candidate => candidate.path === repository).worktrees.find(candidate => candidate.id === worktree).path;
			const session = await store.openTerminal({ repository, worktree: path, cols: 80, rows: 24 });
			return session?.id ?? store.getState().terminals.at(-1).id;
		})()`);
		id = JSON.stringify(session);
		await page.until(`document.querySelector(".terminal-screen .xterm-screen") !== null`, "the session's terminal showed");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		if (await page.evaluate<boolean>(`${FIELD} !== null`)) {
			await page.evaluate(`${FIELD}.focus()`);
			await page.press("Escape");
			await page.until(`${FIELD} === null`, "the bar closed");
		}
		// The main screen, its scrollback cleared, then 300 lines with a needle on three of them.
		const lines = Array.from({ length: 300 }, (_, at) => `line ${at}${[5, 150, 290].includes(at) ? " a Needle here" : ""}`);
		await print(`\x1b[?1049l\x1b[2J\x1b[3J\x1b[H${lines.join("\r\n")}\r\n`);
		// Scrolled back by the test before, the terminal does not follow what is printed by itself.
		await page.until(`(${view("terminal.scrollToBottom()")}, ${SHOWN()}.includes("line 299"))`, "the lines were printed");
	});

	test("off, Ctrl+F reaches the program, and the pane's menu has no Find", async () => {
		await turn(false);
		await focusTerminal();
		const before = (await typed()).length;
		await page.press("F", "ctrl");
		await page.until(`${ENGINE}.typedInto(${id}).slice(${before}) === "\\x06"`, "the program got Ctrl+F");
		expect(await page.evaluate<boolean>(`${FIELD} === null`)).toBe(true);
		await openMenu();
		expect(await page.evaluate<boolean>(`${MENU_FIND} === undefined`)).toBe(true);
		await page.press("Escape");
	}, 30_000);

	const openMenu = async () => {
		await page.evaluate(`document.querySelector(".terminal-screen .xterm-screen").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 500, clientY: 300 }))`);
		await page.until(`document.querySelector("[role=menu]") !== null`, "the pane's menu showed");
	};

	test("on, Ctrl+F finds the last match first, steps through the scrollback, and sends the program nothing", async () => {
		await turn(true);
		const before = await typed();
		const size = await page.evaluate(`${ENGINE}.windowSize(${id})`);
		await openWithKey();
		await search("needle");
		await count("3 of 3");
		await page.press("Enter");
		await count("1 of 3");
		expect(await page.evaluate<string[]>(SHOWN())).toContain("line 5 a Needle here");
		// Not under the bar: its row starts below the bar's bottom.
		expect(await page.evaluate<boolean>(view(`(() => {
			const screen = document.querySelector(".terminal-screen .xterm-screen").getBoundingClientRect();
			const top = screen.top + (terminal.getSelectionPosition().start.y - terminal.buffer.active.viewportY) * screen.height / terminal.rows;
			return top >= document.querySelector(".terminal-find-bar").getBoundingClientRect().bottom - 1;
		})()`))).toBe(true);
		await page.press("Enter");
		await count("2 of 3");
		expect(await page.evaluate<string[]>(SHOWN())).toContain("line 150 a Needle here");
		await page.press("Enter", "shift");
		await count("1 of 3");
		await search("nothing like it");
		await count("No matches");
		expect(await typed()).toBe(before);
		// Over the pane, so the program is told of no new size.
		expect(await page.evaluate(`${ENGINE}.windowSize(${id})`)).toEqual(size);
	}, 30_000);

	test("Match case counts only the same case", async () => {
		await turn(true);
		await openWithKey();
		await search("needle");
		await count("3 of 3");
		await page.click(".terminal-find-bar input[type=checkbox]");
		await count("No matches");
		await search("Needle");
		await count("3 of 3");
		await page.click(".terminal-find-bar input[type=checkbox]");
	}, 30_000);

	test("Escape closes it, gives the terminal the keyboard, and leaves nothing marked or selected", async () => {
		await turn(true);
		await openWithKey();
		await search("needle");
		await count("3 of 3");
		await page.press("Escape");
		await page.until(`${FIELD} === null && ${IN_TERMINAL}`, "the bar closed and the terminal had the keyboard");
		expect(await page.evaluate<boolean>(view("terminal.hasSelection()"))).toBe(false);
		expect(await page.evaluate<number>(`document.querySelectorAll(".xterm-find-result-decoration").length`)).toBe(0);
		const before = (await typed()).length;
		await page.press("C", "ctrl");
		await page.until(`${ENGINE}.typedInto(${id}).slice(${before}) === "\\x03"`, "Ctrl+C reached the program");
	}, 30_000);

	test("opened again right after Escape, it keeps the keyboard", async () => {
		await turn(true);
		for (let round = 0; round < 5; round++) {
			await openWithKey();
			await page.press("Escape");
			await page.until(`${FIELD} === null`, "the bar closed");
		}
		await openWithKey();
		await Bun.sleep(100);
		expect(await page.evaluate<boolean>(`document.activeElement === ${FIELD}`)).toBe(true);
	}, 30_000);

	test("the pane's menu opens it, with the keyboard kept in its field", async () => {
		await turn(true);
		await focusTerminal();
		await openMenu();
		await page.evaluate(`${MENU_FIND}.click()`);
		await page.until(`${FIELD} !== null && document.activeElement === ${FIELD}`, "the field had the keyboard");
		// Longer than the menu's other entries wait before they focus the terminal.
		await Bun.sleep(200);
		expect(await page.evaluate<boolean>(`document.activeElement === ${FIELD}`)).toBe(true);
	}, 30_000);

	test("new output is counted, and what is on screen stays, also while the program never pauses", async () => {
		await turn(true);
		await openWithKey();
		await search("needle");
		await count("3 of 3");
		await page.press("Enter");
		await count("1 of 3");
		await page.evaluate(`window.timberTestSpinner = setInterval(() => ${ENGINE}.printInto(${id}, "\\rspin"), 50)`);
		try {
			await print("another needle\r\n");
			await count("1 of 4");
			expect(await page.evaluate<string[]>(SHOWN())).toContain("line 5 a Needle here");
		} finally {
			await page.evaluate(`clearInterval(window.timberTestSpinner)`);
		}
	}, 30_000);

	test("on the alternate screen only the rows shown are searched, and the bar says so", async () => {
		await turn(true);
		await openWithKey();
		await search("needle");
		await count("3 of 3");
		expect(await page.evaluate<boolean>(`document.querySelector(".terminal-find-note") === null`)).toBe(true);
		await print("\x1b[?1049h\x1b[2J\x1b[10;1Hone needle on this screen");
		await page.until(`document.querySelector(".terminal-find-note")?.textContent.startsWith("Only the rows shown are searched")`, "the bar said so");
		await count("1 of 1");
		await print("\x1b[?1049l");
		await page.until(`document.querySelector(".terminal-find-note") === null`, "the note went");
		await page.until(`${COUNT}.endsWith("of 3")`, "the scrollback was searched again");
	}, 30_000);

	test("turned off in Settings, an open bar closes", async () => {
		await turn(true);
		await openWithKey();
		await turn(false);
		await page.until(`${FIELD} === null`, "the bar closed");
	}, 30_000);

	test("the key pressed in the terminal while the bar is open gives its field the keyboard again, with what is selected", async () => {
		await turn(true);
		await openWithKey();
		await search("needle");
		await count("3 of 3");
		await focusTerminal();
		await page.evaluate(view(`terminal.select(0, terminal.buffer.active.baseY, 4)`));
		await page.press("F", "ctrl");
		await page.until(`document.activeElement === ${FIELD} && ${FIELD}.value === "line"`, "the field took the selected text");
	}, 30_000);

	test("in a split pane, showing another session closes the bar, and closing a session with its bar open breaks nothing", async () => {
		await turn(true);
		await focusTerminal();
		await page.press("D", "ctrlShift");
		await page.until(`document.querySelectorAll("[data-pane] .terminal-screen .xterm").length === 2`, "a second pane showed its terminal");
		const split = await page.evaluate<string>(`${STORE}.getState().terminals.at(-1).id`);
		const other = await page.evaluate<string>(`(async () => {
			const store = ${STORE};
			const { repository, worktree } = store.getState().terminals.at(-1);
			const path = store.getState().repositories.find(candidate => candidate.path === repository).worktrees.find(candidate => candidate.id === worktree).path;
			await store.openTerminal({ repository, worktree: path, cols: 80, rows: 24 });
			return store.getState().terminals.at(-1).id;
		})()`);
		const textarea = (of: string) => `document.querySelector('.terminal-screen[data-drop-session="${of}"] .xterm-helper-textarea')`;
		const openIn = async (of: string) => {
			await page.until(`${textarea(of)} !== null`, "the session showed in the pane");
			// The pane gives a tab shown there the keyboard a moment later.
			await page.until(`document.activeElement === ${textarea(of)}`, "its terminal had the keyboard");
			await Bun.sleep(150);
			await page.press("F", "ctrl");
			await page.until(`${FIELD} !== null && document.activeElement === ${FIELD}`, "the bar's field had the keyboard");
		};
		await openIn(other);
		await page.type("error");
		await page.evaluate(`${STORE}.showSession(${JSON.stringify(split)})`);
		await page.until(`${textarea(split)} !== null`, "the pane showed the other session");
		await page.until(`${FIELD} === null`, "the bar closed");
		await openIn(split);
		await page.type("error");
		await page.evaluate(`window.timberTestErrors = [], window.addEventListener("error", event => window.timberTestErrors.push(event.message))`);
		await page.evaluate(`${STORE}.closeTerminal(${JSON.stringify(split)})`);
		await page.until(`${FIELD} === null && ${textarea(split)} === null`, "the session and its bar went");
		expect(await page.evaluate<string[]>(`window.timberTestErrors`)).toEqual([]);
	}, 30_000);
});
