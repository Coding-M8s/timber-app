import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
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
 * Issue 1161 end to end: a session at the phone's own width, and a tap that moves the cursor, on the phone page as it
 * ships, over the real bridge and terminal sessions with a stand-in pseudo terminal. What an iPhone does is not tried.
 */

setDefaultTimeout(60_000);

const projectRoot = resolve(import.meta.dirname, "..");
const WINDOW = { cols: 100, rows: 30 };
/** Every size the pseudo terminal was given, and everything written to it. */
const sizes: { cols: number; rows: number }[] = [];
const written: string[] = [];
let root: string;
let pageFolder: string;
let repository: Repository;
let terminals: TerminalSessions;
let session: string;
let print: (text: string) => void;
let bridge: PhoneBridge | null = null;
const phones: PhonePage[] = [];

const standInTerminal: StartPseudoTerminal = options => {
	let ended: { exitCode: number | null; signal: string | null } | null = null;
	let finish = () => {};
	const exited = new Promise<void>(done => void (finish = done));
	const end = () => {
		ended ??= { exitCode: 0, signal: null };
		finish();
	};
	print = text => options.data(text);
	return { pid: 0, ended: () => ended, exited, drained: exited, resize: (cols, rows) => void sizes.push({ cols, rows }), close: end, kill: end, write: data => void written.push(String(data)) };
};

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-width-")));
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
});

beforeEach(async () => {
	const opened = await terminals.open({ repository: repository.path, worktree: repository.path, ...WINDOW });
	if (opened.outcome !== "opened") throw new Error(`The session did not open: ${opened.outcome}`);
	session = opened.session.id;
	print(`${"a long line ".repeat(8)}\r\nready\r\n`);
	sizes.length = 0;
	written.length = 0;
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: 0, pageFolder, pairing: createPhonePairing({ file: join(mkdtempSync(join(root, "store-")), "phone.json"), desktopName: "Test desktop" }), log: () => {},
		handlers: quietTable({
			shown: { list: async () => [repository], reload: async () => repository },
			repositories: { includes: async path => path === repository.path },
			terminals: { list: () => terminals.list(), read: id => terminals.read(id), write: (id, data) => terminals.write(id, data), open: request => terminals.open(request), close: id => terminals.close(id) },
		}),
		terminals: {
			snapshot: id => terminals.read(id), size: id => terminals.size(id), redraw: id => terminals.redraw(id), unsupported: terminals.unsupported(),
			// As the main process wires it.
			lend(id, cols, fits) {
				terminals.lend(id, cols, fits);
				bridge?.resized(id);
			},
		},
	});
});

afterEach(async () => {
	for (const phone of phones.splice(0)) await phone.close();
	bridge?.stop();
	bridge = null;
	await terminals.close(session);
});

afterAll(() => {
	terminals?.killAll();
	rmSync(root, { recursive: true, force: true });
});

interface Kept {
	fits?: boolean;
	taps?: boolean;
	size?: string;
}

/** A phone just paired, with what it kept, on the session's Terminal screen. */
async function openPhone({ fits = false, taps = false, size = "12" }: Kept): Promise<PhonePage> {
	const kept = { "text-size": size, ...(fits ? { "fit-width": "on" } : {}), ...(taps ? { "tap-cursor": "on" } : {}) };
	const before = Object.entries(kept).map(([name, value]) => `localStorage.setItem("timber-phone-terminal-${name}", ${JSON.stringify(value)});`).join("");
	const phone = await openPhonePage(bridge!.newOffer().link, { before });
	phones.push(phone);
	const shows = (name: string) => phone.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);
	await shows("confirm");
	await phone.tap(".button-main");
	await shows("workspace");
	const row = `button[data-path="${repository.path}"]`;
	await phone.until(`document.querySelector(${JSON.stringify(row)})`, "the worktree showed");
	await phone.tap(row);
	await shows("worktree");
	await phone.until(`document.querySelector('[data-session="${session}"]')`, "the session showed");
	await phone.tap(`[data-session="${session}"]`);
	await shows("terminal");
	await phone.until(`document.querySelector(".xterm-rows")?.textContent.includes("ready") && !document.querySelector(".stop").disabled`, "the terminal was drawn and takes keys");
	return phone;
}

const cols = () => terminals.size(session)!.cols;
async function until(what: string, holds: () => boolean): Promise<void> {
	for (let round = 0; round < 300 && !holds(); round += 1) await Bun.sleep(20);
	expect([what, holds()]).toEqual([what, true]);
}
/** Every column shows, and the view is at its left edge. */
const showsWhole = (phone: PhonePage) => phone.until(`(() => {
	const pane = document.querySelector(".terminal-pane");
	return pane.scrollWidth <= pane.clientWidth && pane.scrollLeft === 0;
})()`, "every column showed");
const TAKE = "[data-action=take-width]";

