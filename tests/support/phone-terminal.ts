import { afterAll, afterEach, beforeAll, beforeEach, expect, setDefaultTimeout } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { type PhoneBridge, type PhoneHandlers, startPhoneBridge } from "../../src/bun/phone-bridge";
import type { PhoneClipStore } from "../../src/bun/phone-clips";
import { type PhonePairing, createPhonePairing } from "../../src/bun/phone-pairing";
import type { PseudoTerminal, StartPseudoTerminal } from "../../src/bun/pseudo-terminal";
import { type TerminalSessions, createTerminalSessions } from "../../src/bun/terminals";
import type { DictationSettings } from "../../src/phone/dictation";
import type { Repository, Worktree } from "../../src/shared/model";
import type { TerminalOutput } from "../../src/shared/terminal";
import { type PhonePage, openPhonePage } from "./browser";
import { quietTable } from "./phone-page";

/*
 * Issue 450 end to end: the phone page as it ships, served by the real bridge on 127.0.0.1, over the main process's
 * own terminal sessions with a stand-in pseudo terminal that records what is typed and the sizes it is given, and
 * prints what the test says. The window never acknowledges a draw (`undrawnLimit` 1), so only the phone's own tap
 * carries output, as with a hidden window. The page pairs from an offer link, opens a worktree, taps a session, and
 * types through the key row and the hidden field in headless Chrome at a phone's size.
 * The tests are four files (phone-terminal*-browser.test.ts), so no one file holds a CI shard up on its own.
 */

const projectRoot = resolve(import.meta.dirname, "..", "..");
let root: string;
let pageFolder: string;
export let repository: Repository;
export let terminals: TerminalSessions;
export let agentId: string;
export const windowParts: TerminalOutput[] = [];

/** What each stand-in terminal was typed and sized, and how to make it print or end. */
export interface StandIn {
	typed: string[];
	sizes: { cols: number; rows: number }[];
	/** What it prints each time its size changes, as a full-screen program draws its whole screen, or nothing. */
	draws: string;
	print(text: string): void;
	end(exitCode: number): void;
}
export const standIns: StandIn[] = [];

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

export let bridge: PhoneBridge | null = null;
export let phone: PhonePage | null = null;

export function stopBridge(): void {
	bridge?.stop();
	bridge = null;
}

export async function closePhone(): Promise<void> {
	await phone?.close();
	phone = null;
}

/** The sessions the phone said it showed (issue 827), in order. */
export const seen: string[] = [];

/** The desktop's "Count emoji as agents do" (issue 1124). */
let graphemes = false;
export function setGraphemes(on: boolean): void {
	graphemes = on;
}

let stores = 0;
/** The bridge as the main process starts it, over the terminal sessions, on a port and pairing it may reuse, with any handler a test replaces. */
export function startBridge(options: { port?: number; pairing?: PhonePairing; handlers?: Partial<PhoneHandlers>; clips?: PhoneClipStore } = {}) {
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
		},
		log: () => {},
		pairing,
		...(options.clips === undefined ? {} : { clips: options.clips }),
		onSeen: session => void seen.push(session),
	});
	return { port: bridge.port, pairing, link: bridge.newOffer().link };
}

export const onScreen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);
/** What xterm shows, its rows as text. */
export const shownText = () => phone!.evaluate<string>(`document.querySelector(".xterm-rows")?.textContent ?? ""`);
export const showing = (text: string) => phone!.until(`(document.querySelector(".xterm-rows")?.textContent ?? "").includes(${JSON.stringify(text)})`, `the terminal showed ${text}`);
export const agent = () => standIns[0]!;
/** Give the hidden field the keyboard, by the row's button. */
export const showKeyboard = async () => {
	await phone!.tap(".keyboard-toggle");
	expect(await phone!.evaluate(`document.activeElement?.id`)).toBe("terminal-typing");
};
/** Waits until the stand-in was typed `count` writes in all, and answers them. */
export async function typedUntil(count: number): Promise<string[]> {
	for (let round = 0; round < 200 && agent().typed.length < count; round += 1) await Bun.sleep(10);
	return [...agent().typed];
}

