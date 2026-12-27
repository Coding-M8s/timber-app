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
 * Issues 954 and 1160 end to end: two fingers, and one that swipes, as real touches on the phone page as it ships, over
 * the real bridge and a terminal session with a stand-in pseudo terminal. Chrome pinches the page itself here, as a
 * phone's browser does, so what is left to it shows in `visualViewport.scale`. What an iPhone does is not tried here.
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
let pinchSession: string;
/** Prints in the session opened last. */
let print: (text: string) => void;
/** Everything written to the pseudo terminals. */
const written: string[] = [];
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
	print = text => options.data(text);
	setTimeout(() => options.data(Array.from({ length: 29 }, (_, line) => `row-${line} ${"wide ".repeat(18)}\r\n`).join("") + "ready"), 5);
	return { pid: 0, ended: () => ended, exited, drained: exited, resize: (cols, rows) => void sizes.push({ cols, rows }), close: end, kill: end, write: data => void written.push(String(data)) };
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
	pinchSession = session = await openSession();
});

async function openSession(): Promise<string> {
	const opened = await terminals.open({ repository: repository.path, worktree: repository.path, cols: 100, rows: 30 });
	if (opened.outcome !== "opened") throw new Error(`The session did not open: ${opened.outcome}`);
	return opened.session.id;
}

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
	written.length = 0;
	session = pinchSession;
});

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
		terminals: { snapshot: id => terminals.read(id), size: id => terminals.size(id), redraw: id => terminals.redraw(id), unsupported: terminals.unsupported() },
	});
	phone = await openPhonePage(bridge.newOffer().link, { before });
	await onScreen("confirm");
	await phone.tap(".button-main");
	await onScreen("workspace");
	await phone.until(`document.querySelector(${JSON.stringify(ROW())})`, "the worktree showed");
}

const ROW = () => `button[data-path="${repository.path}"]`;

