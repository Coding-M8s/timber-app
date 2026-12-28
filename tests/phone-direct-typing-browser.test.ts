import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type PhoneBridge, startPhoneBridge } from "../src/bun/phone-bridge";
import { type PhonePairing, createPhonePairing } from "../src/bun/phone-pairing";
import { createPhoneUploads } from "../src/bun/phone-uploads";
import type { StartPseudoTerminal } from "../src/bun/pseudo-terminal";
import { type TerminalSessions, createTerminalSessions } from "../src/bun/terminals";
import { TYPING_LOST } from "../src/phone/direct-input";
import type { Repository, Worktree } from "../src/shared/model";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { quietTable } from "./support/phone-page";
import { phonePageFolder } from "./support/phone-page-build";

/*
 * Issue 949 end to end: the phone page as it ships, over the real bridge
 * and terminal sessions with a stand-in pseudo terminal that records what is typed and shows it. Chrome's own input
 * method and key events stand in for a phone's keyboard. What a real one does is not tried here.
 */

setDefaultTimeout(60_000);

const LINK = "https://example.com/a";
let root: string;
let pageFolder: string;
let repository: Repository;
let terminals: TerminalSessions;
let agentId: string;
let shellId: string;
/** What each session was typed, by the order they were started: the agent, then the shell. */
const typed: string[][] = [];

const standInTerminal: StartPseudoTerminal = options => {
	let ended: { exitCode: number | null; signal: string | null } | null = null;
	let finish = () => {};
	const exited = new Promise<void>(done => void (finish = done));
	const end = () => {
		ended ??= { exitCode: 0, signal: null };
		finish();
	};
	const mine: string[] = [];
	typed.push(mine);
	setTimeout(() => options.data(`\x1b[?2004hready ${LINK}\r\n`), 5);
	return {
		pid: 0, ended: () => ended, exited, drained: exited, resize: () => {}, close: end, kill: end,
		write(data) {
			mine.push(data);
			// Shown as a line editor would show plain letters.
			options.data(data.replace(/\x1b\[20[01]~/g, "").replace(/[^\x20-\x7e]/g, ""));
		},
	};
};

let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;
/** While set, each part of a file waits here, so a test can look at an upload that is going on. */
let partHeld: (() => void) | null = null;
/** Whether the desktop says that the session hides what is typed. */
let hides = false;
/** How often a page asked it. */
let hiddenAsked = 0;

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-direct-")));
	pageFolder = await phonePageFolder();
	const primary = join(root, "sample");
	mkdirSync(primary);
	const worktree: Worktree = {
		id: `id:${primary}`, path: primary, canonicalPath: primary, branch: "main", head: "abc", primary: true, detached: false, locked: false, prunable: false, pathExists: true,
		changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
	};
	repository = { path: primary, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null, worktrees: [worktree] };
	terminals = createTerminalSessions({
		findRepository: async path => path === primary ? repository : null,
		agents: async () => [{ name: "Prober", command: "bun" }],
		onOutput: () => {},
		onPart: part => bridge?.output(part),
		onChange: change => bridge?.send("terminalChanged", change),
		environment: { ...process.env },
		startTerminal: standInTerminal,
		closeMilliseconds: 100,
		flushMilliseconds: 5,
	});
	const open = async (more: { agent?: string }) => {
		const opened = await terminals.open({ repository: primary, worktree: primary, cols: 100, rows: 30, ...more });
		if (opened.outcome !== "opened") throw new Error(`The session did not open: ${opened.outcome}`);
		return opened.session.id;
	};
	agentId = await open({ agent: "Prober" });
	shellId = await open({});
});

afterAll(() => {
	terminals?.killAll();
	rmSync(root, { recursive: true, force: true });
});

afterEach(async () => {
	partHeld = null;
	hides = false;
	hiddenAsked = 0;
	await phone?.close();
	phone = null;
	bridge?.stop();
	bridge = null;
	for (const mine of typed) mine.length = 0;
});

let stores = 0;
function startBridge(options: { port?: number; pairing?: PhonePairing } = {}) {
	const store = join(root, `store-${stores += 1}`);
	mkdirSync(store);
	const pairing = options.pairing ?? createPhonePairing({ file: join(store, "phone.json"), desktopName: "Test desktop" });
	const uploads = createPhoneUploads({ folder: join(root, "phone-uploads"), deliver: (session, paths, text, enter) => terminals.sendAttachments(session, paths, text, enter) });
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: options.port ?? 0, pageFolder, pairing, log: () => {},
		uploads: {
			...uploads,
			part(...given) {
				partHeld?.();
				uploads.part(...given);
			},
		},
		handlers: quietTable({
			shown: { list: async () => [repository], reload: async () => repository },
			repositories: { includes: async path => path === repository.path },
			terminals: { list: () => terminals.list(), read: id => terminals.read(id), write: (id, data) => terminals.write(id, data), open: request => terminals.open(request), close: id => terminals.close(id) },
		}),
		terminals: { snapshot: id => terminals.read(id), size: id => terminals.size(id), redraw: id => terminals.redraw(id), unsupported: terminals.unsupported(), hidesInput: async () => {
			hiddenAsked += 1;
			return hides;
		} },
	});
	return { port: bridge.port, pairing, link: bridge.newOffer().link };
}

