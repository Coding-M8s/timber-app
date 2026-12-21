import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { type PhoneBridge, startPhoneBridge } from "../src/bun/phone-bridge";
import { createPhonePairing } from "../src/bun/phone-pairing";
import type { StartPseudoTerminal } from "../src/bun/pseudo-terminal";
import { type TerminalSessions, createTerminalSessions } from "../src/bun/terminals";
import type { Repository, Worktree } from "../src/shared/model";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { quietTable } from "./support/phone-page";

/*
 * Issue 954 end to end: two real touches on the phone page as it ships, over the real bridge and a terminal session
 * with a stand-in pseudo terminal. Chrome pinches the page itself here, as a phone's browser does, so what is left to
 * it shows in `visualViewport.scale`. What an iPhone does is not tried here.
 */

setDefaultTimeout(60_000);

const projectRoot = resolve(import.meta.dirname, "..");
/** Every size the desktop's pseudo terminal was given. */
const sizes: { cols: number; rows: number }[] = [];
let root: string;
let pageFolder: string;
let repository: Repository;
let terminals: TerminalSessions;
let session: string;
let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;

const standInTerminal: StartPseudoTerminal = options => {
	let ended: { exitCode: number | null; signal: string | null } | null = null;
	let finish = () => {};
	const exited = new Promise<void>(done => void (finish = done));
	const end = () => {
		ended ??= { exitCode: 0, signal: null };
		finish();
	};
	setTimeout(() => options.data(Array.from({ length: 29 }, (_, line) => `row-${line} ${"wide ".repeat(18)}\r\n`).join("") + "ready"), 5);
	return { pid: 0, ended: () => ended, exited, drained: exited, resize: (cols, rows) => void sizes.push({ cols, rows }), close: end, kill: end, write: () => {} };
};

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-pinch-")));
	pageFolder = join(root, "page");
	await build({ configFile: join(projectRoot, "vite.phone.config.ts"), logLevel: "silent", build: { outDir: pageFolder, emptyOutDir: true } });
	const primary = join(root, "sample");
	mkdirSync(primary);
	const worktree: Worktree = {
		id: `id:${primary}`, path: primary, canonicalPath: primary, branch: "main", head: "abc", primary: true, detached: false, locked: false, prunable: false, pathExists: true,
		changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
	};
	repository = { path: primary, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null, worktrees: [worktree] };
	terminals = createTerminalSessions({
		findRepository: async path => path === primary ? repository : null,
		agents: async () => [],
		onOutput: () => {},
		onPart: part => bridge?.output(part),
		onChange: change => bridge?.send("terminalChanged", change),
		environment: { ...process.env },
		startTerminal: standInTerminal,
		closeMilliseconds: 100,
		flushMilliseconds: 5,
	});
	const opened = await terminals.open({ repository: primary, worktree: primary, cols: 100, rows: 30 });
	if (opened.outcome !== "opened") throw new Error(`The session did not open: ${opened.outcome}`);
	session = opened.session.id;
});

afterAll(() => {
	terminals?.killAll();
	rmSync(root, { recursive: true, force: true });
});

afterEach(async () => {
	await phone?.close();
	phone = null;
	bridge?.stop();
	bridge = null;
	sizes.length = 0;
});

const ON = `localStorage.setItem("timber-phone-pinch-text-size", "on");`;
const DIRECT = `localStorage.setItem("timber-phone-direct-typing", "on");`;

const onScreen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);

/** The Workspace of a page just paired, with `before` run first in it. */
async function openWorkspace(before: string): Promise<void> {
	const store = mkdtempSync(join(root, "store-"));
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: 0, pageFolder, pairing: createPhonePairing({ file: join(store, "phone.json"), desktopName: "Test desktop" }), log: () => {},
		handlers: quietTable({
			shown: { list: async () => [repository], reload: async () => repository },
			repositories: { includes: async path => path === repository.path },
			terminals: { list: () => terminals.list(), read: id => terminals.read(id), write: (id, data) => terminals.write(id, data), open: request => terminals.open(request), close: id => terminals.close(id) },
		}),
		terminals: { snapshot: id => terminals.read(id), size: id => terminals.size(id), lend: (id, cols) => terminals.lend(id, cols), redraw: id => terminals.redraw(id), unsupported: terminals.unsupported() },
	});
	phone = await openPhonePage(bridge.newOffer().link, { before });
	await onScreen("confirm");
	await phone.tap(".button-main");
	await onScreen("workspace");
	await phone.until(`document.querySelector(${JSON.stringify(ROW())})`, "the worktree showed");
}

