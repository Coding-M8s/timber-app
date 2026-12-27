import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { type PhoneBridge, startPhoneBridge } from "../src/bun/phone-bridge";
import { createPhonePairing } from "../src/bun/phone-pairing";
import type { PseudoTerminal } from "../src/bun/pseudo-terminal";
import { type TerminalSessions, createTerminalSessions } from "../src/bun/terminals";
import { ANSWER_NEW_MILLISECONDS } from "../src/shared/answer-question";
import type { Repository, Worktree } from "../src/shared/model";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { quietTable } from "./support/phone-page";

/*
 * Taps on the choices of an agent's question (issue 1209), in headless Chrome at a phone's size: the phone page as it
 * ships, over the real bridge and the main process's own terminal sessions, with a stand-in pseudo terminal that prints
 * prompts recorded from the real Claude Code, keeps what it is typed, and redraws as its program would, mouse and all.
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
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-tap-choice-")));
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

const report = (state: string) => `\x1b]7501;app=claude-code:${state}\x07`;

/** The desktop, with Claude Code running in the worktree, what it is typed, and a way to make it print. `program` draws what a key does. */
async function desktop(program: (data: string) => void = () => {}) {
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
			return { pid: 0, ended: () => ended ? { exitCode: 0, signal: null } : null, exited: promise, drained: promise, write: data => {
				typed.push(data);
				program(data);
			}, resize: () => {}, close: end, kill: end };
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
		terminals: { snapshot: id => sessions.read(id), size: id => sessions.size(id), unsupported: sessions.unsupported(), redraw: id => sessions.redraw(id), graphemes: () => false },
		pairing: createPhonePairing({ file: join(folder, "phone.json"), desktopName: "Test desktop" }),
	});
	return { session: opened.session, typed, print: (data: string) => print(data) };
}

const screen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);
const showing = (text: string) => phone!.until(`(document.querySelector(".xterm-rows")?.textContent ?? "").includes(${JSON.stringify(text)})`, `the terminal showed ${text}`);
/** A question that just showed takes no tap yet. */
const settled = () => Bun.sleep(ANSWER_NEW_MILLISECONDS + 100);

