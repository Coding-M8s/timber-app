import { taskName } from "../src/shared/dispatch";
import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { type PhoneBridge, startPhoneBridge } from "../src/bun/phone-bridge";
import { dispatchHandlers } from "../src/bun/phone-dispatch";
import { type PhoneCore, phoneHandlers } from "../src/bun/phone-handlers";
import { createListedIssues } from "../src/bun/phone-issues";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { newWorktreeCommand } from "../src/mainview/base-read-format";
import { type MockEngine, createMockEngine } from "../src/mainview/engine/mock";
import type { DispatchAnswer, DispatchRequest, DispatchState } from "../src/shared/dispatch";
import type { NewWorktreeRequest } from "../src/shared/model";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { otherReads } from "./support/phone";

/*
 * Dispatch on the phone (issue 1094) in headless Chrome at 390 by 844 and turned to 844 by 390: the page as it ships,
 * paired through the real bridge with a desktop that is the mock engine behind the phone's own Dispatch rules, and the
 * demo.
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
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-dispatch-")));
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

const pairingStore = () => {
	mkdirSync(join(root, `store-${stores += 1}`));
	return createPhonePairing({ file: join(root, `store-${stores}`, "phone.json"), desktopName: "Test desktop" });
};

/** A desktop with Orchestration on, on its board on the paired page. `asked` has each dispatch a phone sent, and `made` each worktree the desktop made. */
async function pairedDesktop(answered: (answer: Promise<DispatchAnswer>) => Promise<DispatchAnswer> = answer => answer) {
	const engine: MockEngine = createMockEngine();
	await engine.savePreferences({ showOrchestration: true });
	const asked: DispatchRequest[] = [];
	const made: NewWorktreeRequest[] = [];
	const { newWorktree } = engine;
	engine.newWorktree = request => {
		made.push(request);
		return newWorktree(request);
	};
	const listed = createListedIssues(engine.readIssueTrackers);
	const rules = dispatchHandlers(engine, { repositories: { includes: async path => path === TIMBER }, listed });
	const core = {
		...engine, ...rules,
		listIssues: async (request: Parameters<typeof engine.listIssues>[0]) => {
			const result = await engine.listIssues(request);
			listed.add(request.repository, result);
			return result;
		},
		dispatchIssues: (request: DispatchRequest, whyGone: () => string | null) => {
			asked.push(request);
			return answered(rules.dispatchIssues(request, whyGone));
		},
	};
	const pairing = pairingStore();
	pairing.setEnabled(true);
	const listen = (port = 0) => void (bridge = startPhoneBridge({
		host: "127.0.0.1", port, pageFolder, log: () => {}, pairing,
		handlers: { ...otherReads, ...phoneHandlers(core as unknown as PhoneCore) },
		terminals: { unsupported: null, redraw: () => undefined, size: () => ({ cols: 80, rows: 24 }), snapshot: () => ({ data: "at work", seq: 1 }) },
	}));
	listen();
	engine.onTerminalChanged(change => bridge?.send("terminalChanged", change));
	engine.onDispatchesChanged(state => bridge?.send("dispatchesTold", state));
	engine.onRepositoryChanged(path => bridge?.send("repositoryChanged", { path }));
	engine.onCrewQuestionsChanged(questions => bridge?.send("crewQuestionsChanged", questions));
	phone = await openPhonePage(bridge!.newOffer().link);
	await screen("confirm");
	await tap(".button-main");
	await openBoard();
	const state = async () => (await engine.readDispatches(TIMBER))!;
	/** Wait until the desktop's own state is as `what` says. */
	const desktop = async (what: (now: DispatchState) => boolean) => {
		for (let turn = 0; !what(await state()); turn += 1) {
			if (turn === 2000) throw new Error(`The desktop never came to it: ${JSON.stringify(await state())}`);
			await new Promise(done => setTimeout(done, 5));
		}
	};
	return { engine, asked, made, listen, state, desktop };
}