describe.skipIf(browserPath === null)("a session at the phone's own width (issue 1161)", () => {
	test("off, an upright phone asks for nothing and its lines run off the right edge, as before", async () => {
		const phone = await openPhone({});
		expect(await phone.evaluate(`document.querySelector(".terminal-pane").scrollWidth > document.querySelector(".terminal-pane").clientWidth`)).toBe(true);
		expect(await phone.evaluate(`[document.querySelector(".cursor-ring"), document.querySelector("${TAKE}")]`)).toEqual([null, null]);
		expect(sizes).toEqual([]);
	});

	test("lines wrap to the phone at the size of its text, and Back gives the desktop its width", async () => {
		const phone = await openPhone({ fits: true });
		await until("the session had the phone's width", () => cols() < 60);
		await showsWhole(phone);
		const at12 = cols();
		expect(at12).toBeGreaterThan(40);

		await phone.tap(".text-size-open");
		for (let step = 0; step < 6; step += 1) await phone.tap("[data-text-size=bigger]");
		await until("bigger text had fewer columns", () => cols() < at12 * 0.75);
		await showsWhole(phone);
		// Never the desktop's own in between, which would make its text jump.
		expect(sizes.every(size => size.cols < 60)).toBe(true);
		await phone.tap("[data-text-size=fit]");
		await until("the fitted size had the columns of 12px", () => cols() === at12);
		await showsWhole(phone);

		await phone.tap(`button[aria-label^="Back to"]`);
		await until("Back gave the width back", () => cols() === WINDOW.cols);
	});

	test("used on the desktop it has its width back, and keeps it until a tap here takes this phone's", async () => {
		const phone = await openPhone({ fits: true });
		await until("the session had the phone's width", () => cols() < 60);
		await showsWhole(phone);
		const own = cols();
		bridge!.takeBack(session);
		expect(cols()).toBe(WINDOW.cols);
		await phone.until(`document.querySelector("${TAKE}")`, "the phone offered its width");
		// Neither a new text size nor typing here takes it.
		const before = sizes.length;
		await phone.tap(".text-size-open");
		await phone.tap("[data-text-size=bigger]");
		await phone.tap("[data-text-size=smaller]");
		await phone.tap("[data-key=space]");
		await until("the key was typed", () => written.length > 0);
		expect(sizes.length).toBe(before);
		await phone.tap(TAKE);
		await until("a tap took the width", () => cols() === own);
		await phone.until(`document.querySelector("${TAKE}") === null`, "the button went");
		await showsWhole(phone);
	});

	test("two phones have the narrower one's width, which changes once as one comes and once as it goes", async () => {
		const one = await openPhone({ fits: true });
		await until("the session had the phone's width", () => cols() < 60);
		await showsWhole(one);
		const wide = cols();
		const two = await openPhone({ fits: true, size: "18" });
		await until("the narrower phone decided", () => cols() < wide);
		await showsWhole(two);
		await showsWhole(one);
		await phones.pop()!.close();
		await until("the other has its own again", () => cols() === wide);
		expect(new Set(sizes.map(size => size.cols)).size).toBe(2);
	});
});

describe.skipIf(browserPath === null)("a tap that moves the cursor (issue 1161)", () => {
	/** Tap the middle of a cell of xterm's screen, a little to its left side. */
	const tapCell = async (phone: PhonePage, col: number, row: number) => {
		const at = await phone.evaluate<{ x: number; y: number }>(`(() => {
			const box = document.querySelector(".xterm-screen").getBoundingClientRect();
			return { x: box.left + (${col} + 0.2) * box.width / ${cols()}, y: box.top + (${row} + 0.5) * box.height / ${WINDOW.rows} };
		})()`);
		await phone.finger.down(at);
		await phone.finger.up();
	};
	const hasKeyboard = (phone: PhonePage) => phone.until(`document.activeElement?.id === "terminal-typing"`, "the field had the keyboard");
	const shown = (phone: PhonePage, text: string) => phone.until(`document.querySelector(".xterm-rows").textContent.includes(${JSON.stringify(text)})`, `the terminal showed ${text}`);
	const PROMPT = "\x1b[2J\x1b[Hready\r\n\x1b[?2004h$ echo hello";

	test("a tap in a shell's line goes left to it and opens the keyboard, and the ring is around the cursor", async () => {
		print(PROMPT);
		const phone = await openPhone({ taps: true });
		await shown(phone, "echo hello");
		await phone.until(`document.querySelector(".cursor-ring")?.hidden === false`, "the ring showed");
		const off = await phone.evaluate<number[]>(`(() => {
			const [ring, box] = [".cursor-ring", ".xterm-screen"].map(each => document.querySelector(each).getBoundingClientRect());
			const [width, height] = [box.width / ${WINDOW.cols}, box.height / ${WINDOW.rows}];
			return [ring.left - box.left - 12 * width, ring.top - box.top - height, ring.width - width, ring.height - height].map(Math.abs);
		})()`);
		expect(Math.max(...off)).toBeLessThan(1);
		await tapCell(phone, 7, 1);
		await until("the arrows went", () => written.length > 0);
		expect(written).toEqual(["\x1b[D".repeat(5)]);
		await hasKeyboard(phone);
	});

	test("off, or where a command runs, the same tap only opens the keyboard", async () => {
		print(PROMPT);
		const off = await openPhone({});
		await shown(off, "echo hello");
		await tapCell(off, 7, 1);
		await hasKeyboard(off);
		await phones.pop()!.close();
		print("\x1b[?2004l");
		const on = await openPhone({ taps: true });
		await shown(on, "echo hello");
		await tapCell(on, 7, 1);
		await hasKeyboard(on);
		// A key typed after it is the first thing the program hears.
		await on.tap("[data-key=space]");
		await until("the key was typed", () => written.length > 0);
		expect(written).toEqual([" "]);
	});
});
