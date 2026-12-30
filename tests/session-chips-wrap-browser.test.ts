import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The session chips in a narrow window (issue 658): they wrap onto up to three
 * lines, then scroll up and down inside their area, never sideways. "+" follows
 * the last chip, the shown session's controls are never cut off, the shown chip
 * is scrolled into view, and the terminal fits itself again when the strip
 * gains or loses a line. Layout needs a real browser, so this is skipped where
 * none is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const AREA = `document.querySelector(".session-chip-area")`;
// Every line of chips is 26px tall, with 4px between lines.
const LINE = 26;
const GAP = 4;

const OPEN_SESSION = `(async () => {
	const store = ${STORE};
	const { repository, worktree } = store.getState().selection;
	const path = store.getState().repositories.find(candidate => candidate.path === repository).worktrees.find(candidate => candidate.id === worktree).path;
	await store.openTerminal({ repository, worktree: path, cols: 80, rows: 24 });
})()`;

/** The shown worktree's sessions, in chip order. */
const SESSION_IDS = `[...document.querySelectorAll(".session-chip-tab")].map(tab => tab.id.replace(/^session-chip-/, ""))`;

/** The chip area's size and scroll, and the tops of its lines of chips. */
const AREA_LOOK = `(() => {
	const area = ${AREA};
	const lines = [...new Set([...area.querySelectorAll(".session-chip")].map(chip => Math.round(chip.offsetTop)))];
	return { height: area.clientHeight, scrollHeight: area.scrollHeight, scrollWidth: area.scrollWidth, width: area.clientWidth, lines: lines.length };
})()`;

/** Whether the shown chip lies wholly inside the chip area as it is scrolled now. */
const SHOWN_IN_VIEW = `(() => {
	const area = ${AREA}.getBoundingClientRect();
	const chip = document.querySelector(".session-chip.selected").getBoundingClientRect();
	return chip.top >= area.top - 0.5 && chip.bottom <= area.bottom + 0.5;
})()`;

/** What a press at the middle of each element would reach that is not the element itself: empty when nothing covers or cuts any of them. */
const hidden = (selectors: string[]) => `(() => ${JSON.stringify(selectors)}.filter(selector => {
	const element = document.querySelector(selector);
	if (!element) return true;
	const box = element.getBoundingClientRect();
	if (box.width === 0 || box.left < 0 || box.right > innerWidth + 0.5) return true;
	const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
	return !(hit && element.contains(hit));
}))()`;

/** Whether the controls sit beside the chips, at the top of the strip. */
const CONTROLS_ON_FIRST_LINE = `document.querySelector(".session-controls").getBoundingClientRect().top === ${AREA}.getBoundingClientRect().top`;

const CONTROLS = [".session-controls .session-shell", ".session-controls .session-state", ".session-controls button:nth-of-type(1)", ".session-controls button:nth-of-type(2)", ".session-controls .session-close"];

/** A right click on an element: whether the webview's own menu was refused. */
const rightClick = (element: string) => `(() => {
	const box = ${element}.getBoundingClientRect();
	return !${element}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 }));
})()`;

/**
 * A right click on empty space of a strip: at a point where the strip, or its
 * chip area, is itself what a press reaches, looked for from the bottom right.
 * Whether the webview's own menu was refused, or null with no such space.
 */
const rightClickEmpty = (strip: number, space: "the strip" | "its chip area") => `(() => {
	const strip = document.querySelectorAll(".session-strip")[${strip}];
	const space = ${space === "the strip" ? "strip" : `strip.querySelector(".session-chip-area")`};
	const box = space.getBoundingClientRect();
	for (let y = box.bottom - 2; y > box.top; y -= 4) for (let x = box.right - 2; x > box.left; x -= 4) {
		if (document.elementFromPoint(x, y) === space) return !space.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: x, clientY: y }));
	}
	return null;
})()`;

/** How many menus show once one asked for has had time to open: the pane's opens after an import. */
const MENUS_SETTLED = `new Promise(resolve => setTimeout(() => resolve(document.querySelectorAll("[role=menu]").length), 200))`;