/** What a test sets up before the page's own script: the saved dictation settings, or none, and the address's flags. */
export interface OpenOptions {
	settings?: DictationSettings | null;
	flags?: string[];
	/** The text size the phone has kept, as written in localStorage, set once before the first load only. */
	textSize?: string;
}

/**
 * A stand-in for the browser's speech recognizer, put in before the page's own script in every test of these files, so
 * the real one never starts. Each one made is kept in window.recognizers, with the calls it was given; window.fire
 * answers like the browser does: `results` as array-likes of array-likes with `transcript` and `isFinal`. Like the
 * browser, it says by itself that the microphone is heard after a start, and that it ended after an abort.
 * window.silentStart and window.neverEnds keep those back.
 */
const FAKE_RECOGNIZER = `
	window.recognizers = [];
	// Chrome has its own SpeechRecognition too, which the page prefers, so the stand-in takes both names.
	window.webkitSpeechRecognition = window.SpeechRecognition = class {
		constructor() { this.calls = []; window.recognizers.push(this); }
		start() {
			this.calls.push("start");
			if (window.startThrows) throw new Error("InvalidStateError");
			if (!window.silentStart) setTimeout(() => this.onaudiostart?.(), 0);
		}
		abort() {
			this.calls.push("abort");
			if (window.abortThrows) throw new Error("abort failed");
			if (!window.neverEnds) setTimeout(() => this.onend?.(), 0);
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
export const QUIET = { quietSeconds: 1 } as const;

/** Pair from the link and wait for the Workspace screen, with the stand-in recognizer in. */
export async function pairToWorkspace(link: string, options: OpenOptions = {}): Promise<void> {
	const { settings = QUIET, flags } = options;
	phone = await openPhonePage(link, { before: FAKE_RECOGNIZER + FAKE_MICROPHONE + settingsScript(settings) + textSizeScript(options.textSize), ...(flags === undefined ? {} : { flags }) });
	await onScreen("confirm");
	await phone.tap(".button-main");
	await onScreen("workspace");
}

/** Reload the page, and wait until the old one is gone, so nothing seen after this is the old page's. */
export async function reloaded(): Promise<void> {
	await phone!.evaluate(`window.beforeReload = true; setTimeout(() => location.reload(), 0)`);
	await phone!.until(`window.beforeReload === undefined && document.querySelector("[data-screen]")`, "the page loaded again");
}

/** Open the Settings screen from Workspace's header. */
export async function openSettings(): Promise<void> {
	await phone!.tap("[data-open=settings]");
	await onScreen("settings");
}

/** Pair, open the linked worktree, and tap the agent's session. */
export async function openAgent(link: string, options: OpenOptions = {}, session: string = agentId): Promise<void> {
	await pairToWorkspace(link, options);
	const row = `button[data-path="${repository.worktrees[1]!.path}"]`;
	await phone!.until(`document.querySelector(${JSON.stringify(row)})`, "the worktrees showed");
	await phone!.tap(row);
	await onScreen("worktree");
	await phone!.until(`document.querySelector("[data-session]")`, "the sessions showed");
	await phone!.tap(`[data-session="${session}"]`);
	await onScreen("terminal");
}

/** The page built, the sessions opened, and the cleanup of one test file. Each file calls it once, at its top. */
export function setUpPhoneTerminal(): void {
	setDefaultTimeout(60_000);

	beforeAll(async () => {
		// With one process (test:serial) this module is shared, and the last file's stand-ins are dead.
		standIns.length = 0;
		windowParts.length = 0;
		stores = 0;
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
		await closePhone();
		stopBridge();
	});

	beforeEach(() => {
		seen.length = 0;
		graphemes = false;
	});
}
