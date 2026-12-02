import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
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
		terminals: { snapshot: id => terminals.read(id), size: id => terminals.size(id), unsupported: terminals.unsupported() },
		log: () => {},
		pairing,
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

/** Pair, open the linked worktree, and tap the agent's session. */
async function openAgent(link: string): Promise<void> {
	phone = await openPhonePage(link);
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
		expect(await phone!.evaluate(`[...document.querySelectorAll(".key, .stop, .enter, #terminal-field")].every(control => control.disabled)`)).toBe(true);

		await terminals.close(shell.session.id);
		await onScreen("worktree");
		// The note comes with the effect that sees the session gone, a render after the list shows.
		await phone!.until(`document.querySelector(".note")?.textContent === ${JSON.stringify(SESSION_CLOSED_NOTE)}`, "the worktree said the session closed");
	});
});
