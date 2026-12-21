import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The mouse wheel always scrolls the right panel (issue 889), with a real
 * wheel in a real browser over the mock engine, in a window short enough for
 * every list to overflow: over each area of Settings, the New worktree
 * dialog, a session, and the sidebar, only the right one moves, with the
 * sidebar scrolled just before and not. Over the dimmed window around a
 * dialog, the dialog's area in focus scrolls, never the sidebar; a panel at
 * its end keeps the wheel; and a wheel still turning over the sidebar as
 * Settings opens moves the sidebar no more. Skipped where no browser is
 * installed.
 *
 * Headless Chrome does not tie a wheel to the panel it scrolled last the way
 * WebKitGTK was seen to, so without src/mainview/wheel-routing.ts only the
 * Settings tests fail here (over the dimmed window nothing scrolled). The
 * same is true in WebKitGTK's MiniBrowser through WebKitWebDriver, where this
 * file runs too (`bun run test:webkit`; docs/decisions/0003-webkit-browser-tests.md).
 * The others guard the rules against a change to the routing; the desktop
 * window itself must be checked by hand (docs/decision-wheel-routing.md).
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const SIDEBAR = `document.querySelector(".sidebar .groups")`;
const NAV = `document.querySelector(".settings-nav")`;
const CONTENT = `document.querySelector(".settings-panel:not([hidden])")`;
/** Where the session's scrollback is, by its scroll bar: xterm draws on a canvas and scrolls with no scrolling element. */
const SCROLLBACK = `parseFloat(document.querySelector(".terminal-host .scrollbar.vertical .slider")?.style.top ?? "0")`;

/** A name for each element that scrolled since `mark()`: its first class, or its tag. */
const MOVED = `[...window.wheelTops].filter(([element, top]) => element.isConnected && (element.scrollTop !== top[0] || element.scrollLeft !== top[1])).map(([element]) => element.classList[0] ?? element.tagName.toLowerCase())`;

