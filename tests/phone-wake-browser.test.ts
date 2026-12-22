import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { type PhoneBridge, type PhoneHandlers, startPhoneBridge } from "../src/bun/phone-bridge";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { memorySessionStorage } from "../src/mainview/engine/mock-session-storage";
import { RUN_GUARD_MS } from "../src/phone/run-guard";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { otherReads } from "./support/phone";

/*
 * Waking a sleeping session from the phone (issue 1164), in headless Chrome: the phone page as it ships over the real
 * bridge, with the mock engine's sleeping sessions behind it.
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
const sheet = () => phone!.until(`document.querySelector("[data-sheet=wake]")`, "the sheet opened");
const noSheet = () => phone!.until(`!document.querySelector("[data-sheet]")`, "the sheet closed");
const text = (selector: string) => phone!.evaluate<string>(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ""`);
const names = () => phone!.evaluate<string[]>(`[...document.querySelectorAll("[data-asleep] .row-name")].map(each => each.textContent)`);
const asleep = (count: number) => phone!.until(`document.querySelectorAll("[data-asleep]").length === ${count}`, `${count} sleeping sessions showed`);

/** Rows of sleeping sessions, or buttons of the open sheet, that a finger would miss, and whether the page itself moves. */
const PROBLEMS = `(() => {
	const small = [...document.querySelectorAll(document.querySelector("[data-sheet]") ? "[data-sheet] button" : "[data-asleep]")]
		.filter(each => each.checkVisibility())
		.map(each => ({ name: each.className + " " + each.textContent.trim().slice(0, 20), box: each.getBoundingClientRect() }))
		.filter(({ box }) => box.height < 43.5 || box.width < 43.5)
		.map(({ name }) => name);
	const page = document.scrollingElement;
	return page.scrollHeight > innerHeight || page.scrollWidth > innerWidth ? [...small, "the page scrolls"] : small;
})()`;
const fits = async () => expect(await phone!.evaluate<string[]>(PROBLEMS)).toEqual([]);

/** The desktop, with an agent, one whose conversation is gone, and a shell asleep in the worktree, and what the phones asked to wake. */
function desktop() {
	const savedSessions = memorySessionStorage();
	const sessions = [{ kind: "agent", agent: "Claude Code", conversation: CONVERSATION, name: "Docs" }, { kind: "agent", agent: "Codex", conversation: GONE }, { kind: "terminal", name: "Logs" }];
	savedSessions.write(JSON.stringify({ version: 1, worktrees: { [worktree.id]: { shown: 0, sessions } } }));
	const engine = createMockEngine(sampleRepositories, undefined, { savedSessions });
	engine.missingConversations([GONE]);
	const folder = join(root, `store-${stores += 1}`);
	mkdirSync(folder);
	const pairing = createPhonePairing({ file: join(folder, "phone.json"), desktopName: "Test desktop" });
	const asked: string[] = [];
	const handlers: PhoneHandlers = {
		...otherReads,
		listRepositories: async () => structuredClone(sampleRepositories),
		listTerminals: () => engine.listTerminals(),
		readTerminal: id => engine.readTerminal(id),
		listSleepingSessions: request => (asked.push("list"), engine.listSleepingSessions(request)),
		wakeSession: request => (asked.push("wake"), engine.wakeSession(request)),
	};
	bridge = startPhoneBridge({ host: "127.0.0.1", port: 0, pageFolder, handlers, log: () => {}, pairing });
	engine.onTerminalChanged(change => bridge?.send("terminalChanged", change));
	const allow = (on: boolean) => {
		pairing.setPermission("wake", on);
		bridge!.send("permissionsChanged", pairing.permissions());
	};
	return { engine, asked, allow };
}

/** The page, paired, on the worktree's Sessions tab. */
async function openSessions(): Promise<void> {
	phone = await openPhonePage(bridge!.newOffer().link);
	await screen("confirm");
	await phone.tap(".button-main");
	await screen("workspace");
	await phone.until(`document.querySelector(${JSON.stringify(`button[data-path="${worktree.path}"]`)})`, "the worktree showed");
	await phone.tap(`button[data-path="${worktree.path}"]`);
	await screen("worktree");
	await phone.until(`document.querySelector("[data-start-session]")`, "the Sessions tab showed");
}

describe.skipIf(browserPath === null)("waking a sleeping session from the phone", () => {
	test("nothing of it shows or is asked until the desktop allows it, and it goes at once when that is turned off", async () => {
		const { asked, allow } = desktop();
		await openSessions();
		expect([await names(), asked]).toEqual([[], []]);
		expect(await phone!.evaluate<boolean>(`document.querySelector("[data-group=asleep]") === null`)).toBe(true);
		allow(true);
		await asleep(3);
		await phone!.tap("[data-asleep='0']");
		await sheet();
		allow(false);
		await noSheet();
		await asleep(0);
	});

	test("lists them with agent and name, shows the command first, and starts one in its terminal", async () => {
		const { engine, asked, allow } = desktop();
		allow(true);
		await openSessions();
		await asleep(3);
		expect(await names()).toEqual(["Docs", "Codex", "Logs"]);
		expect(await text("[data-asleep='0'] .row-detail")).toBe("Claude Code, back in its conversation");
		await fits();
		// An agent whose conversation is gone says so, in the desktop's words.
		await phone!.tap("[data-asleep='1']");
		await sheet();
		expect(await text("[data-sheet=wake]")).toContain("The saved conversation was not found, so Codex started fresh.");
		await phone!.tap("[data-action=cancel]");
		await noSheet();
		await phone!.tap("[data-asleep='0']");
		await sheet();
		expect(await text("[data-sheet=wake] .commands")).toContain(`--resume ${CONVERSATION}`);
		await fits();
		expect(asked).not.toContain("wake");
		await Bun.sleep(RUN_GUARD_MS + 50);
		await phone!.tap("[data-sheet=wake] [data-action=run]");
		await screen("terminal");
		expect((await engine.listTerminals()).map(({ name }) => name)).toEqual(["Docs"]);
		expect(asked.filter(each => each === "wake")).toHaveLength(1);
	});

	test("one started on the desktop leaves the list at once, and its open sheet closes", async () => {
		const { engine, allow } = desktop();
		allow(true);
		await openSessions();
		await asleep(3);
		await phone!.tap("[data-asleep='2']");
		await sheet();
		const listed = await engine.listSleepingSessions(place);
		expect(await engine.wakeSession({ ...place, index: 2, key: listed[2]!.key })).toMatchObject({ outcome: "opened" });
		await noSheet();
		expect(await names()).toEqual(["Docs", "Codex"]);
	});

	test("sideways, the rows and the sheet are still large enough and the page does not scroll", async () => {
		const { allow } = desktop();
		allow(true);
		await openSessions();
		await asleep(3);
		await phone!.turn("sideways");
		await fits();
		await phone!.tap("[data-asleep='0']");
		await sheet();
		await fits();
	});
});
