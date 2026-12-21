import { type PhoneClipStore, createPhoneClips } from "../src/bun/phone-clips";
import type { DictationSettings } from "../src/phone/dictation";
import { type SpeechStatus, clipBytes } from "../src/shared/speech";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { type PhoneBridge, type PhoneHandlers, startPhoneBridge } from "../src/bun/phone-bridge";
import { type PhonePairing, createPhonePairing } from "../src/bun/phone-pairing";
import type { PseudoTerminal, StartPseudoTerminal } from "../src/bun/pseudo-terminal";
import { type TerminalSessions, createTerminalSessions } from "../src/bun/terminals";
import type { Repository, Worktree } from "../src/shared/model";
import { SCROLLBACK_LIMIT, type TerminalOutput } from "../src/shared/terminal";
import { SESSION_CLOSED_NOTE } from "../src/phone/phone-format";
import { RUN_GUARD_MS } from "../src/phone/run-guard";
import { REDRAW_LIMIT_MILLISECONDS } from "../src/shared/terminal-redraw";
import { sizesBesideRedraws } from "./support/phone";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { quietTable } from "./support/phone-page";

/*
 * Issue 450 end to end: the phone page as it ships, served by the real bridge on 127.0.0.1, over the main process's
 * own terminal sessions with a stand-in pseudo terminal that records what is typed and the sizes it is given, and
 * prints what the test says. The window never acknowledges a draw (`undrawnLimit` 1), so only the phone's own tap
 * carries output, as with a hidden window. The page pairs from an offer link, opens a worktree, taps a session, and
 * types through the key row and the field in headless Chrome at a phone's size.
 */

setDefaultTimeout(60_000);

const projectRoot = resolve(import.meta.dirname, "..");
let root: string;
let pageFolder: string;
let repository: Repository;
let terminals: TerminalSessions;
let agentId: string;
const windowParts: TerminalOutput[] = [];

/** What each stand-in terminal was typed and sized, and how to make it print or end. */
interface StandIn {
	typed: string[];
	sizes: { cols: number; rows: number }[];
	/** What it prints each time its size changes, as a full-screen program draws its whole screen, or nothing. */
	draws: string;
	print(text: string): void;
	end(exitCode: number): void;
}
const standIns: StandIn[] = [];

const standInTerminal: StartPseudoTerminal = options => {
	let ended: { exitCode: number | null; signal: string | null } | null = null;
	let finish = () => {};
	const exited = new Promise<void>(done => {
		finish = done;
	});
	const standIn: StandIn = {
		typed: [],
		sizes: [],
		draws: "",
		print: text => options.data(text),
		end(exitCode) {
			ended ??= { exitCode, signal: null };
			finish();
		},
	};
	standIns.push(standIn);
	const terminal: PseudoTerminal = {
		pid: 0, ended: () => ended, exited, drained: exited,
		write: data => void standIn.typed.push(data),
		resize: (cols, rows) => {
			standIn.sizes.push({ cols, rows });
			if (standIn.draws !== "") options.data(standIn.draws);
		},
		close: () => standIn.end(0), kill: () => standIn.end(0),
	};
	return terminal;
};

let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-terminal-")));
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
		onOutput: output => void windowParts.push(output),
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
	standIns[0]!.print("scrollback-before-the-phone\r\n");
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

/** The sessions the phone said it showed (issue 827), in order. */
const seen: string[] = [];
beforeEach(() => void (seen.length = 0));

/** The desktop's "Count emoji as agents do" (issue 1124). */
let graphemes = false;
beforeEach(() => void (graphemes = false));

let stores = 0;
/** The bridge as the main process starts it, over the terminal sessions, on a port and pairing it may reuse, with any handler a test replaces. */
function startBridge(options: { port?: number; pairing?: PhonePairing; handlers?: Partial<PhoneHandlers>; clips?: PhoneClipStore } = {}) {
	if (options.pairing === undefined) mkdirSync(join(root, `store-${stores += 1}`));
	const pairing = options.pairing ?? createPhonePairing({ file: join(root, `store-${stores}`, "phone.json"), desktopName: "Test desktop" });
	bridge = startPhoneBridge({
		host: "127.0.0.1",
		port: options.port ?? 0,
		pageFolder,
		handlers: { ...quietTable({
			shown: { list: async () => [repository], reload: async () => repository },
			repositories: { includes: async path => path === repository.path },
			// The sessions' own list, reads, typing, opening, and closing; what starts an agent stays the quiet one.
			terminals: { list: () => terminals.list(), read: id => terminals.read(id), write: (id, data) => terminals.write(id, data), open: request => terminals.open(request), close: id => terminals.close(id) },
		}), ...options.handlers },
		terminals: {
			snapshot: id => terminals.read(id), size: id => terminals.size(id), unsupported: terminals.unsupported(), redraw: id => terminals.redraw(id), graphemes: () => graphemes,
			// As the main process wires it: the session's record carries the lent columns, and the phones hear the size.
			lend: (id, cols) => {
				terminals.lend(id, cols);
				bridge?.resized(id);
			},
		},
		log: () => {},
		pairing,
		...(options.clips === undefined ? {} : { clips: options.clips }),
		onSeen: session => void seen.push(session),
	});
	return { port: bridge.port, pairing, link: bridge.newOffer().link };
}

const onScreen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);
/** What xterm shows, its rows as text. */
const shownText = () => phone!.evaluate<string>(`document.querySelector(".xterm-rows")?.textContent ?? ""`);
const showing = (text: string) => phone!.until(`(document.querySelector(".xterm-rows")?.textContent ?? "").includes(${JSON.stringify(text)})`, `the terminal showed ${text}`);
const agent = () => standIns[0]!;
/** Waits until the stand-in was typed `count` writes in all, and answers them. */
async function typedUntil(count: number): Promise<string[]> {
	for (let round = 0; round < 200 && agent().typed.length < count; round += 1) await Bun.sleep(10);
	return [...agent().typed];
}

/** What a test sets up before the page's own script: the saved dictation settings, or none, and the address's flags. */
interface OpenOptions {
	settings?: DictationSettings | null;
	flags?: string[];
	/** The text size the phone has kept, as written in localStorage, set once before the first load only. */
	textSize?: string;
}

/**
 * A stand-in for the browser's speech recognizer, put in before the page's own script in every test of this file, so
 * the real one never starts. Each one made is kept in window.recognizers, with the calls it was given; window.fire
 * answers like the browser does: `results` as array-likes of array-likes with `transcript` and `isFinal`.
 */
const FAKE_RECOGNIZER = `
	window.recognizers = [];
	// Chrome has its own SpeechRecognition too, which the page prefers, so the stand-in takes both names.
	window.webkitSpeechRecognition = window.SpeechRecognition = class {
		constructor() { this.calls = []; window.recognizers.push(this); }
		start() {
			this.calls.push("start");
			if (window.startThrows) throw new Error("InvalidStateError");
		}
		abort() {
			this.calls.push("abort");
			if (window.abortThrows) throw new Error("abort failed");
		}
	};
	window.fire = (kind, detail) => {
		const recognizer = window.recognizers[window.recognizers.length - 1];
		if (kind === "result") {
			const results = detail.map(([transcript, isFinal]) => Object.assign([{ transcript, confidence: 0.9 }], { isFinal }));
			recognizer.onresult?.({ results, resultIndex: 0 });
		} else if (kind === "error") recognizer.onerror?.({ error: detail });
		else recognizer.onend?.();
	};`;

/**
 * A stand-in for the microphone, put in before the page's own script: no sound is recorded, and nothing depends on how
 * fast this machine is. window.microphone says what was asked of it, and window.hear gives the page `seconds` of
 * sound of a loudness, at 16 kHz.
 */
const FAKE_MICROPHONE = `
	window.microphone = { opened: 0, live: 0 };
	// Over plain http a browser gives the page no microphone at all.
	if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => {
		if (window.microphoneBlocked) throw new DOMException("no", "NotAllowedError");
		window.microphone.opened += 1;
		window.microphone.live += 1;
		return { getTracks: () => [{ stop() { window.microphone.live -= 1; } }] };
	};
	window.AudioContext = class {
		constructor() { this.sampleRate = 16000; this.destination = {}; this.audioWorklet = { addModule: async () => {} }; }
		resume() { return Promise.resolve(); }
		close() { return Promise.resolve(); }
		createMediaStreamSource() { return { connect() {} }; }
	};
	window.AudioWorkletNode = class {
		constructor() { this.port = {}; window.microphone.node = this; }
		connect() {}
	};
	window.hear = (seconds, level) => {
		window.microphone.node.port.onmessage({ data: Float32Array.from({ length: seconds * 16000 }, (_, index) => index % 2 === 0 ? level : -level) });
	};`;

const settingsScript = (settings: OpenOptions["settings"]) => settings === undefined || settings === null
	? ""
	: `localStorage.setItem("timber-phone-dictation", ${JSON.stringify(JSON.stringify(settings))});`;

const textSizeScript = (saved: string | undefined) => saved === undefined
	? ""
	: `if (localStorage.getItem("timber-phone-terminal-text-size") === null) localStorage.setItem("timber-phone-terminal-text-size", ${JSON.stringify(saved)});`;

/** The quiet time the tests use: long enough that words fired one after another never wait it out. */
const QUIET = { whenQuiet: "send", quietSeconds: 1 } as const;

/** Pair from the link and wait for the Workspace screen, with the stand-in recognizer in. */
async function pairToWorkspace(link: string, options: OpenOptions = {}): Promise<void> {
	const { settings = QUIET, flags } = options;
	phone = await openPhonePage(link, { before: FAKE_RECOGNIZER + FAKE_MICROPHONE + settingsScript(settings) + textSizeScript(options.textSize), ...(flags === undefined ? {} : { flags }) });
	await onScreen("confirm");
	await phone.tap(".button-main");
	await onScreen("workspace");
}

/** Reload the page, and wait until the old one is gone, so nothing seen after this is the old page's. */
async function reloaded(): Promise<void> {
	await phone!.evaluate(`window.beforeReload = true; setTimeout(() => location.reload(), 0)`);
	await phone!.until(`window.beforeReload === undefined && document.querySelector("[data-screen]")`, "the page loaded again");
}

/** Open the Settings screen from Workspace's header. */
async function openSettings(): Promise<void> {
	await phone!.tap("[data-open=settings]");
	await onScreen("settings");
}

/** Pair, open the linked worktree, and tap the agent's session. */
async function openAgent(link: string, options: OpenOptions = {}, session: string = agentId): Promise<void> {
	await pairToWorkspace(link, options);
	const row = `button[data-path="${repository.worktrees[1]!.path}"]`;
	await phone!.until(`document.querySelector(${JSON.stringify(row)})`, "the worktrees showed");
	await phone!.tap(row);
	await onScreen("worktree");
	await phone!.until(`document.querySelector("[data-session]")`, "the sessions showed");
	await phone!.tap(`[data-session="${session}"]`);
	await onScreen("terminal");
}

