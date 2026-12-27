import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { type PhoneBridge, type PhoneHandlers, startPhoneBridge } from "../src/bun/phone-bridge";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { memorySessionStorage } from "../src/mainview/engine/mock-session-storage";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { otherReads } from "./support/phone";

/*
 * Waking a sleeping session from the phone (issues 1164 and 1221), in headless Chrome: the phone page as it ships over
 * the real bridge, with the mock engine's sleeping sessions behind it.
 */

setDefaultTimeout(90_000);

const projectRoot = resolve(import.meta.dirname, "..");
const timber = sampleRepositories[0]!;
const worktree = timber.worktrees.find(each => !each.primary)!;
const place = { repository: timber.path, worktree: worktree.path };
const CONVERSATION = "11111111-1111-4111-8111-111111111111";
const GONE = "22222222-2222-4222-8222-222222222222";
let root: string;
let pageFolder: string;
let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;
let stores = 0;

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-wake-")));
	pageFolder = join(root, "page");
	await build({ configFile: join(projectRoot, "vite.phone.config.ts"), logLevel: "silent", build: { outDir: pageFolder, emptyOutDir: true } });
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

afterEach(async () => {
	await phone?.close();
	phone = null;
	bridge?.stop();
	bridge = null;
});

const screen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);
const text = (selector: string) => phone!.evaluate<string>(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ""`);
const names = () => phone!.evaluate<string[]>(`[...document.querySelectorAll("[data-asleep] .row-name")].map(each => each.textContent)`);
const asleep = (count: number) => phone!.until(`document.querySelectorAll("[data-asleep]").length === ${count}`, `${count} sleeping sessions showed`);
const worktreeButton = `button[data-path="${worktree.path}"]`;
const rowSays = (words: string) => phone!.until(`document.querySelector(${JSON.stringify(worktreeButton)})?.parentElement?.querySelector(".row-asleep")?.textContent === ${JSON.stringify(words)}`, `the row said ${words}`);

/** Rows of sleeping sessions and their buttons that a finger would miss, and whether the page itself moves. */
const PROBLEMS = `(() => {
	const small = [...document.querySelectorAll("[data-asleep], .asleep-problem button, [data-wake-all]")]
		.filter(each => each.checkVisibility())
		.map(each => ({ name: each.className + " " + each.textContent.trim().slice(0, 20), box: each.getBoundingClientRect() }))
		.filter(({ box }) => box.height < 43.5 || box.width < 43.5)
		.map(({ name }) => name);
	const page = document.scrollingElement;
	return page.scrollHeight > innerHeight || page.scrollWidth > innerWidth ? [...small, "the page scrolls"] : small;
})()`;
const fits = async () => expect(await phone!.evaluate<string[]>(PROBLEMS)).toEqual([]);

/** The desktop, with an agent, one whose conversation is gone, and a shell asleep in the worktree, and what the phones asked to wake. */
function desktop(snoozed = false) {
	const savedSessions = memorySessionStorage();
	const sessions = [{ kind: "agent", agent: "Claude Code", conversation: CONVERSATION, name: "Docs" }, { kind: "agent", agent: "Codex", conversation: GONE }, { kind: "terminal", name: "Logs" }];
	savedSessions.write(JSON.stringify({ version: 1, worktrees: { [worktree.id]: { shown: 0, sessions, ...(snoozed ? { snoozed: true } : {}) } } }));
	const engine = createMockEngine(sampleRepositories, undefined, { savedSessions });
	engine.missingConversations([GONE]);
	const folder = join(root, `store-${stores += 1}`);
	mkdirSync(folder);
	const pairing = createPhonePairing({ file: join(folder, "phone.json"), desktopName: "Test desktop" });
	const asked: string[] = [];
	const state = { refuse: null as string | null, refused: null as number | null, held: Promise.resolve() };
	const handlers: PhoneHandlers = {
		...otherReads,
		listRepositories: async () => structuredClone(sampleRepositories),
		listTerminals: () => engine.listTerminals(),
		readTerminal: id => engine.readTerminal(id),
		listSleepingSessions: request => engine.listSleepingSessions(request),
		listSleepingWorktrees: () => engine.listSleepingWorktrees(),
		wakeSession: async request => {
			asked.push(`wake ${request.index}`);
			await state.held;
			return state.refuse === null || (state.refused !== null && state.refused !== request.index) ? engine.wakeSession(request) : { outcome: "failed", message: state.refuse };
		},
	};
	bridge = startPhoneBridge({ host: "127.0.0.1", port: 0, pageFolder, handlers, log: () => {}, pairing });
	engine.onTerminalChanged(change => {
		bridge?.send("terminalChanged", change);
		bridge?.send("sleepingSessionsChanged", {});
	});
	return { engine, asked, state };
}

/** The page, paired, on the Workspace list with the worktree in it. */
async function openWorkspace(): Promise<void> {
	phone = await openPhonePage(bridge!.newOffer().link);
	await screen("confirm");
	await phone.tap(".button-main");
	await screen("workspace");
	await phone.until(`document.querySelector(${JSON.stringify(worktreeButton)})`, "the worktree showed");
}

/** The page on the worktree's Sessions tab. */
async function openSessions(): Promise<void> {
	await openWorkspace();
	await phone!.tap(worktreeButton);
	await screen("worktree");
	await phone!.until(`document.querySelector("[data-start-session]")`, "the Sessions tab showed");
}

describe.skipIf(browserPath === null)("waking a sleeping session from the phone", () => {
	test("the Workspace list says what sleeps, and each row shows its command and, when its conversation is gone, that", async () => {
		desktop();
		await openWorkspace();
		await rowSays("3 asleep");
		await phone!.tap(worktreeButton);
		await asleep(3);
		expect(await names()).toEqual(["Docs", "Codex", "Logs"]);
		expect(await text("[data-asleep='0'] .asleep-command")).toContain(`--resume ${CONVERSATION}`);
		expect(await text("[data-asleep='1'] .asleep-lost")).toBe("The saved conversation was not found, so Codex started fresh.");
		expect(await phone!.evaluate<boolean>(`document.querySelector("[data-wake-all]") === null`)).toBe(true);
		await fits();
		await phone!.turn("sideways");
		await fits();
	});

	test("one tap starts one and opens its terminal", async () => {
		const { engine, asked } = desktop();
		await openSessions();
		await asleep(3);
		await phone!.tap("[data-asleep='0']");
		await screen("terminal");
		expect((await engine.listTerminals()).map(({ name }) => name)).toEqual(["Docs"]);
		expect(asked).toEqual(["wake 0"]);
	});

	test("one that did not start says why and offers a fresh start", async () => {
		const { state } = desktop();
		state.refuse = "No such agent. Nothing was started.";
		await openSessions();
		await asleep(3);
		await phone!.tap("[data-asleep='0']");
		await phone!.until(`document.querySelector(".asleep-problem [role=alert]")?.textContent === ${JSON.stringify(state.refuse)}`, "why it did not start showed");
		await fits();
		await phone!.tap(".asleep-problem button");
		await phone!.until(`document.querySelector("[data-sheet]")`, "the start sheet opened");
	});

	test("one that starts after the list was left takes no screen", async () => {
		const { engine, asked, state } = desktop();
		let release = () => {};
		state.held = new Promise<void>(resolve => { release = resolve; });
		await openSessions();
		await asleep(3);
		await phone!.tap("[data-asleep='0']");
		await phone!.until(`document.querySelector("[data-asleep='0']")?.textContent.includes("Starting")`, "the row said it starts");
		await phone!.tap(`button[aria-label="Back to Workspace"]`);
		await screen("workspace");
		release();
		await rowSays("2 asleep");
		expect([asked, (await engine.listTerminals()).length]).toEqual([["wake 0"], 1]);
		expect(await phone!.evaluate<boolean>(`document.querySelector("[data-screen=workspace]") !== null`)).toBe(true);
	});

	test("Wake goes on past one that does not start, which says why", async () => {
		const { engine, asked, state } = desktop(true);
		state.refuse = "No such agent. Nothing was started.";
		state.refused = 1;
		await openSessions();
		await asleep(3);
		await phone!.tap("[data-wake-all]");
		await phone!.until(`document.querySelectorAll("[data-asleep]").length === 1 && document.querySelector(".asleep-problem [role=alert]") !== null`, "only the one that did not start stayed");
		expect(await names()).toEqual(["Codex"]);
		expect(await text(".asleep-problem [role=alert]")).toBe(state.refuse);
		expect(asked).toEqual(["wake 0", "wake 1", "wake 2"]);
		expect(await engine.listTerminals()).toHaveLength(2);
	});

	test("one started on the desktop leaves the list at once", async () => {
		const { engine } = desktop();
		await openSessions();
		await asleep(3);
		const listed = await engine.listSleepingSessions(place);
		expect(await engine.wakeSession({ ...place, index: 2, key: listed[2]!.key })).toMatchObject({ outcome: "opened" });
		await asleep(2);
		expect(await names()).toEqual(["Docs", "Codex"]);
	});

	test("in a snoozed worktree, the list says so and Wake starts every one, staying on the list", async () => {
		const { engine, asked } = desktop(true);
		await openWorkspace();
		await rowSays("snoozed");
		await phone!.tap(worktreeButton);
		await asleep(3);
		await fits();
		await phone!.tap("[data-wake-all]");
		await asleep(0);
		expect(asked).toEqual(["wake 0", "wake 1", "wake 2"]);
		expect(await engine.listTerminals()).toHaveLength(3);
		expect(await phone!.evaluate<boolean>(`document.querySelector("[data-screen=terminal]") === null`)).toBe(true);
	});
});
