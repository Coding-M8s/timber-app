import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { type CrewAsks, createCrewAsks } from "../src/bun/crew";
import { type PhoneBridge, startPhoneBridge } from "../src/bun/phone-bridge";
import { createPhonePairing } from "../src/bun/phone-pairing";
import type { PseudoTerminal } from "../src/bun/pseudo-terminal";
import { type TerminalSessions, createTerminalSessions } from "../src/bun/terminals";
import { CARD_LOST } from "../src/phone/screens/CardQuestions";
import { CREW_LOST } from "../src/phone/crew-answer";
import { ANSWER_NEW_MILLISECONDS, ANSWER_TEXT } from "../src/shared/answer-question";
import { CREW_VARIABLE } from "../src/shared/crew";
import type { Repository, Worktree } from "../src/shared/model";
import { defaultPreferences } from "../src/shared/preferences";
import type { AnswerTerminalRequest, AnswerTerminalResult } from "../src/shared/terminal-answer";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { quietTable } from "./support/phone-page";

/*
 * Answering from the cards of the phone's Orchestration board (issue 1236), in headless Chrome at 390 by 844 and turned
 * to 844 by 390: the phone page as it ships, over the real bridge, the main process's own terminal sessions and crew
 * folders, with a stand-in pseudo terminal that prints prompts recorded from the real Claude Code
 * (tests/fixtures/agent-questions) and keeps what it is typed.
 */

setDefaultTimeout(90_000);

const projectRoot = resolve(import.meta.dirname, "..");
let root: string;
let pageFolder: string;
let repository: Repository;
let linked: string;
let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;
let terminals: TerminalSessions | null = null;
let crew: CrewAsks | null = null;
let runs = 0;

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-card-answer-")));
	pageFolder = join(root, "page");
	await build({ configFile: join(projectRoot, "vite.phone.config.ts"), logLevel: "silent", build: { outDir: pageFolder, emptyOutDir: true } });
	const path = join(root, "sample");
	linked = join(root, "sample-issue-61");
	for (const folder of [path, linked, join(root, "bin")]) mkdirSync(folder);
	// Only found on PATH: the stand-in terminal starts nothing.
	writeFileSync(join(root, "bin", "claude"), "#!/bin/sh\n");
	chmodSync(join(root, "bin", "claude"), 0o755);
	const primary: Worktree = {
		id: `id:${path}`, path, canonicalPath: path, branch: "main", head: "abc", primary: true, detached: false, locked: false, prunable: false, pathExists: true,
		changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
	};
	const worker: Worktree = { ...primary, id: `id:${linked}`, path: linked, canonicalPath: linked, branch: "issue-61", primary: false, issue: { kind: "linked", tracker: "github", key: "61", url: "https://github.com/example/sample/issues/61" } };
	repository = { path, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null, worktrees: [primary, worker] };
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

afterEach(async () => {
	await phone?.close();
	phone = null;
	bridge?.stop();
	bridge = null;
	crew?.stop();
	crew = null;
	terminals?.killAll();
	terminals = null;
});

/** A recorded screen as the bytes that draw it, with the cursor where it was. */
function recorded(name: string): string {
	const { screen, cursor: [x, y] } = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", "agent-questions", `${name}.json`), "utf8")) as { screen: string[]; cursor: [number, number] };
	return `\x1b[2J\x1b[H${screen.map(row => row.trimEnd()).join("\r\n")}\x1b[${y + 1};${x + 1}H`;
}
const report = (state: string) => `\x1b]7501;app=claude-code:${state}\x07`;

/** What a test puts in place of the desktop's answer to an agent's question, or null for its own. */
let answering: ((request: AnswerTerminalRequest) => Promise<AnswerTerminalResult>) | null = null;
/** A crew answer that never comes back, while set. */
let crewHangs = false;

