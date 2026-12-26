import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { type PhoneBridge, startPhoneBridge } from "../src/bun/phone-bridge";
import { createPhonePairing } from "../src/bun/phone-pairing";
import type { PseudoTerminal } from "../src/bun/pseudo-terminal";
import { type TerminalSessions, createTerminalSessions } from "../src/bun/terminals";
import { ANSWER_NEW_MILLISECONDS } from "../src/phone/answer-buttons";
import type { Repository, Worktree } from "../src/shared/model";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { quietTable } from "./support/phone-page";

/*
 * The answer buttons (issue 1163), in headless Chrome at a phone's size: the phone page as it ships, over the real
 * bridge and the main process's own terminal sessions, with a stand-in pseudo terminal that prints prompts recorded
 * from the real Claude Code (tests/fixtures/agent-questions) and keeps what it is typed.
 */

setDefaultTimeout(90_000);

const projectRoot = resolve(import.meta.dirname, "..");
let root: string;
let pageFolder: string;
let repository: Repository;
let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;
let terminals: TerminalSessions | null = null;
let stores = 0;

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-answer-")));
	pageFolder = join(root, "page");
	await build({ configFile: join(projectRoot, "vite.phone.config.ts"), logLevel: "silent", build: { outDir: pageFolder, emptyOutDir: true } });
	const path = join(root, "sample");
	mkdirSync(path);
	mkdirSync(join(root, "bin"));
	// Only found on PATH: the stand-in terminal starts nothing.
	writeFileSync(join(root, "bin", "claude"), "#!/bin/sh\n");
	chmodSync(join(root, "bin", "claude"), 0o755);
	const worktree: Worktree = {
		id: `id:${path}`, path, canonicalPath: path, branch: "main", head: "abc", primary: true, detached: false, locked: false, prunable: false, pathExists: true,
		changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
	};
	repository = { path, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null, worktrees: [worktree] };
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

afterEach(async () => {
	await phone?.close();
	phone = null;
	bridge?.stop();
	bridge = null;
	terminals?.killAll();
	terminals = null;
});

/** A recorded screen as the bytes that draw it, with the cursor where it was. */
function recorded(name: string): string {
	const { screen, cursor: [x, y] } = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", "agent-questions", `${name}.json`), "utf8")) as { screen: string[]; cursor: [number, number] };
	return `\x1b[2J\x1b[H${screen.map(row => row.trimEnd()).join("\r\n")}\x1b[${y + 1};${x + 1}H`;
}
const report = (state: string) => `\x1b]7501;app=claude-code:${state}\x07`;

/** The desktop, with Claude Code running in the worktree, what it is typed, and a way to make it print. */
async function desktop() {
	const typed: string[] = [];
	let print = (_data: string) => {};
	const sessions = terminals = createTerminalSessions({
		findRepository: async path => path === repository.path ? repository : null,
		agents: async () => [{ name: "Claude Code", command: "claude" }],
		onOutput: () => {},
		onPart: part => bridge?.output(part),
		onChange: change => bridge?.send("terminalChanged", change),
		environment: { ...process.env, PATH: `${join(root, "bin")}:${process.env["PATH"]}` },
		startTerminal(options): PseudoTerminal {
			print = data => options.data(data);
			const { promise, resolve: finish } = Promise.withResolvers<void>();
			let ended = false;
			const end = () => {
				ended = true;
				finish();
			};
			return { pid: 0, ended: () => ended ? { exitCode: 0, signal: null } : null, exited: promise, drained: promise, write: data => void typed.push(data), resize: () => {}, close: end, kill: end };
		},
		closeMilliseconds: 100,
		undrawnLimit: 1,
		flushMilliseconds: 5,
	});
	const opened = await sessions.open({ repository: repository.path, worktree: repository.path, cols: 80, rows: 30, agent: "Claude Code" });
	if (opened.outcome !== "opened") throw new Error(`The agent did not open: ${JSON.stringify(opened)}`);
	const folder = join(root, `store-${stores += 1}`);
	mkdirSync(folder);
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: 0, pageFolder, log: () => {},
		handlers: quietTable({
			shown: { list: async () => [repository], reload: async () => repository },
			repositories: { includes: async path => path === repository.path },
			terminals: { list: () => sessions.list(), read: id => sessions.read(id), write: (id, data) => sessions.write(id, data), answer: request => sessions.answer(request), open: request => sessions.open(request), close: id => sessions.close(id) },
		}),
		terminals: { snapshot: id => sessions.read(id), size: id => sessions.size(id), unsupported: sessions.unsupported(), redraw: id => sessions.redraw(id), graphemes: () => false, lend: () => {} },
		pairing: createPhonePairing({ file: join(folder, "phone.json"), desktopName: "Test desktop" }),
	});
	return { session: opened.session, typed, print: (data: string) => print(data) };
}

const screen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);
const labels = () => phone!.evaluate<string[]>(`[...document.querySelectorAll(".answer-words > span:first-child")].map(each => each.textContent)`);
const buttons = (count: number) => phone!.until(`document.querySelectorAll("[data-answer]").length === ${count}`, `${count} answers showed`);
const showing = (text: string) => phone!.until(`(document.querySelector(".xterm-rows")?.textContent ?? "").includes(${JSON.stringify(text)})`, `the terminal showed ${text}`);
/** A question that just showed takes no tap yet. */
const settled = () => Bun.sleep(ANSWER_NEW_MILLISECONDS + 100);