/** Into the terminal by clicks, which land also while the page is zoomed. */
async function openTerminal(shows = "ready"): Promise<void> {
	const click = (selector: string) => phone!.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
	await click(ROW());
	await onScreen("worktree");
	await phone!.until(`document.querySelector('[data-session="${session}"]')`, "the session showed");
	await click(`[data-session="${session}"]`);
	await onScreen("terminal");
	await phone!.until(`document.querySelector(".xterm-rows")?.textContent.includes(${JSON.stringify(shows)})`, "the terminal was drawn");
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

/**
 * Watches for the redraw a pinch ends with (issue 1329): called before the pinch, and its answer awaited after it. The
 * new size wraps the lines anew, so xterm is reset, which empties its rows at once, and fills them in a later frame with
 * the place put back by then. Waiting a few frames does not wait for that: a read of the rows then finds the old drawing
 * or none.
 */
async function watchRedraw(): Promise<() => Promise<void>> {
	await phone!.evaluate(`void (() => {
		window.redrawn = false;
		const rows = document.querySelector(".xterm-rows");
		let blank = false;
		new MutationObserver((_, watcher) => {
			if (rows.textContent.trim() === "") blank = true;
			else if (blank) {
				window.redrawn = true;
				watcher.disconnect();
			}
		}).observe(rows, { childList: true, subtree: true });
	})()`);
	return async () => {
		await phone!.until(`window.redrawn`, "the terminal was drawn again");
		await frames();
	};
}

/** A pinch, and the redraw it ends with. */
async function pinchRedraws(from: number, to: number): Promise<void> {
	const redrawn = await watchRedraw();
	await pinch(from, to);
	await redrawn();
}

describe.skipIf(browserPath === null)("two fingers on the phone (issue 954)", () => {
	test("the text grows and shrinks under the fingers, is kept, and nothing else moves", async () => {
		await openWorkspace("");
		await openTerminal();
		const redrawn = await watchRedraw();
		await phone!.pinch(MIDDLE, 100, 180);
		await frames();
		// While the fingers are still down.
		expect(await fontSize()).toBeGreaterThan(16);
		expect(await saved()).toBeNull();
		await phone!.finger.up();
		await phone!.until(`localStorage.getItem("timber-phone-terminal-text-size") !== null`, "the size was kept");
		await redrawn();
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
		await openWorkspace(`localStorage.setItem("timber-phone-terminal-text-size", "20");`);
		await openTerminal();
		// A table's row, which is not wrapped, so there is something to the side (issue 1220).
		print(`\r\n\u2502 ${"wide ".repeat(18)}\u2502\r\ntable-drawn`);
		await phone!.until(`document.querySelector(".xterm-rows").textContent.includes("table-drawn")`, "the wide row showed");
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
		await pinchRedraws(100, 120);
		expect(await fontSize()).toBeGreaterThan(20);
		expect(Math.abs(await topRow() - top)).toBeLessThan(1);
		expect(Math.abs(await place() - left)).toBeLessThan(0.02);
	});

	test("on Fit to width, a pinch leaves the fit, and two fingers that do not move leave it as it is", async () => {
		await openWorkspace(`localStorage.setItem("timber-phone-terminal-text-size", "fit");`);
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

	test("a pinch on the terminal opens no keyboard and a tap does", async () => {
		await openWorkspace("");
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
		await openWorkspace("");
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
		// On the header: the terminal takes two fingers for its text.
		await pinch(80, 200, { x: 195, y: 24 });
		await phone!.until(`visualViewport.scale > 1.2`, "the page zoomed");
		await phone!.evaluate(`window.timberTestKeyboard = 0`);
		await phone!.turn("sideways");
		await phone!.until(`visualViewport.scale > 1.2 && document.querySelector("[data-screen=terminal]").getBoundingClientRect().height === document.documentElement.clientHeight`, "the screen was as tall as the page");
	});

	test("one tap on the button a pinch leaves goes back to the fitted size, and the button goes", async () => {
		await openWorkspace("");
		await openTerminal();
		const button = `document.querySelector(".terminal-fit")`;
		expect(await phone!.evaluate(button)).toBeNull();
		await pinch(100, 180);
		await phone!.until(button, "the button showed");
		await phone!.tap(".terminal-fit");
		await phone!.until(`localStorage.getItem("timber-phone-terminal-text-size") === "fit"`, "the fit was kept");
		await frames();
		expect(await phone!.evaluate(`(() => { const pane = document.querySelector(".terminal-pane"); return pane.scrollWidth <= pane.clientWidth; })()`)).toBe(true);
		expect(await phone!.evaluate(button)).toBeNull();
	});
});

describe.skipIf(browserPath === null)("one finger that swipes (issue 1160)", () => {
	/** The first line that shows whole in the pane, by its number: `line-<n>`. */
	const TOP_LINE = `(() => {
		const pane = document.querySelector(".terminal-pane").getBoundingClientRect();
		const row = [...document.querySelectorAll(".xterm-rows > div")].find(row => row.getBoundingClientRect().top >= pane.top - 1 && /line-\\d/.test(row.textContent));
		return row === undefined ? null : Number(/line-(\\d+)/.exec(row.textContent)[1]);
	})()`;
	const topLine = () => phone!.evaluate<number>(TOP_LINE);
	const NEWEST = `document.querySelector(".terminal-newest")`;
	const lastShows = (text: string) => `(() => {
		const pane = document.querySelector(".terminal-pane").getBoundingClientRect();
		return [...document.querySelectorAll(".xterm-rows > div")].some(row => row.textContent.includes(${JSON.stringify(text)}) && row.getBoundingClientRect().bottom <= pane.bottom + 1);
	})()`;
	const nothingElse = `[document.activeElement === document.body, document.querySelector("[data-selection=bar]"), visualViewport.scale, document.scrollingElement.scrollTop]`;

	/** A session with `count` numbered lines, drawn on the phone. */
	async function openLines(count = 300, before = ""): Promise<void> {
		session = await openSession();
		await Bun.sleep(50);
		print(`\r\n${Array.from({ length: count }, (_, line) => `line-${line + 1}`).join("\r\n")}`);
		await openWorkspace(before);
		await openTerminal("line-" + count);
		await phone!.until(`document.querySelector(".stop:not(:disabled)")`, "the keys turned on");
		await phone!.until(lastShows(`line-${count}`), "the newest line was in view");
	}

	/** One finger from the middle by `down` and `right` pixels in steps, then held still before it lifts, so that nothing glides. */
	async function drag(down: number, right = 0, lift = true): Promise<void> {
		await phone!.finger.down(MIDDLE);
		for (let step = 1; step <= 10; step += 1) await phone!.finger.move({ x: MIDDLE.x + right * step / 10, y: MIDDLE.y + down * step / 10 });
		await frames();
		await Bun.sleep(200);
		if (lift) await phone!.finger.up();
		await frames();
	}

	test("scrolls back through the history under the finger and forward to the newest line, and opens and selects nothing", async () => {
		await openLines();
		expect(await phone!.evaluate(`getComputedStyle(document.querySelector(".terminal-pane")).touchAction`)).toBe("none");
		const left = await phone!.evaluate<number>(`document.querySelector(".terminal-pane").scrollLeft`);
		const [from, row] = [await topLine(), await phone!.evaluate<number>(`document.querySelector(".xterm-screen").getBoundingClientRect().height / 30`)];
		await drag(200, 40);
		await drag(200, -40);
		await drag(200);
		// Three times 200 pixels, each less the few that made it a swipe.
		const back = (from - await topLine()) * row;
		expect(back).toBeGreaterThan(450);
		expect(back).toBeLessThan(620);
		expect(await phone!.evaluate(`document.querySelector(".terminal-pane").scrollLeft`)).toBe(left);
		expect(await phone!.evaluate(nothingElse)).toEqual([true, null, 1, 0]);
		for (let count = 0; count < 4; count += 1) await drag(-250);
		await phone!.until(lastShows("line-300"), "the newest line was back");
		expect(await phone!.evaluate(NEWEST)).toBeNull();
		expect(written).toEqual([]);
	});

	test("a quick one glides on after the finger lifted", async () => {
		await openLines();
		// Heard in the page, so that a slow machine does not make the finger slow: where the text was as the finger lifted.
		await phone!.evaluate(`void document.querySelector(".terminal-pane").addEventListener("touchend", () => { window.liftedAt = ${TOP_LINE}; }, true)`);
		const glided = () => phone!.evaluate<boolean>(`new Promise(done => setTimeout(() => done(${TOP_LINE} < window.liftedAt - 2), 500))`);
		let went = false;
		// A finger whose moves came too far apart to have a speed is tried again.
		for (let time = 0; time < 10 && !went; time += 1) {
			await phone!.finger.down(MIDDLE);
			for (let step = 1; step <= 8; step += 1) await phone!.finger.move({ x: MIDDLE.x, y: MIDDLE.y + step * 30 });
			await phone!.finger.up();
			went = await glided();
		}
		expect(went).toBe(true);
		expect(await phone!.evaluate(nothingElse)).toEqual([true, null, 1, 0]);
	});

	test("new output leaves the person where they read, and one tap goes to the newest line and follows again", async () => {
		await openLines();
		for (let count = 0; count < 3; count += 1) await drag(250);
		await phone!.until(NEWEST, "the button showed");
		const at = await topLine();
		print(`\r\n${Array.from({ length: 60 }, (_, line) => `line-${line + 301}`).join("\r\n")}`);
		await Bun.sleep(300);
		expect(await topLine()).toBe(at);
		await phone!.tap(".terminal-newest");
		await phone!.until(lastShows("line-360"), "the newest line showed");
		await phone!.until(`${NEWEST} === null`, "the button went");
		expect(await phone!.evaluate(`document.activeElement === document.body`)).toBe(true);
		print("\r\nline-361\r\nline-362");
		await phone!.until(lastShows("line-362"), "it followed the output again");
	});

	test("up in the history a pinch and a selection keep the place, and the newest line is still one tap away", async () => {
		await openLines();
		for (let count = 0; count < 3; count += 1) await drag(250);
		for (const [from, to] of [[100, 170], [200, 90]] as const) {
			const at = await topLine();
			await pinchRedraws(from, to);
			expect(Math.abs(await topLine() - at)).toBeLessThanOrEqual(1);
			// The next swipe goes on from here, though xterm kept its place in pixels of the size before.
			await drag(40);
			const next = await topLine();
			expect(next).toBeLessThanOrEqual(at);
			expect(next).toBeGreaterThan(at - 8);
		}
		const at = await topLine();
		const word = await phone!.evaluate<{ x: number; y: number }>(`(() => {
			const row = [...document.querySelectorAll(".xterm-rows > div")].find(row => row.textContent.includes("line-${at + 5}")).getBoundingClientRect();
			return { x: row.left + 20, y: row.top + row.height / 2 };
		})()`);
		await phone!.finger.down(word);
		await phone!.until(`document.querySelector("[data-selection=bar]")`, "the word was selected");
		expect(await phone!.evaluate(NEWEST)).toBeNull();
		await phone!.finger.up();
		await phone!.tap(`[data-selection=bar] [data-action=cancel]`);
		await phone!.until(`document.querySelector("[data-selection=bar]") === null`, "the selection was over");
		await frames();
		expect(await topLine()).toBe(at);
		await phone!.tap(".terminal-newest");
		await phone!.until(lastShows("line-300"), "the newest line showed");
	});

	test("a program that takes the wheel is scrolled, and one that does not is told nothing", async () => {
		await openLines(40);
		print("\x1b[?1049h\x1b[?1000h\x1b[?1006h\x1b[2J\x1b[Hfull screen");
		await phone!.until(`document.querySelector(".xterm-rows").textContent.includes("full screen")`, "the program drew");
		await drag(250);
		await drag(250);
		const up = written.join("");
		expect(up).toMatch(/^(\x1b\[<64;\d+;\d+M)+$/);
		written.length = 0;
		await drag(-250);
		await drag(-250);
		expect(written.join("")).toMatch(/^(\x1b\[<65;\d+;\d+M)+$/);
		written.length = 0;
		print("\x1b[?1000l\r\nlet-go");
		await phone!.until(`document.querySelector(".xterm-rows").textContent.includes("let-go")`, "the program let the mouse go");
		await drag(250);
		await drag(-250);
		expect(written).toEqual([]);
		expect(await phone!.evaluate(nothingElse)).toEqual([true, null, 1, 0]);
	});

	test("output that comes while the finger is down leaves the text under it", async () => {
		await openLines();
		await drag(250);
		await drag(100, 0, false);
		const at = await topLine();
		print(`\r\n${Array.from({ length: 60 }, (_, line) => `line-${line + 301}`).join("\r\n")}\r\n\x1b]0;printed\x07`);
		await Bun.sleep(300);
		expect(await topLine()).toBe(at);
		await phone!.finger.up();
		await frames();
		expect(await topLine()).toBe(at);
	});

	test("a program that takes the whole screen and leaves gives the history back where it was, with the button to the newest line", async () => {
		await openLines();
		for (let count = 0; count < 3; count += 1) await drag(250);
		await phone!.until(NEWEST, "the button showed");
		const at = await topLine();
		print("\x1b[?1049h\x1b[2J\x1b[Hfull screen");
		await phone!.until(`document.querySelector(".xterm-rows").textContent.includes("full screen")`, "the program drew");
		await phone!.until(`${NEWEST} === null`, "the button went");
		// To the end of the program's screen: this says nothing of the history.
		await drag(-250);
		await drag(-250);
		print("\x1b[?1049l");
		await phone!.until(NEWEST, "the button was back");
		expect(await topLine()).toBeLessThan(at + 40);
		await phone!.tap(".terminal-newest");
		await phone!.until(lastShows("line-300"), "the newest line showed");
		print("\r\nline-301\r\nline-302");
		await phone!.until(lastShows("line-302"), "it followed the output again");
	});

	test("while text is selected a swipe tells the program nothing", async () => {
		await openLines(40);
		print("\x1b[?1049h\x1b[?1000h\x1b[?1006h\x1b[2J\x1b[Hfull screen");
		await phone!.until(`document.querySelector(".xterm-rows").textContent.includes("full screen")`, "the program drew");
		await phone!.evaluate(`document.querySelector(".terminal-pane").scrollTop = 0`);
		const word = await phone!.evaluate<{ x: number; y: number }>(`(() => { const row = document.querySelector(".xterm-rows > div").getBoundingClientRect(); return { x: row.left + 10, y: row.top + row.height / 2 }; })()`);
		await phone!.finger.down(word);
		await phone!.until(`document.querySelector("[data-selection=bar]")`, "the word was selected");
		await phone!.finger.up();
		await drag(250);
		await drag(-250);
		expect(written).toEqual([]);
		await phone!.tap(`[data-selection=bar] [data-action=cancel]`);
		await phone!.until(`document.querySelector("[data-selection=bar]") === null`, "the selection was over");
		await drag(250);
		expect(written.join("")).toContain("\x1b[<64;");
	});
});
