import { afterAll, afterEach, beforeAll, setDefaultTimeout } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { type PhoneBridge, startPhoneBridge } from "../../src/bun/phone-bridge";
import { createPhonePairing } from "../../src/bun/phone-pairing";
import { type StartPseudoTerminal } from "../../src/bun/pseudo-terminal";
import { type TerminalSessions } from "../../src/bun/terminals";
import { type Repository } from "../../src/shared/model";
import { type PhonePage, openPhonePage } from "./browser";
import { sampleBridgeParts, sampleFolder, sampleSessions, standInEnd } from "./phone-one-session";
import { phonePageFolder } from "./phone-page-build";

/*
 * What the tests of fingers on the phone's terminal share (issues 954 and 1160): real touches on the phone page as it
 * ships, over the real bridge and a terminal session with a stand-in pseudo terminal. Chrome pinches the page itself
 * here, as a phone's browser does, so what is left to it shows in `visualViewport.scale`. What an iPhone does is not
 * tried here. The tests are two files (phone-pinch and phone-swipe), so a change can run one part of them (issue 1507).
 */

/** Every size the desktop's pseudo terminal was given. */
export const sizes: { cols: number; rows: number }[] = [];

let root: string;
let pageFolder: string;
let repository: Repository;
export let terminals: TerminalSessions;
export let session: string;
let pinchSession: string;

/** Prints in the session opened last. */
export let print: (text: string) => void;

/** Everything written to the pseudo terminals. */
export const written: string[] = [];

export let bridge: PhoneBridge | null = null;
export let phone: PhonePage | null = null;

/** Makes this session the one `openTerminal` goes into, until the test ends. */
export function useSession(id: string): void {
	session = id;
}

const standInTerminal: StartPseudoTerminal = options => {
	const { ended, exited, end } = standInEnd();
	print = text => options.data(text);
	setTimeout(() => options.data(Array.from({ length: 29 }, (_, line) => `row-${line} ${"wide ".repeat(18)}\r\n`).join("") + "ready"), 5);
	return { pid: 0, ended, exited, drained: exited, resize: (cols, rows) => void sizes.push({ cols, rows }), close: end, kill: end, write: data => void written.push(String(data)) };
};

/** A shell, or with `agent` that row of the agents. */
export async function openSession(agent?: "Claude Code"): Promise<string> {
	const opened = await terminals.open({ repository: repository.path, worktree: repository.path, cols: 100, rows: 30, ...(agent === undefined ? {} : { agent }) });
	if (opened.outcome !== "opened") throw new Error(`The session did not open: ${opened.outcome}`);
	return opened.session.id;
}

const onScreen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);

/** The Workspace of a page just paired, with `before` run first in it. */
export async function openWorkspace(before: string): Promise<void> {
	const store = mkdtempSync(join(root, "store-"));
	bridge?.stop();
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: 0, pageFolder, pairing: createPhonePairing({ file: join(store, "phone.json"), desktopName: "Test desktop" }), log: () => {},
		...sampleBridgeParts(repository, terminals),
	});
	phone = await openPhonePage(bridge.newOffer().link, { before });
	await onScreen("confirm");
	await phone.tap(".button-main");
	await onScreen("workspace");
	await phone.until(`document.querySelector(${JSON.stringify(ROW())})`, "the worktree showed");
}

const ROW = () => `button[data-path="${repository.path}"]`;

/** Into the terminal by clicks, which land also while the page is zoomed. */
export async function openTerminal(shows = "ready"): Promise<void> {
	const click = (selector: string) => phone!.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
	await click(ROW());
	await onScreen("worktree");
	await phone!.until(`document.querySelector('[data-session="${session}"]')`, "the session showed");
	await click(`[data-session="${session}"]`);
	await onScreen("terminal");
	await phone!.until(`document.querySelector(".xterm-rows")?.textContent.includes(${JSON.stringify(shows)})`, "the terminal was drawn");
}

export const MIDDLE = { x: 195, y: 400 };
export const frames = () => phone!.evaluate(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))))`);

export async function pinch(from: number, to: number, at = MIDDLE): Promise<void> {
	await phone!.pinch(at, from, to);
	await phone!.finger.up();
	await frames();
}

/**
 * Watches for the redraw a pinch ends with (issue 1329): called before the pinch, and its answer awaited after it. The
 * new size wraps the lines anew, so xterm's rows come to hold other text, in a later frame and with the place put back
 * by then. Waiting a few frames does not wait for that: a read of the rows then finds the old drawing.
 */
export async function watchRedraw(): Promise<() => Promise<void>> {
	await phone!.evaluate(`void (() => {
		window.redrawn = false;
		const rows = document.querySelector(".xterm-rows");
		const drawn = () => [...rows.children].map(row => row.textContent).join("\\n").trimEnd();
		const before = drawn();
		new MutationObserver((_, watcher) => {
			const now = drawn();
			if (now === "" || now === before) return;
			window.redrawn = true;
			watcher.disconnect();
		}).observe(rows, { childList: true, subtree: true });
	})()`);
	return async () => {
		await phone!.until(`window.redrawn`, "the terminal was drawn again");
		await frames();
	};
}

/** A pinch, and the redraw it ends with. */
export async function pinchRedraws(from: number, to: number): Promise<void> {
	const redrawn = await watchRedraw();
	await pinch(from, to);
	await redrawn();
}

/** The setup and cleanup of one test file. Each file calls it once, at its top. */
export function setUpPhonePinch(): void {
	setDefaultTimeout(60_000);

	beforeAll(async () => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-pinch-")));
		pageFolder = await phonePageFolder();
		repository = sampleFolder(root);
		// Only found on PATH: the stand-in terminal starts nothing.
		const bin = join(root, "bin");
		mkdirSync(bin);
		writeFileSync(join(bin, "claude"), "#!/bin/sh\n");
		chmodSync(join(bin, "claude"), 0o755);
		terminals = sampleSessions(repository, () => bridge, { agents: async () => [{ name: "Claude Code", command: "claude" }], environment: { ...process.env, PATH: `${bin}${delimiter}${process.env["PATH"]}` }, startTerminal: standInTerminal });
		pinchSession = session = await openSession();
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
		written.length = 0;
		session = pinchSession;
	});
}