const ROW = () => `button[data-path="${repository.path}"]`;

/** Into the terminal by clicks, which land also while the page is zoomed. */
async function openTerminal(): Promise<void> {
	const click = (selector: string) => phone!.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
	await click(ROW());
	await onScreen("worktree");
	await phone!.until(`document.querySelector('[data-session="${session}"]')`, "the session showed");
	await click(`[data-session="${session}"]`);
	await onScreen("terminal");
	await phone!.until(`document.querySelector(".xterm-rows")?.textContent.includes("ready")`, "the terminal was drawn");
}

const MIDDLE = { x: 195, y: 400 };
const zoom = () => phone!.evaluate<number>(`visualViewport.scale`);
const fontSize = () => phone!.evaluate<number>(`parseFloat(getComputedStyle(document.querySelector(".xterm-rows")).fontSize)`);
const saved = () => phone!.evaluate<string | null>(`localStorage.getItem("timber-phone-terminal-text-size")`);
const frames = () => phone!.evaluate(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))))`);
/** The row at the top of the pane, and how much of it is above the edge, in rows. */
const topRow = () => phone!.evaluate<number>(`(() => {
	const pane = document.querySelector(".terminal-pane").getBoundingClientRect();
	const screen = document.querySelector(".xterm-screen").getBoundingClientRect();
	return (pane.top - screen.top) / (screen.height / 30);
})()`);

async function pinch(from: number, to: number, at = MIDDLE): Promise<void> {
	await phone!.pinch(at, from, to);
	await phone!.finger.up();
	await frames();
}

describe.skipIf(browserPath === null)("two fingers on the phone (issue 954)", () => {
	test("with the switch off, as at first, a pinch on the terminal zooms the page and leaves the text size", async () => {
		await openWorkspace("");
		await openTerminal();
		expect(await phone!.evaluate(`getComputedStyle(document.querySelector(".terminal-pane")).touchAction`)).toBe("auto");
		await pinch(80, 200);
		await phone!.until(`visualViewport.scale > 1.2`, "the page zoomed");
		expect([await fontSize(), await saved()]).toEqual([12, null]);
		await pinch(300, 40);
		await phone!.until(`visualViewport.scale < 1.01`, "the page zoomed back out");
	});

	test("with it on, the text grows and shrinks under the fingers, is kept, and nothing else moves", async () => {
		await openWorkspace(ON);
		await openTerminal();
		await phone!.pinch(MIDDLE, 100, 180);
		await frames();
		// While the fingers are still down.
		expect(await fontSize()).toBeGreaterThan(16);
		expect(await saved()).toBeNull();
		await phone!.finger.up();
		await phone!.until(`localStorage.getItem("timber-phone-terminal-text-size") !== null`, "the size was kept");
		await frames();
		const grown = Number(await saved());
		expect(grown).toBeGreaterThan(16);
		expect(await fontSize()).toBe(grown);
		// The last lines were in view, and still are.
		expect(await phone!.evaluate(`(() => {
			const last = [...document.querySelectorAll(".xterm-rows > div")].findLast(row => row.textContent.includes("ready")).getBoundingClientRect();
			const pane = document.querySelector(".terminal-pane").getBoundingClientRect();
			return last.top >= pane.top && last.bottom <= pane.bottom;
		})()`)).toBe(true);

		await pinch(200, 100);
		const shrunk = Number(await saved());
		expect(shrunk).toBeLessThan(grown);
		expect(await fontSize()).toBe(shrunk);

		expect(await zoom()).toBe(1);
		expect(await phone!.evaluate(`[document.activeElement === document.body, document.querySelector("[data-selection=bar]"), document.scrollingElement.scrollTop]`)).toEqual([true, null, 0]);
		// The Aa row says the same size, and the desktop's terminal was never sized.
		await phone!.tap(".text-size-open");
		await phone!.until(`document.querySelector(".text-size-now")?.textContent === ${JSON.stringify(`${shrunk}px`)}`, "the row showed the pinched size");
		expect(sizes).toEqual([]);
		expect(terminals.size(session)).toEqual({ cols: 100, rows: 30 });
	});

	test("scrolled up to read, the same row stays at the top through a pinch, and the pane where it was sideways", async () => {
		await openWorkspace(ON + `localStorage.setItem("timber-phone-terminal-text-size", "20");`);
		await openTerminal();
		const place = () => phone!.evaluate<number>(`(() => {
			const pane = document.querySelector(".terminal-pane").getBoundingClientRect();
			const screen = document.querySelector(".xterm-screen").getBoundingClientRect();
			return (pane.left - screen.left) / screen.width;
		})()`);
		// The page takes no scroll for the person's own while it still settles after drawing, so scroll until it kept the place.
		await phone!.until(`(() => {
			const pane = document.querySelector(".terminal-pane");
			pane.scrollTop = pane.scrollTop === 60 ? 61 : 60;
			pane.scrollLeft = 300;
			return /"top":6[01]\\b/.test(localStorage.getItem("timber-phone-places") ?? "");
		})()`, "the place scrolled to was kept");
		await frames();
		expect(await phone!.evaluate(`(() => { const pane = document.querySelector(".terminal-pane"); return [pane.scrollLeft, pane.scrollHeight - pane.clientHeight > 100]; })()`)).toEqual([300, true]);
		const [top, left] = [await topRow(), await place()];
		await pinch(100, 120);
		expect(await fontSize()).toBeGreaterThan(20);
		expect(Math.abs(await topRow() - top)).toBeLessThan(1);
		expect(Math.abs(await place() - left)).toBeLessThan(0.02);
	});

	test("on Fit to width, a pinch leaves the fit, and two fingers that do not move leave it as it is", async () => {
		await openWorkspace(ON + `localStorage.setItem("timber-phone-terminal-text-size", "fit");`);
		await openTerminal();
		await frames();
		const fit = await fontSize();
		expect(fit).toBeLessThan(8);
		await pinch(100, 104);
		expect([await fontSize(), await saved()]).toEqual([fit, "fit"]);
		await pinch(60, 300);
		await phone!.until(`localStorage.getItem("timber-phone-terminal-text-size") !== "fit"`, "the pinched size was kept");
		await frames();
		expect(await fontSize()).toBe(Number(await saved()));
		expect(await fontSize()).toBeGreaterThan(8);
	});

	test("while typing goes straight into the terminal, a pinch opens no keyboard and a tap still does", async () => {
		await openWorkspace(ON + DIRECT);
		await openTerminal();
		await phone!.until(`document.querySelector(".stop:not(:disabled)")`, "the keys turned on");
		await pinch(100, 180);
		await pinch(100, 101);
		expect(await phone!.evaluate(`document.activeElement === document.body`)).toBe(true);
		await phone!.finger.down(MIDDLE);
		await phone!.finger.up();
		expect(await phone!.evaluate(`document.activeElement.id`)).toBe("terminal-typing");
	});

	test("a pinch still zooms the other screens, and a page left zoomed can be zoomed out on the terminal", async () => {
		await openWorkspace(ON);
		await pinch(80, 200);
		await phone!.until(`visualViewport.scale > 1.2`, "Workspace zoomed");
		await openTerminal();
		expect(await phone!.evaluate(`document.querySelector(".terminal-pane").style.touchAction`)).toBe("");
		await pinch(300, 40);
		await phone!.until(`visualViewport.scale < 1.01`, "the page zoomed back out");
		expect([await fontSize(), await saved()]).toEqual([12, null]);
		await phone!.until(`document.querySelector(".terminal-pane").style.touchAction !== ""`, "the terminal took two fingers again");
		await pinch(100, 180);
		expect(await fontSize()).toBeGreaterThan(16);
		expect(await zoom()).toBe(1);
	});

	test("turned while zoomed after its keyboard was open, the terminal fills the screen", async () => {
		await openWorkspace("");
		await openTerminal();
		await phone!.keyboard(300);
		await phone!.until(`document.querySelector("[data-screen=terminal]").dataset.keyboard === "open"`, "the screen knew the keyboard was open");
		await pinch(80, 200, { x: 195, y: 250 });
		await phone!.until(`visualViewport.scale > 1.2`, "the page zoomed");
		await phone!.evaluate(`window.timberTestKeyboard = 0`);
		await phone!.turn("sideways");
		await phone!.until(`visualViewport.scale > 1.2 && document.querySelector("[data-screen=terminal]").getBoundingClientRect().height === document.documentElement.clientHeight`, "the screen was as tall as the page");
	});

	test("the switch is off at first in Settings, and is kept on this phone", async () => {
		await openWorkspace("");
		await phone!.tap("[data-open=settings]");
		await onScreen("settings");
		expect(await phone!.evaluate(`document.querySelector("[data-pinch]").dataset.pinch`)).toBe("off");
		await phone!.tap("[data-pinch] [role=switch]");
		await phone!.until(`document.querySelector("[data-pinch]").dataset.pinch === "on"`, "the switch turned on");
		expect(await phone!.evaluate(`localStorage.getItem("timber-phone-pinch-text-size")`)).toBe("on");
	});
});
