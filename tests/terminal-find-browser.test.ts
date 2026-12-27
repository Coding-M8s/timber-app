import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Finding text in a terminal (issue 1126) in a real browser over the mock
 * engine: the bar opens from the key and the pane's menu, steps through the
 * matches in the scrollback, closes with Escape, and takes nothing from the
 * program while the switch is off. It also redraws rows in place, as a program
 * in full screen does, and checks where the marks are (issue 1217). The rules
 * without a window are in ./terminal-find.test.ts and
 * ./terminal-search-view.test.ts.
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
		const size = await page.evaluate(`${ENGINE}.terminalSize(${id})`);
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
		expect(await page.evaluate(`${ENGINE}.terminalSize(${id})`)).toEqual(size);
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

	/** The alternate screen's first 20 rows written again in place, "needle" on those named (from 0), and the cursor put back: no line feed, and no move to notice. */
	const redrawn = (needles: number[]) => `\x1b7${Array.from({ length: 20 }, (_, row) => `\x1b[${row + 1};1H\x1b[2K${needles.includes(row) ? `row ${row} has a needle` : `row ${row} is plain hay`}`).join("")}\x1b8`;
	const alternate = (needles: number[]) => print(`\x1b[?1049h\x1b[2J\x1b[H${redrawn(needles)}`);

	/**
	 * Read the marks in the list xterm draws from, keeping every mark that a drawn
	 * frame of the alternate screen had on a cell not reading "needle".
	 */
	const watchMarks = () => page.evaluate(view(`(() => {
		if (window.timberTestMarks?.terminal === terminal) return void window.timberTestMarks.wrong.splice(0);
		const register = terminal.registerDecoration;
		const marks = { terminal, wrong: [], registered: 0 };
		const list = () => [...terminal._core._decorationService.decorations];
		marks.live = () => list().filter(mark => !mark.isDisposed).map(mark => ({
			row: mark.marker.line - terminal.buffer.active.viewportY,
			current: mark.options.layer === "top",
			text: terminal.buffer.active.getLine(mark.marker.line)?.translateToString(false, mark.options.x, mark.options.x + mark.options.width),
		}));
		// The rows marked, and the row of the current match's mark, which lies over the others.
		marks.rows = () => JSON.stringify({
			marked: marks.live().filter(mark => !mark.current).map(mark => mark.row).sort((a, b) => a - b),
			current: marks.live().filter(mark => mark.current).map(mark => mark.row),
		});
		// Marks of the alternate screen that were let go of and are still listed. Those of the normal screen that xterm keeps are on no row.
		marks.kept = () => list().filter(mark => mark.isDisposed && mark.marker.line >= 0).length;
		terminal.registerDecoration = options => {
			marks.registered++;
			return register.call(terminal, options);
		};
		terminal.onRender(() => {
			if (terminal.buffer.active.type === "alternate") marks.wrong.push(...marks.live().filter(mark => mark.text !== "needle"));
		});
		window.timberTestMarks = marks;
	})()`));
	const marked = (rows: number[], current: number[]) => page.until(`window.timberTestMarks.rows() === ${JSON.stringify(JSON.stringify({ marked: rows, current }))}`, `rows ${rows} were marked, ${current} as the current match`);
	const wrong = () => page.evaluate<unknown[]>(`window.timberTestMarks.wrong`);
	const selected = () => page.evaluate<string>(view("terminal.getSelection()"));
	/**
	 * Type "Needle" over the bar's "needle" and wait for the marks of its search: three matches and the one stepped
	 * to. Typing what the field already holds starts no search, and the count on screen does not tell the two apart.
	 */
	const searchAnew = async () => {
		const before = await page.evaluate<number>(`window.timberTestMarks.registered`);
		await search("Needle");
		await page.until(`window.timberTestMarks.registered >= ${before + 4}`, "the text was searched anew");
	};

	/** Print, and answer `then` as soon as the terminal has parsed it and the find has heard: before any timer and any frame. */
	const parsed = <Value>(data: string, then: string) => page.evaluate<Value>(view(`new Promise(resolve => {
		const heard = terminal.onWriteParsed(() => { heard.dispose(); resolve(${then}); });
		${ENGINE}.printInto(${id}, ${JSON.stringify(data)});
	})`));

	/** Run with a clock on which every search seems to take `each` milliseconds, or none, since what a write needs hangs on that. */
	const withClock = async (each: number, run: () => Promise<void>) => {
		await page.evaluate(`(() => { let now = performance.now(); performance.now = () => (now += ${each}); })()`);
		try {
			await run();
		} finally {
			await page.evaluate(`void delete performance.now`);
		}
	};

	const openOnAlternate = async (needles: number[], found: string) => {
		await turn(true);
		await watchMarks();
		await alternate(needles);
		await page.until(`${SHOWN()}[0].startsWith("row 0")`, "the screen was drawn");
		await openWithKey();
		await search("needle");
		await count(found);
		// Frames drawn while it was typed marked the letters typed so far.
		await page.evaluate(`void window.timberTestMarks.wrong.splice(0)`);
	};

	test("a redraw in place moves the marks with the text, and no frame has one on other text", async () => {
		await openOnAlternate([3, 8], "2 of 2");
		await marked([3, 8], [8]);
		await print(redrawn([1, 6]));
		await marked([1, 6], [6]);
		await count("2 of 2");
		// One scrolled out loses its mark, and one scrolled in gets one. The current match is the nearest above where it was.
		await print(redrawn([5, 11, 17]));
		await marked([5, 11, 17], [5]);
		await count("1 of 3");
		await print(redrawn([]));
		await count("No matches");
		await marked([], []);
		await print(redrawn([12]));
		await marked([12], [12]);
		await count("1 of 1");
		expect(await wrong()).toEqual([]);
		// Nothing is selected: xterm draws a selection a frame after the text.
		expect(await page.evaluate<boolean>(view("terminal.hasSelection()"))).toBe(false);
	}, 30_000);

	test("an erase, a scroll, and a deleted line move the marks too, and xterm keeps none it let go of", async () => {
		await openOnAlternate([5, 10], "2 of 2");
		await print(`\x1b[2J${redrawn([2, 4])}`);
		await marked([2, 4], [4]);
		await print("\x1b[2S");
		await marked([0, 2], [2]);
		await print("\x1b7\x1b[1;1H\x1b[M\x1b8");
		await marked([1], [1]);
		await count("1 of 1");
		expect(await wrong()).toEqual([]);
		expect(await page.evaluate<number>(`window.timberTestMarks.kept()`)).toBe(0);
	}, 30_000);

	test("the marks of a redraw are there before it is drawn", async () => {
		await withClock(0, async () => {
			await openOnAlternate([3, 8], "2 of 2");
			expect(await parsed<string>(redrawn([2, 7]), "window.timberTestMarks.rows()")).toBe(JSON.stringify({ marked: [2, 7], current: [7] }));
		});
	}, 30_000);

	test("after a slow search, a write takes off only the marks of changed rows, and the search follows", async () => {
		await withClock(20, async () => {
			await openOnAlternate([3, 8, 15], "3 of 3");
			await marked([3, 8, 15], [15]);
			await page.evaluate(view(`void (window.timberTestBefore = [...terminal._core._decorationService.decorations].filter(mark => !mark.isDisposed))`));
			const left = await parsed<{ rows: string; kept: number }>(redrawn([3, 9, 15]), "({ rows: window.timberTestMarks.rows(), kept: window.timberTestBefore.filter(mark => !mark.isDisposed).length })");
			expect(left).toEqual({ rows: JSON.stringify({ marked: [3, 15], current: [15] }), kept: 3 });
			await marked([3, 9, 15], [15]);
		});
		expect(await wrong()).toEqual([]);
	}, 30_000);

	test("a screen change after a slow search searches the new screen at once", async () => {
		await turn(true);
		await watchMarks();
		await openWithKey();
		await search("needle");
		await count("3 of 3");
		// A timer after such a search would wait 20 seconds.
		await withClock(2000, async () => {
			await searchAnew();
			await count("3 of 3");
		});
		await alternate([3]);
		await marked([3], [3]);
	}, 30_000);

	test("Next and Previous step through the rows shown after a redraw", async () => {
		await openOnAlternate([3, 8, 15], "3 of 3");
		await print(redrawn([4, 9, 16]));
		await marked([4, 9, 16], [9]);
		await count("2 of 3");
		await page.press("Enter");
		await marked([4, 9, 16], [16]);
		await page.press("Enter", "shift");
		await page.press("Enter", "shift");
		await marked([4, 9, 16], [4]);
		await count("1 of 3");
	}, 30_000);

	test("a redraw held back and split over writes keeps the current match", async () => {
		await openOnAlternate([3, 8], "2 of 2");
		await page.press("Enter", "shift");
		await marked([3, 8], [3]);
		await page.evaluate(view(`(async () => {
			const parsed = data => new Promise(resolve => {
				const heard = terminal.onWriteParsed(() => { heard.dispose(); resolve(); });
				${ENGINE}.printInto(${id}, data);
			});
			await parsed("\\x1b[?2026h\\x1b[2J");
			await parsed(${JSON.stringify(redrawn([3, 8]))});
			await parsed("\\x1b[?2026l");
		})()`));
		await marked([3, 8], [3]);
		await count("1 of 2");
		expect(await wrong()).toEqual([]);
	}, 30_000);

	test("on the alternate screen the person's selection stays through redraws", async () => {
		await openOnAlternate([3, 8], "2 of 2");
		await page.evaluate(view("terminal.select(0, 12, 8)"));
		await print(redrawn([2, 7]));
		await marked([2, 7], [7]);
		expect(await selected()).toBe("row 12 i");
	}, 30_000);

	test("text selected on the alternate screen is the match the bar opens at", async () => {
		await turn(true);
		await watchMarks();
		await alternate([3, 8, 15]);
		await page.until(`${SHOWN()}[0].startsWith("row 0")`, "the screen was drawn");
		await page.evaluate(view(`terminal.select("row 8 has a ".length, 8, "needle".length)`));
		await openWithKey();
		await count("2 of 3");
		await marked([3, 8, 15], [8]);
		expect(await page.evaluate<boolean>(view("terminal.hasSelection()"))).toBe(false);
	}, 30_000);

	test("a new size on the alternate screen is searched with nothing printed", async () => {
		await turn(true);
		await openWithKey();
		const { cols, rows } = await page.evaluate<{ cols: number; rows: number }>(view("({ cols: terminal.cols, rows: terminal.rows })"));
		// On the last row, which a shorter screen loses.
		await print(`\x1b[?1049h\x1b[2J\x1b[${rows};1Hneedle\x1b[H`);
		await search("needle");
		await count("1 of 1");
		await page.evaluate(view(`terminal.resize(${cols}, ${rows - 5})`));
		try {
			await count("No matches");
		} finally {
			await page.evaluate(view(`terminal.resize(${cols}, ${rows})`));
		}
	}, 30_000);

	test("on the normal screen a redraw with the cursor put back is searched as it now reads, and a step does not search it all", async () => {
		await turn(true);
		await watchMarks();
		await openWithKey();
		await search("needle");
		await count("3 of 3");
		const from = (await page.evaluate<string[]>(SHOWN())).findIndex(line => line.startsWith("line 290 "));
		/** Move the needle printed near the end two rows down, or back. */
		const moved = (down: boolean) => `\x1b7\x1b[${from + 1};1H\x1b[2Kline 290${down ? "" : " a Needle here"}\x1b[${from + 3};1H\x1b[2Kline 292${down ? " a needle moved" : ""}\x1b8`;
		await print(moved(true));
		// The other two are above what is shown. The current match is the nearest above where it was: its mark is a second
		// one on its row, not over the others as on the alternate screen, since xterm's selection shows it here.
		await marked([from - 285, from - 140, from - 140, from + 2], []);
		await count("2 of 3");
		/** The line of the match stepped to, and what the step gave xterm to mark. */
		const step = async (key: "next" | "previous") => {
			const before = await page.evaluate<number>(`window.timberTestMarks.registered`);
			await page.press("Enter", ...(key === "previous" ? ["shift" as const] : []));
			await page.until(`window.timberTestMarks.registered > ${before}`, "the step marked its match");
			return page.evaluate<{ line: string; selected: string; registered: number }>(view(`({
				line: terminal.buffer.active.getLine(terminal.getSelectionPosition().start.y).translateToString(true),
				selected: terminal.getSelection(),
				registered: window.timberTestMarks.registered - ${before},
			})`));
		};
		// So slow a search that the next one waits far longer than this test.
		await withClock(2000, async () => {
			await searchAnew();
			await count("2 of 3");
			await parsed(moved(false), "true");
			expect(await step("next")).toEqual({ line: "line 290 a Needle here", selected: "Needle", registered: 1 });
			expect(await step("previous")).toEqual({ line: "line 150 a Needle here", selected: "Needle", registered: 1 });
		});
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
		// The split gives a tab shown there the keyboard late (focusShownLater's 80 ms, held here), later still on a busy
		// machine: a bar opened meanwhile keeps it.
		await page.until(`document.activeElement === ${textarea(other)}`, "its terminal had the keyboard");
		await page.evaluate(`window.timberTestLate = [], window.timberTestTimeout = window.setTimeout, window.setTimeout = (run, wait, ...rest) => wait === 80 ? window.timberTestLate.push(run) : window.timberTestTimeout(run, wait, ...rest)`);
		await page.evaluate(`${STORE}.showSession(${JSON.stringify(split)})`);
		await page.until(`window.timberTestLate.length > 0 && ${textarea(split)} !== null`, "the pane showed it, and owed it the keyboard");
		await page.evaluate(`window.setTimeout = window.timberTestTimeout, ${textarea(split)}.focus()`);
		await page.press("F", "ctrl");
		await page.until(`${FIELD} !== null && document.activeElement === ${FIELD}`, "the bar's field had the keyboard");
		await page.evaluate(`window.timberTestLate.forEach(run => run())`);
		await Bun.sleep(100);
		expect(await page.evaluate<boolean>(`document.activeElement === ${FIELD}`)).toBe(true);
		await page.press("Escape");
		await page.evaluate(`${STORE}.showSession(${JSON.stringify(other)})`);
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