/** The desktop, with Claude Code at work on issue 61. */
async function desktop() {
	answering = null;
	crewHangs = false;
	const typed: string[] = [];
	let print = (_data: string) => {};
	let folder = "";
	const run = join(root, `run-${runs += 1}`);
	mkdirSync(run);
	const asks = crew = createCrewAsks({
		root: run, mapFile: join(run, "crew-folders.json"), enabled: () => true, beatMilliseconds: 0, waiting: async () => null,
		session: id => {
			const session = terminals?.list().find(each => each.id === id);
			return session === undefined ? null : { repository: repository.path, worktree: `id:${linked}`, path: linked, name: session.name };
		},
		onChange: questions => bridge?.send("crewQuestionsChanged", questions),
	});
	const sessions = terminals = createTerminalSessions({
		findRepository: async path => path === repository.path ? repository : null,
		agents: async () => [{ name: "Claude Code", command: "claude" }],
		onOutput: () => {},
		onPart: part => bridge?.output(part),
		onChange: change => bridge?.send("terminalChanged", change),
		environment: { ...process.env, PATH: `${join(root, "bin")}:${process.env["PATH"]}` },
		crew: asks,
		startTerminal(options): PseudoTerminal {
			print = data => options.data(data);
			folder = options.env[CREW_VARIABLE]!;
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
	const opened = await sessions.open({ repository: repository.path, worktree: linked, cols: 80, rows: 30, agent: "Claude Code" });
	if (opened.outcome !== "opened") throw new Error(`The agent did not open: ${JSON.stringify(opened)}`);
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: 0, pageFolder, log: () => {},
		handlers: quietTable({
			shown: { list: async () => [repository], reload: async () => repository },
			repositories: { includes: async path => path === repository.path },
			preferences: { load: async () => ({ ...defaultPreferences(), showOrchestration: true }), save: async () => ({ outcome: "failed", message: "not used" }) },
			dispatches: { read: async () => ({ repository: repository.path, starting: [], failures: [], workers: [], queue: [], limit: 3, taken: 0, notOffered: [] }) },
			crew: { questions: () => asks.questions(), answer: request => crewHangs ? new Promise(() => {}) : asks.answer(request) },
			terminals: { list: () => sessions.list(), read: id => sessions.read(id), write: (id, data) => sessions.write(id, data), answer: request => answering === null ? sessions.answer(request) : answering(request) as never, open: request => sessions.open(request), close: id => sessions.close(id) },
		}),
		terminals: { snapshot: id => sessions.read(id), size: id => sessions.size(id), unsupported: sessions.unsupported(), redraw: id => sessions.redraw(id), graphemes: () => false, lend: () => {} },
		pairing: createPhonePairing({ file: join(run, "phone.json"), desktopName: "Test desktop" }),
	});
	/** Each question has a request of its own, named by one hex digit. */
	const idOf = (name: string) => name.repeat(32);
	/** Ask as `timber crew ask` in the session does: leave the request, which the app then reads. */
	const ask = async (text: string, name = "a") => {
		writeFileSync(join(folder, `ask-${name}.request.json`), JSON.stringify({ schemaVersion: 1, id: idOf(name), command: "ask", session: opened.session.id, text }));
		await asks.beat();
	};
	const reply = (name = "a") => {
		const file = join(folder, `${idOf(name)}.reply.json`);
		return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) as { from: string; text: string } : null;
	};
	const answerHere = (text: string, name = "a") => asks.answer({ session: opened.session.id, id: idOf(name), text });
	const answerAgent = async (request: AnswerTerminalRequest): Promise<AnswerTerminalResult> => sessions.answer(request);
	return { typed, ask, reply, answerHere, answerAgent, print: (data: string) => print(data) };
}

