import { afterAll, afterEach, beforeAll, expect, setDefaultTimeout } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type PhoneBridge, startPhoneBridge } from "../../src/bun/phone-bridge";
import { type PhonePairing, createPhonePairing } from "../../src/bun/phone-pairing";
import { createPhoneUploads } from "../../src/bun/phone-uploads";
import type { StartPseudoTerminal } from "../../src/bun/pseudo-terminal";
import { type TerminalSessions } from "../../src/bun/terminals";
import type { Repository } from "../../src/shared/model";
import { type PhonePage, openPhonePage } from "./browser";
import { sampleBridgeParts, sampleFolder, sampleSessions, standInEnd } from "./phone-one-session";
import { phonePageFolder } from "./phone-page-build";

/*
 * What the tests of typing straight into the phone's terminal share (issues 949, 1158, and 1165): the phone page as it
 * ships, over the real bridge and terminal sessions with a stand-in pseudo terminal that records what is typed and
 * shows it. Chrome's own input method and key events stand in for a phone's keyboard. What a real one does is not
 * tried here. The tests are three files (phone-direct-typing, phone-key-row, and phone-kept-typing), so a change can
 * run one part of them (issue 1507).
 */

export const LINK = "https://example.com/a";
let root: string;
let pageFolder: string;
export let repository: Repository;
let terminals: TerminalSessions;
export let agentId: string;
export let shellId: string;
/** What each session was typed, by the order they were started: the agent, then the shell. */
export const typed: string[][] = [];

const standInTerminal: StartPseudoTerminal = options => {
	const { ended, exited, end } = standInEnd();
	const mine: string[] = [];
	typed.push(mine);
	setTimeout(() => options.data(`\x1b[?2004hready ${LINK}\r\n`), 5);
	return {
		pid: 0, ended, exited, drained: exited, resize: () => {}, close: end, kill: end,
		write(data) {
			mine.push(data);
			// Shown as a line editor would show plain letters.
			options.data(data.replace(/\x1b\[20[01]~/g, "").replace(/[^\x20-\x7e]/g, ""));
		},
	};
};

export let bridge: PhoneBridge | null = null;
export let phone: PhonePage | null = null;

/** Makes this page the one the helpers look at and the one closed after the test. */
export function usePhone(page: PhonePage): PhonePage {
	phone = page;
	return page;
}
/** While set, each part of a file waits here, so a test can look at an upload that is going on. */
let partHeld: (() => void) | null = null;
export function holdParts(held: () => void): void {
	partHeld = held;
}
/** Whether the desktop says that the session hides what is typed. */
let hides = false;
export function hideInput(): void {
	hides = true;
}
/** How often a page asked it. */
export let hiddenAsked = 0;

/** The sessions and the cleanup of one test file. Each file calls it once, at its top. */
export function setUpDirectTyping(): void {
	setDefaultTimeout(60_000);

	beforeAll(async () => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-direct-")));
		pageFolder = await phonePageFolder();
		repository = sampleFolder(root);
		terminals = sampleSessions(repository, () => bridge, { agents: async () => [{ name: "Prober", command: "bun" }], startTerminal: standInTerminal });
		const open = async (more: { agent?: string }) => {
			const opened = await terminals.open({ repository: repository.path, worktree: repository.path, cols: 100, rows: 30, ...more });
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
}

let stores = 0;
export function startBridge(options: { port?: number; pairing?: PhonePairing } = {}) {
	const store = join(root, `store-${stores += 1}`);
	mkdirSync(store);
	const pairing = options.pairing ?? createPhonePairing({ file: join(store, "phone.json"), desktopName: "Test desktop" });
	const uploads = createPhoneUploads({ folder: join(root, "phone-uploads"), deliver: (session, paths, text, enter) => terminals.sendAttachments(session, paths, text, enter) });
	const parts = sampleBridgeParts(repository, terminals);
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: options.port ?? 0, pageFolder, pairing, log: () => {},
		uploads: {
			...uploads,
			part(...given) {
				partHeld?.();
				uploads.part(...given);
			},
		},
		handlers: parts.handlers,
		terminals: { ...parts.terminals, hidesInput: async () => {
			hiddenAsked += 1;
			return hides;
		} },
	});
	return { port: bridge.port, pairing, link: bridge.newOffer().link };
}

/** The page's own recognizer, and the clipboard, which a test fills. */
export const STAND_INS = `
	window.webkitSpeechRecognition = window.SpeechRecognition = class { constructor() { window.recognizer = this; } start() {} abort() {} };
	window.say = words => window.recognizer.onresult({ results: [Object.assign([{ transcript: words }], { isFinal: true })] });
	Object.defineProperty(navigator, "clipboard", { value: { readText: async () => { if (window.clipboardText === undefined) throw new Error("no"); return window.clipboardText; } } });`;

export const onScreen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);

export async function openSession(link: string, session: string, before = ""): Promise<void> {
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

export const keysOn = () => phone!.until(`document.querySelector(".stop:not(:disabled)")`, "the keys turned on");
export const hasKeyboard = () => phone!.evaluate<boolean>(`document.activeElement?.id === "terminal-typing"`);

/** Where the terminal shows `text`, in the middle of its first letter, or an empty place over all of it: a short screen stands low in the pane (issue 1191). */
export const placeOf = (text: string | null) => phone!.evaluate<{ x: number; y: number }>(`(() => {
	const pane = document.querySelector(".terminal-pane").getBoundingClientRect();
	const screen = document.querySelector(".xterm-screen").getBoundingClientRect();
	const rows = [...document.querySelectorAll(".xterm-rows > div")];
	const at = ${text === null ? "{ top: pane.top + 40, height: 0 }" : `rows.find(each => each.textContent.includes(${JSON.stringify(text)})).getBoundingClientRect()`};
	const column = ${text === null ? 10 : `rows.find(each => each.textContent.includes(${JSON.stringify(text)})).textContent.indexOf(${JSON.stringify(text)})`} + 0.5;
	return { x: Math.max(pane.left, screen.left) + column * screen.width / 100, y: at.top + at.height / 2 };
})()`);

/** A quick tap of a finger on the terminal. */
export async function tapAt(at: { x: number; y: number }): Promise<void> {
	await phone!.finger.down(at);
	await phone!.finger.up();
}

/** Waits until a session was typed exactly these writes. */
export async function wrote(which: 0 | 1, ...writes: string[]): Promise<void> {
	for (let round = 0; round < 300 && typed[which]!.length < writes.length; round += 1) await Bun.sleep(20);
	expect(typed[which]).toEqual(writes);
}