/** The page's own recognizer, and the clipboard, which a test fills. */
const STAND_INS = `
	window.webkitSpeechRecognition = window.SpeechRecognition = class { constructor() { window.recognizer = this; } start() {} abort() {} };
	window.say = words => window.recognizer.onresult({ results: [Object.assign([{ transcript: words }], { isFinal: true })] });
	Object.defineProperty(navigator, "clipboard", { value: { readText: async () => { if (window.clipboardText === undefined) throw new Error("no"); return window.clipboardText; } } });`;

const onScreen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);

async function openSession(link: string, session: string, before = ""): Promise<void> {
	phone = await openPhonePage(link, { before: STAND_INS + before });
	await onScreen("confirm");
	await phone.tap(".button-main");
	await onScreen("workspace");
	const row = `button[data-path="${repository.path}"]`;
	await phone.until(`document.querySelector(${JSON.stringify(row)})`, "the worktree showed");
	await phone.tap(row);
	await onScreen("worktree");
	await phone.until(`document.querySelector('[data-session="${session}"]')`, "the session showed");
	await phone.tap(`[data-session="${session}"]`);
	await onScreen("terminal");
	await keysOn();
	await phone.until(`document.querySelector(".xterm-rows")?.textContent.includes("ready")`, "the terminal was drawn");
}

const keysOn = () => phone!.until(`document.querySelector(".stop:not(:disabled)")`, "the keys turned on");
const hasKeyboard = () => phone!.evaluate<boolean>(`document.activeElement?.id === "terminal-typing"`);
const note = (text: string) => phone!.until(`document.querySelector("[data-direct=note]")?.textContent === ${JSON.stringify(text)}`, `it said: ${text}`);

/** Where the terminal shows `text`, in the middle of its first letter, or an empty place over all of it: a short screen stands low in the pane (issue 1191). */
const placeOf = (text: string | null) => phone!.evaluate<{ x: number; y: number }>(`(() => {
	const pane = document.querySelector(".terminal-pane").getBoundingClientRect();
	const screen = document.querySelector(".xterm-screen").getBoundingClientRect();
	const rows = [...document.querySelectorAll(".xterm-rows > div")];
	const at = ${text === null ? "{ top: pane.top + 40, height: 0 }" : `rows.find(each => each.textContent.includes(${JSON.stringify(text)})).getBoundingClientRect()`};
	const column = ${text === null ? 10 : `rows.find(each => each.textContent.includes(${JSON.stringify(text)})).textContent.indexOf(${JSON.stringify(text)})`} + 0.5;
	return { x: Math.max(pane.left, screen.left) + column * screen.width / 100, y: at.top + at.height / 2 };
})()`);

/** A quick tap of a finger on the terminal. */
async function tapAt(at: { x: number; y: number }): Promise<void> {
	await phone!.finger.down(at);
	await phone!.finger.up();
}

/** Waits until a session was typed exactly these writes. */
async function wrote(which: 0 | 1, ...writes: string[]): Promise<void> {
	for (let round = 0; round < 300 && typed[which]!.length < writes.length; round += 1) await Bun.sleep(20);
	expect(typed[which]).toEqual(writes);
}

const pick = (name: string) => phone!.evaluate(`(() => {
	const input = document.querySelector('[data-attach-input="library"]');
	const data = new DataTransfer();
	data.items.add(new File([Uint8Array.from({ length: 5000 }, (_, index) => index % 251)], ${JSON.stringify(name)}, { type: "image/png" }));
	input.files = data.files;
	input.dispatchEvent(new Event("change", { bubbles: true }));
})()`);

