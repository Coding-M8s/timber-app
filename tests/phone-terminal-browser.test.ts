import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { type PhoneBridge, startPhoneBridge } from "../src/bun/phone-bridge";
import { phoneHandlers } from "../src/bun/phone-handlers";
import { type PhonePairing, createPhonePairing } from "../src/bun/phone-pairing";
import type { PseudoTerminal, StartPseudoTerminal } from "../src/bun/pseudo-terminal";
import { type TerminalSessions, createTerminalSessions } from "../src/bun/terminals";
import type { Repository, Worktree } from "../src/shared/model";
import type { TerminalOutput } from "../src/shared/terminal";
import { SESSION_CLOSED_NOTE } from "../src/phone/phone-format";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { noFileChanges, noSyncSources, otherReads } from "./support/phone";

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
		resize: (cols, rows) => void standIn.sizes.push({ cols, rows }),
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

let stores = 0;
/** The bridge as the main process starts it, over the terminal sessions, on a port and pairing it may reuse. */
function startBridge(options: { port?: number; pairing?: PhonePairing } = {}) {
	if (options.pairing === undefined) mkdirSync(join(root, `store-${stores += 1}`));
	const pairing = options.pairing ?? createPhonePairing({ file: join(root, `store-${stores}`, "phone.json"), desktopName: "Test desktop" });
	bridge = startPhoneBridge({
		host: "127.0.0.1",
		port: options.port ?? 0,
		pageFolder,
		handlers: phoneHandlers({
			listRepositories: async () => [repository],
			listTerminals: () => terminals.list(),
			listSidebarTags: () => otherReads.listSidebarTags(undefined),
			listTags: () => otherReads.listTags(undefined),
			includes: async path => path === repository.path,
			loadRepository: async () => repository,
			fileChanges: noFileChanges,
			terminals,
			...noSyncSources,
		}),
		terminals: {
			snapshot: id => terminals.read(id), size: id => terminals.size(id), unsupported: terminals.unsupported(),
			// As the main process wires it: the session's record carries the lent columns, and the phones hear the size.
			lend: (id, cols) => {
				terminals.lend(id, cols);
				bridge?.resized(id);
			},
		},
		log: () => {},
		pairing,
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
	settings?: { whenQuiet: "send" | "keep"; quietSeconds: number } | null;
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
		start() { this.calls.push("start"); }
		abort() { this.calls.push("abort"); }
	};
	window.fire = (kind, detail) => {
		const recognizer = window.recognizers[window.recognizers.length - 1];
		if (kind === "result") {
			const results = detail.map(([transcript, isFinal]) => Object.assign([{ transcript, confidence: 0.9 }], { isFinal }));
			recognizer.onresult?.({ results, resultIndex: 0 });
		} else if (kind === "error") recognizer.onerror?.({ error: detail });
		else recognizer.onend?.();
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
	phone = await openPhonePage(link, { before: FAKE_RECOGNIZER + settingsScript(settings) + textSizeScript(options.textSize), ...(flags === undefined ? {} : { flags }) });
	await onScreen("confirm");
	await phone.tap(".button-main");
	await onScreen("workspace");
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

		// Nothing the phone did changed the pseudo terminal's size.
		expect(agent().sizes).toEqual([]);
		expect(terminals.size(agentId)).toEqual({ cols: 100, rows: 30 });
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
			expect(standIn.sizes).toEqual([]);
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
			// What the stand-in was sized to never passed the window's rows.
			expect(standIn.sizes.every(size => size.rows === 30)).toBe(true);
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
			expect(await mic()).toEqual(["Stop dictating", "true", "mic"]);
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
			await pairToWorkspace(`http://${named}/#${offer}`, { flags: ["--host-resolver-rules=MAP timber.test 127.0.0.1"] });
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
			expect(await phone!.evaluate(`document.querySelectorAll(".input-row button").length`)).toBe(1);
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
			expect(standIn.sizes).toEqual([]);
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
			await phone!.evaluate(`location.reload()`);
			await onScreen("workspace");
			const row = `button[data-path="${repository.worktrees[1]!.path}"]`;
			await phone!.until(`document.querySelector(${JSON.stringify(row)})`, "the worktrees showed");
			await phone!.tap(row);
			await onScreen("worktree");
			await phone!.until(`document.querySelector("[data-session]")`, "the sessions showed");
			await phone!.tap(`[data-session="${id}"]`);
			await onScreen("terminal");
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
