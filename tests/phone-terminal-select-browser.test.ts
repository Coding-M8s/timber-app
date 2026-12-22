import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { type PhoneBridge, startPhoneBridge } from "../src/bun/phone-bridge";
import { createPhonePairing } from "../src/bun/phone-pairing";
import type { PseudoTerminal, StartPseudoTerminal } from "../src/bun/pseudo-terminal";
import { type TerminalSessions, createTerminalSessions } from "../src/bun/terminals";
import type { Repository, Worktree } from "../src/shared/model";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { quietTable } from "./support/phone-page";

/*
 * Issue 810 end to end: selecting and copying text in the phone's terminal, with real touches in headless Chrome, over
 * the real bridge and the main process's terminal sessions with a stand-in pseudo terminal that records what is typed
 * and prints what the test says. What was copied is read where the browser takes it: a stand-in for the clipboard on a
 * secure page, and the copy event of the command over plain http.
 */

setDefaultTimeout(90_000);

const projectRoot = resolve(import.meta.dirname, "..");
let root: string;
let pageFolder: string;
let repository: Repository;
let terminals: TerminalSessions;
let agentId: string;
let print: (text: string) => void = () => {};
const typed: string[] = [];

const standInTerminal: StartPseudoTerminal = options => {
	let ended: { exitCode: number | null; signal: string | null } | null = null;
	let finish = () => {};
	const exited = new Promise<void>(done => {
		finish = done;
	});
	print = text => options.data(text);
	const end = () => {
		ended ??= { exitCode: 0, signal: null };
		finish();
	};
	const terminal: PseudoTerminal = {
		pid: 0, ended: () => ended, exited, drained: exited,
		write: data => void typed.push(data),
		resize: () => {},
		close: end, kill: end,
	};
	return terminal;
};

let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-select-")));
	pageFolder = join(root, "page");
	await build({ configFile: join(projectRoot, "vite.phone.config.ts"), logLevel: "silent", build: { outDir: pageFolder, emptyOutDir: true } });
	const primary = join(root, "sample");
	const linked = join(root, "sample-worktrees", "feat-x");
	mkdirSync(primary, { recursive: true });
	mkdirSync(linked, { recursive: true });
	const worktree = (path: string, branch: string, primary: boolean): Worktree => ({
		id: `id:${path}`, path, canonicalPath: path, branch, head: "abc", primary, detached: false, locked: false, prunable: false, pathExists: true,
		changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
	});
	repository = { path: primary, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null, worktrees: [worktree(primary, "main", true), worktree(linked, "feat/x", false)] };
	terminals = createTerminalSessions({
		findRepository: async path => path === primary ? repository : null,
		agents: async () => [{ name: "Prober", command: "bun" }],
		onOutput: () => {},
		onPart: part => bridge?.output(part),
		onChange: change => bridge?.send("terminalChanged", change),
		environment: { ...process.env },
		startTerminal: standInTerminal,
		closeMilliseconds: 100,
		undrawnLimit: 1,
		flushMilliseconds: 5,
	});
	const opened = await terminals.open({ repository: primary, worktree: linked, cols: 100, rows: 30, agent: "Prober" });
	if (opened.outcome !== "opened") throw new Error(`The agent did not open: ${opened.outcome}`);
	agentId = opened.session.id;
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
});

let stores = 0;
function startBridge() {
	mkdirSync(join(root, `store-${stores += 1}`));
	const pairing = createPhonePairing({ file: join(root, `store-${stores}`, "phone.json"), desktopName: "Test desktop" });
	bridge = startPhoneBridge({
		host: "127.0.0.1",
		port: 0,
		pageFolder,
		handlers: quietTable({
			shown: { list: async () => [repository], reload: async () => repository },
			repositories: { includes: async path => path === repository.path },
			// The sessions' own list, reads, typing, opening, and closing; what starts an agent stays the quiet one.
			terminals: { list: () => terminals.list(), read: id => terminals.read(id), write: (id, data) => terminals.write(id, data), open: request => terminals.open(request), close: id => terminals.close(id) },
		}),
		terminals: {
			redraw: id => terminals.redraw(id), snapshot: id => terminals.read(id), size: id => terminals.size(id), unsupported: terminals.unsupported(),
			lend: (id, cols) => {
				terminals.lend(id, cols);
				bridge?.resized(id);
			},
		},
		log: () => {},
		pairing,
	});
	return { port: bridge.port, link: bridge.newOffer().link };
}