const shown = (selector: string, what: string) => phone!.until(`document.querySelector(${JSON.stringify(selector)}) !== null`, what);
const gone = (selector: string, what: string) => phone!.until(`document.querySelector(${JSON.stringify(selector)}) === null`, what);
const screen = (name: string) => shown(`[data-screen=${name}]`, `the ${name} screen showed`);
/** A question that just showed, or a button that just moved, takes no tap yet. */
const settled = () => Bun.sleep(ANSWER_NEW_MILLISECONDS + 200);
/** Scroll the card to the control, as a finger would, so it has held still by the tap. */
const inView = (selector: string) => phone!.evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: "nearest" })`);
const notice = () => phone!.evaluate<string | null>(`document.querySelector("[data-worker-notice]")?.textContent ?? null`);
const noticed = (words: string) => phone!.until(`(document.querySelector("[data-worker-notice]")?.textContent ?? "").includes(${JSON.stringify(words)})`, `the board said ${words}`);

/** The page, paired, with this phone's switch on, on the repository's board. */
async function openBoard(): Promise<void> {
	phone = await openPhonePage(bridge!.newOffer().link);
	await screen("confirm");
	await phone.tap(".button-main");
	await screen("workspace");
	await phone.tap("[data-open=settings]");
	await screen("settings");
	await phone.tap("[data-orchestration-switch] [role=switch]");
	await shown("[data-orchestration-switch=on]", "the switch turned on");
	await phone.tap("button[aria-label=Back]");
	const row = "[data-repository-row=orchestration]";
	await shown(row, "the Orchestration row showed");
	await phone.tap(row);
	await screen("orchestration");
	await shown("[data-card]", "the card showed");
}

/** What is wrong with the card's layout: it is not square, the page moves, or a control is too small for a finger or cut off to the side. */
const PROBLEMS = `(() => {
	const page = document.scrollingElement, card = document.querySelector("[data-card]"), box = card.getBoundingClientRect();
	const small = [...card.querySelectorAll(".worker-asks button, .worker-asks textarea")].filter(each => {
		each.scrollIntoView({ block: "nearest", inline: "nearest" });
		const at = each.getBoundingClientRect();
		return at.height < 43.5 || at.width < 43.5 || at.left < box.left || at.right > box.right;
	}).map(each => each.outerHTML.slice(0, 80));
	return [
		...small,
		...(Math.abs(box.width - box.height) > 1 ? ["the card is " + box.width + " by " + box.height] : []),
		...(page.scrollHeight > innerHeight || page.scrollWidth > innerWidth ? ["the page scrolls"] : []),
	];
})()`;

describe.skipIf(browserPath === null)("answering on a card of the phone's board", () => {
	test("an agent's own question is answered with one tap, and leaves once it is answered elsewhere, upright and sideways", async () => {
		const { print, typed } = await desktop();
		print(recorded("claude-permission") + report("state=blocked:kind=permission"));
		await openBoard();
		await shown("[data-answer='4']", "the choices showed");
		expect(await phone!.evaluate<string>(`document.querySelector(".card-asked").textContent`)).toContain("Do you want to proceed?");
		// What asks is there for a screen reader too.
		expect(await phone!.evaluate(`document.querySelector("[data-screen-of]").getAttribute("aria-hidden")`)).toBeNull();
		for (const way of ["sideways", "upright"] as const) {
			await phone!.turn(way);
			expect(await phone!.evaluate<string[]>(PROBLEMS)).toEqual([]);
		}
		await inView("[data-answer='4']");
		await settled();
		await phone!.tap("[data-answer='4']");
		await gone("[data-answer]", "the choices left");
		expect(typed).toEqual(["4"]);
		expect(await notice()).toBeNull();

		// The next question shows, and is answered on the desktop.
		await phone!.turn("sideways");
		print(recorded("claude-questions-first"));
		await phone!.until(`document.querySelector("[data-answer='1']")?.textContent.includes("Blue")`, "the next question showed");
		print(`\x1b[2J\x1b[HGoing on${report("state=working")}`);
		await gone("[data-answer]", "the choices left");
		// The session was followed all along: its last lines are back.
		await phone!.until(`(document.querySelector("[data-screen-of] pre")?.textContent ?? "").includes("Going on")`, "the last lines came back");
		expect(typed).toEqual(["4"]);
	});

	test("a crew ask question takes a choice upright and words of the person's own sideways, and leaves once answered on the desktop", async () => {
		const { ask, reply, answerHere } = await desktop();
		await openBoard();
		await ask("Which port?\n1. 3000\n2. 8080");
		await shown(".card-crew", "the question showed");
		expect(await phone!.evaluate(PROBLEMS)).toEqual([]);
		await inView(".card-crew .answer");
		await settled();
		await phone!.tap(".card-crew .answer");
		await gone(".card-crew", "the question left");
		expect(reply()).toMatchObject({ from: "person", text: "3000" });

		await phone!.turn("sideways");
		await ask("What name?", "b");
		await shown(".card-crew textarea", "the field showed");
		expect(await phone!.evaluate(PROBLEMS)).toEqual([]);
		await phone!.tap(".card-crew textarea");
		await phone!.type("Call it cedar");
		await inView("[data-crew-send]");
		await settled();
		await phone!.tap("[data-crew-send]");
		await gone(".card-crew", "the question left");
		expect(reply("b")).toMatchObject({ from: "person", text: "Call it cedar" });

		// Answered on the desktop.
		await ask("Go on?", "c");
		await shown(".card-crew", "the question showed");
		await answerHere("yes", "c");
		await gone(".card-crew", "the question left");
		expect(await notice()).toBeNull();
	});

	test("a tap on a question that changes on its way types nothing into the new one", async () => {
		const { print, typed, answerAgent } = await desktop();
		print(recorded("claude-permission") + report("state=blocked:kind=permission"));
		await openBoard();
		await shown("[data-answer='4']", "the choices showed");
		answering = async request => {
			print(recorded("claude-questions-first"));
			await Bun.sleep(400);
			return answerAgent(request);
		};
		await inView("[data-answer='4']");
		await settled();
		await phone!.tap("[data-answer='4']");
		await noticed(ANSWER_TEXT.changed);
		await phone!.until(`document.querySelector("[data-answer='1']")?.textContent.includes("Blue")`, "the new question showed");
		expect(typed).toEqual([]);
	});

	test("an answer nobody heard of says so over the cards, and one refused for a question answered elsewhere does not", async () => {
		const { print, typed } = await desktop();
		print(recorded("claude-permission") + report("state=blocked:kind=permission"));
		await openBoard();
		await shown("[data-answer='4']", "the choices showed");
		answering = async () => {
			print(report("state=working"));
			await Bun.sleep(400);
			return { outcome: "refused", message: "The agent no longer waits for an answer. Nothing was sent." };
		};
		await inView("[data-answer='4']");
		await settled();
		await phone!.tap("[data-answer='4']");
		await gone("[data-answer]", "the choices left");
		await Bun.sleep(800);
		expect(await notice()).toBeNull();

		print(report("state=blocked:kind=permission") + recorded("claude-permission"));
		await shown("[data-answer='4']", "the choices showed again");
		answering = () => new Promise(() => {});
		await inView("[data-answer='4']");
		await settled();
		await phone!.tap("[data-answer='4']");
		bridge!.stop();
		await noticed(CARD_LOST);
		expect(typed).toEqual([]);
	});

	test("a crew answer nobody heard of says so, and keeps what was written", async () => {
		const { ask, reply } = await desktop();
		await openBoard();
		await ask("What name?");
		await shown(".card-crew textarea", "the field showed");
		crewHangs = true;
		await phone!.tap(".card-crew textarea");
		await phone!.type("cedar");
		await inView("[data-crew-send]");
		await settled();
		await phone!.tap("[data-crew-send]");
		bridge!.stop();
		await noticed(CREW_LOST);
		expect(await phone!.evaluate<string>(`document.querySelector(".card-crew textarea").value`)).toBe("cedar");
		expect(reply()).toBeNull();
	});
});