describe.skipIf(browserPath === null || process.platform === "win32")("the mouse wheel scrolls the right panel", () => {
	let page: BrowserPage;
	let session: string;

	beforeAll(async () => {
		page = await openSidebarPage("browser-sample-page.tsx");
		await page.resize(1000, 520);
		await page.until(`${STORE}.getState().selection !== null`, "a worktree was selected");
		session = await page.evaluate<string>(`(async () => {
			const store = ${STORE};
			const { repository, worktree } = store.getState().selection;
			const path = store.getState().repositories.find(candidate => candidate.path === repository).worktrees.find(candidate => candidate.id === worktree).path;
			const session = await store.openTerminal({ repository, worktree: path, cols: 80, rows: 24 });
			return session?.id ?? store.getState().terminals.at(-1).id;
		})()`);
		await page.until(`document.querySelector(".terminal-screen .xterm-screen") !== null`, "the session's terminal showed");
		const lines = Array.from({ length: 200 }, (_, line) => `scrollback line ${line + 1}`).join("\r\n");
		await page.evaluate(`${ENGINE}.printInto(${JSON.stringify(session)}, ${JSON.stringify(`${lines}\r\n`)})`);
		await page.until(`${SCROLLBACK} > 0`, "the session printed its lines and has scrollback");
		// The sidebar must be long enough to scroll, or this proves nothing.
		expect(await page.evaluate<boolean>(`${SIDEBAR}.scrollHeight > ${SIDEBAR}.clientHeight + 200`)).toBe(true);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.evaluate(`${STORE}.closeDialog()`);
		await page.until(`document.querySelector("dialog[open]") === null`, "no dialog was open");
	});

	/** Remember every element's scroll position, for `moved()`. */
	const mark = () => page.evaluate(`void (window.wheelTops = new Map([...document.querySelectorAll("*")].map(element => [element, [element.scrollTop, element.scrollLeft]])))`);
	const moved = () => page.evaluate<string[]>(MOVED);

	/** The middle of an element, by an expression that finds it. */
	const middleOf = (element: string) => page.evaluate<{ x: number; y: number }>(`(() => {
		const box = (${element}).getBoundingClientRect();
		return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) };
	})()`);

	/** Wait until no panel has moved for a while: the engine animates the scrolls it is left. */
	async function settle() {
		await page.evaluate(`void (window.stillFor = 0, window.lastScrolls = null)`);
		await page.until(`(() => { const now = JSON.stringify([...document.querySelectorAll(".sidebar .groups, .settings-nav, .settings-panel, dialog[open], dialog[open] .dialog-body")].map(element => [element.scrollTop, element.scrollLeft])); window.stillFor = now === window.lastScrolls ? window.stillFor + 1 : 0; window.lastScrolls = now; return window.stillFor >= 8; })()`, "the scrolling stopped");
	}

	async function wheel(at: { x: number; y: number }, ticks: number, deltaY = 100, deltaX = 0) {
		for (let tick = 0; tick < ticks; tick += 1) await page.wheelAt(at, deltaY, deltaX);
		await settle();
	}

	/** Whether the window cancelled each wheel event `run` sends, so the engine did not scroll for it. */
	async function cancelledDuring(run: () => Promise<void>): Promise<boolean[]> {
		await page.evaluate(`void (window.wheelsCancelled = [], window.recordWheel = event => window.wheelsCancelled.push(event.defaultPrevented), window.addEventListener("wheel", window.recordWheel))`);
		try {
			await run();
			return await page.evaluate<boolean[]>("window.wheelsCancelled");
		} finally {
			await page.evaluate(`window.removeEventListener("wheel", window.recordWheel)`);
		}
	}

	/** The page stays the window's height, whatever was wheeled (docs/decision-window-never-scrolls.md). */
	async function expectWindowStill() {
		expect(await page.evaluate(`({ x: window.scrollX, y: window.scrollY, tall: document.documentElement.scrollHeight === window.innerHeight })`)).toEqual({ x: 0, y: 0, tall: true });
	}

	async function openSettings() {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "terminal" })`);
		await page.until(`${CONTENT} !== null && document.activeElement?.classList.contains("settings-nav-item")`, "Settings showed, its section list in focus");
		await page.evaluate(`${NAV}.scrollTop = 0; ${CONTENT}.scrollTop = 0`);
		expect(await page.evaluate<boolean>(`${NAV}.scrollHeight > ${NAV}.clientHeight && ${CONTENT}.scrollHeight > ${CONTENT}.clientHeight`)).toBe(true);
	}

	for (const sidebarAt of [0, 150]) {
		test(`Settings: the section list, the content, and over the dimmed window the area in focus scroll; never the sidebar (sidebar at ${sidebarAt})`, async () => {
			await page.evaluate(`${SIDEBAR}.scrollTop = ${sidebarAt}`);
			const sidebar = await middleOf(SIDEBAR);
			// Wheeled just before, so the engine would still tie the wheel to the sidebar.
			if (sidebarAt > 0) {
				await wheel(sidebar, 1, -50);
				// The engine scrolls the sidebar itself, and may animate the step: let it end first.
				await page.until(`(() => { const top = ${SIDEBAR}.scrollTop; window.sidebarStill = top === window.lastSidebarTop ? (window.sidebarStill ?? 0) + 1 : 0; window.lastSidebarTop = top; return window.sidebarStill >= 8; })()`, "the sidebar stopped moving");
				await page.evaluate(`${SIDEBAR}.scrollTop = ${sidebarAt}`);
			}
			await openSettings();

			// A pointer move ends a wheel that was turning as Settings opened.
			await page.moveTo(await middleOf(NAV));
			await mark();
			// The engine scrolls them, not the window, as with no dialog open (issue 1153).
			expect(await cancelledDuring(async () => wheel(await middleOf(NAV), 2))).toEqual([false, false]);
			expect(await moved()).toEqual(["settings-nav"]);

			await mark();
			expect(await cancelledDuring(async () => wheel(await middleOf(CONTENT), 2))).toEqual([false, false]);
			expect(await moved()).toEqual(["settings-panel"]);

			// Over the dimmed window, where the sidebar shows through, and above the dialog: the section list has the focus.
			for (const at of [{ x: 6, y: sidebar.y }, { x: 500, y: 8 }]) {
				await page.evaluate(`${NAV}.scrollTop = 0`);
				await mark();
				expect(await cancelledDuring(() => wheel(at, 2))).toEqual([true, true]);
				expect(await moved()).toEqual(["settings-nav"]);
			}

			// With the focus on a field of the content, the content scrolls instead.
			await page.evaluate(`${CONTENT}.querySelector("input, select, button").focus({ preventScroll: true })`);
			await mark();
			await wheel({ x: 6, y: sidebar.y }, 2);
			expect(await moved()).toEqual(["settings-panel"]);

			expect(await page.evaluate<number>(`${SIDEBAR}.scrollTop`)).toBe(sidebarAt);
			await expectWindowStill();
		}, 30_000);
	}

	test("Settings: the section list and the content at their ends keep the wheel", async () => {
		await page.evaluate(`${SIDEBAR}.scrollTop = 0`);
		await openSettings();
		for (const panel of [NAV, CONTENT]) {
			const at = await middleOf(panel);
			await wheel(at, 40);
			await page.until(`Math.ceil((${panel}).scrollTop + (${panel}).clientHeight) >= (${panel}).scrollHeight`, "the panel reached its end");
			await mark();
			await wheel(at, 6);
			expect(await moved()).toEqual([]);
			await wheel(at, 40, -100);
			await page.until(`(${panel}).scrollTop === 0`, "the panel went back to its top");
			await mark();
			await wheel(at, 6, -100);
			expect(await moved()).toEqual([]);
		}
		expect(await page.evaluate<number>(`${SIDEBAR}.scrollTop`)).toBe(0);
		await expectWindowStill();
	}, 30_000);

	test("a wheel still turning over the sidebar as Settings opens moves the sidebar no more", async () => {
		await page.evaluate(`${SIDEBAR}.scrollTop = 0`);
		const sidebar = await middleOf(SIDEBAR);
		await wheel(sidebar, 3, 40);
		await page.until(`${SIDEBAR}.scrollTop > 0`, "the sidebar scrolled");
		await openSettings();
		const before = await page.evaluate<number>(`${SIDEBAR}.scrollTop`);
		await mark();
		await wheel(sidebar, 10, 40);
		expect(await moved()).toEqual(["settings-nav"]);
		expect(await page.evaluate<number>(`${SIDEBAR}.scrollTop`)).toBe(before);
	}, 30_000);

	test("a wheel over a number field with the keyboard scrolls the dialog and leaves the number", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "new-worktree", repository: ${STORE}.getState().repositories[0].path, mode: "arena" })`);
		const RUNS = `document.querySelector(".arena-runs input")`;
		await page.until(`${RUNS} !== null`, "the arena's runs field showed");
		await page.evaluate(`${RUNS}.scrollIntoView({ block: "center" }); ${RUNS}.focus({ preventScroll: true })`);
		await settle();
		const before = await page.evaluate<string>(`${RUNS}.value`);
		const at = await middleOf(RUNS);
		await page.moveTo(at);
		await mark();
		// One tick: it scrolls the field away from under the pointer.
		expect(await cancelledDuring(() => wheel(at, 1))).toEqual([true]);
		expect(await moved()).toHaveLength(1);
		expect(await page.evaluate<string>(`${RUNS}.value`)).toBe(before);
	}, 30_000);

	test("New worktree: the dialog scrolls wherever the pointer is, and keeps the wheel at its ends", async () => {
		await page.evaluate(`${SIDEBAR}.scrollTop = 80`);
		await page.evaluate(`${STORE}.openDialog({ kind: "new-worktree", repository: ${STORE}.getState().repositories[0].path, mode: "new" })`);
		await page.until(`document.querySelector("dialog[open]") !== null`, "the New worktree dialog showed");
		// The part of the dialog that scrolls: the dialog itself, or its body in a dialog that keeps one height.
		const scroller = await page.evaluate<string>(`(() => {
			const dialog = document.querySelector("dialog[open]");
			const body = dialog.querySelector(".dialog-body");
			const panel = body && getComputedStyle(body).overflowY === "auto" && body.scrollHeight > body.clientHeight ? body : dialog;
			if (panel.scrollHeight <= panel.clientHeight) return null;
			return panel.classList[0];
		})()`);
		expect(scroller).not.toBeNull();
		const dialog = await middleOf(`document.querySelector("dialog[open]")`);
		for (const at of [dialog, { x: 6, y: 260 }, await middleOf(SIDEBAR)]) {
			await page.evaluate(`document.querySelectorAll("dialog[open], dialog[open] .dialog-body").forEach(element => element.scrollTop = 0)`);
			await mark();
			await wheel(at, 2);
			expect(await moved()).toEqual([scroller]);
		}
		await wheel(dialog, 40);
		await mark();
		await wheel(dialog, 6);
		expect(await moved()).toEqual([]);
		expect(await page.evaluate<number>(`${SIDEBAR}.scrollTop`)).toBe(80);
		await expectWindowStill();
	}, 30_000);

	test("a session scrolls its own scrollback under the pointer, and keeps the wheel at its end", async () => {
		await page.evaluate(`${SIDEBAR}.scrollTop = 60`);
		const terminal = await middleOf(`document.querySelector(".terminal-host .xterm-screen")`);
		const bottom = await page.evaluate<number>(SCROLLBACK);
		await wheel(terminal, 3, -100);
		await page.until(`${SCROLLBACK} < ${bottom}`, "the scrollback scrolled up");
		await wheel(terminal, 20, 100);
		await page.until(`${SCROLLBACK} === ${bottom}`, "the scrollback came back down");
		// At the end of the scrollback, nothing else moves.
		await mark();
		await wheel(terminal, 6, 100);
		expect(await moved()).toEqual([]);
		expect(await page.evaluate<number>(SCROLLBACK)).toBe(bottom);
		expect(await page.evaluate<number>(`${SIDEBAR}.scrollTop`)).toBe(60);
		await expectWindowStill();
	}, 30_000);

	test("a program that reads the mouse gets the wheel, and nothing else moves", async () => {
		await page.evaluate(`${SIDEBAR}.scrollTop = 40`);
		const terminal = await middleOf(`document.querySelector(".terminal-host .xterm-screen")`);
		// SGR mouse reporting on, as a full-screen program asks for it.
		await page.evaluate(`${ENGINE}.printInto(${JSON.stringify(session)}, "\x1b[?1000h\x1b[?1006h")`);
		const typed = await page.evaluate<number>(`${ENGINE}.typedInto(${JSON.stringify(session)}).length`);
		await mark();
		await wheel(terminal, 2, -100);
		await page.until(`${ENGINE}.typedInto(${JSON.stringify(session)}).slice(${typed}).includes("\x1b[<64;")`, "the program got the wheel up");
		expect(await moved()).toEqual([]);
		expect(await page.evaluate<number>(`${SIDEBAR}.scrollTop`)).toBe(40);
		await page.evaluate(`${ENGINE}.printInto(${JSON.stringify(session)}, "\x1b[?1006l\x1b[?1000l")`);
	}, 30_000);

	test("with no dialog open, the sidebar scrolls under the pointer even while a session has the keyboard", async () => {
		await page.evaluate(`${SIDEBAR}.scrollTop = 0`);
		await page.click(".terminal-host .xterm-screen");
		await page.until(`document.querySelector(".terminal-host")?.contains(document.activeElement)`, "the session had the keyboard");
		await mark();
		await page.evaluate(`void (window.wheelsCancelled = [], window.recordWheel = event => window.wheelsCancelled.push(event.defaultPrevented), window.addEventListener("wheel", window.recordWheel))`);
		try {
			await wheel(await middleOf(SIDEBAR), 2);
			await page.until(`${SIDEBAR}.scrollTop > 0`, "the sidebar scrolled");
			expect(await moved()).toEqual(["groups"]);
			// The engine scrolled it, not the window: WebKitGTK can draw a list a script scrolled a row or more off from where the pointer acts (issue 902).
			expect(await page.evaluate<boolean[]>("window.wheelsCancelled")).toEqual([false, false]);
		} finally {
			await page.evaluate(`window.removeEventListener("wheel", window.recordWheel)`);
		}
		await expectWindowStill();
	}, 30_000);

	test("a touchpad wheel with sideways drift over the vertical-only sidebar stays with the engine, and stops without scrollBy at its end (issue 948)", async () => {
		await page.evaluate(`${SIDEBAR}.scrollTop = 0`);
		await page.evaluate(`(() => {
			const sidebar = ${SIDEBAR};
			window.wheelsCancelled = [];
			window.scrollByCalls = 0;
			window.origScrollBy = sidebar.scrollBy;
			sidebar.scrollBy = (...args) => { window.scrollByCalls += 1; return window.origScrollBy.apply(sidebar, args); };
			window.recordWheel = event => window.wheelsCancelled.push(event.defaultPrevented);
			window.addEventListener("wheel", window.recordWheel);
		})()`);
		try {
			const sidebar = await middleOf(SIDEBAR);
			await mark();
			await wheel(sidebar, 2, 100, 2);
			await page.until(`${SIDEBAR}.scrollTop > 0`, "the sidebar scrolled");
			expect(await moved()).toEqual(["groups"]);
			expect(await page.evaluate<boolean[]>("window.wheelsCancelled")).toEqual([false, false]);
			expect(await page.evaluate<number>("window.scrollByCalls")).toBe(0);

			// Jump to the bottom and send 2D momentum past the end: cancelled to stop chaining, with no scrollBy.
			await page.evaluate(`${SIDEBAR}.scrollTop = ${SIDEBAR}.scrollHeight; window.wheelsCancelled = [];`);
			await wheel(sidebar, 2, 100, -2);
			expect(await page.evaluate<boolean[]>("window.wheelsCancelled")).toEqual([true, true]);
			expect(await page.evaluate<number>("window.scrollByCalls")).toBe(0);
		} finally {
			await page.evaluate(`(() => {
				window.removeEventListener("wheel", window.recordWheel);
				delete ${SIDEBAR}.scrollBy;
			})()`);
		}
		await expectWindowStill();
	}, 30_000);
});