/** Records every text the copy event takes from a selected field, and keeps every text the clipboard stand-in is given. */
const RECORD = `
	window.copied = [];
	window.commandCopied = [];
	document.addEventListener("copy", event => {
		const field = document.activeElement;
		window.commandCopied.push(field && typeof field.value === "string" ? field.value.slice(field.selectionStart, field.selectionEnd) : String(getSelection()));
	}, true);`;
/** A secure page's clipboard that takes the text, or refuses it. */
const clipboardTaking = `Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async text => { window.copied.push(text); } } });`;
const clipboardRefusing = `Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => { throw new DOMException("refused", "NotAllowedError"); } } });`;

const onScreen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);
const shownText = () => phone!.evaluate<string>(`document.querySelector(".xterm-rows")?.textContent ?? ""`);
const showing = (text: string) => phone!.until(`(document.querySelector(".xterm-rows")?.textContent ?? "").includes(${JSON.stringify(text)})`, `the terminal showed ${text}`);

/** Open the terminal of the agent: pair from the link (named, over plain http), the worktree, the session. */
async function openTerminal(options: { before?: string; flags?: string[]; sideways?: "big" | "small" } = {}, named?: string): Promise<void> {
	let { link } = startBridge();
	if (named !== undefined) {
		const payload = JSON.parse(Buffer.from(link.split("#")[1]!, "base64url").toString("utf8"));
		const host = `${named}:${bridge!.port}`;
		link = `http://${host}/#${Buffer.from(JSON.stringify({ ...payload, endpoint: host })).toString("base64url")}`;
	}
	phone = await openPhonePage(link, { before: RECORD + (options.before ?? ""), ...(options.flags === undefined ? {} : { flags: options.flags }) });
	await onScreen("confirm");
	await phone.tap(".button-main");
	await onScreen("workspace");
	const row = `button[data-path="${repository.worktrees[1]!.path}"]`;
	await phone.until(`document.querySelector(${JSON.stringify(row)})`, "the worktrees showed");
	await phone.tap(row);
	await onScreen("worktree");
	await phone.until(`document.querySelector("[data-session]")`, "the sessions showed");
	await phone.tap(`[data-session="${agentId}"]`);
	await onScreen("terminal");
	await phone.until(`!document.querySelector(".stop").disabled`, "the keys turned on once the session was followed");
	if (options.sideways !== undefined) await phone.turn("sideways", options.sideways === "small");
}

interface Point { x: number; y: number }

/** The middle of the character `offset` into the last row of xterm's screen that holds `word`, in the page's pixels. */
async function charAt(word: string, offset = 0): Promise<Point> {
	const point = await phone!.evaluate<Point | null>(`(() => {
		const rows = [...document.querySelectorAll(".xterm-rows > div")].filter(row => (row.textContent ?? "").includes(${JSON.stringify(word)}));
		const row = rows[rows.length - 1];
		if (!row) return null;
		const index = (row.textContent ?? "").indexOf(${JSON.stringify(word)}) + ${offset};
		const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
		let seen = 0;
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const length = node.textContent.length;
			if (index < seen + length) {
				const range = document.createRange();
				range.setStart(node, index - seen);
				range.setEnd(node, index - seen + 1);
				const box = range.getBoundingClientRect();
				return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
			}
			seen += length;
		}
		return null;
	})()`);
	if (point === null) throw new Error(`${word} is not on the screen`);
	return point;
}

const handlesShown = () => phone!.until(`document.querySelectorAll(".select-handle:not([hidden])").length === 2`, "the two handles showed");
const noSelection = () => phone!.until(`!document.querySelector(".selection-bar") && document.querySelectorAll(".select-handle:not([hidden])").length === 0`, "the selection ended");
const handleCentre = (which: "start" | "end") => phone!.evaluate<Point>(`(() => {
	const box = document.querySelector('.select-handle[data-handle="${which}"]').getBoundingClientRect();
	return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
})()`);

/** A long press on a point, held until the handles show. The finger stays down. */
async function holdOn(point: Point): Promise<void> {
	await phone!.finger.down(point);
	await handlesShown();
}