describe.skipIf(browserPath === null)("a terminal on the phone", () => {
	test("an idle agent whose kept text holds only its ticks shows its whole screen (issue 1123)", async () => {
		const opened = await terminals.open({ repository: repository.path, worktree: repository.worktrees[1]!.path, cols: 100, rows: 30, agent: "Prober" });
		if (opened.outcome !== "opened") throw new Error(`The agent did not open: ${opened.outcome}`);
		const { id } = opened.session;
		const standIn = standIns.at(-1)!;
		const whole = "\x1b[2J\x1b[Hthe-conversation\x1b[28;1Hstatus line 7";
		const tick = "\x1b[28;13H7";
		standIn.print(whole);
		standIn.print(tick.repeat(Math.ceil(SCROLLBACK_LIMIT / tick.length) + 1));
		expect(terminals.read(id)!.data).not.toContain("the-conversation");
		standIn.draws = whole;
		await openAgent(startBridge().link, {}, id);
		await showing("the-conversation");
		await showing("status line 7");
		for (let round = 0; round < 100 && standIn.sizes.length < 2; round += 1) await Bun.sleep(20);
		expect(standIn.sizes).toEqual([{ cols: 100, rows: 29 }, { cols: 100, rows: 30 }]);
		expect(standIn.typed).toEqual([]);
		await terminals.close(id);
	});

	test("opens on its scrollback and follows live output, and every key and the field send their bytes, without the pty's size changing", async () => {
		const { link } = startBridge();
		await openAgent(link);

		// The header: the session's name, "worktree · Agent", and Stop.
		expect(await phone!.evaluate(`[document.querySelector(".terminal-name").textContent, document.querySelector(".terminal-subtitle").textContent, document.querySelector(".stop").textContent]`))
			.toEqual(["Prober", "feat-x · Agent", "Stop"]);
		expect(await phone!.evaluate(`getComputedStyle(document.querySelector(".terminal-name")).fontSize`)).toBe("16px");
		await showing("scrollback-before-the-phone");
		// Drawn at the pseudo terminal's size, scrolling sideways in a pane narrower than 100 columns.
		expect(await phone!.evaluate(`document.querySelector(".terminal-host").scrollWidth > document.querySelector(".terminal-pane").clientWidth`)).toBe(true);
		await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on once the session was followed");

		// Live output, past a window that never acknowledges anything.
		agent().print("live-output-1\r\n");
		await showing("live-output-1");
		expect(windowParts.some(part => part.data.includes("live-output-1"))).toBe(false);

		// The key row.
		const before = agent().typed.length;
		for (const key of ["esc", "tab", "ctrl-c", "up", "down", "right", "left"]) await phone!.tap(`[data-key="${key}"]`);
		expect((await typedUntil(before + 7)).slice(before)).toEqual(["\x1b", "\t", "\x03", "\x1b[A", "\x1b[B", "\x1b[C", "\x1b[D"]);
		// The program asks for application cursor keys: the arrows change.
		agent().print("\x1b[?1happ-cursor\r\n");
		await showing("app-cursor");
		await phone!.tap(`[data-key="up"]`);
		await phone!.tap(`[data-key="left"]`);
		expect((await typedUntil(before + 9)).slice(before + 7)).toEqual(["\x1bOA", "\x1bOD"]);

		// Ctrl stays held until the next key: Ctrl and a letter typed in the field sends its control byte.
		await phone!.tap(`[data-key="ctrl"]`);
		expect(await phone!.evaluate(`document.querySelector('[data-key="ctrl"]').getAttribute("aria-pressed")`)).toBe("true");
		await phone!.tap("#terminal-field");
		await phone!.type("d");
		expect((await typedUntil(before + 10)).slice(before + 9)).toEqual(["\x04"]);
		expect(await phone!.evaluate(`[document.querySelector("#terminal-field").value, document.querySelector('[data-key="ctrl"]').getAttribute("aria-pressed")]`)).toEqual(["", "false"]);

		// The field: Enter sends the text and a carriage return and clears it; an empty Enter sends the carriage return.
		expect(await phone!.evaluate(`[document.querySelector("label[for=terminal-field]").textContent, document.querySelector("#terminal-field").placeholder]`)).toEqual(["Send to terminal", "Type, then Enter"]);
		await phone!.type("ls -la");
		await phone!.tap(".enter");
		await phone!.tap(".enter");
		expect((await typedUntil(before + 12)).slice(before + 10)).toEqual(["ls -la\r", "\r"]);
		expect(await phone!.evaluate(`document.querySelector("#terminal-field").value`)).toBe("");

		// Stop sends Ctrl-C.
		await phone!.tap(".stop");
		expect((await typedUntil(before + 13)).slice(before + 12)).toEqual(["\x03"]);

		// Nothing the phone did changed the pseudo terminal's size, but for the redraw as it opened.
		expect(sizesBesideRedraws(agent().sizes, { cols: 100, rows: 30 })).toEqual([]);
		expect(terminals.size(agentId)).toEqual({ cols: 100, rows: 30 });
	});

	test("counts emoji as the desktop's setting said when the terminal opened, in the history and in what comes after (issue 1124)", async () => {
		// 100 columns: with two cells for each of the 20 joined emoji the line fits in one row, and with xterm's own three it does not.
		const line = (name: string) => `${name}-start${"\u{1f468}\u200d\u{1f469}\u200d\u{1f467}".repeat(20)}${"x".repeat(35)}${name}-end\r\n`;
		const inOneRow = (name: string) => phone!.evaluate<boolean>(`[...document.querySelectorAll(".xterm-rows > div")].some(row => row.textContent.includes("${name}-start") && row.textContent.includes("${name}-end"))`);
		agent().print(line("history"));
		await openAgent(startBridge().link);
		await showing("history-end");
		expect(await inOneRow("history")).toBe(false);
		await phone!.close();
		bridge!.stop();
		graphemes = true;
		const { link, port, pairing } = startBridge();
		await openAgent(link);
		await showing("history-end");
		expect(await inOneRow("history")).toBe(true);
		agent().print(line("later"));
		await showing("later-end");
		expect(await inOneRow("later")).toBe(true);

		// Turned off meanwhile, the same screen counts as before once it follows the session again.
		bridge!.stop();
		await phone!.until(`document.querySelector(".terminal-notice")?.textContent === "Not connected"`, "the screen said it lost the desktop");
		graphemes = false;
		agent().print(line("last"));
		startBridge({ port, pairing });
		await phone!.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
		await showing("last-end");
		expect(await inOneRow("last")).toBe(false);
	});

	test("tells the desktop the session is shown on open, after a reconnect, and when the page comes back, never while it is hidden (issue 827)", async () => {
		const first = startBridge();
		await openAgent(first.link);
		await phone!.until(`document.querySelector(".stop") && !document.querySelector(".stop").disabled`, "the session was followed");
		expect(seen).toEqual([agentId]);

		// Hidden: coming back is told, hiding is not, and a reconnect while hidden says nothing.
		const visibility = (state: string) => phone!.evaluate(`Object.defineProperty(document, "visibilityState", { value: ${JSON.stringify(state)}, configurable: true }), document.dispatchEvent(new Event("visibilitychange"))`);
		await visibility("hidden");
		await Bun.sleep(100);
		expect(seen).toEqual([agentId]);
		await visibility("visible");
		for (let round = 0; round < 100 && seen.length < 2; round += 1) await Bun.sleep(20);
		expect(seen).toEqual([agentId, agentId]);

		// After a reconnect the screen follows again, and says so again.
		bridge!.stop();
		bridge = null;
		await phone!.until(`document.querySelector(".terminal-notice")?.textContent === "Not connected"`, "the screen said it lost the desktop");
		startBridge({ port: first.port, pairing: first.pairing });
		await phone!.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
		for (let round = 0; round < 200 && seen.length < 3; round += 1) await Bun.sleep(20);
		expect(seen.length).toBeGreaterThanOrEqual(3);
		expect(new Set(seen)).toEqual(new Set([agentId]));
	});

	test("tells the desktop again when the session turns into a state that can be seen while the screen shows, and for no other change (issue 815)", async () => {
		const first = startBridge();
		await openAgent(first.link);
		await phone!.until(`document.querySelector(".stop") && !document.querySelector(".stop").disabled`, "the session was followed");
		expect(seen).toEqual([agentId]);
		const report = async (pairs: string, told: number) => {
			agent().print(`\x1b]7501;${pairs}\x07`);
			for (let round = 0; round < 100 && seen.length < told; round += 1) await Bun.sleep(20);
			// Give a send that should not happen time to arrive.
			await Bun.sleep(150);
			expect(seen).toHaveLength(told);
		};
		// Working cannot be seen: nothing is told, and nothing is told when the report only changes.
		await report("state=working", 1);
		await report("state=working:msg=VGhpbmtpbmc=", 1);
		// Done can: told once, and not again for a new message in the same state.
		await report("state=done", 2);
		await report("state=done:msg=QWxsIHNldA==", 2);
		// Leaving it tells nothing, and coming back to a state that can be seen tells again.
		await report("state=working", 2);
		await report("state=error", 3);
		// Straight from one state that can be seen to another is a new state to see.
		await report("state=done", 4);
	});

	test("after a reconnect the terminal shows one clean snapshot, with nothing repeated", async () => {
		const first = startBridge();
		await openAgent(first.link);
		agent().print("marker-before-lock\r\n");
		await showing("marker-before-lock");

		// The socket closes, as when the phone locks, and output goes on meanwhile.
		bridge!.stop();
		bridge = null;
		await phone!.until(`document.querySelector(".terminal-notice")?.textContent === "Not connected"`, "the screen said it lost the desktop");
		expect(await phone!.evaluate(`document.querySelector(".enter").disabled`)).toBe(true);
		expect(await phone!.evaluate(`[...document.querySelectorAll(".key, .keyboard-toggle")].every(key => key.disabled)`)).toBe(true);
		agent().print("marker-while-away\r\n");

		startBridge({ port: first.port, pairing: first.pairing });
		await phone!.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
		await showing("marker-while-away");
		const text = await shownText();
		expect(text.split("marker-before-lock").length - 1).toBe(1);
		expect(text.split("scrollback-before-the-phone").length - 1).toBe(1);
		agent().print("marker-after\r\n");
		await showing("marker-after");
	});

	test("answers whether it shows the session: yes while visible on the Terminal screen, no when the page is hidden or the screen is left", async () => {
		const { link } = startBridge();
		await openAgent(link);
		await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on once the session was followed");
		const [device] = [...bridge!.connectedIds()];
		expect(await bridge!.shows(device!, agentId)).toBe(true);

		await phone!.evaluate(`Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" })`);
		expect(await bridge!.shows(device!, agentId)).toBe(false);
		await phone!.evaluate(`delete document.visibilityState`);
		expect(await bridge!.shows(device!, agentId)).toBe(true);

		await phone!.tap(`button[aria-label="Back to feat-x"]`);
		await onScreen("worktree");
		await phone!.until(`document.querySelector("[data-session]")`, "the sessions showed");
		expect(await bridge!.shows(device!, agentId)).toBe(false);
	});

	test("an ended session says so and takes no input, and one closed on the desktop goes back to the worktree with a note", async () => {
		const shell = await terminals.open({ repository: repository.path, worktree: repository.worktrees[1]!.path, cols: 80, rows: 24 });
		if (shell.outcome !== "opened") throw new Error("no shell");
		const { link } = startBridge();
		await openAgent(link);
		await phone!.tap(`button[aria-label="Back to feat-x"]`);
		await onScreen("worktree");
		await phone!.tap(`[data-session="${shell.session.id}"]`);
		await onScreen("terminal");
		expect(await phone!.evaluate(`document.querySelector(".terminal-subtitle").textContent`)).toBe("feat-x · Shell");
		await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");

		standIns.at(-1)!.end(3);
		await phone!.until(`document.querySelector(".terminal-notice")?.textContent === "The session ended. Exited with code 3."`, "the screen said the session ended");
		expect(await phone!.evaluate(`document.querySelectorAll(".mic").length`)).toBe(1);
		expect(await phone!.evaluate(`[...document.querySelectorAll(".key, .mic, .stop, .enter, #terminal-field")].every(control => control.disabled)`)).toBe(true);

		await terminals.close(shell.session.id);
		await onScreen("worktree");
		// The note comes with the effect that sees the session gone, a render after the list shows.
		await phone!.until(`document.querySelector(".note")?.textContent === ${JSON.stringify(SESSION_CLOSED_NOTE)}`, "the worktree said the session closed");
	});

	test("the x of an ended session dismisses it with no question, and the desktop's list loses it (issue 813)", async () => {
		const shell = await terminals.open({ repository: repository.path, worktree: repository.worktrees[1]!.path, cols: 80, rows: 24 });
		if (shell.outcome !== "opened") throw new Error("no shell");
		const { link } = startBridge();
		await openAgent(link);
		await phone!.tap(`button[aria-label="Back to feat-x"]`);
		await onScreen("worktree");
		await phone!.tap(`[data-session="${shell.session.id}"]`);
		await onScreen("terminal");
		await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
		standIns.at(-1)!.end(3);
		await phone!.until(`document.querySelector(".terminal-notice")?.textContent === "The session ended. Exited with code 3."`, "the screen said the session ended");
		await phone!.tap(`button[aria-label="Back to feat-x"]`);
		await onScreen("worktree");
		await phone!.until(`document.querySelector("[data-close-session='${shell.session.id}']")?.getAttribute("aria-label")?.startsWith("Dismiss")`, "the x says Dismiss");
		await phone!.tap(`[data-close-session="${shell.session.id}"]`);
		expect(await phone!.evaluate(`document.querySelector("[data-sheet]")`)).toBeNull();
		await phone!.until(`!document.querySelector("[data-session='${shell.session.id}']")`, "the row went");
		expect(terminals.list().some(each => each.id === shell.session.id)).toBe(false);
	});

	/** A shell of its own in feat-x, for a test that closes it. */
	async function openShell(): Promise<string> {
		const shell = await terminals.open({ repository: repository.path, worktree: repository.worktrees[1]!.path, cols: 80, rows: 24 });
		if (shell.outcome !== "opened") throw new Error("no shell");
		return shell.session.id;
	}

	/** Pairs, and stops on the Sessions tab of feat-x. */
	async function openSessionsTab(link: string): Promise<void> {
		await openAgent(link);
		await phone!.tap(`button[aria-label="Back to feat-x"]`);
		await onScreen("worktree");
	}

	/** Presses a running session's x, then Close session once the sheet takes it. */
	async function askAndClose(id: string): Promise<void> {
		await phone!.tap(`[data-close-session="${id}"]`);
		await phone!.until(`document.querySelector("[data-sheet=close-session]")`, "the close sheet showed");
		await Bun.sleep(RUN_GUARD_MS + 100);
		await phone!.tap("[data-action=close-session]");
	}

	test("a close that fails says why: in the sheet, which stays, for a running session, and above the list for an ended one (issue 813)", async () => {
		const id = await openShell();
		const { link } = startBridge({ handlers: { closeTerminal: async () => { throw new Error("The close broke."); } } });
		await openSessionsTab(link);
		await askAndClose(id);
		await phone!.until(`document.querySelector("[data-problem=close-session]")?.textContent.includes("The close broke.")`, "the sheet said why");
		expect(await phone!.evaluate(`document.querySelector("[data-action=close-session]").disabled`)).toBe(false);
		await phone!.tap("[data-sheet=close-session] [data-action=cancel]");
		await phone!.until(`!document.querySelector("[data-sheet]")`, "the sheet went");

		standIns.at(-1)!.end(3);
		await phone!.until(`document.querySelector("[data-close-session='${id}']")?.getAttribute("aria-label")?.startsWith("Dismiss")`, "the x says Dismiss");
		await phone!.tap(`[data-close-session="${id}"]`);
		await phone!.until(`document.querySelector("[data-problem=close]")?.textContent.includes("did not close: The close broke.")`, "the list said why");
		expect(await phone!.evaluate(`document.querySelector("[data-session='${id}']") !== null`)).toBe(true);
		await terminals.close(id);
	});

	test("while a close runs the back gesture keeps its sheet, and its late answer leaves the sheet of another session open (issue 813)", async () => {
		const first = await openShell();
		const second = await openShell();
		const start = Promise.withResolvers<void>();
		const answer = Promise.withResolvers<void>();
		const answered = Promise.withResolvers<void>();
		const { link } = startBridge({
			handlers: {
				closeTerminal: async id => {
					await start.promise;
					await terminals.close(id);
					await answer.promise;
					setTimeout(answered.resolve, 0);
				},
			},
		});
		await openSessionsTab(link);
		await askAndClose(first);
		await phone!.until(`document.querySelector("[data-action=close-session]")?.textContent === "Closing…"`, "the close runs");
		await phone!.evaluate(`history.back()`);
		await Bun.sleep(300);
		expect(await phone!.evaluate(`document.querySelector("[data-sheet=close-session] [data-action=close-session]")?.disabled`)).toBe(true);

		// The session leaves the list, and its sheet with it, before the close is answered.
		start.resolve();
		await phone!.until(`!document.querySelector("[data-sheet]") && !document.querySelector("[data-session='${first}']")`, "the first session and its sheet went");
		await phone!.tap(`[data-close-session="${second}"]`);
		await phone!.until(`document.querySelector("[data-sheet=close-session]")`, "the second session's sheet showed");
		answer.resolve();
		await answered.promise;
		await Bun.sleep(300);
		expect(await phone!.evaluate(`document.querySelector("[data-sheet=close-session] [data-action=close-session]")?.disabled`)).toBe(false);
		await phone!.tap("[data-sheet=close-session] [data-action=cancel]");
		await phone!.until(`!document.querySelector("[data-sheet]")`, "the second sheet went");
		expect(terminals.list().some(each => each.id === second)).toBe(true);
		await terminals.close(second);
	});

	/** Opens the start sheet with the plus, and waits until a press in it is taken. */
	async function openStart(): Promise<void> {
		await phone!.tap("[data-start-session]");
		await phone!.until(`document.querySelector("[data-sheet=start]")`, "the start sheet showed");
		await Bun.sleep(RUN_GUARD_MS + 100);
	}

	test("an agent that does not start says why in the start sheet, which stays open (issues 813, 950)", async () => {
		const { link } = startBridge({
			handlers: { listSessionStarts: async () => ({ agents: [{ name: "Prober", program: null }], multiplexers: [] }), openTerminal: async () => ({ outcome: "not-listed", message: "The worktree is gone." }) },
		});
		await openSessionsTab(link);
		await openStart();
		await phone!.until(`document.querySelector('[data-action-row="agent:Prober"]')`, "the agent's row showed");
		await phone!.tap(`[data-action-row="agent:Prober"]`);
		await phone!.until(`document.querySelector("[data-sheet=start] [data-problem=start]")?.textContent === "Prober did not start: The worktree is gone."`, "the sheet said why");
	});

	test("while a start runs the back gesture keeps the start sheet, which then says why it did not start and keeps the command (issue 950)", async () => {
		const release = Promise.withResolvers<void>();
		const { link } = startBridge({
			handlers: {
				openTerminal: async () => {
					await release.promise;
					return { outcome: "not-listed", message: "The worktree is gone." };
				},
			},
		});
		await openSessionsTab(link);
		await openStart();
		await phone!.tap("[data-field=command]");
		await phone!.type("make test");
		await phone!.tap("[data-action=run-command]");
		await phone!.until(`document.querySelector("[data-action=cancel]")?.disabled === true`, "the start runs");
		await phone!.evaluate(`history.back()`);
		await Bun.sleep(300);
		expect(await phone!.evaluate(`document.querySelector("[data-sheet=start]") !== null`)).toBe(true);
		release.resolve();
		await phone!.until(`document.querySelector("[data-sheet=start] [data-problem=start]")?.textContent === "The command did not start: The worktree is gone."`, "the sheet said why");
		expect(await phone!.evaluate(`document.querySelector("[data-field=command]").value`)).toBe("make test");
		// Once nothing runs, back closes it.
		await phone!.evaluate(`history.back()`);
		await phone!.until(`!document.querySelector("[data-sheet]")`, "the sheet closed");
	});

	test("a typed command that does not start says why in the sheet and keeps what was typed, and the desktop got exactly the command (issue 950)", async () => {
		const asked: unknown[] = [];
		const { link } = startBridge({
			handlers: { openTerminal: async request => (asked.push(request), { outcome: "not-found", command: "nope", executable: "nope", message: "nope was not found." }) },
		});
		await openSessionsTab(link);
		await openStart();
		await phone!.tap("[data-field=command]");
		await phone!.type("ll --all");
		await phone!.tap("[data-action=run-command]");
		await phone!.until(`document.querySelector("[data-sheet=start] [data-problem=start]")?.textContent === "The command did not start: nope was not found."`, "the sheet said why");
		expect(await phone!.evaluate(`document.querySelector("[data-field=command]").value`)).toBe("ll --all");
		expect(asked).toEqual([{ repository: expect.any(String), worktree: expect.any(String), cols: 80, rows: 24, command: "ll --all" }]);
	});

	describe("the key row (issue 809)", () => {
		const pressed = (key: string) => phone!.evaluate<string | null>(`document.querySelector('[data-key="${key}"]').getAttribute("aria-pressed")`);

		test("holds thirty keys, each at least 44 by 44, which scroll sideways in a row beside the keyboard button", async () => {
			await openAgent(startBridge().link);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			const boxes = await phone!.evaluate<{ key: string | null; width: number; height: number; name: string | null }[]>(`[...document.querySelectorAll(".key-row .key")].map(key => { const box = key.getBoundingClientRect(); return { key: key.dataset.key, width: box.width, height: box.height, name: key.getAttribute("aria-label") }; })`);
			expect(boxes).toHaveLength(30);
			expect(boxes.slice(0, 8).map(box => box.key)).toEqual(["esc", "tab", "ctrl-c", "ctrl", "up", "down", "left", "right"]);
			for (const box of boxes) {
				expect([box.key, box.width >= 44, box.height >= 44, (box.name?.length ?? 0) > 0]).toEqual([box.key, true, true, true]);
			}
			const row = await phone!.evaluate<{ scrolls: boolean; toggleOutside: boolean; toggle: number[] }>(`(() => {
				const row = document.querySelector(".key-row"), toggle = document.querySelector(".keyboard-toggle").getBoundingClientRect(), box = row.getBoundingClientRect();
				return { scrolls: row.scrollWidth > row.clientWidth, toggleOutside: !row.contains(document.querySelector(".keyboard-toggle")) && toggle.left >= box.right - 0.5, toggle: [toggle.width, toggle.height, toggle.right] };
			})()`);
			expect(row.scrolls).toBe(true);
			expect(row.toggleOutside).toBe(true);
			expect(row.toggle[0]).toBeGreaterThanOrEqual(44);
			expect(row.toggle[1]).toBeGreaterThanOrEqual(44);
			expect(row.toggle[2]).toBeLessThanOrEqual(390);
			// The row scrolls sideways under a finger.
			await phone!.evaluate(`document.querySelector(".key-row").scrollLeft = 10000`);
			expect(await phone!.evaluate(`document.querySelector(".key-row").scrollLeft`)).toBeGreaterThan(0);
		});

		test("the new keys type straight into the terminal, and Alt is held like Ctrl", async () => {
			await openAgent(startBridge().link);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			// An earlier test left application cursor keys on in the shared stand-in agent.
			agent().print("\x1b[?1lcursor-keys-normal\r\n");
			await showing("cursor-keys-normal");
			const before = agent().typed.length;
			const tapKeys = async (keys: string[]) => {
				for (const key of keys) {
					await phone!.evaluate(`document.querySelector('[data-key="${key}"]').scrollIntoView({ inline: "center" })`);
					await phone!.tap(`[data-key="${key}"]`);
				}
			};
			await tapKeys(["shift-tab", "page-up", "page-down", "home", "end", "pipe", "tilde", "slash", "hyphen", "enter", "space", "backspace", "delete", "ctrl-d", "ctrl-z", "ctrl-r", "ctrl-a", "ctrl-e", "ctrl-w", "ctrl-u", "ctrl-l"]);
			expect((await typedUntil(before + 21)).slice(before)).toEqual(["\x1b[Z", "\x1b[5~", "\x1b[6~", "\x1b[H", "\x1b[F", "|", "~", "/", "-", "\r", " ", "\x7f", "\x1b[3~", "\x04", "\x1a", "\x12", "\x01", "\x05", "\x17", "\x15", "\x0c"]);
			expect(await phone!.evaluate(`document.querySelector("#terminal-field").value`)).toBe("");

			// Alt held, then one character typed at the end of the field: ESC and the character, kept out of the field.
			await tapKeys(["alt"]);
			expect(await pressed("alt")).toBe("true");
			await phone!.tap("#terminal-field");
			await phone!.type("f");
			expect((await typedUntil(before + 22)).slice(before + 21)).toEqual(["\x1bf"]);
			expect(await phone!.evaluate(`[document.querySelector("#terminal-field").value, document.querySelector('[data-key="alt"]').getAttribute("aria-pressed")]`)).toEqual(["", "false"]);
			// A character the key does not allow goes into the field, and Alt lets go.
			await tapKeys(["alt"]);
			await phone!.type("é");
			expect(await phone!.evaluate(`[document.querySelector("#terminal-field").value, document.querySelector('[data-key="alt"]').getAttribute("aria-pressed")]`)).toEqual(["é", "false"]);
			await phone!.tap(".clear");
			// Alt and a row key: ESC and its byte. Ctrl lets Alt go and the reverse; a held one lets go when pressed again.
			await tapKeys(["alt", "pipe"]);
			expect((await typedUntil(before + 23)).slice(before + 22)).toEqual(["\x1b|"]);
			await tapKeys(["alt", "ctrl"]);
			expect([await pressed("alt"), await pressed("ctrl")]).toEqual(["false", "true"]);
			await tapKeys(["alt"]);
			expect([await pressed("alt"), await pressed("ctrl")]).toEqual(["true", "false"]);
			await tapKeys(["alt"]);
			expect(await pressed("alt")).toBe("false");
			// Any other key lets Alt go and acts as usual.
			await tapKeys(["alt", "up"]);
			expect(await pressed("alt")).toBe("false");
			expect((await typedUntil(before + 24)).slice(before + 23)).toEqual(["\x1b[A"]);
			// Starting to listen lets Alt go, and so does Enter.
			await tapKeys(["alt"]);
			await phone!.tap(".enter");
			expect(await pressed("alt")).toBe("false");
			expect((await typedUntil(before + 25)).slice(before + 24)).toEqual(["\r"]);
		});
	});

	describe("Enter reaches an agent as Enter (issue 865)", () => {
		/** What the stand-in agent has been sent since `before`, after the late carriage return had its pause. */
		const sentSince = async (before: number, count: number) => {
			const writes = (await typedUntil(before + count)).slice(before);
			await Bun.sleep(250);
			return { writes, extra: agent().typed.length - before - count };
		};
		const bracketing = (on: boolean) => agent().print(on ? "\x1b[?2004hbracketed-on\r\n" : "\x1b[?2004lbracketed-off\r\n");
		/** Turns the mode off again when each test ends: the stand-in agent is shared. */
		afterEach(() => bracketing(false));
		const ready = async () => {
			await openAgent(startBridge().link);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			bracketing(true);
			await showing("bracketed-on");
		};
		const typeAndEnter = async (text: string) => {
			await phone!.tap("#terminal-field");
			await phone!.type(text);
			await phone!.tap(".enter");
		};

		test("long text is one write, a bracketed paste with the carriage return after it", async () => {
			await ready();
			const before = agent().typed.length;
			await typeAndEnter("fix the bug");
			expect(await sentSince(before, 1)).toEqual({ writes: ["\x1b[200~fix the bug\x1b[201~\r"], extra: 0 });
		});

		test("one character is a key and then, 100 ms later, the carriage return", async () => {
			await ready();
			const before = agent().typed.length;
			await typeAndEnter("1");
			expect(await sentSince(before, 2)).toEqual({ writes: ["1", "\r"], extra: 0 });
		});

		test("an empty field is the carriage return alone", async () => {
			await ready();
			const before = agent().typed.length;
			await phone!.tap(".enter");
			expect(await sentSince(before, 1)).toEqual({ writes: ["\r"], extra: 0 });
		});

		test("a key tapped within the 100 ms goes after the carriage return, and Stop drops it", async () => {
			await ready();
			const before = agent().typed.length;
			await typeAndEnter("2");
			await phone!.evaluate(`document.querySelector('[data-key="tab"]').click()`);
			expect(await sentSince(before, 3)).toEqual({ writes: ["2", "\r", "\t"], extra: 0 });
			const stopped = agent().typed.length;
			await typeAndEnter("3");
			await phone!.evaluate(`document.querySelector(".stop").click()`);
			expect(await sentSince(stopped, 2)).toEqual({ writes: ["3", "\x03"], extra: 0 });
		});

		test("the automatic send after dictation gives the same bytes as Enter", async () => {
			await ready();
			const before = agent().typed.length;
			await phone!.tap(".mic");
			await phone!.until(`document.querySelector(".mic").getAttribute("aria-pressed") === "true"`, "listening");
			await phone!.evaluate(`window.fire("result", [["hello world", true]])`);
			expect(await sentSince(before, 1)).toEqual({ writes: ["\x1b[200~hello world\x1b[201~\r"], extra: 0 });
		});

		test("is the same after a reconnect, which draws the mode again from the snapshot", async () => {
			const first = startBridge();
			await openAgent(first.link);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			bracketing(true);
			await showing("bracketed-on");
			bridge!.stop();
			bridge = null;
			await phone!.until(`document.querySelector(".terminal-notice")?.textContent === "Not connected"`, "the screen said it lost the desktop");
			startBridge({ port: first.port, pairing: first.pairing });
			await phone!.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on again");
			const before = agent().typed.length;
			await typeAndEnter("after the reconnect");
			expect(await sentSince(before, 1)).toEqual({ writes: ["\x1b[200~after the reconnect\x1b[201~\r"], extra: 0 });
		});

		test("a shell with bracketed paste on still gets the text and the carriage return in one write", async () => {
			const shell = await terminals.open({ repository: repository.path, worktree: repository.worktrees[1]!.path, cols: 80, rows: 24 });
			if (shell.outcome !== "opened") throw new Error("no shell");
			const standIn = standIns.at(-1)!;
			await openAgent(startBridge().link, {}, shell.session.id);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			standIn.print("\x1b[?2004hshell-bracketed\r\n");
			await showing("shell-bracketed");
			await typeAndEnter("ls -la");
			await typeAndEnter("y");
			for (let round = 0; round < 200 && standIn.typed.length < 2; round += 1) await Bun.sleep(10);
			await Bun.sleep(250);
			expect(standIn.typed).toEqual(["ls -la\r", "y\r"]);
		});
	});

	describe("the keyboard button, the gap, and Clear (issue 865)", () => {
		const bottoms = () => phone!.evaluate<{ gap: number; padding: string; inputPadding: string; open: string | undefined }>(`(() => {
			const field = document.querySelector("#terminal-field").getBoundingClientRect();
			return { gap: visualViewport.height - field.bottom, padding: getComputedStyle(document.querySelector(".terminal-input")).paddingBottom, inputPadding: getComputedStyle(document.querySelector(".input-row")).paddingBottom, open: document.querySelector("[data-screen=terminal]").dataset.keyboard };
		})()`);
		const keyboardOpen = async (pixels: number) => {
			await phone!.keyboard(pixels);
			await phone!.until(`(document.querySelector("[data-screen=terminal]").dataset.keyboard === "open") === ${pixels > 0}`, "the screen knew the keyboard state");
		};
		const toggle = () => phone!.evaluate<{ label: string | null; disabled: boolean; width: number; height: number; svg: string }>(`(() => { const button = document.querySelector(".keyboard-toggle"), box = button.getBoundingClientRect(); return { label: button.getAttribute("aria-label"), disabled: button.disabled, width: box.width, height: box.height, svg: button.querySelector("svg path:last-child").getAttribute("d") }; })()`);

		test("with the keyboard open the field sits within 8px of the visible bottom, and the home bar's padding returns when it closes", async () => {
			await openAgent(startBridge().link);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			await phone!.turn("upright");
			expect((await bottoms()).padding).toBe("34px");
			await keyboardOpen(300);
			const open = await bottoms();
			expect(open.padding).toBe("0px");
			expect(open.inputPadding).toBe("6px");
			expect(open.gap).toBeGreaterThanOrEqual(0);
			expect(open.gap).toBeLessThanOrEqual(8);
			await keyboardOpen(0);
			const closed = await bottoms();
			expect([closed.padding, closed.inputPadding]).toEqual(["34px", "12px"]);
		});

		test("the keyboard button shows or hides the keyboard from the keyboard's state, never from focus, and the page does not scroll", async () => {
			await openAgent(startBridge().link);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			await phone!.turn("upright");
			const closed = await toggle();
			expect(closed).toMatchObject({ label: "Show keyboard", disabled: false });
			expect(closed.width).toBeGreaterThanOrEqual(44);
			expect(closed.height).toBeGreaterThanOrEqual(44);
			const focused = () => phone!.evaluate<boolean>(`document.activeElement === document.querySelector("#terminal-field")`);
			// Show: focus inside the tap.
			await phone!.tap(".keyboard-toggle");
			expect(await focused()).toBe(true);
			expect(await phone!.evaluate(`[scrollX, scrollY]`)).toEqual([0, 0]);
			await keyboardOpen(300);
			const open = await toggle();
			expect(open.label).toBe("Hide keyboard");
			expect(open.svg).not.toBe(closed.svg);
			// Hide: blur.
			await phone!.tap(".keyboard-toggle");
			expect(await focused()).toBe(false);
			await keyboardOpen(0);
			// Focus kept with the keyboard hidden (Android's back button): the button still says Show, and a tap makes the field take focus again.
			await phone!.evaluate(`document.querySelector("#terminal-field").focus()`);
			expect((await toggle()).label).toBe("Show keyboard");
			await phone!.evaluate(`window.focusEvents = 0; document.querySelector("#terminal-field").addEventListener("focus", () => window.focusEvents += 1)`);
			await phone!.tap(".keyboard-toggle");
			expect(await phone!.evaluate(`window.focusEvents`)).toBe(1);
			expect(await focused()).toBe(true);
			expect(await phone!.evaluate(`[scrollX, scrollY]`)).toEqual([0, 0]);
		});

		test("is off with the keys when the desktop is not connected", async () => {
			const first = startBridge();
			await openAgent(first.link);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			bridge!.stop();
			bridge = null;
			await phone!.until(`document.querySelector(".terminal-notice")?.textContent === "Not connected"`, "the screen said it lost the desktop");
			expect((await toggle()).disabled).toBe(true);
			expect(await phone!.evaluate(`[...document.querySelectorAll(".key")].every(key => key.disabled)`)).toBe(true);
		});

		test("Clear is in the field's right end only with text, sends nothing, and leaves the focus where it was", async () => {
			await openAgent(startBridge().link);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			expect(await phone!.evaluate(`document.querySelectorAll(".clear").length`)).toBe(0);
			const before = agent().typed.length;
			await phone!.tap("#terminal-field");
			await phone!.type("some words");
			const clear = await phone!.evaluate<{ label: string | null; type: string; width: number; height: number; insideField: boolean; padding: string }>(`(() => {
				const button = document.querySelector(".clear"), box = button.getBoundingClientRect(), field = document.querySelector("#terminal-field").getBoundingClientRect();
				return { label: button.getAttribute("aria-label"), type: button.type, width: box.width, height: box.height, insideField: box.right <= field.right + 0.5 && box.left >= field.left && box.left > field.left + field.width / 2, padding: getComputedStyle(document.querySelector("#terminal-field")).paddingRight };
			})()`);
			expect(clear).toMatchObject({ label: "Clear", type: "button", insideField: true });
			expect(clear.width).toBeGreaterThanOrEqual(36);
			expect(clear.height).toBeGreaterThanOrEqual(44);
			expect(Number.parseFloat(clear.padding)).toBeGreaterThanOrEqual(clear.width);
			await phone!.tap(".clear");
			expect(await phone!.evaluate(`[document.querySelector("#terminal-field").value, document.querySelectorAll(".clear").length, document.activeElement === document.querySelector("#terminal-field")]`)).toEqual(["", 0, true]);
			await Bun.sleep(200);
			expect(agent().typed.length).toBe(before);
			// Without the focus on the field, Clear does not take it.
			await phone!.type("more");
			await phone!.evaluate(`document.querySelector("#terminal-field").blur()`);
			await phone!.tap(".clear");
			expect(await phone!.evaluate(`document.activeElement === document.querySelector("#terminal-field")`)).toBe(false);
		});

		test("Clear while listening stops listening and sends nothing", async () => {
			await openAgent(startBridge().link);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			const before = agent().typed.length;
			await phone!.tap(".mic");
			await phone!.until(`document.querySelector(".mic").getAttribute("aria-pressed") === "true"`, "listening");
			await phone!.evaluate(`window.fire("result", [["say this", false]])`);
			await phone!.until(`document.querySelector("#terminal-field").value === "say this"`, "the field held the words");
			await phone!.tap(".clear");
			await phone!.until(`document.querySelector(".mic").getAttribute("aria-pressed") === "false"`, "listening stopped");
			expect(await phone!.evaluate(`document.querySelector("#terminal-field").value`)).toBe("");
			await Bun.sleep(1400);
			expect(agent().typed.length).toBe(before);
		});

		test("the microphone is filled with the error color while recording, and its label says so", async () => {
			await openAgent(startBridge().link);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			const look = () => phone!.evaluate<string[]>(`(() => { const mic = document.querySelector(".mic"), style = getComputedStyle(mic); return [mic.getAttribute("aria-label"), style.backgroundColor, style.color]; })()`);
			const idle = await look();
			expect(idle[0]).toBe("Dictate");
			await phone!.tap(".mic");
			await phone!.until(`document.querySelector(".mic").getAttribute("aria-pressed") === "true"`, "listening");
			const recording = await look();
			expect(recording[0]).toBe("Recording. Tap to stop");
			expect(recording[1]).toBe(await phone!.evaluate(`(() => { const probe = document.createElement("i"); probe.style.color = "var(--error)"; document.body.append(probe); const color = getComputedStyle(probe).color; probe.remove(); return color; })()`));
			expect(recording[1]).not.toBe(idle[1]);
		});
	});

	describe("turned sideways (issue 862)", () => {
		/** A session of its own, 60 columns wide in the window, with a line of 90 characters in its scrollback. */
		const LONG_LINE = `long-${"0123456789".repeat(8)}-end`;
		async function openNarrow(): Promise<{ id: string; standIn: StandIn }> {
			const opened = await terminals.open({ repository: repository.path, worktree: repository.worktrees[1]!.path, cols: 60, rows: 30, agent: "Prober" });
			if (opened.outcome !== "opened") throw new Error(`The agent did not open: ${opened.outcome}`);
			const standIn = standIns.at(-1)!;
			standIn.print(`${LONG_LINE}\r\nsecond-line\r\n`);
			return { id: opened.session.id, standIn };
		}
		const windowColumns = (id: string) => terminals.size(id)!.cols;
		const columnsBecome = async (id: string, wide: boolean, what: string) => {
			for (let round = 0; round < 300 && (windowColumns(id) > 60) !== wide; round += 1) await Bun.sleep(20);
			expect([what, windowColumns(id) > 60]).toEqual([what, wide]);
		};
		/** The pane shows its columns whole: nothing to scroll sideways once the phone's xterm has the answer. */
		const paneFits = () => phone!.until(`(() => { const pane = document.querySelector(".terminal-pane"); return pane.scrollWidth <= pane.clientWidth; })()`, "the pane did not scroll sideways");
		/** xterm's row that holds the long line, whole, on one row. */
		const wholeRow = () => phone!.until(`[...document.querySelectorAll(".xterm-rows > div")].some(row => row.textContent.includes(${JSON.stringify(LONG_LINE)}))`, "the long line showed whole on one row");

		test("asks for the columns that fit, and the pseudo terminal gets them; upright and Back give them back", async () => {
			const { id, standIn } = await openNarrow();
			const { link } = startBridge();
			await openAgent(link, {}, id);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			// Upright from the start: nothing is asked, and the pane scrolls sideways as before.
			await showing("second-line");
			expect(sizesBesideRedraws(standIn.sizes, { cols: 60, rows: 30 })).toEqual([]);
			expect(windowColumns(id)).toBe(60);
			expect(await phone!.evaluate(`document.querySelector(".terminal-pane").scrollWidth > document.querySelector(".terminal-pane").clientWidth`)).toBe(true);

			await phone!.turn("sideways");
			await columnsBecome(id, true, "sideways lent columns");
			await paneFits();
			await wholeRow();
			// Wide enough for the pane, not wider: what fits.
			expect(windowColumns(id)).toBeGreaterThan(90);
			expect(windowColumns(id)).toBeLessThan(140);

			await phone!.turn("upright");
			await columnsBecome(id, false, "upright gave them back");
			await phone!.until(`(() => { const pane = document.querySelector(".terminal-pane"); return pane.scrollWidth > pane.clientWidth; })()`, "the pane scrolled sideways again");
			await showing("second-line");

			await phone!.turn("sideways");
			await columnsBecome(id, true, "sideways again");
			await paneFits();
			await phone!.tap(`button[aria-label^="Back to"]`);
			await onScreen("worktree");
			await columnsBecome(id, false, "Back gave them back");
			// What the stand-in was sized to never passed the window's rows, and was fewer only for the one redraw as the phone opened it.
			expect(standIn.sizes.filter(size => size.rows !== 30)).toEqual([{ cols: 60, rows: 29 }]);
		});

		test("the page going to the background and coming back, and a reconnect, give the columns back and ask again", async () => {
			const { id } = await openNarrow();
			const first = startBridge();
			await openAgent(first.link, {}, id);
			await phone!.turn("sideways");
			await columnsBecome(id, true, "sideways lent columns");

			await phone!.evaluate(`window.dispatchEvent(new Event("pagehide"))`);
			await columnsBecome(id, false, "pagehide gave them back");
			await phone!.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
			await columnsBecome(id, true, "coming back asked again");

			// The socket closes and a new one follows: the new subscribe asks again, and the scrollback shows whole.
			bridge!.stop();
			bridge = null;
			await phone!.until(`document.querySelector(".terminal-notice")?.textContent === "Not connected"`, "the screen said it lost the desktop");
			await columnsBecome(id, false, "the closed socket's lend ended");
			startBridge({ port: first.port, pairing: first.pairing });
			await phone!.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
			await columnsBecome(id, true, "the reconnect asked again");
			await paneFits();
			await wholeRow();
		});
	});

	describe("dictation", () => {
		const field = () => phone!.evaluate<string>(`document.querySelector("#terminal-field").value`);
		const mic = () => phone!.evaluate<[string | null, string | null, string]>(`(() => { const mic = document.querySelector(".mic"); return [mic.getAttribute("aria-label"), mic.getAttribute("aria-pressed"), mic.className]; })()`);
		const line = () => phone!.evaluate<string[]>(`[...document.querySelectorAll(".terminal-input [role=status]")].map(each => each.textContent)`);
		const fire = (kind: "result" | "error" | "end", detail?: unknown) => phone!.evaluate(`window.fire(${JSON.stringify(kind)}, ${JSON.stringify(detail ?? null)})`);
		const calls = () => phone!.evaluate<string[][]>(`window.recognizers.map(each => each.calls)`);
		const fieldIs = (text: string) => phone!.until(`document.querySelector("#terminal-field").value === ${JSON.stringify(text)}`, `the field held ${text}`);
		/** Opens the session, waits for the keys, and taps the microphone. */
		async function listen(options: OpenOptions = {}): Promise<number> {
			await openAgent(startBridge().link, options);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			const before = agent().typed.length;
			await phone!.tap(".mic");
			await phone!.until(`document.querySelector(".mic").getAttribute("aria-pressed") === "true"`, "the microphone showed listening");
			return before;
		}

		test("fills the field as words are heard, and sends them once, with Enter's bytes, after the quiet time", async () => {
			const before = await listen();
			expect(await mic()).toEqual(["Recording. Tap to stop", "true", "mic"]);
			expect(await line()).toEqual(["Listening. Sends after 1 second of quiet. Tap the microphone to stop without sending."]);
			expect(await calls()).toEqual([["start"]]);
			expect(agent().typed.length).toBe(before);

			await fire("result", [["hello wor", false]]);
			await fieldIs("hello wor");
			await fire("result", [["hello world", true]]);
			await fieldIs("hello world");
			await fire("result", [["hello world", true], [" again", false]]);
			await fieldIs("hello world again");
			expect((await typedUntil(before + 1)).slice(before)).toEqual(["hello world again\r"]);
			await Bun.sleep(1500);
			expect(agent().typed.length).toBe(before + 1);
			expect(await field()).toBe("");
			expect((await mic())[0]).toBe("Dictate");
			expect((await mic())[1]).toBe("false");
			expect(await line()).toEqual([]);
			expect((await calls())[0]).toEqual(["start", "abort"]);
		});

		test("with the setting on keep, the words stay in the field after the quiet time until Enter sends them", async () => {
			const before = await listen({ settings: { whenQuiet: "keep", quietSeconds: 1 } });
			expect(await line()).toEqual(["Listening. Stops after 1 second of quiet, or tap the microphone."]);
			await fire("result", [["keep these", true]]);
			await fieldIs("keep these");
			await phone!.until(`document.querySelector(".mic").getAttribute("aria-pressed") === "false"`, "listening stopped after the quiet time");
			await Bun.sleep(300);
			expect(agent().typed.length).toBe(before);
			expect(await field()).toBe("keep these");
			await phone!.tap(".enter");
			expect((await typedUntil(before + 1)).slice(before)).toEqual(["keep these\r"]);
		});

		test("tapping the microphone again stops listening and sends nothing, with the words kept", async () => {
			const before = await listen();
			await fire("result", [["not yet", false]]);
			await fieldIs("not yet");
			await phone!.tap(".mic");
			expect((await mic())[0]).toBe("Dictate");
			await Bun.sleep(1500);
			expect(agent().typed.length).toBe(before);
			expect(await field()).toBe("not yet");
			expect((await calls())[0]).toEqual(["start", "abort"]);
		});

		describe("the second tap (issue 865)", () => {
			const idle = () => phone!.until(`document.querySelector(".mic").getAttribute("aria-pressed") === "false"`, "the microphone went idle");

			test("an abort that throws still leaves the button idle and the words kept", async () => {
				const before = await listen();
				await fire("result", [["keep me", false]]);
				await fieldIs("keep me");
				await phone!.evaluate(`window.abortThrows = true`);
				await phone!.tap(".mic");
				await idle();
				expect((await mic())[0]).toBe("Dictate");
				expect(await line()).toEqual([]);
				await Bun.sleep(1500);
				expect(await field()).toBe("keep me");
				expect(agent().typed.length).toBe(before);
			});

			test("an end that arrives late, after the abort, does not start listening again", async () => {
				await listen();
				await fire("result", [["words", false]]);
				await phone!.tap(".mic");
				await idle();
				await Bun.sleep(400);
				await fire("end");
				await Bun.sleep(300);
				expect(await phone!.evaluate(`window.recognizers.length`)).toBe(1);
				expect((await mic())[1]).toBe("false");
			});

			test("a start that throws while the previous recognition is ending leaves the button honest", async () => {
				await listen();
				await fire("result", [["one", false]]);
				await Bun.sleep(350);
				await phone!.evaluate(`window.startThrows = true`);
				await fire("end");
				await Bun.sleep(200);
				// Still listening, as the quiet timer will end it; a tap stops it and keeps the words.
				expect((await mic())[1]).toBe("true");
				await phone!.tap(".mic");
				await idle();
				expect(await field()).toBe("one");
				// Starting again while the browser still refuses is told, and the button is idle.
				await phone!.tap(".mic");
				await phone!.until(`document.querySelector(".terminal-input [role=status]")?.textContent?.length > 0`, "the problem was told");
				expect((await mic())[1]).toBe("false");
			});

			test("two taps in the same instant start and stop once, with nothing sent", async () => {
				await openAgent(startBridge().link);
				await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
				const before = agent().typed.length;
				await phone!.evaluate(`(() => { const mic = document.querySelector(".mic"); mic.click(); mic.click(); })()`);
				await Bun.sleep(300);
				expect((await mic())[1]).toBe("false");
				expect(await calls()).toEqual([["start", "abort"]]);
				await Bun.sleep(1500);
				expect(agent().typed.length).toBe(before);
			});
		});

		test("Enter while listening sends once, and a result that arrives after it does not fill the field again", async () => {
			const before = await listen();
			await fire("result", [["run it", true]]);
			await fieldIs("run it");
			await phone!.tap(".enter");
			expect((await typedUntil(before + 1)).slice(before)).toEqual(["run it\r"]);
			expect((await mic())[0]).toBe("Dictate");
			await fire("result", [["run it", true], [" late", true]]);
			await Bun.sleep(1500);
			expect(await field()).toBe("");
			expect(agent().typed.length).toBe(before + 1);
		});

		test("typing by hand while listening stops it and keeps what was typed", async () => {
			const before = await listen();
			await fire("result", [["say", false]]);
			await fieldIs("say");
			await phone!.tap("#terminal-field");
			await phone!.type("!");
			await phone!.until(`document.querySelector(".mic").getAttribute("aria-pressed") === "false"`, "listening stopped");
			await Bun.sleep(1500);
			expect(await field()).toBe("say!");
			expect(agent().typed.length).toBe(before);
		});

		test("starting to listen lets Ctrl go, and the words are never sent as a control byte", async () => {
			await openAgent(startBridge().link);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			const before = agent().typed.length;
			await phone!.tap(`[data-key="ctrl"]`);
			expect(await phone!.evaluate(`document.querySelector('[data-key="ctrl"]').getAttribute("aria-pressed")`)).toBe("true");
			await phone!.tap(".mic");
			await phone!.until(`document.querySelector(".mic").getAttribute("aria-pressed") === "true"`, "listening");
			expect(await phone!.evaluate(`document.querySelector('[data-key="ctrl"]').getAttribute("aria-pressed")`)).toBe("false");
			await fire("result", [["d", false]]);
			await fieldIs("d");
			await phone!.tap(".mic");
			expect(agent().typed.length).toBe(before);
		});

		test("an error says what to do and goes back to idle, and starting again clears it", async () => {
			await listen();
			await fire("error", "not-allowed");
			await phone!.until(`document.querySelector(".mic").getAttribute("aria-pressed") === "false"`, "the microphone went idle");
			expect(await line()).toEqual(["The microphone is blocked for Timber in this phone's settings."]);
			expect(await phone!.evaluate(`getComputedStyle(document.querySelector(".terminal-input [role=status]")).color`)).not.toBe(await phone!.evaluate(`getComputedStyle(document.querySelector(".terminal-name")).color`));
			await phone!.tap(".mic");
			await phone!.until(`document.querySelector(".mic").getAttribute("aria-pressed") === "true"`, "listening again");
			expect(await line()).toEqual(["Listening. Sends after 1 second of quiet. Tap the microphone to stop without sending."]);
			await fire("error", "no-speech");
			expect((await mic())[1]).toBe("true");
		});

		test("when the recognizer ends by itself it is started again from the field's text, and the quiet time still runs out", async () => {
			const before = await listen({ settings: { whenQuiet: "send", quietSeconds: 1 } });
			await fire("result", [["one", true]]);
			await fieldIs("one");
			// Not at once: a recognition that ends as soon as it began is not begun again.
			await Bun.sleep(350);
			await fire("end");
			await phone!.until(`window.recognizers.length === 2`, "a second recognition started");
			expect(await calls()).toEqual([["start"], ["start"]]);
			await fire("result", [["two", false]]);
			await fieldIs("one two");
			expect((await typedUntil(before + 1)).slice(before)).toEqual(["one two\r"]);
		});

		test("a recognizer that ends as soon as it began is not started again, and silence with text typed before the tap sends nothing", async () => {
			await openAgent(startBridge().link);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			await phone!.tap("#terminal-field");
			await phone!.type("half");
			const before = agent().typed.length;
			await phone!.tap(".mic");
			await phone!.until(`document.querySelector(".mic").getAttribute("aria-pressed") === "true"`, "the microphone showed listening");
			await fire("end");
			// Past the quiet time of 1 second, it still waits for a first word.
			await Bun.sleep(1500);
			expect((await mic())[1]).toBe("true");
			// The wait for a first word is 8 seconds: then listening ends, and what was typed by hand stays unsent.
			await Bun.sleep(7000);
			expect((await mic())[1]).toBe("false");
			expect(await calls()).toEqual([["start", "abort"]]);
			expect(agent().typed.length).toBe(before);
			expect(await field()).toBe("half");
		});

		test("a key of the row and Stop end listening, so the words heard are not sent after them", async () => {
			const before = await listen();
			await fire("result", [["rm everything", true]]);
			await fieldIs("rm everything");
			await phone!.tap(`[data-key="esc"]`);
			expect((await mic())[1]).toBe("false");
			await phone!.tap(".mic");
			await fire("result", [["again", true]]);
			await fieldIs("rm everything again");
			await phone!.tap(".stop");
			expect((await mic())[1]).toBe("false");
			// Longer than the quiet time: only the two keys were typed.
			await Bun.sleep(1400);
			expect((await typedUntil(before + 2)).slice(before)).toEqual(["\x1b", "\x03"]);
			expect(await field()).toBe("rm everything again");
		});

		test("over plain http there is no microphone and no dictation settings, though the browser has a recognizer", async () => {
			const { link, port } = startBridge();
			// The offer names its own address, and the page reads it against the address bar's: both say timber.test.
			const payload = JSON.parse(Buffer.from(link.split("#")[1]!, "base64url").toString("utf8"));
			const named = `timber.test:${port}`;
			const offer = Buffer.from(JSON.stringify({ ...payload, endpoint: named })).toString("base64url");
			await pairToWorkspace(`http://${named}/#${offer}`, { settings: { ...QUIET, throughDesktop: true }, flags: ["--host-resolver-rules=MAP timber.test 127.0.0.1"] });
			expect(await phone!.evaluate(`[isSecureContext, location.protocol, typeof webkitSpeechRecognition]`)).toEqual([false, "http:", "function"]);
			expect(await phone!.evaluate(`location.port`)).toBe(String(port));
			await openSettings();
			expect(await phone!.evaluate(`document.querySelectorAll("[data-dictation]").length`)).toBe(0);
			await phone!.tap("button.back");
			await onScreen("workspace");
			const row = `button[data-path="${repository.worktrees[1]!.path}"]`;
			await phone!.until(`document.querySelector(${JSON.stringify(row)})`, "the worktrees showed");
			await phone!.tap(row);
			await onScreen("worktree");
			await phone!.until(`document.querySelector("[data-session]")`, "the sessions showed");
			await phone!.tap(`[data-session="${agentId}"]`);
			await onScreen("terminal");
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			expect(await phone!.evaluate(`document.querySelectorAll(".mic").length`)).toBe(0);
			expect(await phone!.evaluate(`[...document.querySelectorAll(".input-row button")].map(button => button.className)`)).toEqual(["attach", "enter"]);
		});

		test("the Settings rows save the phone's choices: the switch, the slider, and the box", async () => {
			await pairToWorkspace(startBridge().link, { settings: null });
			await openSettings();
			const saved = () => phone!.evaluate<{ whenQuiet: string; quietSeconds: number }>(`JSON.parse(localStorage.getItem("timber-phone-dictation"))`);
			const box = () => phone!.evaluate<string>(`document.querySelector("#dictation-seconds").value`);
			await phone!.until(`document.querySelector("[data-dictation=settings]")`, "the dictation rows showed");
			expect(await phone!.evaluate(`localStorage.getItem("timber-phone-dictation")`)).toBeNull();
			expect(await phone!.evaluate(`[document.querySelector("#dictation-send-title").textContent, document.querySelector(".dictation-rows .push-note").textContent, document.querySelector("label[for=dictation-slider]").textContent, document.querySelector(".dictation-unit").textContent, document.querySelector(".dictation-rows .switch").getAttribute("aria-checked")]`))
				.toEqual(["Send dictated words after a pause", "Off: the words stay in the field until Enter.", "Pause before sending", "seconds", "true"]);
			expect(await box()).toBe("2");

			await phone!.tap(".dictation-rows .switch");
			expect(await saved()).toEqual({ whenQuiet: "keep", quietSeconds: 2 });
			expect(await phone!.evaluate(`document.querySelector("label[for=dictation-slider]").textContent`)).toBe("Pause before listening stops");

			await phone!.evaluate(`(() => {
				const slider = document.querySelector("#dictation-slider");
				Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(slider, "5");
				slider.dispatchEvent(new Event("input", { bubbles: true }));
			})()`);
			expect(await saved()).toEqual({ whenQuiet: "keep", quietSeconds: 5 });
			expect(await box()).toBe("5");

			const enterBox = async (text: string) => {
				await phone!.tap("#dictation-seconds");
				await phone!.evaluate(`document.querySelector("#dictation-seconds").select()`);
				await phone!.type(text);
				await phone!.evaluate(`document.querySelector("#dictation-seconds").blur()`);
			};
			await enterBox("3.775");
			expect((await saved()).quietSeconds).toBe(3.775);
			expect(await box()).toBe("3.775");
			await enterBox("abc");
			expect((await saved()).quietSeconds).toBe(3.775);
			expect(await box()).toBe("3.775");
			await enterBox("99");
			expect((await saved()).quietSeconds).toBe(10);
			expect(await box()).toBe("10");
			await phone!.tap("#dictation-seconds");
			await phone!.evaluate(`document.querySelector("#dictation-seconds").select()`);
			await phone!.type("1.5");
			await phone!.evaluate(`document.querySelector("#dictation-seconds").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))`);
			expect((await saved()).quietSeconds).toBe(1.5);
			expect(await phone!.evaluate(`document.querySelector("#dictation-seconds").value`)).toBe("1.5");
		});
	});

	describe("dictation through the desktop (issue 829)", () => {
		const THROUGH: DictationSettings = { ...QUIET, throughDesktop: true };
		const field = () => phone!.evaluate<string>(`document.querySelector("#terminal-field").value`);
		const mic = () => phone!.evaluate<[string | null, string | null]>(`(() => { const mic = document.querySelector(".mic"); return [mic.getAttribute("aria-label"), mic.getAttribute("aria-pressed")]; })()`);
		const lineIs = (text: string) => phone!.until(`document.querySelector(".dictation-line")?.textContent === ${JSON.stringify(text)}`, `the line said ${text}`);
		const hear = (seconds: number, level: number) => phone!.evaluate(`window.hear(${seconds}, ${level})`);
		const live = () => phone!.evaluate<number>(`window.microphone.live`);

		/** A desktop whose speech to text stands at `status` and answers each clip with `words`, once `go` is called when it is held. */
		function desktop(status: SpeechStatus = { kind: "ready" }, held = false) {
			const clips: number[] = [];
			const asked = Promise.withResolvers<void>();
			const cancelled = Promise.withResolvers<void>();
			let go = () => {};
			const waits = held ? new Promise<void>(resolve => { go = resolve; }) : Promise.resolve();
			const { link } = startBridge({
				handlers: { speechStatus: async () => status },
				clips: createPhoneClips({
					status: async () => status,
					transcribe: async ({ audio }) => {
						clips.push(clipBytes(audio));
						asked.resolve();
						await waits;
						return { outcome: "words", text: "run the tests" };
					},
					cancel: () => cancelled.resolve(),
				}),
			});
			return { link, clips, asked: asked.promise, cancelled: cancelled.promise, go: () => go() };
		}

		async function open(link: string, settings: DictationSettings = THROUGH): Promise<number> {
			await openAgent(link, { settings });
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			return agent().typed.length;
		}

		/** Taps the microphone and says something: half a second of the room, then a second of a voice. */
		async function speak(): Promise<void> {
			await phone!.tap(".mic");
			await phone!.until(`window.microphone.node !== undefined && window.microphone.live === 1`, "the microphone opened");
			await hear(0.5, 0.001);
			await hear(1, 0.1);
			await lineIs("Listening. Sends after 1 second of quiet. Tap the microphone to stop without sending.");
			expect(await mic()).toEqual(["Recording. Tap to stop", "true"]);
		}

		test("records, sends the clip to the desktop after the quiet time, and the words are sent once, with Enter's bytes", async () => {
			const { link, clips } = desktop();
			const before = await open(link);
			await speak();
			await hear(1.1, 0.001);
			expect((await typedUntil(before + 1)).slice(before)).toEqual(["run the tests\r"]);
			expect(clips).toEqual([2.6 * 32_000]);
			await phone!.until(`document.querySelector(".mic").getAttribute("aria-label") === "Dictate"`, "the microphone went idle");
			expect([await field(), await live(), await phone!.evaluate(`window.recognizers.length`)]).toEqual(["", 0, 0]);
		});

		test("set to keep, or stopped by a second tap, the words stay in the field until Enter sends them", async () => {
			const { link } = desktop();
			const before = await open(link);
			await speak();
			await phone!.tap(".mic");
			await phone!.until(`document.querySelector("#terminal-field").value === "run the tests"`, "the words came");
			expect([await live(), agent().typed.length]).toEqual([0, before]);
			await phone!.tap(".enter");
			expect((await typedUntil(before + 1)).slice(before)).toEqual(["run the tests\r"]);
		});

		test("while the desktop works the button is not red and says so, and Enter waits for the words", async () => {
			const { link, go } = desktop({ kind: "ready" }, true);
			const before = await open(link);
			await speak();
			await phone!.tap(".enter");
			await lineIs("The desktop is turning what you said into words. Tap the microphone to cancel.");
			expect(await mic()).toEqual(["Turning speech into words. Tap to cancel", "false"]);
			expect(agent().typed.length).toBe(before);
			go();
			expect((await typedUntil(before + 1)).slice(before)).toEqual(["run the tests\r"]);
		});

		test("a tap while the desktop works, or leaving the screen, stops the work there", async () => {
			const { link, asked, cancelled } = desktop({ kind: "ready" }, true);
			await open(link);
			await speak();
			await phone!.tap(".mic");
			await lineIs("The desktop is turning what you said into words. Tap the microphone to cancel.");
			await asked;
			await phone!.tap(".mic");
			await cancelled;
			expect((await mic())[0]).toBe("Dictate");
			await speak();
			await phone!.tap("button.back");
			await onScreen("worktree");
			expect(await live()).toBe(0);
		});

		test("a page put away lets the microphone go, and what was said stays in the field", async () => {
			const { link } = desktop();
			const before = await open(link);
			await speak();
			await phone!.evaluate(`Object.defineProperty(document, "hidden", { value: true, configurable: true }); document.dispatchEvent(new Event("visibilitychange"))`);
			await phone!.until(`document.querySelector("#terminal-field").value === "run the tests"`, "the words came");
			expect([await live(), agent().typed.length]).toEqual([0, before]);
		});

		test("with the desktop's speech to text off, a tap says why and never opens the microphone; a blocked microphone says so", async () => {
			const { link } = desktop({ kind: "off", model: false });
			await open(link);
			await phone!.tap(".mic");
			await lineIs("Speech to text is off on the desktop. Turn it on there in Settings, Speech.");
			expect([await mic(), await phone!.evaluate(`window.microphone.opened`)]).toEqual([["Dictate", "false"], 0]);
			await phone!.close();
			bridge?.stop();
			await open(desktop().link);
			await phone!.evaluate(`window.microphoneBlocked = true`);
			await phone!.tap(".mic");
			await lineIs("The microphone is blocked for Timber in this phone's settings.");
		});

		test("the switch is off at first and the phone keeps it; off, the microphone listens as before", async () => {
			await pairToWorkspace(desktop().link, { settings: null });
			await openSettings();
			const desktopSwitch = "[data-dictation=desktop] .switch";
			await phone!.until(`document.querySelector("${desktopSwitch}")?.getAttribute("aria-checked") === "false"`, "the switch showed, off");
			await phone!.tap(desktopSwitch);
			const saved = () => phone!.evaluate<unknown>(`JSON.parse(localStorage.getItem("timber-phone-dictation"))`);
			expect(await saved()).toEqual({ whenQuiet: "send", quietSeconds: 2, throughDesktop: true });
			await phone!.tap(desktopSwitch);
			expect(await saved()).toEqual({ whenQuiet: "send", quietSeconds: 2 });
			expect(await phone!.evaluate(`document.documentElement.scrollWidth <= innerWidth`)).toBe(true);
		});
	});

	describe("the text size (issue 811)", () => {
		/** A session of its own, `cols` wide in the window, with `lines` numbered lines printed. */
		async function openOwn(cols: number, lines = 3, withAgent = true): Promise<{ id: string; standIn: StandIn }> {
			const opened = await terminals.open({ repository: repository.path, worktree: repository.worktrees[1]!.path, cols, rows: 30, ...(withAgent ? { agent: "Prober" } : {}) });
			if (opened.outcome !== "opened") throw new Error(`The agent did not open: ${opened.outcome}`);
			const standIn = standIns.at(-1)!;
			standIn.print(Array.from({ length: lines }, (_, line) => `line-${line + 1}-${"x".repeat(Math.min(cols, 90) - 12)}\r\n`).join(""));
			return { id: opened.session.id, standIn };
		}
		const ROW = `[role=group][aria-label="Text size"]`;
		const openRow = async () => {
			await phone!.tap(".text-size-open");
			await phone!.until(`document.querySelector(${JSON.stringify(ROW)})`, "the row opened");
			// xterm is loaded after the screen shows, and the row says the chosen size without it.
			await phone!.until(`document.querySelector(".xterm-rows")`, "xterm drew the terminal");
		};
		const tapSize = (which: "smaller" | "bigger" | "fit") => phone!.tap(`[data-text-size=${which}]`);
		const sizeText = () => phone!.evaluate<string>(`document.querySelector(".text-size-now").textContent`);
		const fontSize = () => phone!.evaluate<number>(`parseFloat(getComputedStyle(document.querySelector(".xterm-rows")).fontSize)`);
		const rowHeight = () => phone!.evaluate<number>(`document.querySelector(".xterm-rows > div").getBoundingClientRect().height`);
		const shows = (text: string) => phone!.until(`document.querySelector(".text-size-now").textContent === ${JSON.stringify(text)}`, `the row said ${text}`);
		const fitsPane = `(() => { const pane = document.querySelector(".terminal-pane"); return document.querySelector(".terminal-host").scrollWidth <= pane.clientWidth && pane.scrollWidth <= pane.clientWidth; })()`;
		const saved = () => phone!.evaluate<string | null>(`localStorage.getItem("timber-phone-terminal-text-size")`);
		const settle = () => phone!.evaluate(`new Promise(done => setTimeout(done, 500))`);

		test("Aa opens a row that makes the text bigger and smaller by 1px, remembers it, and leaves pinch to the phone", async () => {
			const { id, standIn } = await openOwn(100);
			const { link } = startBridge();
			await openAgent(link, {}, id);
			await showing("line-1-");
			expect(await phone!.evaluate(`document.querySelector(${JSON.stringify(ROW)})`)).toBeNull();
			expect(await phone!.evaluate(`(() => { const open = document.querySelector(".text-size-open"); return [open.textContent, open.getAttribute("aria-label"), open.getAttribute("aria-expanded"), open.getAttribute("aria-controls")]; })()`))
				.toEqual(["Aa", "Text size", "false", "text-size-row"]);
			await openRow();
			expect(await phone!.evaluate(`document.querySelector(".text-size-open").getAttribute("aria-expanded")`)).toBe("true");
			expect(await phone!.evaluate(`[...document.querySelectorAll(${JSON.stringify(ROW + " button")})].map(button => [button.getAttribute("aria-label") ?? button.textContent, button.getAttribute("aria-pressed")])`))
				.toEqual([["Smaller text", null], ["Bigger text", null], ["Fit to width", "false"]]);
			expect(await sizeText()).toBe("12px");
			expect(await phone!.evaluate(`document.querySelector(".text-size-now").getAttribute("role")`)).toBe("status");
			expect(await fontSize()).toBe(12);

			// Every control is 44px in both directions, and the page itself never scrolls.
			expect(await phone!.evaluate(`[".text-size-open", "[data-text-size=smaller]", "[data-text-size=bigger]", "[data-text-size=fit]"].map(selector => { const box = document.querySelector(selector).getBoundingClientRect(); return box.width >= 44 && box.height >= 44; })`)).toEqual([true, true, true, true]);

			const twelve = await rowHeight();
			await tapSize("bigger");
			await shows("13px");
			expect(await fontSize()).toBe(13);
			expect(await rowHeight()).toBeGreaterThan(twelve);
			await tapSize("smaller");
			await tapSize("smaller");
			await shows("11px");
			expect(await fontSize()).toBe(11);
			expect(await rowHeight()).toBeLessThan(twelve);
			expect(await saved()).toBe("11");

			// Two fingers are the phone's own: the pane lets the browser pinch, and the page has no zoom limit.
			expect(await phone!.evaluate(`getComputedStyle(document.querySelector(".terminal-pane")).touchAction`)).toBe("auto");
			expect(await phone!.evaluate(`document.querySelector("meta[name=viewport]").content`)).not.toMatch(/maximum-scale|minimum-scale|user-scalable/);
			expect(await phone!.evaluate(`(() => { const page = document.scrollingElement; return [page.scrollTop, page.scrollLeft, page.scrollHeight <= innerHeight, page.scrollWidth <= innerWidth]; })()`)).toEqual([0, 0, true, true]);

			// Upright, the pseudo terminal was never sized by the phone, whatever the text size.
			expect(sizesBesideRedraws(standIn.sizes, { cols: 100, rows: 30 })).toEqual([]);
			expect(terminals.size(id)).toEqual({ cols: 100, rows: 30 });
		});

		test("a second tap that comes before xterm has drawn the first one's size still counts", async () => {
			const { id } = await openOwn(100);
			const { link } = startBridge();
			await openAgent(link, {}, id);
			await openRow();
			// Both clicks in one task: only React's own microtasks run between them.
			await phone!.evaluate(`(async () => { const bigger = document.querySelector("[data-text-size=bigger]"); bigger.click(); for (let turn = 0; turn < 10; turn += 1) await null; bigger.click(); return true; })()`);
			await shows("14px");
			expect(await fontSize()).toBe(14);
			expect(await saved()).toBe("14");
		});

		test("Smaller stops at 8 and Bigger at 24, and a size kept on the phone is drawn from the start", async () => {
			const { id } = await openOwn(100);
			const { link } = startBridge();
			await openAgent(link, { textSize: "9" }, id);
			await openRow();
			await shows("9px");
			expect(await fontSize()).toBe(9);
			await tapSize("smaller");
			await shows("8px");
			expect(await phone!.evaluate(`document.querySelector("[data-text-size=smaller]").disabled`)).toBe(true);
			expect(await phone!.evaluate(`document.querySelector("[data-text-size=bigger]").disabled`)).toBe(false);
			expect(await saved()).toBe("8");

			await phone!.evaluate(`localStorage.setItem("timber-phone-terminal-text-size", "23")`);
			await phone!.tap(`button[aria-label^="Back to"]`);
			await onScreen("worktree");
			await phone!.tap(`[data-session="${id}"]`);
			await onScreen("terminal");
			await openRow();
			await shows("23px");
			await tapSize("bigger");
			await shows("24px");
			expect(await phone!.evaluate(`document.querySelector("[data-text-size=bigger]").disabled`)).toBe(true);
			expect(await fontSize()).toBe(24);
		});

		test("a size nobody can read back is 12px", async () => {
			const { id } = await openOwn(100);
			const { link } = startBridge();
			await openAgent(link, { textSize: "huge" }, id);
			await openRow();
			await shows("12px");
		});

		test("the row works with the session ended, and the keyboard keeps its focus on the field", async () => {
			const { id, standIn } = await openOwn(100, 3, false);
			const { link } = startBridge();
			await openAgent(link, {}, id);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			await phone!.tap("#terminal-field");
			await openRow();
			await tapSize("bigger");
			await shows("13px");
			expect(await phone!.evaluate(`document.activeElement?.id`)).toBe("terminal-field");
			standIn.end(3);
			await phone!.until(`document.querySelector(".terminal-notice")?.textContent === "The session ended. Exited with code 3."`, "the screen said the session ended");
			await tapSize("smaller");
			await shows("12px");
			await tapSize("fit");
			await phone!.until(`document.querySelector("[data-text-size=fit]").getAttribute("aria-pressed") === "true"`, "fit was held");
		});

		test("Fit to width shows every column without scrolling sideways, again when the columns grow and when the phone turns, and is kept", async () => {
			const { id } = await openOwn(100);
			const first = startBridge();
			await openAgent(first.link, {}, id);
			await showing("line-1-");
			await openRow();
			expect(await phone!.evaluate(fitsPane)).toBe(false);
			await tapSize("fit");
			await phone!.until(fitsPane, "100 columns fit the pane");
			expect(await phone!.evaluate(`document.querySelector("[data-text-size=fit]").getAttribute("aria-pressed")`)).toBe("true");
			expect(await saved()).toBe("fit");
			const small = await fontSize();
			expect(small).toBeLessThan(12);
			// The page says the size a moment after xterm draws it.
			await shows(`${Math.round(small * 10) / 10}px`);

			// Tapping Fit again while it is held does nothing.
			await tapSize("fit");
			await settle();
			expect(await fontSize()).toBe(small);
			expect(await saved()).toBe("fit");

			// The columns grow: the text goes under 8 and still fits.
			terminals.resize(id, 200, 30);
			bridge!.resized(id);
			await phone!.until(`document.querySelectorAll(".xterm-rows > div").length === 30 && parseFloat(getComputedStyle(document.querySelector(".xterm-rows")).fontSize) < ${small}`, "the text got smaller for 200 columns");
			await phone!.until(fitsPane, "200 columns fit the pane");
			expect(await fontSize()).toBeLessThan(8);
			await phone!.until(`document.querySelector("[data-text-size=smaller]").disabled`, "Smaller went off under 8px");

			// Turned, the pane is wider: the text is bigger and still fits.
			const upright = await fontSize();
			await phone!.turn("sideways");
			await phone!.until(`parseFloat(getComputedStyle(document.querySelector(".xterm-rows")).fontSize) > ${upright}`, "the text grew for the wider pane");
			await phone!.until(fitsPane, "200 columns fit the sideways pane");
			await phone!.turn("upright");
			await phone!.until(`parseFloat(getComputedStyle(document.querySelector(".xterm-rows")).fontSize) <= ${upright}`, "the text shrank again");
			await phone!.until(fitsPane, "200 columns fit again upright");

			// Bigger from a fit size under 8 goes to 8, and leaves the mode.
			await tapSize("bigger");
			await shows("8px");
			expect(await phone!.evaluate(`document.querySelector("[data-text-size=fit]").getAttribute("aria-pressed")`)).toBe("false");
			expect(await saved()).toBe("8");
			await tapSize("fit");
			await phone!.until(fitsPane, "fit again");

			// Back and into the session again, and a reload of the page: the choice is kept.
			await phone!.tap(`button[aria-label^="Back to"]`);
			await onScreen("worktree");
			await phone!.tap(`[data-session="${id}"]`);
			await onScreen("terminal");
			await phone!.until(fitsPane, "the reopened session fit");
			await openRow();
			expect(await phone!.evaluate(`document.querySelector("[data-text-size=fit]").getAttribute("aria-pressed")`)).toBe("true");
			await reloaded();
			// The page comes back to the session by itself (issue 911).
			await phone!.until(`document.querySelector("[data-screen=terminal][data-session='${id}']")`, "the session showed again");
			await phone!.until(fitsPane, "the reloaded page fit");
			await openRow();
			expect(await phone!.evaluate(`document.querySelector("[data-text-size=fit]").getAttribute("aria-pressed")`)).toBe("true");
			expect(await saved()).toBe("fit");
		});

		test("sideways, no text size or fit changes the pseudo terminal's size", async () => {
			const { id, standIn } = await openOwn(60);
			const { link } = startBridge();
			await openAgent(link, {}, id);
			await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
			await phone!.turn("sideways");
			for (let round = 0; round < 300 && terminals.size(id)!.cols <= 60; round += 1) await Bun.sleep(20);
			expect(terminals.size(id)!.cols).toBeGreaterThan(60);
			await settle();
			// The redraw as the phone opened the session is over: the stand-in never draws again, so it takes the longest.
			await Bun.sleep(REDRAW_LIMIT_MILLISECONDS);
			const lent = terminals.size(id)!;
			const sized = standIn.sizes.length;
			await openRow();
			for (const which of ["bigger", "bigger", "smaller", "fit", "bigger", "smaller", "smaller"] as const) {
				await tapSize(which);
				await settle();
			}
			await tapSize("fit");
			await phone!.until(`document.querySelector("[data-text-size=fit]").getAttribute("aria-pressed") === "true"`, "fit was held");
			await settle();
			expect(terminals.size(id)).toEqual(lent);
			expect(standIn.sizes.length).toBe(sized);
			// The page asks again whenever it comes back to the front: at any text size it asks for the columns that fit at 12px.
			await phone!.evaluate(`window.dispatchEvent(new Event("pagehide"))`);
			for (let round = 0; round < 300 && terminals.size(id)!.cols > 60; round += 1) await Bun.sleep(20);
			expect(terminals.size(id)!.cols).toBe(60);
			await phone!.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
			for (let round = 0; round < 300 && terminals.size(id)!.cols <= 60; round += 1) await Bun.sleep(20);
			await settle();
			expect(terminals.size(id)).toEqual(lent);
			// The engine's allowlist has no way to resize, so the page cannot ask.
			expect(await phone!.evaluate<string[]>(`window.sentFrames.filter(frame => frame.includes("resizeTerminal"))`)).toEqual([]);
		});

		test("the columns lent sideways are the same whatever size the phone had kept: 12, 8, 23 or fit", async () => {
			const lentAt: Record<string, number> = {};
			for (const saved of ["12", "8", "23", "fit"]) {
				const { id } = await openOwn(60);
				const { link } = startBridge();
				await openAgent(link, { textSize: saved }, id);
				await phone!.until(`!document.querySelector(".stop").disabled`, "the keys turned on");
				await phone!.turn("sideways");
				for (let round = 0; round < 300 && terminals.size(id)!.cols <= 60; round += 1) await Bun.sleep(20);
				await settle();
				lentAt[saved] = terminals.size(id)!.cols;
				await phone!.close();
				phone = null;
				bridge?.stop();
				bridge = null;
			}
			expect(lentAt["8"]).toBeGreaterThan(60);
			expect(lentAt).toEqual({ "12": lentAt["12"]!, "8": lentAt["12"]!, "23": lentAt["12"]!, fit: lentAt["12"]! });
		});

		test("the last lines stay in view after Bigger while following, and a place scrolled up to stays about the same", async () => {
			const { id } = await openOwn(60, 80);
			const { link } = startBridge();
			await openAgent(link, {}, id);
			await showing("line-80-");
			await openRow();
			const lastInView = `(() => {
				const pane = document.querySelector(".terminal-pane").getBoundingClientRect();
				const rows = [...document.querySelectorAll(".xterm-rows > div")].filter(row => row.textContent.trim() !== "");
				const last = rows.at(-1).getBoundingClientRect();
				return last.top >= pane.top - 1 && last.bottom <= pane.bottom + 1;
			})()`;
			await phone!.until(lastInView, "the last lines were in view");
			await tapSize("bigger");
			await tapSize("bigger");
			await shows("14px");
			await phone!.until(lastInView, "the last lines stayed in view after Bigger");
			await tapSize("smaller");
			await shows("13px");
			await phone!.until(lastInView, "the last lines stayed in view after Smaller");

			// Scrolled up to row 5 at the top: after Bigger, row 5 is still about the top.
			const topRow = `(() => {
				const pane = document.querySelector(".terminal-pane");
				const height = document.querySelector(".xterm-rows > div").getBoundingClientRect().height;
				const screen = document.querySelector(".xterm-screen").getBoundingClientRect();
				return (pane.scrollTop - (screen.top - pane.getBoundingClientRect().top + pane.scrollTop)) / height;
			})()`;
			await phone!.evaluate(`(() => { const pane = document.querySelector(".terminal-pane"); const height = document.querySelector(".xterm-rows > div").getBoundingClientRect().height; pane.scrollTop = 5 * height + 8; })()`);
			await settle();
			const before = await phone!.evaluate<number>(topRow);
			await tapSize("bigger");
			await tapSize("bigger");
			await shows("15px");
			await settle();
			expect(Math.abs((await phone!.evaluate<number>(topRow)) - before)).toBeLessThan(1.5);
		});
	});
});
