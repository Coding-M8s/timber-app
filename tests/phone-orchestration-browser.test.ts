import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { type PhoneBridge, startPhoneBridge } from "../src/bun/phone-bridge";
import { type PhoneCore, phoneHandlers } from "../src/bun/phone-handlers";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { type MockEngine, createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import type { Repository, Worktree } from "../src/shared/model";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { otherReads } from "./support/phone";

/*
 * The phone's Orchestration row and board (issue 1093) in headless Chrome at 390 by 844 and turned to 844 by 390: the
 * page as it ships, paired through the real bridge with a desktop that is the mock engine, whose changes are passed on
 * as the main process passes them, and the demo.
 */

setDefaultTimeout(90_000);

const TIMBER = "/work/timber";
const projectRoot = resolve(import.meta.dirname, "..");
let root: string;
let pageFolder: string;
let stores = 0;
let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-orchestration-")));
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

const pathOf = (key: number) => `/work/timber-worktrees/issue-${key}`;
const KEYS = [61, 62, 63, 64, 65, 66];

/** timber with six more worktrees, each linked to an issue. */
function withWorkers(): Repository[] {
	const repositories = structuredClone(sampleRepositories);
	const timber = repositories.find(each => each.path === TIMBER)!;
	const template = timber.worktrees.find(each => !each.primary)!;
	for (const key of KEYS) {
		const path = pathOf(key);
		const made: Worktree = { ...template, id: `id:${path}`, path, canonicalPath: path, branch: `issue-${key}`, issue: { kind: "linked", tracker: "github", key: String(key), url: `https://github.com/example/timber/issues/${key}` } };
		timber.worktrees.push(made);
	}
	return repositories;
}

/** A desktop with six agents at work, paired with the page. `sessions` has each agent's session id by its issue. */
async function pairedDesktop() {
	const engine: MockEngine = createMockEngine(withWorkers());
	await engine.savePreferences({ showOrchestration: true });
	const sessions = new Map<number, string>();
	for (const key of KEYS) {
		const opened = await engine.openTerminal({ repository: TIMBER, worktree: pathOf(key), cols: 80, rows: 24, agent: "Claude Code" });
		if (opened.outcome !== "opened") throw new Error("An agent did not open.");
		sessions.set(key, opened.session.id);
		engine.agentStatus(opened.session.id, "state=working");
	}
	const keyOf = (id: string) => [...sessions].find(([, session]) => session === id)?.[0];
	const followed: number[] = [];
	mkdirSync(join(root, `store-${stores += 1}`));
	const pairing = createPhonePairing({ file: join(root, `store-${stores}`, "phone.json"), desktopName: "Test desktop" });
	pairing.setEnabled(true);
	const listen = (port = 0) => void (bridge = startPhoneBridge({
		host: "127.0.0.1", port, pageFolder, log: () => {}, pairing,
		handlers: { ...otherReads, ...phoneHandlers(engine as unknown as PhoneCore) },
		terminals: {
			unsupported: null, redraw: () => undefined, size: () => ({ cols: 80, rows: 24 }),
			snapshot: id => {
				followed.push(keyOf(id)!);
				return { data: `agent of ${keyOf(id)}\r\nis at work`, seq: 1 };
			},
		},
	}));
	listen();
	engine.onTerminalChanged(change => bridge?.send("terminalChanged", change));
	engine.onDispatchesChanged(state => bridge?.send("dispatchesTold", state));
	phone = await openPhonePage(bridge!.newOffer().link);
	await screen("confirm");
	await tap(".button-main");
	await workspaceShown();
	const show = async (shown: boolean) => {
		await engine.savePreferences({ showOrchestration: shown });
		bridge!.send("orchestrationChanged", { shown });
	};
	return { engine, sessions, followed, show, listen };
}

const ROW = `[data-repository="${TIMBER}"] [data-repository-row=orchestration]`;
const cardOf = (key: number) => `[data-worker="${pathOf(key)}"]`;
const tap = (selector: string) => phone!.tap(selector);
const screen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);
const has = (selector: string) => phone!.evaluate<boolean>(`document.querySelector(${JSON.stringify(selector)}) !== null`);
const shown = (selector: string, what: string) => phone!.until(`document.querySelector(${JSON.stringify(selector)}) !== null`, what);
const gone = (selector: string, what: string) => phone!.until(`document.querySelector(${JSON.stringify(selector)}) === null`, what);
const text = (selector: string) => phone!.evaluate<string | null>(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? null`);
const groups = () => phone!.evaluate<string[]>(`[...document.querySelectorAll(".worker-group-name")].map(each => each.textContent)`);

async function workspaceShown(): Promise<void> {
	await screen("workspace");
	await shown(`[data-repository="${TIMBER}"] [data-repository-row=issues]`, "timber's rows showed");
}

/** Turn this phone's switch on or off in its Settings, and go back to Workspace. */
async function turnSwitch(to: "on" | "off"): Promise<void> {
	await tap("[data-open=settings]");
	await screen("settings");
	await tap("[data-orchestration-switch] [role=switch]");
	await shown(`[data-orchestration-switch=${to}]`, `the switch is ${to}`);
	await tap("button[aria-label=Back]");
	await workspaceShown();
}

async function openBoard(): Promise<void> {
	await shown(ROW, "the Orchestration row showed");
	await tap(ROW);
	await screen("orchestration");
	await shown("[data-card]", "the cards showed");
}

/** How the board is laid out: whether the page moves, which way the board scrolls, whether every worker's card is square, the controls under 44px, and the gaps between the cards of the row. */
const layout = () => phone!.evaluate<{ page: boolean; down: boolean; along: boolean; notSquare: string[]; small: string[]; apart: number[] }>(`(() => {
	const page = document.scrollingElement, board = document.querySelector(".worker-board");
	const size = each => { const { width, height } = each.getBoundingClientRect(); return [width, height]; };
	const sideways = matchMedia("(orientation: landscape)").matches;
	const cards = [...document.querySelectorAll(sideways ? "[data-card]" : "[data-card]:not(.worker-line)")];
	const apart = cards.slice(1).map((each, index) => each.getBoundingClientRect()[sideways ? "left" : "top"] - cards[index].getBoundingClientRect()[sideways ? "right" : "bottom"]);
	return {
		apart: sideways ? [...new Set(apart.map(Math.round))].sort((a, b) => a - b) : [],
		page: page.scrollWidth <= innerWidth && page.scrollHeight <= innerHeight,
		down: board.scrollHeight > board.clientHeight, along: board.scrollWidth > board.clientWidth,
		notSquare: cards.filter(each => { const [width, height] = size(each); return width < 150 || Math.abs(width - height) > 1; }).map(each => each.dataset.card + " " + size(each).join(" by ")),
		small: [...document.querySelectorAll("[data-screen=orchestration] button:not(.status):not(.settings-gear):not(.limits-open)")].filter(each => size(each).some(side => side < 43.5)).map(each => each.className + " " + size(each).join(" by ")),
	};
})()`);

/** The first card in view, by its worktree: past the board's padding, which a notch may cover. */
const firstCard = () => phone!.evaluate<string | undefined>(`(() => {
	const board = document.querySelector(".worker-board"), box = board.getBoundingClientRect(), padding = getComputedStyle(board);
	const sideways = matchMedia("(orientation: landscape)").matches;
	return [...document.querySelectorAll("[data-card]")].find(each => { const card = each.getBoundingClientRect(); return sideways ? card.right > box.left + parseFloat(padding.paddingLeft) + 1 : card.bottom > box.top + parseFloat(padding.paddingTop) + 1; })?.dataset.worker;
})()`);

describe.skipIf(browserPath === null)("the Orchestration row and board on a phone", () => {
	test("a newly paired phone has the switch off and no row; on, it holds after a reload, and the desktop's switch and a fold hide the row", async () => {
		const desktop = await pairedDesktop();
		expect(await has(ROW)).toBe(false);
		await turnSwitch("on");
		await shown(ROW, "the row showed");
		expect(await phone!.evaluate<string[]>(`[...document.querySelectorAll('[data-repository="${TIMBER}"] [data-repository-row]')].map(each => each.dataset.repositoryRow)`)).toEqual(["issues", "orchestration"]);

		await phone!.open(`http://127.0.0.1:${bridge!.port}/`);
		await workspaceShown();
		await shown(ROW, "the row showed after a reload");
		expect(await phone!.evaluate<number>(`Math.round(document.querySelector(${JSON.stringify(ROW)}).getBoundingClientRect().height)`)).toBeGreaterThanOrEqual(44);

		await tap(`[data-fold="${TIMBER}"]`);
		await gone(ROW, "the folded repository hid the row");
		expect(await has(`[data-repository="${TIMBER}"] [data-repository-row=issues]`)).toBe(false);
		await tap(`[data-fold="${TIMBER}"]`);
		await shown(ROW, "the row came back");

		await desktop.show(false);
		await gone(ROW, "the desktop's switch hid the row");
		expect(await has(`[data-repository="${TIMBER}"] [data-repository-row=issues]`)).toBe(true);
		await tap("[data-open=settings]");
		await screen("settings");
		expect(await text("[data-orchestration-off]")).toBe("Orchestration is off at the desktop. Turn it on there, in Settings, Orchestration.");
		await desktop.show(true);
		await gone("[data-orchestration-off]", "the note went");
		expect(await has("[data-orchestration-switch=on]")).toBe(true);
	});

	test("the board follows the desktop with no refresh, draws the screens in view, and a worker that needs you is two taps away, with Back to the board", async () => {
		const { engine, sessions, followed } = await pairedDesktop();
		await turnSwitch("on");
		await openBoard();
		await phone!.until(`document.querySelector("[data-worker-group=working] .worker-group-count")?.textContent === "6"`, "the six workers at work");
		// The sample worktrees with a pull request come first.
		await phone!.evaluate(`document.querySelector(${JSON.stringify(cardOf(61))}).scrollIntoView()`);
		await phone!.until(`document.querySelector(${JSON.stringify(`${cardOf(61)} pre`)})?.textContent === "agent of 61\\nis at work"`, "the first worker's screen");
		// The last card is far below: its session is not followed until it is in view.
		expect(followed).not.toContain(66);
		await phone!.evaluate(`document.querySelector(${JSON.stringify(cardOf(66))}).scrollIntoView()`);
		await phone!.until(`document.querySelector(${JSON.stringify(`${cardOf(66)} pre`)})?.textContent.includes("agent of 66")`, "the last worker's screen");
		bridge!.output({ id: sessions.get(66)!, seq: 2, data: "\r\nand goes on" });
		await phone!.until(`document.querySelector(${JSON.stringify(`${cardOf(66)} pre`)})?.textContent.endsWith("and goes on")`, "its new line");

		engine.agentStatus(sessions.get(64)!, "state=blocked:kind=permission");
		await shown(`[data-worker-group=needs-you] ${cardOf(64)}.highlighted`, "the worker moved to Needs you");
		expect((await text("[data-worker-summary]"))?.startsWith("1 needs you")).toBe(true);
		await tap("button[aria-label='Back to Workspace']");
		await workspaceShown();
		expect(await text(`${ROW} [data-row-count]`)).toBe("1 needs you");

		await tap(ROW);
		await screen("orchestration");
		await tap(`[data-open-worker="${pathOf(64)}"]`);
		await screen("terminal");
		await phone!.until(`document.querySelector("[data-screen=terminal] .xterm-rows")?.textContent.includes("agent of 64")`, "its terminal follows, though the board just followed it");
		await tap("button[aria-label^='Back to']");
		await screen("orchestration");
		await shown(cardOf(64), "the board again");
	});

	test("upright the cards are square and only the board scrolls down; sideways they are one row, and turning keeps the first card", async () => {
		await pairedDesktop();
		await phone!.turn("upright");
		await turnSwitch("on");
		await openBoard();
		await phone!.until(`document.querySelectorAll("[data-card]").length >= 6`, "every card");
		expect(await layout()).toEqual({ page: true, down: true, along: false, notSquare: [], small: [], apart: [] });

		// After its first draw the board takes a scroll for its own, sooner than a person can scroll (../src/phone/use-card-place.ts):
		// for one frame until its observer puts the card, and two more after that.
		await phone!.evaluate("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))))");
		await phone!.evaluate(`document.querySelector(${JSON.stringify(cardOf(63))}).scrollIntoView()`);
		await phone!.until(`document.querySelector(".worker-board").scrollTop > 0`, "the board scrolled");
		// The scroll's own event comes a frame later, and only then is the card held.
		await phone!.evaluate("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))");
		const held = await firstCard();
		await phone!.turn("sideways");
		await phone!.until(`document.querySelector(".worker-board").scrollLeft > 0`, "the row scrolled to the card");
		expect(await firstCard()).toBe(held!);
		expect(await layout()).toEqual({ page: true, down: false, along: true, notSquare: [], small: [], apart: [12, 24] });
		await phone!.turn("upright");
		await phone!.until(`document.querySelector(".worker-board").scrollTop > 0`, "the board scrolled back to the card");
		expect(await firstCard()).toBe(held!);
	});

	test("the demo shows the board, with a card's foot text giving way to its two buttons sideways, and Pull request opening that tab", async () => {
		mkdirSync(join(root, `store-${stores += 1}`));
		bridge = startPhoneBridge({ host: "127.0.0.1", port: 0, pageFolder, handlers: { listRepositories: async () => [], listTerminals: async () => [], ...otherReads }, log: () => {}, pairing: createPhonePairing({ file: join(root, `store-${stores}`, "phone.json"), desktopName: "Test desktop" }) });
		phone = await openPhonePage(`http://127.0.0.1:${bridge.port}/`);
		await phone.turn("sideways");
		await screen("welcome");
		await tap(".button-second");
		await workspaceShown();
		expect(await has(ROW)).toBe(false);
		await turnSwitch("on");
		await openBoard();
		await phone.until(`document.querySelectorAll(".worker-group").length === 5 && document.querySelector("[data-worker-limit]")`, "the orchestrator and the four groups");
		expect(await groups()).toEqual(["Orchestrator", "Needs you 1", "Pull request open 1", "Working 1", "Queued 2"]);
		expect(await layout()).toMatchObject({ page: true, down: false, notSquare: [], small: [], apart: [12, 24] });
		await phone.until(`[...document.querySelectorAll(".worker-screen pre")].every(each => each.textContent !== "")`, "the sample agents' last lines");
		const foot = () => phone!.evaluate<boolean[]>(`[...document.querySelectorAll("[data-buttons='2'] .worker-foot-text")].map(each => each.checkVisibility())`);
		expect(await foot()).toEqual([false, false]);
		await phone.turn("upright");
		expect(await foot()).toEqual([true, true]);
		await tap("[data-worker-group=needs-you] [data-open-pull]");
		await screen("worktree");
		await shown("[data-panel=pull-request]", "the Pull request tab");
		await tap("button[aria-label='Back to Workspace']");
		await screen("orchestration");
	});
	test("more agents in view than a phone may follow: four are followed, and a new connection reads the board again", async () => {
		const { engine, sessions, followed, listen } = await pairedDesktop();
		await phone!.turn("sideways");
		await turnSwitch("on");
		await openBoard();
		// Every card in view at once, as on a wide phone.
		await phone!.evaluate(`document.head.append(Object.assign(document.createElement("style"), { textContent: ".worker-cards .worker-card { width: 60px !important; }" }))`);
		await phone!.until(`[...document.querySelectorAll(".worker-screen pre")].filter(each => each.textContent !== "").length === 4`, "four agents' lines");
		expect(followed.toSorted()).toEqual([61, 62, 63, 64]);
		bridge!.output({ id: sessions.get(61)!, seq: 2, data: "\r\nstill told" });
		await phone!.until(`document.querySelector(${JSON.stringify(`${cardOf(61)} pre`)})?.textContent.endsWith("still told")`, "the first agent's new line, with the fifth left alone");
		expect(followed).toHaveLength(4);

		const { port } = bridge!;
		bridge!.stop();
		await phone!.until(`document.querySelector("[data-screen=orchestration] .status")?.textContent !== "Live"`, "the connection was lost");
		expect(await has(cardOf(61))).toBe(true);
		engine.agentStatus(sessions.get(65)!, "state=blocked:kind=permission");
		listen(port);
		await phone!.until(`document.querySelector("[data-screen=orchestration] .status")?.textContent === "Live"`, "it connected again");
		await shown(`[data-worker-group=needs-you] ${cardOf(65)}`, "what changed meanwhile");
	});
});