const tap = (selector: string) => phone!.tap(selector);
const screen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);
const shown = (selector: string, what: string) => phone!.until(`document.querySelector(${JSON.stringify(selector)}) !== null`, what);
const gone = (selector: string, what: string) => phone!.until(`document.querySelector(${JSON.stringify(selector)}) === null`, what);
const text = (selector: string) => phone!.evaluate<string | null>(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? null`);
const texts = (selector: string) => phone!.evaluate<string[]>(`[...document.querySelectorAll(${JSON.stringify(selector)})].map(each => each.textContent)`);
const rowOf = (key: string) => `[data-dispatch-issue="${key}"]`;
const tick = async (key: string) => {
	await tap(`${rowOf(key)} .dispatch-tick`);
	await shown(`${rowOf(key)} [data-agent]`, `${key} is ticked`);
};
const pick = (selector: string, value: string) => phone!.evaluate(`(() => { const field = document.querySelector(${JSON.stringify(selector)}); field.value = ${JSON.stringify(value)}; field.dispatchEvent(new Event("change", { bubbles: true })); })()`);

/** Turn this phone's Orchestration on, and open timber's board. */
async function openBoard(): Promise<void> {
	await screen("workspace");
	await tap("[data-open=settings]");
	await screen("settings");
	await tap("[data-orchestration-switch] [role=switch]");
	await tap("button[aria-label=Back]");
	const row = `[data-repository="${TIMBER}"] [data-repository-row=orchestration]`;
	await shown(row, "the Orchestration row showed");
	await tap(row);
	await screen("orchestration");
}

async function openDispatch(): Promise<void> {
	await tap("[data-dispatch]");
	await screen("dispatch");
	await shown("[data-dispatch-issue]", "the open issues showed");
	await shown("[data-problem], [data-note=no-command]", "the commands' place showed");
}

/** Whether the page itself moves, and what can be tapped on the screen under 44px: a tick by its whole row. */
const layout = (name: string) => phone!.evaluate<{ page: boolean; small: string[] }>(`(() => {
	const page = document.scrollingElement;
	const touched = [...document.querySelectorAll("[data-screen=${name}] :is(button:not(.status):not(.settings-gear):not(.limits-open), select, input:not([type=checkbox]), .dispatch-tick, .dispatch-race)")];
	return {
		page: page.scrollWidth <= innerWidth && page.scrollHeight <= innerHeight,
		small: touched.filter(each => { const { width, height } = each.getBoundingClientRect(); return width < 43.5 || height < 43.5; }).map(each => each.className + " " + each.textContent),
	};
})()`);

describe.skipIf(browserPath === null)("Dispatch on a phone", () => {
	test("three ticked issues with two workers at once: the desktop runs the commands shown and assigns each, both boards agree, and Start now and Remove change the desktop's queue", async () => {
		const { engine, asked, made, state, desktop } = await pairedDesktop();
		await openDispatch();
		expect(await text("[data-note=no-command]")).toBe("Tick an issue to see its command.");
		expect(await text("[data-action=dispatch]")).toBe("Dispatch");
		expect(await phone!.evaluate<boolean>(`document.querySelector("[data-action=dispatch]").disabled`)).toBe(true);
		await pick("#dispatch-limit", "2");
		for (const key of ["github:42", "github:46", "github:45"]) await tick(key);
		await phone!.until(`document.querySelector("[data-action=dispatch]")?.textContent === "Dispatch 3" && !document.querySelector("[data-action=dispatch]").disabled`, "Dispatch counts three");
		expect(await text(`${rowOf("github:42")} [data-dispatch-note]`)).toBe("Starts now");
		expect(await text(`${rowOf("github:46")} [data-dispatch-note]`)).toBe("Waits for #42");
		const commands = await texts("[data-commands=new]");
		expect(commands).toHaveLength(3);
		await tap("[data-action=dispatch]");
		await screen("orchestration");
		await desktop(now => now.workers.length === 1 && now.queue.length === 2 && now.starting.length === 0);
		await phone!.until(`document.querySelectorAll("[data-queued]").length === 2 && document.querySelector("[data-worker-limit]")?.textContent === "At most 2 at once"`, "the phone's board has the queue");
		expect(asked).toHaveLength(1);
		expect(Object.keys(asked[0]!).sort()).toEqual(["issues", "limit", "repository"]);
		for (const issue of asked[0]!.issues) expect(Object.keys(issue).sort()).toEqual(["agent", "key", "shown", "tracker", "workflow"]);
		expect(await texts("[data-commands=queued]")).toEqual([commands[1]!, commands[2]!]);
		await phone!.until(`[...document.querySelectorAll("[data-worker] .worker-issue")].some(each => each.textContent.startsWith("#42"))`, "the worker of 42");

		await tap("[data-queue-start='#46']");
		await desktop(now => now.workers.some(worker => taskName(worker) === "46"));
		await gone("[data-queued='#46']", "46 left the phone's queue");
		await tap("[data-queue-remove='#45']");
		await desktop(now => now.queue.length === 0);
		await gone("[data-queued='#45']", "45 left the phone's queue");
		expect((await state()).workers.map(taskName)).toEqual(["42", "46"]);
		// The desktop dispatches one of the phone's issues as well: it has its worktree, so no second one is made.
		const [again] = asked[0]!.issues;
		expect(await engine.dispatchIssues({ repository: TIMBER, issues: [again!] })).toEqual({ outcome: "started" });
		// Both places are taken, so its turn is asked for.
		await engine.changeDispatchQueue({ repository: TIMBER, change: { kind: "start", issue: { tracker: "github", key: "42" } } });
		await desktop(now => now.queue.length === 0 && now.failures.some(failure => failure.kind === "linked" && taskName(failure) === "42"));
		expect(made.map(request => newWorktreeCommand(request, null))).toEqual([commands[0]!, commands[1]!]);
		expect(made.map(request => request.assign)).toEqual(["assign", "assign"]);
	});

	test("another crew is picked and one issue changed, the phone follows the desktop's changes, and each starts as shown (issue 1237)", async () => {
		const { engine, state, desktop } = await pairedDesktop();
		const crews = (model: string) => ({
			list: [{ name: "Duo", implementer: { agent: "Claude Code", model: "opus" } }, { name: "Other", implementer: { agent: "Codex", model, effort: "high" } }],
			default: "Duo", repositories: {},
		});
		const save = async (change: Parameters<typeof engine.savePreferences>[0]) => expect(await engine.savePreferences(change)).toMatchObject({ outcome: "saved" });
		await save({ crews: crews("gpt-5") });
		await openDispatch();
		const then = () => texts("[data-commands=then]");
		const shows = (command: string) => phone!.until(`[...document.querySelectorAll("[data-commands=then]")].some(each => each.textContent === ${JSON.stringify(command)})`, `${command} is shown`);
		await phone!.until(`document.querySelector("#dispatch-crew")?.value === "Duo"`, "the repository's crew");
		for (const key of ["github:42", "github:46"]) await tick(key);
		await shows("claude --model opus");
		await pick("#dispatch-crew", "Other");
		await phone!.until(`[...document.querySelectorAll("[data-commands=then]")].some(each => each.textContent.startsWith("codex --model gpt-5 ") && each.textContent.includes("high"))`, "the other crew's implementer");
		// One issue changed, with a typed model.
		await tap(`${rowOf("github:46")} [data-agent="Claude Code"]`);
		await phone!.evaluate(`(() => { const field = document.querySelector(${JSON.stringify(`${rowOf("github:46")} [role=combobox]`)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, "sonnet"); field.dispatchEvent(new Event("input", { bubbles: true })); })()`);
		await shows("claude --model sonnet");
		// The crew edited at the desktop reaches the open screen.
		await save({ crews: crews("gpt-6") });
		await phone!.until(`[...document.querySelectorAll("[data-commands=then]")].some(each => each.textContent.startsWith("codex --model gpt-6 "))`, "the crew as it is now");
		expect((await then()).join("\n")).not.toContain("gpt-5");
		expect(await layout("dispatch")).toEqual({ page: true, small: [] });

		// A command the phone was not told of yet: nothing starts, and the phone reads it again.
		const { agents } = await engine.loadPreferences();
		await save({ agents: agents.map(agent => agent.name === "Claude Code" ? { ...agent, command: "claude --verbose" } : agent) });
		await tap("[data-action=dispatch]");
		await shown("[data-problem=dispatch]", "the reason");
		expect(await text("[data-problem=dispatch]")).toBe("What Claude Code starts changed at the desktop. Read the commands again. Nothing was started.");
		expect((await state()).queue).toEqual([]);
		await shows("claude --verbose --model sonnet");
		await tap("[data-action=dispatch]");
		await screen("orchestration");
		await desktop(now => now.workers.length === 1 && now.queue.length === 1 && now.starting.length === 0);
		const { workers, queue } = await state();
		expect(workers).toMatchObject([{ key: "42", agent: "Codex", model: "gpt-6", effort: "high" }]);
		expect(queue).toMatchObject([{ key: "46", agent: "Claude Code", model: "sonnet" }]);
	});

	test("a connection lost during Dispatch: the board says the result is not known, shows what started once connected, and nothing is sent again", async () => {
		const reached = Promise.withResolvers<void>();
		const { asked, made, listen, desktop } = await pairedDesktop(async answer => {
			await answer;
			reached.resolve();
			// The answer never comes.
			return new Promise<DispatchAnswer>(() => {});
		});
		await openDispatch();
		await tick("github:42");
		await phone!.until(`!document.querySelector("[data-action=dispatch]").disabled`, "Dispatch can be pressed");
		await tap("[data-action=dispatch]");
		await reached.promise;
		const { port } = bridge!;
		bridge!.stop();
		await screen("orchestration");
		await shown("[data-worker-notice]", "the notice");
		expect(await text("[data-worker-notice]")).toContain("may still have run on the desktop");
		expect(await phone!.evaluate<boolean>(`document.querySelector("[data-dispatch]").disabled`)).toBe(true);
		await desktop(now => now.workers.length === 1);
		listen(port);
		await phone!.until(`document.querySelector("[data-screen=orchestration] .status")?.textContent === "Live"`, "it connected again");
		await phone!.until(`[...document.querySelectorAll("[data-worker] .worker-issue")].some(each => each.textContent.startsWith("#42"))`, "what started");
		expect(await text("[data-worker-notice]")).toContain("The board shows what started.");
		await openDispatch();
		await phone!.until(`document.querySelector(${JSON.stringify(`${rowOf("github:42")} [data-dispatch-note]`)})?.textContent === "Has a worktree"`, "42 cannot be ticked again");
		expect([asked.length, made.length]).toEqual([1, 1]);
	});

	test("a refusal stays on the screen with its reason, and Orchestration turned off at the desktop closes it", async () => {
		const { engine, state } = await pairedDesktop();
		await openDispatch();
		await tick("github:42");
		await phone!.until(`!document.querySelector("[data-action=dispatch]").disabled`, "Dispatch can be pressed");
		// Off at the desktop, and the phone not told yet.
		await engine.savePreferences({ showOrchestration: false });
		await tap("[data-action=dispatch]");
		await shown("[data-problem=dispatch]", "the reason");
		expect(await text("[data-problem=dispatch]")).toBe("Orchestration is off at the desktop. Nothing was changed.");
		expect((await state()).queue).toEqual([]);
		bridge!.send("orchestrationChanged", { shown: false });
		await screen("workspace");
	});

	test("a race starts with the commands shown, is one card on the board, and opens its arena, upright and sideways (issue 1324)", async () => {
		const { engine, asked, state, desktop } = await pairedDesktop();
		await phone!.turn("upright");
		await openDispatch();
		await tick("github:42");
		await tap(`${rowOf("github:42")} .dispatch-race`);
		await shown(`${rowOf("github:42")} [data-racer="2"]`, "two agents of the race");
		await gone(`${rowOf("github:42")} [data-agent]`, "the one agent's fields");
		await phone!.until(`document.querySelector("[data-commands=new]")?.textContent.startsWith("timber arena new")`, "the arena's command");
		expect(await texts("[data-note=raced]")).toHaveLength(1);
		// Each agent is picked, one is added and one removed, and a model and effort are chosen.
		const racer = (at: number) => `${rowOf("github:42")} [data-racer="${at}"]`;
		await pick(`${racer(1)} [name=dispatch-racer]`, "Codex");
		await pick(`${racer(2)} [name=dispatch-racer]`, "Claude Code");
		await tap(`${rowOf("github:42")} [data-action=add-racer]`);
		await shown(racer(3), "a third agent");
		await pick(`${racer(3)} [name=dispatch-racer]`, "Codex");
		await tap(`${racer(1)} [aria-label="Remove for #42, racer 1"]`);
		await gone(racer(3), "two agents again");
		await phone!.evaluate(`(() => { const field = document.querySelector(${JSON.stringify(`${racer(2)} [role=combobox]`)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, "gpt-6"); field.dispatchEvent(new Event("input", { bubbles: true })); })()`);
		await pick(`${racer(2)} .dispatch-effort`, "high");
		await phone!.until(`/gpt-6.*high/.test(document.querySelector("[data-commands=new]")?.textContent ?? "")`, "the command has the model and effort chosen");
		const [command] = await texts("[data-commands=new]");
		expect(await layout("dispatch")).toEqual({ page: true, small: [] });
		await phone!.turn("sideways");
		expect(await layout("dispatch")).toEqual({ page: true, small: [] });
		await phone!.until(`!document.querySelector("[data-action=dispatch]").disabled`, "Dispatch can be pressed");
		await tap("[data-action=dispatch]");
		await screen("orchestration");
		await desktop(now => now.workers.filter(worker => worker.attempt !== undefined).length === 2);
		expect(command).toStartWith("timber arena new");
		expect(asked[0]!.issues[0]!.racers).toEqual([{ agent: "Claude Code" }, { agent: "Codex", model: "gpt-6", effort: "high" }]);
		expect((await state()).failures).toEqual([]);
		await shown("[data-race] [data-racer]", "the race's card");
		expect(await texts("[data-race]")).toHaveLength(1);
		expect(await texts("[data-race] [data-racer]")).toHaveLength(2);
		// The card stays in the board, and its agents scroll inside it where they do not fit.
		const inside = () => phone!.evaluate<boolean>(`(() => { const box = document.querySelector("[data-race]").getBoundingClientRect(); const open = document.querySelector("[data-open-arena]").getBoundingClientRect(); return open.bottom <= box.bottom && open.right <= box.right; })()`);
		expect(await inside()).toBe(true);
		expect(await layout("orchestration")).toEqual({ page: true, small: [] });
		// What one of them asks is under its own line, and the card keeps its shape around it.
		const attempt = (await state()).workers.find(worker => worker.attempt?.label.startsWith("codex"))!;
		const session = (await engine.listTerminals()).find(each => each.path === attempt.worktree)!;
		await engine.askCrew(session.id, "Keep the old delay, or double it on each try and cap it at a minute?");
		await shown(`[data-race] [data-racer="${attempt.attempt!.label}"] .worker-asks`, "the racer's question");
		expect(await inside()).toBe(true);
		expect(await layout("orchestration")).toEqual({ page: true, small: [] });
		await phone!.turn("upright");
		await phone!.until("innerHeight > innerWidth", "upright again");
		expect(await inside()).toBe(true);
		expect(await layout("orchestration")).toEqual({ page: true, small: [] });
		await tap("[data-open-arena]");
		await screen("arena");
		await tap("button.back");
		await screen("orchestration");
	});

	test("the demo dispatches upright and sideways, with everything to tap at least 44px and only the panels scrolling", async () => {
		bridge = startPhoneBridge({ host: "127.0.0.1", port: 0, pageFolder, handlers: { listRepositories: async () => [], listTerminals: async () => [], ...otherReads }, log: () => {}, pairing: pairingStore() });
		phone = await openPhonePage(`http://127.0.0.1:${bridge.port}/`);
		await phone.turn("upright");
		await screen("welcome");
		await tap(".button-second");
		await openBoard();
		await phone.until(`document.querySelectorAll("[data-queued]").length === 2`, "the demo's queue");
		const place = () => phone!.evaluate<{ foot: boolean; wide: boolean }>(`(() => { const button = document.querySelector("[data-dispatch]"); return { foot: button.closest(".form-foot") !== null, wide: button.getBoundingClientRect().width > innerWidth - 40 }; })()`);
		expect(await place()).toEqual({ foot: true, wide: true });
		expect(await layout("orchestration")).toEqual({ page: true, small: [] });
		await phone.turn("sideways");
		await shown(".header [data-dispatch]", "Dispatch is in the header");
		expect(await place()).toEqual({ foot: false, wide: false });
		expect(await phone.evaluate<boolean>(`document.querySelector("[data-dispatch]").getBoundingClientRect().left > innerWidth / 2`)).toBe(true);
		expect(await layout("orchestration")).toEqual({ page: true, small: [] });
		// A card's command scrolls inside it, and its buttons stay in the card.
		expect(await phone.evaluate<boolean>(`[...document.querySelectorAll("[data-queued]")].every(card => { const box = card.getBoundingClientRect(); return card.querySelector(".worker-command").clientHeight > 20 && [...card.querySelectorAll("button")].every(each => { const { bottom, right } = each.getBoundingClientRect(); return bottom <= box.bottom && right <= box.right; }); })`)).toBe(true);

		await openDispatch();
		await tick("github:42");
		expect(await layout("dispatch")).toEqual({ page: true, small: [] });
		await phone.turn("upright");
		await phone.until("innerHeight > innerWidth", "upright again");
		expect(await layout("dispatch")).toEqual({ page: true, small: [] });
		expect(await phone.evaluate<boolean>(`document.querySelector(${JSON.stringify(`${rowOf("github:42")} input`)}).checked`)).toBe(true);
		await tap("[data-action=dispatch]");
		await screen("orchestration");
		await phone.until(`[...document.querySelectorAll("[data-worker] .worker-issue")].some(each => each.textContent.startsWith("#42"))`, "the demo's new worker");
	});
});