/** Answers that a finger would miss, or that are out of reach, and whether the page itself moves. */
const PROBLEMS = `(() => {
	const list = document.querySelector(".answers");
	const small = [...list.querySelectorAll("button")].filter(each => {
		each.scrollIntoView({ block: "nearest" });
		const box = each.getBoundingClientRect();
		return box.height < 43.5 || box.width < 43.5 || box.left < 0 || box.right > innerWidth || each.scrollWidth > each.clientWidth;
	}).map(each => each.textContent);
	const terminal = document.querySelector(".terminal-host").getBoundingClientRect().height;
	const page = document.scrollingElement;
	return [...small, ...(terminal < 60 ? ["the terminal has " + terminal + " pixels"] : []), ...(page.scrollHeight > innerHeight || page.scrollWidth > innerWidth ? ["the page scrolls"] : [])];
})()`;

async function toSettingsAndOn(): Promise<void> {
	await phone!.tap("[data-open=settings]");
	await screen("settings");
	expect(await phone!.evaluate(`document.querySelector("[data-answers]").dataset.answers`)).toBe("off");
	await phone!.tap("[data-answers] button");
	await phone!.until(`document.querySelector("[data-answers=on]")`, "the switch turned on");
	await phone!.tap("button[aria-label=Back]");
	await screen("workspace");
}

/** The page, paired, on Workspace. */
async function pair(): Promise<void> {
	phone = await openPhonePage(bridge!.newOffer().link);
	await screen("confirm");
	await phone.tap(".button-main");
	await screen("workspace");
}

async function openSession(path: string, id: string): Promise<void> {
	await phone!.until(`document.querySelector(${JSON.stringify(`button[data-path="${path}"]`)})`, "the worktree showed");
	await phone!.tap(`button[data-path="${path}"]`);
	await screen("worktree");
	await phone!.until(`document.querySelector(${JSON.stringify(`[data-session="${id}"]`)})`, "the session showed");
	await phone!.tap(`[data-session="${id}"]`);
	await screen("terminal");
}

describe.skipIf(browserPath === null)("the answers of an agent's question", () => {
	test("nothing shows with the switch off", async () => {
		const { session, print } = await desktop();
		print(recorded("claude-permission") + report("state=blocked:kind=permission"));
		await pair();
		await openSession(repository.path, session.id);
		await showing("Do you want to proceed?");
		await settled();
		expect(await phone!.evaluate(`document.querySelector(".answers, .answer-note")`)).toBeNull();
	});

	test("show while it waits, fit a finger both ways, and one tap types the digit once", async () => {
		const { session, typed, print } = await desktop();
		await pair();
		await toSettingsAndOn();
		await openSession(repository.path, session.id);
		print(recorded("claude-permission"));
		await showing("Do you want to proceed?");
		// The agent has not said that it waits.
		expect(await labels()).toEqual([]);
		print(report("state=blocked:kind=permission"));
		await buttons(4);
		expect((await labels())[3]).toBe("No");
		for (const way of ["sideways", "upright"] as const) {
			await phone!.turn(way);
			expect(await phone!.evaluate<string[]>(PROBLEMS)).toEqual([]);
		}
		await settled();
		await phone!.tap("[data-answer='4']");
		await buttons(0);
		expect(typed).toEqual(["4"]);

		// Claude Code says nothing new between two questions: the next one shows once it is drawn.
		print(recorded("claude-questions-first"));
		await phone!.until(`document.querySelector("[data-answer='1']")?.textContent.includes("Blue")`, "the next question showed");
		// Answered on the desktop.
		print(`\x1b[2J\x1b[HGoing on${report("state=working")}`);
		await buttons(0);
		expect(typed).toEqual(["4"]);
	});

	test("stay beside words not sent yet (issue 1165), sideways with the keyboard up too, and an answer leaves the words", async () => {
		const { session, typed, print } = await desktop();
		await pair();
		await toSettingsAndOn();
		await phone!.evaluate(`localStorage.setItem("timber-phone-terminal-keep-typing", "on"); localStorage.setItem("timber-phone-kept-typing:${session.id}", JSON.stringify({ text: "and add a test", at: Date.now() }))`);
		await openSession(repository.path, session.id);
		print(recorded("claude-permission") + report("state=blocked:kind=permission"));
		await buttons(4);
		await phone!.until(`document.querySelector("[data-kept=send]")`, "Send showed");
		await phone!.turn("sideways");
		await phone!.keyboard(200);
		await phone!.until(`document.querySelector("[data-screen=terminal]").dataset.keyboard === "open"`, "the page saw the keyboard");
		await phone!.until(`document.querySelector(".key-bar").getBoundingClientRect().bottom <= visualViewport.height && document.querySelector(".terminal-pane").getBoundingClientRect().height > 0`, "the keys were over the keyboard, under a part of the terminal");
		await phone!.keyboard(0);
		await phone!.turn("upright");
		await settled();
		await phone!.tap("[data-answer='4']");
		await buttons(0);
		expect([typed, await phone!.evaluate(`document.querySelector(".kept-words").textContent`)]).toEqual([["4"], "and add a test"]);
	});

	test("the demo shows one, which goes on once it is answered", async () => {
		await desktop();
		phone = await openPhonePage(`http://127.0.0.1:${bridge!.port}/`);
		await screen("welcome");
		await phone.tap(".button-second");
		await screen("workspace");
		await toSettingsAndOn();
		const session = `[...document.querySelectorAll("[data-session]")].find(each => each.textContent.includes("Tests"))`;
		await phone.tap(`button[data-path="/work/timber-worktrees/fix-macos-portability"]`);
		await phone.until(session, "the Tests session showed");
		await phone.tap(`[data-session="${await phone.evaluate<string>(`${session}.dataset.session`)}"]`);
		await screen("terminal");
		await buttons(3);
		await settled();
		await phone.tap("[data-answer='1']");
		await showing("Answered with 1.");
		await buttons(0);
	});
});