async function toSettingsAndOff(): Promise<void> {
	await phone!.tap("[data-open=settings]");
	await screen("settings");
	expect(await phone!.evaluate(`document.querySelector("[data-answers]").dataset.answers`)).toBe("on");
	await phone!.tap("[data-answers] button");
	await phone!.until(`document.querySelector("[data-answers=off]")`, "the switch turned off");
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

/** The rows of a recorded screen, and where its cursor was. */
interface Drawn {
	screen: string[];
	cursor: [number, number];
}

const recording = (folder: string, name: string): Drawn => JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", folder, `${name}.json`), "utf8")) as Drawn;
const trust = (marked: "no" | "yes") => recording("agent-question-taps", `claude-trust-${marked}`);
const draw = ({ screen: rows, cursor: [x, y] }: Drawn) => `\x1b[2J\x1b[H${rows.map(row => row.trimEnd()).join("\r\n")}\x1b[${y + 1};${x + 1}H`;
const asks = (drawn: Drawn, kind: "permission" | "question") => draw(drawn) + report(`state=blocked:kind=${kind}`);
const GOING_ON = `\x1b[2J\x1b[HGoing on${report("state=working")}`;

/** The recorded question with several answers, with the mark on a row and these boxes ticked: its boxes' rows, then Submit's. */
const MULTI_ROWS = [22, 24, 26, 27];
function multi(mark: number, ticked: readonly number[]): Drawn {
	const rows = [...recording("agent-question-taps", "claude-multi").screen];
	for (const [at, y] of MULTI_ROWS.entries()) {
		rows[y] = `${at === mark ? "  ❯ " : "    "}${rows[y]!.slice(4)}`;
		if (at < 3) rows[y] = rows[y]!.replace(/\[[ ✔]\]/, ticked.includes(at) ? "[✔]" : "[ ]");
	}
	if (mark < 2) return { screen: rows, cursor: [2, MULTI_ROWS[mark]!] };
	// On the typed row its field is open, and on Submit the cursor is out of the way; the foot says so both times.
	const foot = rows.findIndex(row => row.includes("space to toggle"));
	rows[foot] = mark === 2 ? "  enter to confirm · ctrl+g to edit in VS Code · esc to cancel" : rows[foot]!.replace("space to toggle", "enter to confirm");
	return { screen: rows, cursor: mark === 2 ? [11, MULTI_ROWS[2]!] : [0, foot] };
}

/** A program that asks it, and ticks, moves, and sends as Claude Code does. */
function multiProgram(print: () => (data: string) => void) {
	let mark = 0;
	const ticked: number[] = [];
	return (data: string) => {
		if (data === "\x1b[B") mark = Math.min(mark + 1, 3);
		else if (data === "\x1b[A") mark = Math.max(mark - 1, 0);
		else if (data === "\r" && mark === 3) return print()(GOING_ON);
		else if (data === "1" || data === "2") {
			const at = Number(data) - 1;
			if (ticked.includes(at)) ticked.splice(ticked.indexOf(at), 1);
			else ticked.push(at);
		} else return;
		print()(draw(multi(mark, ticked)));
	};
}

/** The point of the page over a word of the terminal. */
async function spot(word: string): Promise<{ x: number; y: number }> {
	const find = `(() => {
		for (const row of document.querySelectorAll(".xterm-rows > div")) {
			const at = row.textContent.replaceAll("\u00a0", " ").indexOf(${JSON.stringify(word)});
			if (at === -1) continue;
			const box = row.getBoundingClientRect();
			const range = document.createRange();
			const walk = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
			let before = 0;
			for (let node = walk.nextNode(); node; node = walk.nextNode()) {
				if (before + node.length > at) {
					range.setStart(node, at - before);
					range.setEnd(node, at - before + 1);
					const letter = range.getBoundingClientRect();
					return { x: letter.left + letter.width / 2, y: box.top + box.height / 2 };
				}
				before += node.length;
			}
		}
		return null;
	})()`;
	await phone!.until(`${find} !== null`, `"${word}" was on the terminal`);
	return (await phone!.evaluate<{ x: number; y: number }>(find));
}

async function touch(at: { x: number; y: number }, held = 0): Promise<void> {
	await phone!.finger.down(at);
	await Bun.sleep(held);
	await phone!.finger.up();
}
const tapOn = async (word: string) => touch(await spot(word));

/** Waits for the keys the program got, and then a while more for one too many. */
async function typedSoon(typed: string[], expected: readonly string[]): Promise<void> {
	const until = Date.now() + 8000;
	while (typed.length < expected.length && Date.now() < until) await Bun.sleep(50);
	await Bun.sleep(300);
	// On a failure, what the screen said tells why a tap did not go.
	expect({ typed, said: typed.length === expected.length ? [] : await phone!.evaluate<string[]>(`window.said ?? []`) }).toEqual({ typed: [...expected], said: [] });
}

/** Keeps every line the screen says about a tap, and when. */
const LISTEN = `(() => {
	window.said = [];
	let last = null;
	new MutationObserver(() => {
		const note = document.querySelector(".answer-note")?.textContent ?? null;
		if (note !== last && note !== null) window.said.push(Math.round(performance.now()) + " " + note);
		last = note;
	}).observe(document.body, { subtree: true, childList: true, characterData: true });
})()`;

/** The page on the session's terminal, with `print` drawn and read. */
async function opened(session: { id: string }, print: (data: string) => void, first: string, shown: string): Promise<void> {
	await pair();
	await openSession(repository.path, session.id);
	print(first);
	await showing(shown);
	await phone!.evaluate(LISTEN);
	await settled();
}

describe.skipIf(browserPath === null)("a tap on a choice of an agent's question", () => {
	test("answers it with one key, with the buttons on or off, and not before the question has shown a while", async () => {
		const { session, typed, print } = await desktop();
		await pair();
		await toSettingsAndOff();
		await openSession(repository.path, session.id);
		print(asks(recording("agent-questions", "claude-permission"), "permission"));
		await showing("Do you want to proceed?");
		await tapOn("4. No");
		await typedSoon(typed, []);
		await settled();
		await tapOn("4. No");
		await tapOn("4. No");
		await typedSoon(typed, ["4"]);
		expect(await phone!.evaluate(`document.querySelector(".answer-note")`)).toBeNull();
		// Answered: nothing more is taken for it.
		await tapOn("1. Yes");
		await typedSoon(typed, ["4"]);
		print(asks(recording("agent-questions", "claude-questions-first"), "question"));
		await showing("Blue");
		await settled();
		await tapOn("2. ");
		await typedSoon(typed, ["4", "2"]);
	});

	test("a swipe, a long press, and a tap beside the choices pick nothing", async () => {
		const { session, typed, print } = await desktop();
		await opened(session, print, "history\r\n".repeat(60) + asks(recording("agent-questions", "claude-permission"), "permission"), "Do you want to proceed?");
		const no = await spot("4. No");
		await phone!.finger.down(no);
		await phone!.finger.move({ x: no.x - 80, y: no.y });
		await phone!.finger.up();
		await touch(await spot("4. No"), 900);
		await tapOn("Do you want to proceed?");
		await typedSoon(typed, []);
		// Read back a little: the choice is elsewhere on the page, and still the one under the finger.
		const before = (await spot("4. No")).y;
		await phone!.finger.down(await spot("Do you want to proceed?"));
		await phone!.finger.move({ x: no.x, y: (await spot("Do you want to proceed?")).y + 40 });
		await Bun.sleep(300);
		await phone!.finger.up();
		await Bun.sleep(600);
		if ((await spot("Do you want to proceed?")).y !== before) await tapOn("1. Yes");
		await typedSoon(typed, ["1"]);
	});

	test("walks to a choice with no number, one key at a time", async () => {
		const { session, typed, print }: Awaited<ReturnType<typeof desktop>> = await desktop(data => {
			if (data === "\x1b[B") print(draw(trust("yes")));
			else if (data === "\r") print(GOING_ON);
		});
		await opened(session, print, asks(trust("no"), "permission"), "I trust this folder");
		await tapOn("I trust this folder");
		await typedSoon(typed, ["\x1b[B", "\r"]);
	});

	test("ticks boxes one after the other, and Submit sends them", async () => {
		let out = (_data: string) => {};
		const { session, typed, print } = await desktop(multiProgram(() => out));
		out = print;
		await opened(session, print, asks(multi(0, []), "question"), "Which files?");
		await tapOn("] One");
		await tapOn("] Two");
		await tapOn("Submit");
		await typedSoon(typed, ["1", "2", "\x1b[B", "\x1b[B", "\x1b[B", "\r"]);
		await showing("Going on");
	});

	test("sends nothing that was still waiting once a box does not tick", async () => {
		const { session, typed, print } = await desktop();
		await opened(session, print, asks(multi(0, []), "question"), "Which files?");
		await tapOn("] One");
		await tapOn("Submit");
		await phone!.until(`document.querySelector(".answer-note")?.textContent.includes("did not show")`, "the screen said why");
		await typedSoon(typed, ["1"]);
	});

	test("opens a typed choice's field with the keyboard, and keeps what is typed until it is open", async () => {
		let row = 0;
		const rows = [23, 25, 27];
		const marked = (at: number): Drawn => {
			const { screen: recorded } = recording("agent-questions", "claude-question");
			const screen = [...recorded];
			for (const [each, y] of rows.entries()) screen[y] = `  ${each === at ? "❯" : " "}${screen[y]!.slice(3)}`;
			return { screen, cursor: [2, rows[at]!] };
		};
		const { session, typed, print }: Awaited<ReturnType<typeof desktop>> = await desktop(data => {
			if (data !== "\x1b[B") return;
			row += 1;
			// Slow enough that a key typed now would get there before the field.
			setTimeout(() => print(row === 2 ? draw(recording("agent-questions", "claude-question-typing")) : draw(marked(row))), 700);
		});
		await opened(session, print, asks(recording("agent-questions", "claude-question"), "question"), "Type something");
		await tapOn("Type something");
		await phone!.type("4");
		expect(typed).not.toContain("4");
		await typedSoon(typed, ["\x1b[B", "\x1b[B", "4"]);
	});

	test("clicks a program that asked for the mouse, where it asks nothing", async () => {
		const { session, typed, print } = await desktop();
		const mouse = "\x1b[?1000h\x1b[?1006h";
		await opened(session, print, `\x1b[2J\x1b[H${mouse}one\r\ntwo\r\nthe menu\r\n\x1b[1;1H`, "the menu");
		await tapOn("menu");
		await typedSoon(typed, ["\x1b[<0;5;3M\x1b[<0;5;3m"]);
		// A question is on the screen, which the agent has not said yet: a click there would answer it.
		print(mouse + draw(recording("agent-questions", "claude-permission")));
		await showing("Do you want to proceed?");
		await tapOn("4. No");
		await tapOn("Do you want to proceed?");
		// And while it says that it waits, whatever the screen shows.
		print(`\x1b[2J\x1b[H${mouse}the menu${report("state=blocked:kind=permission")}`);
		await showing("the menu");
		await settled();
		await tapOn("menu");
		await typedSoon(typed, ["\x1b[<0;5;3M\x1b[<0;5;3m"]);
	});
});