describe.skipIf(browserPath === null || process.platform === "win32")("session chips in a narrow window", () => {
	let page: BrowserPage;

	/** Open sessions in the selected worktree until it has `count`. */
	const sessions = async (count: number) => {
		while ((await page.evaluate<number>(`document.querySelectorAll(".session-chip").length`)) < count) await page.evaluate(OPEN_SESSION);
		await page.until(`document.querySelectorAll(".session-chip").length >= ${count} && document.querySelector(".terminal-screen .xterm") !== null`, `${count} chips showed`);
	};

	/** Close sessions that are not shown until `count` remain. */
	const closeUntil = async (count: number) => {
		await page.evaluate(`(async () => {
			const shown = document.querySelector(".session-chip.selected .session-chip-tab").id.replace(/^session-chip-/, "");
			const others = ${SESSION_IDS}.filter(id => id !== shown);
			for (const id of others.slice(0, others.length - (${count} - 1))) await ${STORE}.closeTerminal(id);
		})()`);
		await page.until(`document.querySelectorAll(".session-chip").length === ${count}`, `${count} chips remained`);
	};

	/** The shown session's terminal size, once the mock engine has it settled after a change of the strip. */
	const settledSize = async (shown: string, other: { rows: number; cols: number } | null) => {
		const expression = `${ENGINE}.terminalSize(${JSON.stringify(shown)})`;
		if (other !== null) await page.until(`(() => { const size = ${expression}; return size && size.rows !== ${other.rows}; })()`, "the terminal fitted itself again");
		return page.evaluate<{ rows: number; cols: number }>(expression);
	};

	beforeAll(async () => {
		page = await openSidebarPage();
		// 520 pixels for the workspace beside the side panel's 44 pixel rail (issue 757).
		await page.resize(564, 700);
		await page.until(`${STORE}.getState().selection !== null`, "a worktree was selected");
		await sessions(1);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("the tablist lays its chips out in the chip area and still names them for assistive technology", async () => {
		expect(await page.evaluate<string>(`getComputedStyle(document.querySelector(".session-chips")).display`)).toBe("contents");
		expect(await page.accessibleName(".session-chips")).toBe("Tabs in this worktree");
	});

	test("with one chip, it, +, and the controls share one line, and nothing is covered", async () => {
		const one = await page.evaluate<{ lines: number; height: number }>(AREA_LOOK);
		expect(one.lines).toBe(1);
		expect(one.height).toBe(LINE);
		// One line of chips and the strip's padding, 36, and its bottom border, in the theme's line color.
		expect(await page.evaluate<number>(`document.querySelector(".session-strip").getBoundingClientRect().height`)).toBe(37);
		expect(await page.evaluate<boolean>(CONTROLS_ON_FIRST_LINE)).toBe(true);
		expect(await page.evaluate<string[]>(hidden([".session-add", ...CONTROLS]))).toEqual([]);
	});

	test("with one chip, the + menu opens inside the window, and stays open while something else scrolls", async () => {
		await page.click(".session-add");
		// Placed and given the keyboard after it opens, which a loaded machine can take a while to do.
		await page.until(`document.querySelector(".session-menu.placed")?.contains(document.activeElement)`, "the + menu opened with the keyboard in it");
		const box = await page.evaluate<{ left: number; right: number; bottom: number }>(`(() => {
			const { left, right, bottom } = document.querySelector(".session-menu.placed").getBoundingClientRect();
			return { left, right, bottom };
		})()`);
		expect(box.left).toBeGreaterThanOrEqual(0);
		expect(box.right).toBeLessThanOrEqual(480);
		expect(box.bottom).toBeLessThanOrEqual(700);
		expect(await page.evaluate<string[]>(hidden([".session-menu.placed .session-menu-item:first-child"]))).toEqual([]);
		// The sidebar, a terminal's output, or the menu's own list scrolling does not move "+".
		await page.evaluate(`for (const element of [document.querySelector(".sidebar"), document.querySelector(".terminal-screen .xterm-viewport")]) element?.dispatchEvent(new Event("scroll"))`);
		// Held to the room below "+", the menu scrolls to its last entry.
		await page.evaluate(`(() => { const menu = document.querySelector(".session-menu.placed"); menu.scrollTop = menu.scrollHeight; menu.dispatchEvent(new Event("scroll")); })()`);
		expect(await page.evaluate<boolean>(`document.querySelector(".session-menu.placed") !== null`)).toBe(true);
		// The scroll is drawn at the next frame: waited for, not read at once.
		await page.until(`${hidden([".session-menu.placed .session-menu-item:last-child"])}.length === 0`, "the menu's last entry scrolled into sight");
		await page.until(`document.querySelector(".session-menu.placed")?.contains(document.activeElement)`, "the keyboard is still in the menu");
		await page.press("Escape");
		await page.until(`document.querySelector(".session-menu.placed") === null`, "Escape closed the menu");
	});

	test("more chips wrap onto a second line", async () => {
		await sessions(6);
		const two = await page.evaluate<{ lines: number; height: number; scrollHeight: number }>(AREA_LOOK);
		expect(two.lines).toBe(2);
		expect(two.height).toBe(2 * LINE + GAP);
		expect(two.scrollHeight).toBe(two.height);
	});

	test("past three lines the area stays three lines tall and scrolls up and down, never sideways", async () => {
		await sessions(14);
		const look = await page.evaluate<{ lines: number; height: number; scrollHeight: number; scrollWidth: number; width: number }>(AREA_LOOK);
		expect(look.lines).toBeGreaterThan(3);
		expect(look.height).toBe(3 * LINE + 2 * GAP);
		expect(look.scrollHeight).toBeGreaterThan(look.height);
		expect(look.scrollWidth).toBe(look.width);
		expect(await page.evaluate<string>(`getComputedStyle(${AREA}).overflowX`)).toBe("hidden");
	});

	test("+ follows the last chip, and scrolled to, nothing covers it", async () => {
		expect(await page.evaluate<boolean>(`document.querySelector(".session-chips").nextElementSibling.contains(document.querySelector(".session-add"))`)).toBe(true);
		await page.evaluate(`${AREA}.scrollTop = ${AREA}.scrollHeight`);
		expect(await page.evaluate<string[]>(hidden([".session-add"]))).toEqual([]);
	});

	test("the shown chip is scrolled into view by a click, the arrow keys, and the shortcut that steps through sessions", async () => {
		const ids = await page.evaluate<string[]>(SESSION_IDS);
		// The sidebar or the palette shows a session the same way: through the store.
		await page.evaluate(`${STORE}.showSession(${JSON.stringify(ids[0])})`);
		await page.until(`document.querySelector(".session-chip.selected #session-chip-${ids[0]}") !== null && ${SHOWN_IN_VIEW}`, "the first chip showed in view");
		// Left from the first chip wraps to the last, on the bottom line.
		await page.evaluate(`document.getElementById("session-chip-${ids[0]}").focus()`);
		await page.press("ArrowLeft");
		await page.until(`document.querySelector(".session-chip.selected #session-chip-${ids.at(-1)}") !== null && ${SHOWN_IN_VIEW}`, "ArrowLeft showed the last chip in view");
		// Next session from a terminal (Ctrl+Tab) wraps back to the first, on the top line.
		await page.evaluate(`${STORE}.stepSession(${JSON.stringify(ids.at(-1))}, 1)`);
		await page.until(`document.querySelector(".session-chip.selected #session-chip-${ids[0]}") !== null && ${SHOWN_IN_VIEW}`, "the step showed the first chip in view");
		// A click on a chip scrolled half out of view brings it in whole.
		await page.evaluate(`${AREA}.scrollTop = ${LINE / 2}`);
		await page.click(`#session-chip-${ids[1]}`);
		await page.until(`document.querySelector(".session-chip.selected #session-chip-${ids[1]}") !== null && ${SHOWN_IN_VIEW}`, "the clicked chip showed in view");
	});

	test("in a narrow window the controls take a line of their own, and nothing cuts off Sleep, Rename, or close", async () => {
		const place = await page.evaluate<{ controlsTop: number; areaBottom: number; right: number; stripRight: number }>(`(() => {
			const controls = document.querySelector(".session-controls").getBoundingClientRect();
			const strip = document.querySelector(".session-strip");
			return { controlsTop: controls.top, areaBottom: ${AREA}.getBoundingClientRect().bottom, right: controls.right, stripRight: strip.getBoundingClientRect().right - parseFloat(getComputedStyle(strip).paddingRight) };
		})()`);
		expect(place.controlsTop).toBeGreaterThanOrEqual(place.areaBottom);
		expect(Math.abs(place.right - place.stripRight)).toBeLessThan(1);
		expect(await page.evaluate<string[]>(hidden(CONTROLS))).toEqual([]);
	});

	test("the + menu opens whole, past the chip area's edge", async () => {
		await page.click(".session-add");
		await page.until(`document.querySelector(".session-menu.placed") !== null`, "the + menu opened");
		const menu = await page.evaluate<{ top: number; bottom: number; left: number; right: number; areaBottom: number }>(`(() => {
			const { top, bottom, left, right } = document.querySelector(".session-menu.placed").getBoundingClientRect();
			return { top, bottom, left, right, areaBottom: ${AREA}.getBoundingClientRect().bottom };
		})()`);
		expect(menu.left).toBeGreaterThanOrEqual(0);
		expect(menu.right).toBeLessThanOrEqual(480);
		expect(await page.evaluate<string[]>(hidden([".session-menu.placed .session-menu-item:first-child"]))).toEqual([]);
		await page.evaluate(`(() => { const menu = document.querySelector(".session-menu.placed"); menu.scrollTop = menu.scrollHeight; })()`);
		expect(await page.evaluate<string[]>(hidden([".session-menu.placed .session-menu-item:last-child"]))).toEqual([]);
		// Scrolling the chips moves "+", so the menu closes rather than float away from it.
		await page.evaluate(`${AREA}.scrollTop = 0; ${AREA}.dispatchEvent(new Event("scroll"))`);
		await page.until(`document.querySelector(".session-menu.placed") === null`, "the menu closed when the chips scrolled");
	});

	test("the terminal gets fewer rows when the strip gains a line and more when it loses one", async () => {
		const shown = await page.evaluate<string>(`document.querySelector(".session-chip.selected .session-chip-tab").id.replace(/^session-chip-/, "")`);
		const three = await settledSize(shown, null);
		await closeUntil(1);
		expect(await page.evaluate<number>(`${AREA}.clientHeight`)).toBe(LINE);
		const one = await settledSize(shown, three);
		expect(one.rows).toBeGreaterThan(three.rows);
		// One more chip at a time, until they take a second line.
		let count = 1;
		while ((await page.evaluate<number>(`${AREA}.clientHeight`)) === LINE) await sessions(++count);
		// A new session shows; show the same one again, so its own size is what is compared.
		await page.evaluate(`${STORE}.showSession(${JSON.stringify(shown)})`);
		await page.until(`${AREA}.clientHeight === ${2 * LINE + GAP} && document.querySelector(".session-chip.selected #session-chip-${shown}") !== null`, "the strip gained a line");
		const two = await settledSize(shown, one);
		expect(two.rows).toBeLessThan(one.rows);
	}, 30_000);

	test("a right click beside a wrapped line of chips opens no menu (issue 1380)", async () => {
		expect(await page.evaluate<boolean | null>(rightClickEmpty(0, "its chip area"))).toBe(true);
		expect(await page.evaluate<number>(MENUS_SETTLED)).toBe(0);
	});

	test("in a wide window the controls stay at the right of the first line", async () => {
		await page.resize(1400, 700);
		await page.until(CONTROLS_ON_FIRST_LINE, "the controls moved up beside the chips");
		expect(await page.evaluate<string[]>(hidden([".session-add", ...CONTROLS]))).toEqual([]);
	}, 30_000);

	test("a right click on the empty strip opens no menu, and on a tab or the pane its own (issue 1380)", async () => {
		/** Waits for the menu that holds `entry` to have the keyboard, which it takes after it is drawn, then closes it. */
		const menuWith = async (entry: string) => {
			await page.until(`(() => { const menu = document.querySelector("[role=menu]"); return menu !== null && menu.textContent.includes(${JSON.stringify(entry)}) && menu.contains(document.activeElement); })()`, `the menu with ${entry} showed and had the keyboard`);
			await page.press("Escape");
			await page.until(`document.querySelector("[role=menu]") === null`, "Escape closed the menu");
		};
		expect(await page.evaluate<boolean | null>(rightClickEmpty(0, "the strip"))).toBe(true);
		expect(await page.evaluate<number>(MENUS_SETTLED)).toBe(0);
		expect(await page.evaluate<boolean>(rightClick(`document.querySelector(".session-chip.selected .session-chip-tab")`))).toBe(true);
		await menuWith("Close others");
		expect(await page.evaluate<boolean>(rightClick(`document.querySelector(".terminal-screen .xterm-screen")`))).toBe(true);
		await menuWith("Paste");
		// The rename field keeps the webview's menu, for its Copy and Paste.
		await page.evaluate(`void document.querySelector(".session-chip.selected .session-chip-tab").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
		await page.until(`document.activeElement?.classList.contains("session-rename")`, "the rename field showed");
		expect(await page.evaluate<boolean>(rightClick(`document.querySelector(".session-rename")`))).toBe(false);
		await page.press("Escape");
		await page.until(`document.querySelector(".session-rename") === null`, "Escape closed the rename field");
	}, 30_000);

	test("a rename field left as it was does not undo a name given meanwhile, such as from a phone (issue 1493)", async () => {
		const id = await page.evaluate<string>(`document.querySelector(".session-chip.selected .session-chip-tab").id.replace(/^session-chip-/, "")`);
		const name = `document.querySelector(".session-chip.selected .session-name")?.textContent`;
		await page.evaluate(`void document.querySelector(".session-chip.selected .session-chip-tab").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
		await page.until(`document.activeElement?.classList.contains("session-rename")`, "the rename field showed");
		await page.evaluate(`${ENGINE}.renameTerminal(${JSON.stringify(id)}, "from a phone")`);
		await page.evaluate(`void document.activeElement.blur()`);
		await page.until(`document.querySelector(".session-rename") === null && ${name} === "from a phone"`, "the chip kept the newer name");
	}, 30_000);

	test("a strip ends with +, with no help button after it, in one pane and in each pane of a split (issue 881)", async () => {
		const afterAdd = `[...document.querySelectorAll(".session-chip-area")].map(area => [...area.querySelectorAll("button")].at(-1).className)`;
		const helpButtons = `[...document.querySelectorAll(".sessions button")].filter(button => button.textContent.trim() === "?").length`;
		const add = await page.evaluate<string>(`document.querySelector(".session-add").className`);
		expect(await page.evaluate<string[]>(afterAdd)).toEqual([add]);
		expect(await page.evaluate<number>(helpButtons)).toBe(0);
		// The key that opens a new terminal in a pane to the right: Cmd+D on macOS, Ctrl+Shift+D elsewhere.
		const chord = process.platform === "darwin" ? { key: "d", metaKey: true } : { key: "D", ctrlKey: true, shiftKey: true };
		await page.evaluate(`void window.dispatchEvent(new KeyboardEvent("keydown", ${JSON.stringify({ ...chord, code: "KeyD", bubbles: true, cancelable: true })}))`);
		await page.until(`document.querySelectorAll(".tiling-group").length === 2`, "the pane split in two");
		expect(await page.evaluate<string[]>(afterAdd)).toEqual([add, add]);
		expect(await page.evaluate<number>(helpButtons)).toBe(0);
	}, 30_000);

	test("in a split, a right click on the empty part of either pane's strip opens no menu (issue 1380)", async () => {
		for (const strip of [0, 1]) {
			expect(await page.evaluate<boolean | null>(rightClickEmpty(strip, "the strip"))).toBe(true);
			expect(await page.evaluate<number>(MENUS_SETTLED)).toBe(0);
		}
	});
});