/** Copy takes what is selected: the texts the clipboard stand-in was given. */
async function copyNow(): Promise<string[]> {
	await phone!.tap(`.selection-bar [data-action="copy"]`);
	await phone!.until(`window.copied.length > 0 || window.commandCopied.length > 0 || document.querySelector("[data-copy-box]")`, "the copy was tried");
	return phone!.evaluate<string[]>(`[...window.copied, ...window.commandCopied]`);
}

const lines = (...text: string[]) => `\x1bc${text.join("\r\n")}\r\n`;
const typedBefore = () => typed.length;

describe.skipIf(browserPath === null)("selecting text in the phone's terminal", () => {
	test("a long press selects the word, with handles, over a bar, and Copy copies exactly it and ends the selection", async () => {
		print(lines("alpha bravo-charlie delta", "second line here", "third-line"));
		await openTerminal({ before: clipboardTaking });
		await showing("bravo-charlie");
		const sent = typedBefore();

		await holdOn(await charAt("bravo-charlie", 3));
		// The finger is still down; lifting it must keep the selection.
		await phone!.finger.up();
		await handlesShown();
		expect(await phone!.evaluate(`[...document.querySelectorAll(".select-handle")].map(handle => handle.dataset.handle)`)).toEqual(["start", "end"]);
		expect(await phone!.evaluate(`[...document.querySelectorAll(".select-handle")].every(handle => handle.getAttribute("aria-hidden") === "true" && handle.getBoundingClientRect().width >= 44 && handle.getBoundingClientRect().height >= 44 && !handle.closest(".xterm") && handle.closest(".terminal-host"))`)).toBe(true);
		expect(await phone!.evaluate(`document.querySelector(".selection-note").textContent`)).toBe("Output waits while you select");
		// Nothing can be typed: the keys are inert and the field has no focus, nor does xterm's own.
		expect(await phone!.evaluate(`[!!document.querySelector(".terminal-foot > div[inert] .terminal-input"), document.activeElement === document.body || !document.activeElement.matches("input, textarea")]`)).toEqual([true, true]);

		expect(await copyNow()).toEqual(["bravo-charlie"]);
		await phone!.until(`document.querySelector(".selection-bar [role=status]")?.textContent === "Copied"`, "the bar said Copied");
		expect(await phone!.evaluate(`document.querySelectorAll(".select-handle:not([hidden])").length`)).toBe(0);
		await noSelection();
		expect(await phone!.evaluate(`!!document.querySelector(".terminal-foot > div[inert]")`)).toBe(false);
		expect(typed.length).toBe(sent);
	});

	test("dragging on without lifting extends the selection, and a handle moves an end, across lines", async () => {
		print(lines("alpha bravo-charlie delta", "second line here", "third-line"));
		await openTerminal({ before: clipboardTaking });
		await showing("bravo-charlie");
		const sent = typedBefore();

		await holdOn(await charAt("bravo-charlie", 3));
		await phone!.finger.move(await charAt("delta", 4));
		await phone!.finger.up();
		expect(await copyNow()).toEqual(["bravo-charlie delta"]);

		await phone!.evaluate(`window.copied.length = 0`);
		await holdOn(await charAt("bravo-charlie", 3));
		await phone!.finger.up();
		// The end handle is dragged from the word's end to the end of "second", a row down.
		const grab = await handleCentre("end");
		const from = await charAt("bravo-charlie", 12);
		const to = await charAt("second", 5);
		await phone!.finger.down(grab);
		await phone!.finger.move({ x: grab.x + (to.x - from.x), y: grab.y + (to.y - from.y) });
		await phone!.finger.up();
		expect(await copyNow()).toEqual(["bravo-charlie delta\nsecond"]);
		expect(typed.length).toBe(sent);
	});

	test("a handle dragged past the other swaps the ends", async () => {
		print(lines("alpha bravo-charlie delta", "second line here", "third-line"));
		await openTerminal({ before: clipboardTaking });
		await showing("bravo-charlie");
		await holdOn(await charAt("bravo-charlie", 3));
		await phone!.finger.up();
		const grab = await handleCentre("start");
		const from = await charAt("bravo-charlie", 0);
		const to = await charAt("alpha", 2);
		await phone!.finger.down(grab);
		await phone!.finger.move({ x: grab.x + (to.x - from.x), y: grab.y + (to.y - from.y) });
		await phone!.finger.up();
		expect(await copyNow()).toEqual(["pha bravo-charlie"]);
	});

	test("a handle held at the top edge reaches lines above the screen, and the copied text has them", async () => {
		const numbered = Array.from({ length: 80 }, (_, index) => `line-${String(index + 1).padStart(2, "0")}`);
		print(lines(...numbered));
		await openTerminal({ before: clipboardTaking });
		await showing("line-80");
		const firstShown = () => phone!.evaluate<string>(`(document.querySelector(".xterm-rows > div").textContent ?? "").trim()`);
		const first = await firstShown();
		const above = `line-${String(Number(first.slice(5)) - 1).padStart(2, "0")}`;
		expect(await shownText()).not.toContain(above);

		await holdOn(await charAt("line-80", 3));
		await phone!.finger.up();
		const grab = await handleCentre("start");
		const edge = await phone!.evaluate<Point>(`(() => { const box = document.querySelector(".terminal-pane").getBoundingClientRect(); return { x: box.left + 8, y: box.top + 6 }; })()`);
		await phone!.finger.down(grab);
		await phone!.finger.move(edge);
		await phone!.until(`(document.querySelector(".xterm-rows")?.textContent ?? "").includes(${JSON.stringify(above)})`, "the scrollback scrolled into view under the finger");
		await phone!.finger.up();
		const [copied] = await copyNow();
		expect(copied).toContain(above);
		expect(copied).toContain("line-79");
		expect(copied!.endsWith("line-80")).toBe(true);
		// The screen is back at the last lines once selecting is over.
		await noSelection();
		await showing("line-80");
	});

	test("output that arrives while the finger is down, and while selected, changes neither the selection nor the copied text, and shows after Cancel", async () => {
		print(lines("alpha bravo-charlie delta", "second line here", "third-line"));
		await openTerminal({ before: clipboardTaking });
		await showing("bravo-charlie");
		const sent = typedBefore();

		await holdOn(await charAt("bravo-charlie", 3));
		// Finger down: a full-screen redraw with cursor moves, and a reset.
		print("\x1b[2J\x1b[H\x1b[3;5HREDRAWN-A\x1b[1;1Hnew top row\x1b[10;1Hmore");
		await Bun.sleep(300);
		expect(await shownText()).toContain("bravo-charlie");
		expect(await shownText()).not.toContain("REDRAWN-A");
		await phone!.finger.up();
		// Selected: the same again, and a clear.
		print("\x1b[2J\x1b[H\x1b[2;1HREDRAWN-B");
		print("\x1bcCLEARED-SCREEN\r\n");
		await Bun.sleep(300);
		expect(await shownText()).toContain("bravo-charlie");
		expect(await shownText()).not.toContain("CLEARED-SCREEN");
		expect(await phone!.evaluate(`document.querySelectorAll(".select-handle:not([hidden])").length`)).toBe(2);

		await phone!.tap(`.selection-bar [data-action="cancel"]`);
		await noSelection();
		await showing("CLEARED-SCREEN");
		expect(await shownText()).not.toContain("bravo-charlie");
		expect(await phone!.evaluate(`window.copied.length + window.commandCopied.length`)).toBe(0);

		// A new selection with output arriving before Copy: it copies what was selected.
		print("\x1bcone two-words three\r\nfour five\r\n");
		await showing("two-words");
		await holdOn(await charAt("two-words", 2));
		await phone!.finger.up();
		print("\x1b[2J\x1b[H\x1b[1;1Hone TWO-WORDS three");
		print("more output\r\n".repeat(200));
		await Bun.sleep(300);
		expect(await copyNow()).toEqual(["two-words"]);
		await showing("more output");
		expect(typed.length).toBe(sent);
	});

	test("a tap on the terminal outside the handles ends the selection, and a new long press starts a new one", async () => {
		print(lines("alpha bravo-charlie delta", "second line here", "third-line"));
		await openTerminal({ before: clipboardTaking });
		await showing("bravo-charlie");
		const sent = typedBefore();
		await holdOn(await charAt("bravo-charlie", 3));
		await phone!.finger.up();
		// A tap high in the pane's right-hand side, away from the text and the handles.
		const away = await phone!.evaluate<Point>(`(() => { const box = document.querySelector(".terminal-pane").getBoundingClientRect(); return { x: box.right - 20, y: box.top + 80 }; })()`);
		await phone!.finger.down(away);
		await phone!.finger.up();
		await noSelection();
		expect(await phone!.evaluate(`document.activeElement.matches("textarea, input")`)).toBe(false);

		await holdOn(await charAt("second", 1));
		await phone!.finger.up();
		// While "second" is selected, a long press on another row, clear of the handles, selects that word instead.
		await phone!.finger.down(await charAt("alpha", 1));
		await Bun.sleep(700);
		await phone!.finger.up();
		await handlesShown();
		expect(await copyNow()).toEqual(["alpha"]);
		expect(typed.length).toBe(sent);
	});

	test("an ordinary swipe or tap starts nothing and types nothing", async () => {
		print(lines("alpha bravo-charlie delta", "second line here"));
		await openTerminal({ before: clipboardTaking });
		await showing("bravo-charlie");
		const sent = typedBefore();
		await phone!.pullDown(".terminal-pane", 60);
		await phone!.tap(".terminal-pane");
		await Bun.sleep(700);
		expect(await phone!.evaluate(`[document.querySelectorAll(".select-handle:not([hidden])").length, !!document.querySelector(".selection-bar")]`)).toEqual([0, false]);
		// A finger that rests but drifts past the slop is a pan, not a press.
		const at = await charAt("second", 1);
		await phone!.finger.down(at);
		await phone!.finger.move({ x: at.x + 30, y: at.y });
		await Bun.sleep(700);
		await phone!.finger.up();
		expect(await phone!.evaluate(`[document.querySelectorAll(".select-handle:not([hidden])").length, !!document.querySelector(".selection-bar")]`)).toEqual([0, false]);
		expect(typed.length).toBe(sent);
	});

	test("over plain http the copy command copies the text, and Copy says so", async () => {
		print(lines("alpha bravo-charlie delta", "second line here"));
		await openTerminal({ flags: ["--host-resolver-rules=MAP timber.test 127.0.0.1"] }, "timber.test");
		expect(await phone!.evaluate(`[isSecureContext, typeof navigator.clipboard]`)).toEqual([false, "undefined"]);
		await showing("bravo-charlie");
		await holdOn(await charAt("bravo-charlie", 3));
		await phone!.finger.up();
		expect(await copyNow()).toEqual(["bravo-charlie"]);
		await noSelection();
		// The field it copied from is gone, and the page has no field in focus.
		expect(await phone!.evaluate(`document.querySelectorAll("textarea").length - document.querySelectorAll(".xterm-helper-textarea, #terminal-typing").length`)).toBe(0);
	});

	test("a clipboard that refuses the write falls back to the copy command", async () => {
		print(lines("alpha bravo-charlie delta"));
		await openTerminal({ before: clipboardRefusing });
		await showing("bravo-charlie");
		await holdOn(await charAt("bravo-charlie", 3));
		await phone!.finger.up();
		expect(await copyNow()).toEqual(["bravo-charlie"]);
		expect(await phone!.evaluate(`window.copied.length`)).toBe(0);
	});

	test("when the browser blocks copying the text shows in a box to copy by hand, and Close ends the selection", async () => {
		print(lines("alpha bravo-charlie delta", "second line here"));
		await openTerminal({ before: "document.execCommand = () => false;", flags: ["--host-resolver-rules=MAP timber.test 127.0.0.1"] }, "timber.test");
		await showing("bravo-charlie");
		await holdOn(await charAt("bravo-charlie", 3));
		await phone!.finger.up();
		await phone!.tap(`.selection-bar [data-action="copy"]`);
		await phone!.until(`document.querySelector("[data-copy-box]")`, "the box showed");
		expect(await phone!.evaluate(`(() => {
			const box = document.querySelector("[data-copy-box]");
			const dialog = document.querySelector('[role=dialog]');
			return [dialog.getAttribute("aria-label"), box.value, box.readOnly, getComputedStyle(box).fontSize, box.selectionStart, box.selectionEnd, document.activeElement === box, dialog.querySelector(".sheet-note").textContent];
		})()`)).toEqual(["Copy by hand", "bravo-charlie", true, "16px", 0, "bravo-charlie".length, true, "This browser does not let the page copy, so press and hold the text to copy it."]);
		await phone!.tap(`[data-sheet="copy-by-hand"] [data-action="close"]`);
		await phone!.until(`!document.querySelector("[data-sheet=copy-by-hand]")`, "the box closed");
		await noSelection();
	});

	test("the handles stay at the edges of the drawn selection when the phone turns, and turns back", async () => {
		print(lines("alpha bravo-charlie delta", "second line here"));
		await openTerminal({ before: clipboardTaking });
		await showing("bravo-charlie");
		await holdOn(await charAt("bravo-charlie", 3));
		await phone!.finger.up();
		// Each knob's middle, and where xterm drew the selection: the start knob under its left edge, the end knob under its right.
		const placed = () => phone!.evaluate<{ start: number; end: number; left: number; right: number; bottom: number; knobY: number }>(`(() => {
			const centre = which => { const box = document.querySelector('.select-handle[data-handle="' + which + '"] .select-knob').getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2 }; };
			const drawn = [...document.querySelectorAll(".xterm-selection div")].map(div => div.getBoundingClientRect()).filter(box => box.height > 0);
			return { start: centre("start").x, end: centre("end").x, left: Math.min(...drawn.map(box => box.left)), right: Math.max(...drawn.map(box => box.right)), bottom: Math.max(...drawn.map(box => box.bottom)), knobY: centre("start").y };
		})()`);
		const fits = async () => {
			const found = await placed();
			expect(Math.abs(found.start - found.left)).toBeLessThanOrEqual(2);
			expect(Math.abs(found.end - found.right)).toBeLessThanOrEqual(2);
			expect(found.knobY - found.bottom).toBeGreaterThan(0);
			expect(found.knobY - found.bottom).toBeLessThan(20);
		};
		await fits();
		await phone!.turn("sideways");
		await Bun.sleep(300);
		await fits();
		await phone!.turn("upright");
		await Bun.sleep(300);
		await fits();
		expect(await copyNow()).toEqual(["bravo-charlie"]);
	});

	test("a still tap on a handle, over the cursor's row where xterm's own field takes the touch, keeps the selection and Copy still copies it", async () => {
		// The cursor waits at the start of the row under the word, where xterm keeps its field, under the start handle.
		print(lines("alpha", "bravo-charlie"));
		await openTerminal({ before: clipboardTaking });
		await showing("bravo-charlie");
		await holdOn(await charAt("bravo-charlie", 3));
		await phone!.finger.up();
		const at = await handleCentre("start");
		await phone!.finger.down(at);
		await phone!.finger.up();
		await Bun.sleep(300);
		expect(await phone!.evaluate(`document.querySelectorAll(".select-handle:not([hidden])").length`)).toBe(2);
		expect(await copyNow()).toEqual(["bravo-charlie"]);
	});

	test("a long press on the first row, inside the edge zone, dragged along the row scrolls nothing and copies only that row", async () => {
		print(lines(...Array.from({ length: 80 }, (_, index) => `line-${String(index + 1).padStart(2, "0")}`)));
		await openTerminal({ before: clipboardTaking });
		await showing("line-80");
		const view = () => phone!.evaluate<string>(`JSON.stringify([document.querySelector(".xterm-rows > div").textContent.trim(), document.querySelector(".terminal-pane").scrollTop])`);
		const before = await view();
		const first = JSON.parse(before)[0] as string;
		const row = await charAt(first, 2);
		await holdOn(row);
		await phone!.finger.move({ x: row.x + 20, y: row.y });
		await phone!.finger.move({ x: row.x + 120, y: row.y + 1 });
		await Bun.sleep(700);
		await phone!.finger.up();
		expect(await view()).toBe(before);
		expect(await copyNow()).toEqual([first]);
	});

	test("more output than the screen keeps while text is selected is dropped, and the latest line shows after Cancel", async () => {
		print(lines("alpha bravo-charlie delta", "second line here"));
		await openTerminal({ before: clipboardTaking });
		await showing("bravo-charlie");
		await holdOn(await charAt("bravo-charlie", 3));
		await phone!.finger.up();
		const chunk = `${"x".repeat(65_534)}\r\n`;
		for (let part = 0; part < 70; part += 1) print(chunk);
		print("LATEST-LINE-AFTER-THE-FLOOD\r\n");
		await Bun.sleep(1500);
		expect(await shownText()).toContain("bravo-charlie");
		await phone!.tap(`.selection-bar [data-action="cancel"]`);
		await noSelection();
		await showing("LATEST-LINE-AFTER-THE-FLOOD");
	});

	test("a full-screen program, on the alternate screen with mouse tracking where xterm turns its own selection off, can still be selected and copied", async () => {
		print(`\x1b[?1049h\x1b[?1000h\x1b[?1002h\x1b[?1006h\x1b[2J\x1b[Halpha bravo-charlie delta\r\nsecond line here\r\nthird-line\r\n`);
		try {
			await openTerminal({ before: clipboardTaking });
			await showing("bravo-charlie");
			// xterm is in mouse tracking, which is what turns its own selection off.
			expect(await phone!.evaluate(`document.querySelector(".xterm").classList.contains("enable-mouse-events")`)).toBe(true);
			const sent = typedBefore();
			await holdOn(await charAt("bravo-charlie", 3));
			await phone!.finger.move(await charAt("delta", 4));
			await phone!.finger.up();
			expect(await copyNow()).toEqual(["bravo-charlie delta"]);

			await phone!.evaluate(`window.copied.length = 0`);
			await holdOn(await charAt("bravo-charlie", 3));
			await phone!.finger.up();
			const grab = await handleCentre("end");
			const from = await charAt("bravo-charlie", 12);
			const to = await charAt("second", 5);
			await phone!.finger.down(grab);
			await phone!.finger.move({ x: grab.x + (to.x - from.x), y: grab.y + (to.y - from.y) });
			await phone!.finger.up();
			expect(await copyNow()).toEqual(["bravo-charlie delta\nsecond"]);
			// Nothing reached the program: not a key, and not a mouse report.
			expect(typed.length).toBe(sent);
		} finally {
			print("\x1b[?1006l\x1b[?1002l\x1b[?1000l\x1b[?1049l");
		}
	});

	for (const size of ["big", "small"] as const) {
		test(`the bar fits sideways at ${size === "big" ? "844 by 390" : "568 by 320"}, and the terminal above it does not move`, async () => {
			print(lines("alpha bravo-charlie delta", "second line here"));
			await openTerminal({ before: clipboardTaking, sideways: size });
			await showing("bravo-charlie");
			const paneBefore = await phone!.evaluate(`JSON.stringify(document.querySelector(".terminal-pane").getBoundingClientRect())`);
			await holdOn(await charAt("bravo-charlie", 3));
			await phone!.finger.up();
			expect(await phone!.evaluate(`JSON.stringify(document.querySelector(".terminal-pane").getBoundingClientRect())`)).toBe(paneBefore);
			const fit = await phone!.evaluate<{ inside: boolean; tall: boolean; noteFits: boolean; clearOfInsets: boolean; opaque: boolean }>(`(() => {
				const bar = document.querySelector(".selection-bar").getBoundingClientRect();
				const parts = [...document.querySelectorAll(".selection-bar > *")].map(part => part.getBoundingClientRect());
				const buttons = [...document.querySelectorAll(".selection-bar button")];
				const note = document.querySelector(".selection-note");
				const insets = size => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(size)) || 0;
				return {
					inside: bar.left >= 0 && bar.right <= innerWidth && bar.bottom <= innerHeight && parts.every(box => box.left >= bar.left && box.right <= bar.right + 0.5 && box.top >= bar.top - 0.5 && box.bottom <= bar.bottom + 0.5),
					tall: buttons.length === 2 && buttons.every(button => button.getBoundingClientRect().height >= 44),
					noteFits: note.scrollWidth <= note.clientWidth + 1 && note.scrollHeight <= note.clientHeight + 1,
					clearOfInsets: parts.every(box => box.left >= ${size === "big" ? 47 : 0} - 0.5 && box.right <= innerWidth - ${size === "big" ? 47 : 0} + 0.5),
					opaque: getComputedStyle(document.querySelector(".selection-bar")).backgroundColor !== "rgba(0, 0, 0, 0)",
				};
			})()`);
			expect(fit).toEqual({ inside: true, tall: true, noteFits: true, clearOfInsets: true, opaque: true });
			expect(await copyNow()).toEqual(["bravo-charlie"]);
		});
	}
});