describe.skipIf(browserPath === null)("typing straight into the terminal (issue 949)", () => {
	test("a tap opens the keyboard and letters go to the terminal as they are typed; a link, a scroll and a long press do not open it", async () => {
		await openSession(startBridge().link, agentId);
		// The cursor shows before anything is typed.
		await phone!.until(`document.querySelector(".xterm-cursor")`, "the cursor was drawn");

		await tapAt(await placeOf(LINK));
		expect(await hasKeyboard()).toBe(false);
		await phone!.comeBack();
		const empty = await placeOf(null);
		await phone!.finger.down(empty);
		await phone!.finger.move({ x: empty.x - 60, y: empty.y });
		await phone!.finger.up();
		expect(await hasKeyboard()).toBe(false);
		await phone!.finger.down(await placeOf("ready"));
		await phone!.until(`document.querySelector("[data-selection=bar]")`, "text was selected");
		await phone!.finger.up();
		expect(await hasKeyboard()).toBe(false);
		await phone!.tap("[data-selection=bar] [data-action=cancel]");
		await phone!.until(`!document.querySelector("[data-selection=bar]")`, "the selection ended");

		await tapAt(await placeOf(null));
		expect(await hasKeyboard()).toBe(true);
		await phone!.type("h");
		await phone!.type("i");
		await phone!.press("Backspace");
		await phone!.type("o");
		await phone!.press("Enter");
		await wrote(0, "h", "i", "\x7f", "o", "\r");
	});

	test("a composed word, its correction, a swiped word, an emoji and an accent arrive once, and Backspace goes on past them", async () => {
		await openSession(startBridge().link, shellId);
		await tapAt(await placeOf(null));
		await phone!.compose("t");
		await phone!.compose("te");
		await phone!.compose("teh");
		await phone!.compose("the");
		await phone!.type("the");
		await phone!.type(" ");
		await phone!.type("swiped");
		await phone!.type("\u{1f600}");
		await phone!.type("\u00e9");
		await phone!.press("Backspace");
		await phone!.press("Enter");
		await phone!.press("Backspace");
		await phone!.press("Backspace");
		await wrote(1, "t", "e", "h", "\x7f\x7f", "he", " ", "swiped", "\u{1f600}", "\u00e9", "\x7f", "\r", "\x7f", "\x7f");
	});

	/*
	 * Issue 1359: an iPhone's keyboard dictation, taken from documentation and not recorded on a phone. The words are
	 * inserted with no key and no composition, and rewritten by selecting them and inserting over them; the selection and
	 * the insert can come as two calls, with the page's own events between them.
	 */
	test("dictation that selects its words and inserts over them types them once, after Backspaces too, and Cmd+A still collapses", async () => {
		await openSession(startBridge().link, shellId, `localStorage.setItem("timber-phone-report-button", "on");`);
		await tapAt(await placeOf(null));
		/** Insert `text` over the last `over` characters, a moment after they are selected, or in the same turn. */
		const dictate = (text: string, over = 0, apart = true) => phone!.evaluate(`(async () => {
			const field = document.querySelector("#terminal-typing");
			if (${over} > 0) field.setSelectionRange(field.value.length - ${over}, field.value.length);
			if (${apart}) await new Promise(done => setTimeout(done, 100));
			document.execCommand("insertText", false, ${JSON.stringify(text)});
		})()`);
		await phone!.press("Backspace");
		await phone!.press("Backspace");
		await dictate("dose this work?");
		await dictate("does this work?", 15, false);
		await dictate("does this work?", 15);
		await phone!.press("Enter");
		await wrote(1, "\x7f", "\x7f", "dose this work?", "\x7f".repeat(13), "es this work?", "\r");
		const selected = await phone!.evaluate<number[]>(`(async () => {
			const field = document.querySelector("#terminal-typing");
			field.select();
			await new Promise(done => setTimeout(done, 100));
			return [field.selectionStart, field.selectionEnd, field.value.length];
		})()`);
		expect(selected).toEqual([64, 64, 64]);
		// A problem report tells what the field did, and never its words.
		await phone!.tap(".report-button");
		await onScreen("report");
		const report = await phone!.evaluate<string>(`document.querySelector(".report-preview").textContent`);
		// Chrome says nothing before an insert a script makes, so that line has no length from before it. WebKit does.
		expect(report).toContain("deleteContentBackward: 64 to 62 long (2 times");
		expect(report).toMatch(/insertText: (62 to )?77 long\n/);
		expect(report).toContain("selection moved: 77 long, selected 62-77");
		expect(report).not.toContain("work?");
	});

	test("Ctrl holds for the next letter, Clear and Paste send theirs, and a paste is one paste", async () => {
		await openSession(startBridge().link, shellId);
		await tapAt(await placeOf(null));
		await phone!.tap("[data-key=ctrl]");
		await phone!.type("c");
		await phone!.type("x");
		await phone!.tap("[data-key=clear]");
		await phone!.evaluate(`window.clipboardText = "one\\ntwo"`);
		await phone!.tap("[data-key=paste]");
		await wrote(1, "\x03", "x", "\x05\x15", "\x1b[200~one\rtwo\x1b[201~");
		// A keyboard's own Paste.
		await phone!.evaluate(`(() => { const data = new DataTransfer(); data.setData("text/plain", "three"); document.querySelector("#terminal-typing").dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })); })()`);
		// Where the page may not read the clipboard, a box takes the paste.
		await phone!.evaluate(`delete window.clipboardText`);
		await phone!.tap("[data-key=paste]");
		await phone!.until(`document.querySelector("#paste-box")`, "the box showed");
		await phone!.tap("#paste-box");
		await phone!.type("four");
		await phone!.tap("[data-sheet=paste] [data-action=paste]");
		await wrote(1, "\x03", "x", "\x05\x15", "\x1b[200~one\rtwo\x1b[201~", "\x1b[200~three\x1b[201~", "\x1b[200~four\x1b[201~");
	});

	test("dictated words show over the keys, go in once when listening ends, and wait for Return", async () => {
		await openSession(startBridge().link, agentId);
		await phone!.tap(".mic");
		await phone!.evaluate(`window.say("fix")`);
		await phone!.evaluate(`window.say("fix the tests")`);
		await phone!.until(`document.querySelector(".direct-heard")?.textContent === "fix the tests"`, "the words showed");
		expect(typed[0]).toEqual([]);
		await phone!.tap(".mic");
		await wrote(0, "\x1b[200~fix the tests\x1b[201~");
		await phone!.tap("[data-key=enter]");
		await wrote(0, "\x1b[200~fix the tests\x1b[201~", "\r");
	});

	test.each([".stop", "[data-key=ctrl-c]"])("%s while dictating interrupts first, and the words then wait at the cursor", async stop => {
		await openSession(startBridge().link, agentId);
		await phone!.tap(".mic");
		await phone!.evaluate(`window.say("fix the tests")`);
		await phone!.until(`document.querySelector(".direct-heard")`, "the words showed");
		await phone!.tap(stop);
		await wrote(0, "\x03", "\x1b[200~fix the tests\x1b[201~");
	});

	test("a key of the row in the middle of a composed word loses no Backspace after it", async () => {
		await openSession(startBridge().link, shellId);
		await tapAt(await placeOf(null));
		await phone!.compose("s");
		await phone!.compose("st");
		await phone!.compose("sta");
		await phone!.tap("[data-key=left]");
		await phone!.compose("st");
		await phone!.compose("s");
		await wrote(1, "s", "t", "a", "\x1b[D", "\x7f", "\x7f");
	});

	test("a picture goes into the prompt after the words, and a Return pressed while it uploads sends both once", async () => {
		await openSession(startBridge().link, agentId);
		await tapAt(await placeOf(null));
		await phone!.type("l");
		let failing = true;
		// The first part fails, so the file stays in the tray until Retry.
		partHeld = () => {
			if (failing) throw new Error("Held by the test.");
		};
		await pick("shot.png");
		await phone!.until(`document.querySelector('[data-attachment][data-state="failed"]')`, "the upload stopped");
		failing = false;
		await phone!.evaluate(`document.querySelector("[data-action=retry-attachment]").click(); true`);
		await phone!.press("Enter");
		for (let round = 0; round < 300 && !typed[0]!.includes("\r"); round += 1) await Bun.sleep(20);
		const [letter, space, picture, enter, ...rest] = typed[0]!;
		expect([letter, space, enter, rest]).toEqual(["l", " ", "\r", []]);
		expect(picture).toMatch(/^\x1b\[200~\S+\/shot\.png \x1b\[201~$/);
		expect(await phone!.evaluate(`document.querySelectorAll("[data-attachment], [data-direct=note]").length`)).toBe(0);
	});

	test("a lost connection sends nothing twice, says that keys may be lost, and typing goes on after it", async () => {
		const first = startBridge();
		await openSession(first.link, shellId);
		await tapAt(await placeOf(null));
		await phone!.type("a");
		await wrote(1, "a");
		// The desktop takes the next letter and never answers it.
		await phone!.evaluate(`WebSocket.prototype.send = () => {}; true`);
		await phone!.type("b");
		bridge!.stop();
		await note(TYPING_LOST);
		await phone!.evaluate(`delete WebSocket.prototype.send; true`);
		expect(typed[1]).toEqual(["a"]);
	});

	test("the screen is exactly what the keyboard leaves, below the clock, with the keys within 8px of it, and the whole screen again after", async () => {
		await openSession(startBridge().link, agentId);
		await phone!.turn("upright");
		const measured = () => phone!.evaluate<{ top: number; bottom: number; keys: number; title: number; page: number }>(`(() => {
			const screen = document.querySelector("[data-screen=terminal]").getBoundingClientRect();
			return { top: screen.top, bottom: screen.bottom, keys: document.querySelector(".key").getBoundingClientRect().bottom, title: document.querySelector(".terminal-name").getBoundingClientRect().top, page: document.scrollingElement.scrollHeight };
		})()`);
		const closed = await measured();
		expect([closed.top, closed.bottom, closed.page]).toEqual([0, 844, 844]);
		expect(844 - 34 - closed.keys).toBeLessThanOrEqual(8);
		// An iPhone pushes the page up by 55px as its keyboard opens.
		await phone!.evaluate(`Object.defineProperty(VisualViewport.prototype, "offsetTop", { configurable: true, get: () => window.pushed ?? 0 }); window.pushed = 55; true`);
		await phone!.keyboard(336);
		await phone!.until(`document.querySelector("[data-screen=terminal]").dataset.keyboard === "open"`, "the screen knew the keyboard");
		const open = await measured();
		expect([open.top, open.bottom]).toEqual([55, 55 + 844 - 336]);
		expect(open.bottom - open.keys).toBeLessThanOrEqual(8);
		expect(open.bottom - open.keys).toBeGreaterThanOrEqual(0);
		// The status bar is 47px high.
		expect(open.title - open.top).toBeGreaterThanOrEqual(47);
		await phone!.evaluate(`window.pushed = 0`);
		await phone!.keyboard(0);
		await phone!.until(`document.querySelector("[data-screen=terminal]").dataset.keyboard === undefined`, "the keyboard closed");
		expect((await measured()).bottom).toBe(844);
	});

	test("after another app was in front, a page the iPhone left pushed up is followed, and the whole screen is used again (issue 1157)", async () => {
		await openSession(startBridge().link, agentId);
		await phone!.turn("upright");
		const placed = () => phone!.evaluate<[number, number]>(`(() => { const box = document.querySelector("[data-screen=terminal]").getBoundingClientRect(); return [box.top, box.bottom]; })()`);
		await phone!.evaluate(`Object.defineProperty(VisualViewport.prototype, "offsetTop", { configurable: true, get: () => window.pushed ?? 0 }); window.pushed = 55; true`);
		await phone!.keyboard(336);
		await phone!.until(`document.querySelector("[data-screen=terminal]").dataset.keyboard === "open"`, "the screen knew the keyboard");
		// The keyboard is gone and the page is still pushed up, with no event of the visible part to say so.
		await phone!.keyboard(0);
		await phone!.until(`document.querySelector("[data-screen=terminal]").dataset.keyboard === undefined`, "the keyboard closed");
		expect((await placed())[0]).toBe(55);
		await phone!.evaluate(`window.pushed = 0; document.dispatchEvent(new Event("visibilitychange"))`);
		await phone!.until(`document.querySelector("[data-screen=terminal]").getBoundingClientRect().top === 0`, "the screen went back to the top");
		expect(await placed()).toEqual([0, 844]);
	});

	test("a phone that had the switch off has no box to type in either, and Settings has no switch (issue 1157)", async () => {
		await openSession(startBridge().link, agentId, `localStorage.setItem("timber-phone-direct-typing", "off");`);
		// Every field on the screen: the hidden one, and xterm's own, which takes nothing.
		expect(await phone!.evaluate(`[...document.querySelectorAll("[data-screen=terminal] :is(input:not([type=file]), textarea)")].map(field => field.id || field.className).sort()`)).toEqual(["terminal-typing", "xterm-helper-textarea"]);
		await tapAt(await placeOf(null));
		expect(await hasKeyboard()).toBe(true);
		await phone!.type("y");
		await wrote(0, "y");
		await phone!.tap(".back");
		await onScreen("worktree");
		await phone!.tap(".back");
		await onScreen("workspace");
		await phone!.tap("[data-open=settings]");
		await onScreen("settings");
		expect(await phone!.evaluate(`document.body.textContent.includes("Type straight into the terminal")`)).toBe(false);
	});

	test("the paperclip ends listening, so the words are typed before the picture and one Return sends both", async () => {
		// The paperclip opens the phone's picker itself (issue 1494), which headless Chrome is kept from doing.
		await openSession(startBridge().link, agentId, `localStorage.setItem("timber-phone-dictation", JSON.stringify({ whenQuiet: "send", quietSeconds: 0.5 }));
			document.addEventListener("click", event => { if (event.target.type === "file") event.preventDefault(); }, true);`);
		await phone!.tap(".mic");
		await phone!.evaluate(`window.say("what is this")`);
		await phone!.tap(".attach");
		await phone!.until(`document.querySelector(".mic").getAttribute("aria-pressed") === "false"`, "listening ended");
		await wrote(0, "\x1b[200~what is this\x1b[201~");
		await pick("shot.png");
		await phone!.until(`document.querySelectorAll("[data-attachment]").length === 0`, "the picture went in");
		await phone!.tap("[data-key=enter]");
		for (let round = 0; round < 300 && !typed[0]!.includes("\r"); round += 1) await Bun.sleep(20);
		expect(typed[0]!.filter(each => each === "\r")).toHaveLength(1);
		expect(typed[0]!.at(-1)).toBe("\r");
		expect(typed[0]!.slice(1).join("")).toContain("shot.png");
	});
});

describe.skipIf(browserPath === null)("arranging the key row (issue 1158)", () => {
	const kept = (keys?: string[]) => `if (localStorage.getItem("timber-phone-key-row") === null) localStorage.setItem("timber-phone-key-row", ${JSON.stringify(JSON.stringify({ on: true, keys }))});`;
	const FEW = ["attach", "esc", "tab", "enter", "voice", "keyboard"];
	const tiles = () => phone!.evaluate<string[]>(`[...document.querySelectorAll("[data-tile]")].map(tile => [tile.getBoundingClientRect().left, tile.dataset.tile]).sort((one, other) => one[0] - other[0]).map(each => each[1])`);
	const savedKeys = () => phone!.evaluate<string[] | null>(`JSON.parse(localStorage.getItem("timber-phone-key-row"))?.keys ?? null`);
	const drawnRow = () => phone!.evaluate<string[]>(`[...document.querySelectorAll(".key-bar button")].map(key => key.dataset.key ?? key.className)`);
	const arranging = (on: boolean) => phone!.until(`${on ? "" : "!"}document.querySelector("[data-arranging]")`, on ? "the row can be arranged" : "the row is a key row again");

	async function hold(selector: string): Promise<void> {
		await phone!.finger.down(await middle(selector));
		await arranging(true);
		await phone!.finger.up();
	}
	const middle = (selector: string) => phone!.evaluate<{ x: number; y: number }>(`(() => { const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2 }; })()`);
	const tile = (key: string) => `[data-tile="${key}"]`;
	/** Lift a key, ready to be dragged. The finger is still down. */
	async function lift(key: string): Promise<{ x: number; y: number }> {
		const at = await middle(tile(key));
		// Its lower half, clear of the minus.
		await phone!.finger.down({ x: at.x, y: at.y + 10 });
		await phone!.until(`document.querySelector('${tile(key)}[data-lifted]')`, "the key was lifted");
		return at;
	}

	test("with the switch off, a long press on a key arranges nothing", async () => {
		await openSession(startBridge().link, shellId, `localStorage.setItem("timber-phone-key-row", JSON.stringify({ on: false }));`);
		await phone!.finger.down(await middle("[data-key=esc]"));
		await phone!.evaluate(`new Promise(done => setTimeout(done, 800))`);
		await phone!.finger.up();
		expect(await phone!.evaluate(`document.querySelector("[data-arranging], [data-arranges]") === null`)).toBe(true);
		expect((await drawnRow()).at(-1)).toBe("keyboard-toggle");
	});

	test("a hold makes the keys jiggle, a drag moves one, minus takes one away, plus brings one, and no key reaches the terminal until Done", async () => {
		await openSession(startBridge().link, shellId, kept(FEW));
		await phone!.tap("[data-key=tab]");
		await wrote(1, "\t");
		await tapAt(await placeOf(null));
		expect(await hasKeyboard()).toBe(true);
		const height = await phone!.evaluate<number>(`document.querySelector(".key-bar").getBoundingClientRect().height`);
		await hold("[data-key=esc]");
		// The keyboard goes, so nothing can be typed.
		expect(await hasKeyboard()).toBe(false);
		expect(await phone!.evaluate(`document.querySelector(".key-bar").getBoundingClientRect().height`)).toBe(height);
		expect(await phone!.evaluate(`document.getAnimations().filter(each => each.animationName === "key-jiggle").length`)).toBe(FEW.length);
		expect(await tiles()).toEqual(FEW);

		for (const key of FEW) await phone!.tap(`${tile(key)} .key`);
		const from = await lift("esc");
		const to = await middle(tile("enter"));
		await phone!.finger.move({ x: to.x + 8, y: from.y });
		await phone!.until(`document.querySelector('${tile("esc")}').style.order === "3"`, "the others made room");
		// It is under the finger, and saved once it is let go.
		expect(Math.abs((await middle(tile("esc"))).x - to.x - 8)).toBeLessThan(6);
		expect(await savedKeys()).toEqual(FEW);
		await phone!.finger.up();
		await phone!.until(`!document.querySelector("[data-lifted]")`, "the key was let go");
		expect(await tiles()).toEqual(["attach", "tab", "enter", "esc", "voice", "keyboard"]);

		for (const key of ["attach", "enter", "voice", "keyboard"]) await phone!.tap(`${tile(key)} .key-minus`);
		expect(await savedKeys()).toEqual(["tab", "esc"]);
		await phone!.tap(".key-add");
		await phone!.tap("[data-add=keyboard]");
		await phone!.tap("[data-add=pipe]");
		await phone!.tap("[data-sheet=add-key] [data-action=close]");
		expect(await tiles()).toEqual(["tab", "esc", "pipe", "keyboard"]);

		await phone!.tap(".key-done");
		await arranging(false);
		expect(await drawnRow()).toEqual(["tab", "esc", "pipe", "keyboard-toggle"]);
		await wrote(1, "\t");
		await phone!.tap("[data-key=pipe]");
		await wrote(1, "\t", "|");
	});

	test("the row scrolls as a key is dragged to its edge, the keyboard button moves too, and a tap outside ends it", async () => {
		await openSession(startBridge().link, shellId, kept());
		await hold(".keyboard-toggle");
		const scrolled = () => phone!.evaluate<number>(`document.querySelector(".key-row").scrollLeft`);
		const end = await scrolled();
		expect(end).toBeGreaterThan(0);
		const from = await lift("keyboard");
		await phone!.finger.move({ x: 4, y: from.y });
		await phone!.until(`document.querySelector(".key-row").scrollLeft < ${end - 200}`, "the row scrolled");
		await phone!.finger.up();
		await phone!.until(`!document.querySelector("[data-lifted]")`, "the key was let go");
		const moved = await tiles();
		expect(moved.indexOf("keyboard")).toBeLessThan(moved.length - 3);
		await tapAt(await placeOf(null));
		await arranging(false);
		expect((await drawnRow()).indexOf("keyboard-toggle")).toBe(moved.indexOf("keyboard"));
		expect(typed[1]).toEqual([]);

		// Reset brings the default row back.
		await phone!.evaluate(`document.querySelector(".key-row").scrollLeft = 0`);
		// The last key in sight stays in sight, though Add and Done take room from the row.
		const last = (await phone!.evaluate<string[]>(`(() => { const right = document.querySelector(".key-row").getBoundingClientRect().right; return [...document.querySelectorAll(".key-row [data-key]")].filter(key => key.getBoundingClientRect().right <= right).map(key => key.dataset.key); })()`)).at(-1)!;
		await hold(`[data-key="${last}"]`);
		expect(await phone!.evaluate(`document.querySelector('${tile(last)}').getBoundingClientRect().right <= document.querySelector(".key-row").getBoundingClientRect().right`)).toBe(true);
		await phone!.tap(".key-add");
		await phone!.tap("[data-action=reset-keys]");
		await phone!.until(`document.querySelector("[data-tile]").dataset.tile === "attach"`, "the default row was back");
		expect(await savedKeys()).toBeNull();
		expect(await scrolled()).toBe(0);
	});

	test("Ctrl is let go as the keys are arranged, and a keyboard's Tab out of the row ends that before anything is typed", async () => {
		await openSession(startBridge().link, shellId, kept(["ctrl", "esc", "keyboard"]));
		await phone!.tap("[data-key=ctrl]");
		await hold("[data-key=esc]");
		// A press on a minus takes the key away, however long it rests.
		await phone!.finger.down(await middle(`${tile("esc")} .key-minus`));
		await phone!.evaluate(`new Promise(done => setTimeout(done, 300))`);
		await phone!.finger.up();
		await phone!.until(`!document.querySelector('${tile("esc")}')`, "the key was removed");
		await phone!.evaluate(`document.querySelector(".key-done").focus()`);
		await phone!.press("Tab");
		await phone!.until(`document.activeElement?.id === "terminal-typing"`, "the field had the keyboard");
		await arranging(false);
		await phone!.type("c");
		await wrote(1, "c");
	});

	test("sideways the row keeps its height too, and every minus is in sight", async () => {
		await openSession(startBridge().link, shellId, kept(FEW));
		await phone!.turn("sideways");
		const height = () => phone!.evaluate<number>(`document.querySelector(".key-bar").getBoundingClientRect().height`);
		const before = await height();
		await hold("[data-key=esc]");
		expect(await height()).toBe(before);
		expect(await phone!.evaluate(`(() => { const row = document.querySelector(".key-row").getBoundingClientRect(); return [...document.querySelectorAll(".key-minus")].every(minus => { const box = minus.getBoundingClientRect(); return box.top >= row.top - 1 && box.left >= row.left - 1; }); })()`)).toBe(true);
	});

	test("Settings changes the row without dragging, the switch on at first, and the phone remembers it", async () => {
		const { link } = startBridge();
		phone = await openPhonePage(link, { before: STAND_INS, flags: ["--force-prefers-reduced-motion"] });
		await onScreen("confirm");
		await phone.tap(".button-main");
		await onScreen("workspace");
		await phone.tap(".settings-open");
		await onScreen("settings");
		await phone.tap("[data-action=change-keys]");
		await phone.tap("[data-listed=enter] [data-step='-1']");
		expect(await phone.evaluate(`document.activeElement.getAttribute("aria-label")`)).toBe("Move Enter key up");
		await phone.tap("[data-listed=attach] [data-action=remove-key]");
		expect(await phone.evaluate(`document.activeElement.getAttribute("aria-label")`)).toBe("Remove Voice");
		expect((await savedKeys())!.slice(0, 3)).toEqual(["enter", "voice", "ctrl"]);
		expect(await phone.evaluate(`document.documentElement.scrollHeight <= innerHeight`)).toBe(true);

		await phone.tap(".back");
		await onScreen("workspace");
		await phone.tap(`button[data-path="${repository.path}"]`);
		await phone.until(`document.querySelector('[data-session="${shellId}"]')`, "the session showed");
		await phone.tap(`[data-session="${shellId}"]`);
		await onScreen("terminal");
		await keysOn();
		expect((await drawnRow()).slice(0, 3)).toEqual(["enter", "mic", "ctrl"]);
		// Reduce Motion is on here: nothing jiggles, and the rest is the same.
		await hold("[data-key=ctrl]");
		expect(await phone.evaluate(`document.getAnimations().length`)).toBe(0);
		await phone.tap(`${tile("voice")} .key-minus`);
		expect((await savedKeys())!.slice(0, 2)).toEqual(["enter", "ctrl"]);
	});
});

const KEEPS_NOTHING = `localStorage.setItem("timber-phone-terminal-keep-typing", "off");`;
const kept = () => phone!.evaluate<string | null>(`document.querySelector(".kept-words")?.textContent ?? null`);
const keptIs = (words: string) => phone!.until(`document.querySelector(".kept-words")?.textContent === ${JSON.stringify(words)}`, `it kept: ${words}`);
const stored = () => phone!.evaluate<string[]>(`Object.keys(localStorage).filter(key => key.startsWith("timber-phone-kept-typing:"))`);
const fieldOff = () => phone!.evaluate<boolean>(`document.querySelector("#terminal-typing").disabled`);

/** The page loads again, and comes back to the session. */
async function reloaded(): Promise<void> {
	await phone!.evaluate(`window.beforeReload = true; setTimeout(() => location.reload(), 0)`);
	await phone!.until(`window.beforeReload === undefined && document.readyState === "complete"`, "the page loaded again");
	await onScreen("terminal");
	await keysOn();
}

/** On a session, then the connection is lost with the keyboard up. */
async function loseConnection(session: string): Promise<ReturnType<typeof startBridge>> {
	const started = startBridge();
	await openSession(started.link, session);
	// The answer goes out before the socket closes, so the page has it first.
	for (let round = 0; round < 300 && hiddenAsked === 0; round += 1) await Bun.sleep(20);
	await Bun.sleep(20);
	await tapAt(await placeOf(null));
	bridge!.stop();
	await phone!.until(`document.querySelector(".stop:disabled")`, "the connection was lost");
	return started;
}

describe.skipIf(browserPath === null)("typing while not connected (issue 1165)", () => {
	test("is kept through a reload, for its session only, and one tap types it once, without Enter", async () => {
		const { port, pairing } = await loseConnection(agentId);
		expect([await hasKeyboard(), await fieldOff()]).toEqual([true, false]);
		await phone!.type("fix the");
		await phone!.press("Enter");
		await phone!.type(" tesst");
		await phone!.press("Backspace");
		await phone!.press("Backspace");
		await phone!.type("t");
		await keptIs("fix the test");
		expect(await phone!.evaluate(`document.querySelector("[data-kept=send]")`)).toBeNull();
		startBridge({ port, pairing });
		await phone!.until(`document.querySelector("[data-kept=send]")`, "Send showed");
		expect([typed[0], await kept()]).toEqual([[], "fix the test"]);

		await reloaded();
		await keptIs("fix the test");
		// Another session shows nothing of it.
		await phone!.tap(".terminal-header .back");
		await onScreen("worktree");
		await phone!.tap(`[data-session="${shellId}"]`);
		await onScreen("terminal");
		await keysOn();
		expect(await kept()).toBeNull();
		await phone!.tap(".terminal-header .back");
		await onScreen("worktree");
		await phone!.tap(`[data-session="${agentId}"]`);
		await onScreen("terminal");
		await keysOn();
		await phone!.tap("[data-kept=send]");
		await wrote(0, "\x1b[200~fix the test\x1b[201~");
		expect([typed[1], await kept(), await stored()]).toEqual([[], null, []]);
		await reloaded();
		expect([typed[0]!.length, await kept()]).toEqual([1, null]);
	});

	test("Discard throws it away, its buttons are 44px upright and sideways, and typing after the reconnect goes to the terminal", async () => {
		const { port, pairing } = await loseConnection(shellId);
		await phone!.type("rm");
		await keptIs("rm");
		startBridge({ port, pairing });
		await phone!.until(`document.querySelector("[data-kept=send]")`, "Send showed");
		expect(await hasKeyboard()).toBe(true);
		await phone!.type("x");
		await wrote(1, "x");
		for (const way of ["upright", "sideways"] as const) {
			await phone!.turn(way);
			expect(await phone!.evaluate(`[...document.querySelectorAll(".kept-line button")].map(each => each.getBoundingClientRect()).every(({ width, height, right }) => width >= 44 && height >= 44 && right <= innerWidth) && document.documentElement.scrollHeight <= innerHeight`)).toBe(true);
		}
		await phone!.tap("[data-kept=discard]");
		expect([typed[1], await kept(), await stored()]).toEqual([["x"], null, []]);
	});

	test("nothing is kept while the program hides its input", async () => {
		hides = true;
		await loseConnection(shellId);
		expect(await fieldOff()).toBe(true);
		await phone!.type("hunter2");
		expect([await kept(), await stored()]).toEqual([null, []]);
	});

	test("a removed phone has nothing left of it", async () => {
		const { port, pairing } = await loseConnection(agentId);
		await phone!.type("secret plan");
		await keptIs("secret plan");
		for (const device of pairing.list()) pairing.revoke(device.id);
		startBridge({ port, pairing });
		await onScreen("welcome");
		expect(await stored()).toEqual([]);
	});

	test("with the switch off the field is off, and the desktop is asked nothing", async () => {
		await openSession(startBridge().link, agentId, KEEPS_NOTHING);
		await tapAt(await placeOf(null));
		bridge!.stop();
		await phone!.until(`document.querySelector(".stop:disabled")`, "the connection was lost");
		expect([await fieldOff(), await phone!.evaluate(`document.querySelector(".keyboard-toggle").disabled`), await kept(), hiddenAsked]).toEqual([true, true, null, 0]);
	});
});
