import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type PhoneBridge, startPhoneBridge } from "../src/bun/phone-bridge";
import { type PhoneRuleParts, phoneCore, phoneHandlers } from "../src/bun/phone-handlers";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { PLAN_TEXT } from "../src/mainview/crew-plan-format";
import { type MockEngine, createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { CLEAR_UNKNOWN } from "../src/phone/plan-send";
import { CLEAR_PLAN_TEXT } from "../src/phone/screens/ClearPlanSheet";
import { PLAN_REVIEW_TEXT } from "../src/phone/screens/PlanReviewScreen";
import { ANSWER_NEW_MILLISECONDS } from "../src/shared/answer-question";
import { type CrewPlanDecision, PLAN_CHANGED } from "../src/shared/crew-plan";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { passClock } from "./support/page-clock";
import { otherReads } from "./support/phone";
import { phonePageFolder } from "./support/phone-page-build";

/*
 * The orchestrator and its plan on a phone (issue 1243) in headless Chrome, upright and sideways: the page as it
 * ships, paired through the real bridge and the real phone rules with a desktop that is the mock engine.
 */

setDefaultTimeout(90_000);

const TIMBER = "/work/timber";
const tasks = [
	{ title: "Fix the port", brief: "Make the port 8080.", branch: "fix-port" },
	{ title: "Fix a typo", brief: Array.from({ length: 80 }, (_, line) => `Line ${line}`).join("\n"), branch: "fix-typo" },
	{ title: "Tidy the docs", brief: "Tidy them.", branch: "tidy-docs" },
];

describe.skipIf(browserPath === null)("the orchestrator and its plan on a phone", () => {
	let root: string;
	let engine: MockEngine;
	let bridge: PhoneBridge;
	let pairing: ReturnType<typeof createPhonePairing>;
	let phone: PhonePage;
	let session = "";
	/** Whether the phone is told of plan changes: off, it has to find one out. */
	let told = true;
	/** What a phone's decision waits for on the desktop, when a test holds one. */
	let held: Promise<void> | null = null;
	/** The bridge, on a free port at first and on the same one again. */
	let serve: (port: number) => PhoneBridge;

	beforeAll(async () => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-plan-")));
		const pageFolder = await phonePageFolder();
		engine = createMockEngine(structuredClone(sampleRepositories));
		await engine.savePreferences({ showOrchestration: true });
		pairing = createPhonePairing({ file: join(root, "phone.json"), desktopName: "Test desktop" });
		pairing.setEnabled(true);
		// Off, so the test of a plan that creates an issue can allow it.
		pairing.setPermission("issues", false);
		const parts = {
			repositories: { includes: async (path: string) => (await engine.listRepositories()).some(each => each.path === path) },
			// The phone's start of a session, which asks the record of removals (tests/phone-removing-start.test.ts).
			wakes: { open: (request: Parameters<MockEngine["openTerminal"]>[0]) => engine.openTerminal(request) },
			removals: { holds: () => false },
			crewPlans: {
				decide: async (decision: CrewPlanDecision) => {
					await held;
					return engine.decideCrewPlan(decision);
				},
				decideAsk: engine.decideCrewTask,
			},
		} as unknown as PhoneRuleParts;
		serve = port => startPhoneBridge({
			host: "127.0.0.1", port, pageFolder, log: () => {}, pairing,
			handlers: { ...otherReads, ...phoneHandlers(phoneCore(engine, parts, { send: async () => ({ outcome: "refused", message: "Not asked here." }) })) },
			terminals: { unsupported: null, redraw: () => undefined, size: () => ({ cols: 80, rows: 24 }), snapshot: () => ({ data: "the orchestrator\r\nis planning", seq: 1 }) },
		});
		bridge = serve(0);
		engine.onTerminalChanged(change => bridge.send("terminalChanged", change));
		engine.onCrewPlanChanged(view => void (told && bridge.send("crewPlanChanged", view)));
		phone = await openPhonePage(bridge.newOffer().link);
		await phone.turn("upright");
		await screen("confirm");
		await phone.tap(".button-main");
		await screen("workspace");
		await phone.tap("[data-open=settings]");
		await screen("settings");
		await phone.tap("[data-orchestration-switch] [role=switch]");
		await shown("[data-orchestration-switch=on]");
		await phone.tap("button[aria-label=Back]");
		await screen("workspace");
		const row = `[data-repository="${TIMBER}"] [data-repository-row=orchestration]`;
		await shown(row);
		await phone.tap(row);
		await screen("orchestration");
	});

	afterAll(async () => {
		await phone?.close();
		bridge?.stop();
		rmSync(root, { recursive: true, force: true });
	});

	const json = JSON.stringify;
	const screen = (name: string) => phone.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);
	const shown = (selector: string) => phone.until(`document.querySelector(${json(selector)}) !== null`, `${selector} showed`);
	const gone = (selector: string) => phone.until(`document.querySelector(${json(selector)}) === null`, `${selector} went`);
	const text = (selector: string) => phone.evaluate<string>(`document.querySelector(${json(selector)})?.textContent ?? ""`);
	const says = (selector: string, words: string) => phone.until(`document.querySelector(${json(selector)})?.textContent.includes(${json(words)})`, `${selector} says ${words}`);
	const value = (selector: string) => phone.evaluate<string>(`document.querySelector(${json(selector)}).value`);
	const enabled = (selector: string) => phone.until(`document.querySelector(${json(selector)})?.disabled === false`, `${selector} takes a press`);
	/** Press a button once it takes one. */
	async function press(selector: string): Promise<void> {
		await enabled(selector);
		await phone.tap(selector);
	}
	/**
	 * Press Approve or Send back, which take a press only once the plan has been on screen long enough to read. The
	 * page's clock is moved past that, after two frames, by when the screen has noted since when it shows the plan.
	 */
	async function decide(selector: string): Promise<void> {
		await enabled(selector);
		await phone.evaluate(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(null))))`);
		await passClock(phone, ANSWER_NEW_MILLISECONDS);
		await press(selector);
	}
	/** The page never scrolls, in either direction. */
	const fits = () => phone.evaluate<boolean>(`(page => page.scrollWidth <= innerWidth && page.scrollHeight <= innerHeight)(document.scrollingElement)`);
	/** The buttons of the screen smaller than a finger. */
	const small = (name: string) => phone.evaluate<string[]>(`[...document.querySelectorAll("[data-screen=${name}] button:not(.status):not(.settings-gear):not(.limits-open)")].filter(each => { const box = each.getBoundingClientRect(); return box.width < 43.5 || box.height < 43.5; }).map(each => each.textContent)`);
	async function bothWays(name: string): Promise<void> {
		for (const way of ["sideways", "upright"] as const) {
			await phone.turn(way);
			await screen(name);
			expect([way, await fits(), await small(name)]).toEqual([way, true, []]);
		}
	}
	/** `timber crew propose` from the orchestrator's session. The mock runs a command when its reply is read. */
	async function propose(goal: string, proposed: object[] = tasks): Promise<string> {
		const id = (await engine.crewCommand(session, { command: "propose", text: json({ goal, tasks: proposed }) }))!;
		expect(await engine.crewReply(id)).toBeNull();
		return id;
	}

	const PLAN_CARD = "[data-card=plan]";
	const APPROVE = "[data-action=approve]";
	const TITLE = "[aria-label='Title of task 1']";

	test("the orchestrator is the first card, and Plan starts it with a goal typed here, showing the command and message first", async () => {
		await shown("[data-card=orchestrator]");
		expect(await phone.evaluate<string>(`document.querySelector("[data-card]").dataset.card`)).toBe("orchestrator");
		await press("[data-orchestrator-plan]");
		await screen("plan-start");
		await shown("[data-commands=orchestrator]");
		expect(await text("[data-commands=orchestrator]")).not.toBe("");
		await phone.tap("textarea[name=goal]");
		await phone.type("Tidy the project.");
		await says("[data-commands=message]", "Tidy the project.");
		await bothWays("plan-start");
		await press("[data-action=plan]");
		await screen("orchestration");
		await shown("[data-orchestrator-open]");
		const orchestrator = (await engine.listTerminals()).find(each => each.orchestrator)!;
		session = orchestrator.id;
		expect(orchestrator.worktree).not.toBe("");
		await says("[data-card=orchestrator] pre", "is planning");
	});

	test("a proposed plan appears live, shows each task's parts, and fits both ways", async () => {
		expect(await phone.evaluate<boolean>(`document.querySelector("${PLAN_CARD}") !== null`)).toBe(false);
		await propose("Tidy up.");
		await shown(`${PLAN_CARD} [data-plan-row]`);
		for (const words of ["1. Fix the port", "Claude Code", PLAN_TEXT.none, "--no-agent -- fix-port", "Make the port 8080."]) await says(PLAN_CARD, words);
		await bothWays("orchestration");
	});

	test("a task is changed and removed, the plan approved, and the phone's own approval is no news to it", async () => {
		await press("[data-plan-review]");
		await screen("plan-review");
		await shown(TITLE);
		await bothWays("plan-review");
		await phone.tap(TITLE);
		await phone.press("End");
		await phone.type(" today");
		await press("[aria-label='Remove task 3']");
		await gone("[aria-label='Title of task 3']");
		await decide(APPROVE);
		await screen("orchestration");
		await says(PLAN_CARD, PLAN_TEXT.approved);
		await says(PLAN_CARD, "Fix the port today");
		const view = (await engine.readCrewPlan(TIMBER))!;
		expect(view.proposed).toBeNull();
		expect(view.approved!.rows.map(row => row.title)).toEqual(["Fix the port today", "Fix a typo"]);
		expect(await text("[data-screen=orchestration]")).not.toContain(PLAN_REVIEW_TEXT.changed);
	});

	test("Pause and Resume work from the phone", async () => {
		await press("[data-plan-pause]");
		await says(PLAN_CARD, PLAN_TEXT.paused);
		expect((await engine.readCrewPlan(TIMBER))!.paused).toBe(true);
		await press("[data-plan-pause]");
		await says("[data-plan-pause]", PLAN_TEXT.pause);
		await phone.until(`!document.querySelector("${PLAN_CARD}").textContent.includes(${json(PLAN_TEXT.paused)})`, "the note went");
		expect((await engine.readCrewPlan(TIMBER))!.paused).toBe(false);
	});

	test("a plan that changes while it is reviewed is replaced, and the screen says so", async () => {
		await propose("Second.", [{ title: "Old task", brief: "Do it.", branch: "old-task" }]);
		await says(PLAN_CARD, "Old task");
		await press("[data-plan-review]");
		await shown(TITLE);
		await propose("Third.", [{ title: "New task", brief: "Do it instead.", branch: "new-task" }]);
		await shown("[data-plan-changed]");
		expect(await value(TITLE)).toBe("New task");
		await phone.tap("button[aria-label=Back]");
		await screen("orchestration");
	});

	test("a change made by another device's decision is said, also while that decision runs", async () => {
		await press("[data-plan-review]");
		await shown(TITLE);
		const view = (await engine.readCrewPlan(TIMBER))!;
		const rows = view.proposed!.rows.map(row => ({ ...row, title: "Edited at the desktop" }));
		bridge.send("crewPlanChanged", { ...view, deciding: true, proposed: { ...view.proposed!, revision: view.proposed!.revision + 1, rows } });
		await shown("[data-plan-changed]");
		expect(await value(TITLE)).toBe("Edited at the desktop");
		bridge.send("crewPlanChanged", view);
		await phone.until(`document.querySelector(${json(TITLE)})?.value === "New task"`, "the plan came back");
		await phone.tap("button[aria-label=Back]");
		await screen("orchestration");
	});

	test("approving a plan that changed unheard is refused and shows the new one first", async () => {
		await press("[data-plan-review]");
		await shown(TITLE);
		told = false;
		await propose("Fourth.", [{ title: "Newest task", brief: "Do this.", branch: "newest-task" }]);
		await decide(APPROVE);
		await shown("[data-problem=plan]");
		await phone.until(`document.querySelector(${json(TITLE)})?.value === "Newest task"`, "the new plan showed");
		expect((await engine.readCrewPlan(TIMBER))!.proposed!.rows[0]!.title).toBe("Newest task");
		told = true;
	});

	test("a plan that creates an issue is approved only once the desktop allows issues to be made", async () => {
		await phone.tap("button[aria-label=Back]");
		await screen("orchestration");
		await propose("Fifth.", [{ title: "Document it", brief: "Write it down.", newIssue: { title: "Document the port", body: "Say which." } }]);
		await says(PLAN_CARD, "Document the port");
		// Opened twice: the first time says the plan changed since the screen of the one before was left.
		await press("[data-plan-review]");
		await shown(TITLE);
		await phone.tap("button[aria-label=Back]");
		await screen("orchestration");
		await press("[data-plan-review]");
		await says("[data-plan-why]", PLAN_REVIEW_TEXT.issuesOff);
		expect(await phone.evaluate<boolean>(`document.querySelector("${APPROVE}").disabled`)).toBe(true);
		pairing.setPermission("issues", true);
		bridge.send("permissionsChanged", pairing.permissions());
		// The tracker is slow, so the screen is looked at while the approval runs.
		const create = engine.createIssue;
		let release = () => {};
		const held = new Promise<void>(done => void (release = done));
		engine.createIssue = async (repository, request) => {
			await held;
			return create(repository, request);
		};
		await decide(APPROVE);
		await says(APPROVE, "Approving");
		expect(await phone.evaluate<boolean>(`document.querySelector("[data-plan-changed]") !== null`)).toBe(false);
		release();
		await screen("orchestration");
		engine.createIssue = create;
		await says(PLAN_CARD, PLAN_TEXT.approved);
		const [row] = (await engine.readCrewPlan(TIMBER))!.approved!.rows;
		expect(row!.issue.kind).toBe("use");
		expect(await phone.evaluate<boolean>(`document.querySelector("[data-worker-notice]") !== null`)).toBe(false);
	});

	const FOLD = `${PLAN_CARD} .plan-fold`;
	const folded = (open: boolean) => phone.until(`document.querySelector(${json(FOLD)})?.getAttribute("aria-expanded") === "${open}"`, open ? "the plan opened" : "the plan collapsed");
	/** Where the approved plan's heading is, and how high a target it is. */
	const heading = () => phone.evaluate<{ words: string; top: number; height: number }>(`(one => ({ words: one.textContent, top: Math.round(one.getBoundingClientRect().top), height: one.getBoundingClientRect().height }))(document.querySelector(${json(FOLD)}))`);
	const kept = () => phone.evaluate<string | null>(`localStorage.getItem("timber-phone-collapsed-plans")`);
	const approvedRows = () => phone.evaluate<number>(`document.querySelectorAll(${json(`${PLAN_CARD} [aria-label="${PLAN_TEXT.approved}"] [data-plan-row]`)}).length`);
	async function board(): Promise<void> {
		await screen("workspace");
		const row = `[data-repository="${TIMBER}"] [data-repository-row=orchestration]`;
		await shown(row);
		await phone.tap(row);
		await screen("orchestration");
	}

	test("the approved plan collapses to one line where it is, is kept over leaving and a reload, and the next one starts open (issue 1513)", async () => {
		await shown(FOLD);
		await phone.evaluate(`document.querySelector(${json(FOLD)}).scrollIntoView({ block: "center" })`);
		const open = await heading();
		expect(open.words).toBe(PLAN_TEXT.approved);
		expect(open.height).toBeGreaterThanOrEqual(44);
		await phone.tap(FOLD);
		await folded(false);
		const shut = await heading();
		expect(shut.words).toBe("Approved plan: 1 task");
		expect(shut.height).toBeGreaterThanOrEqual(44);
		expect(await approvedRows()).toBe(0);
		expect(await fits()).toBe(true);
		// Opening where it is moves nothing above what opens.
		await phone.tap(FOLD);
		await folded(true);
		expect((await heading()).top).toBe(shut.top);
		expect(await approvedRows()).toBe(1);
		expect(await kept()).toBe("{}");
		// Collapsing moves nothing either, from a place the board can keep: the first one here may have run out of board.
		await phone.tap(FOLD);
		await folded(false);
		expect((await heading()).top).toBe(shut.top);

		await phone.tap("button[aria-label='Back to Workspace']");
		await board();
		await folded(false);
		await phone.evaluate(`window.beforeReload = true; setTimeout(() => location.reload(), 0)`);
		await phone.until(`!window.beforeReload && document.querySelector("[data-screen=workspace]") !== null`, "the page was loaded again");
		await board();
		await folded(false);

		const id = await propose("Next.", [{ title: "Next task", brief: "Do it.", branch: "next-task" }]);
		const { proposed } = (await engine.readCrewPlan(TIMBER))!;
		await engine.decideCrewPlan({ repository: TIMBER, planId: proposed!.id, revision: proposed!.revision, decision: "approve", rows: proposed!.rows });
		expect(await engine.crewReply(id)).toMatchObject({ outcome: "answered" });
		await says(PLAN_CARD, "Next task");
		await folded(true);
		await phone.tap(FOLD);
		await folded(false);
	});

	test("a plan too large to send from a phone is not approved here, and is still sent back", async () => {
		const long = Array.from({ length: 12 }, (_, at) => ({ title: `Long ${at}`, brief: "Say a lot. ".repeat(360), branch: `long-part-${"abcdefghijkl"[at]}` }));
		const id = await propose("Sixth.", long);
		await says(PLAN_CARD, "Long 11");
		await press("[data-plan-review]");
		await says("[data-plan-why]", PLAN_REVIEW_TEXT.tooLarge);
		expect(await phone.evaluate<boolean>(`document.querySelector("${APPROVE}").disabled`)).toBe(true);
		await phone.evaluate(`document.querySelector(${json(`[aria-label="${PLAN_TEXT.comment}"]`)}).scrollIntoView()`);
		await phone.tap(`[aria-label="${PLAN_TEXT.comment}"]`);
		await phone.type("Make it shorter.");
		await decide("[data-action=send-back]");
		await screen("orchestration");
		await phone.until(`document.querySelector("${PLAN_CARD}") === null || !document.querySelector("${PLAN_CARD}").textContent.includes("Long 11")`, "the plan went");
		expect(await engine.crewReply(id)).toMatchObject({ outcome: "answered", decision: "rejected", text: "Make it shorter." });
	});

	test("a plan decided at the desktop leaves the review screen, and the board says so", async () => {
		await propose("Seventh.", [{ title: "Last task", brief: "Do it.", branch: "last-task" }]);
		await says(PLAN_CARD, "Last task");
		await press("[data-plan-review]");
		await shown(TITLE);
		const { planId, revision } = await engine.readCrewPlan(TIMBER).then(view => ({ planId: view!.proposed!.id, revision: view!.proposed!.revision }));
		await engine.decideCrewPlan({ repository: TIMBER, planId, revision, decision: "send-back", comment: "Not yet." });
		await screen("orchestration");
		await says("[data-worker-notice]", PLAN_REVIEW_TEXT.gone);
	});

	const SHEET = "[data-sheet=clear-plan]";
	const CLEAR = "[data-action=clear-plan]";
	/** Propose a plan of these tasks and approve it at the desktop, and wait until the phone shows it. */
	async function approved(...titles: string[]) {
		await propose(titles[0]!, titles.map((title, at) => ({ title, brief: "Do it.", branch: `part-${"abc"[at]}-${title.toLowerCase().replaceAll(" ", "-")}` })));
		const { proposed } = (await engine.readCrewPlan(TIMBER))!;
		await engine.decideCrewPlan({ repository: TIMBER, planId: proposed!.id, revision: proposed!.revision, decision: "approve", rows: proposed!.rows });
		await says(PLAN_CARD, titles[0]!);
		return (await engine.readCrewPlan(TIMBER))!;
	}
	/** Open the sheet and wait until a press on it counts. */
	async function askClear(): Promise<void> {
		await press("[data-plan-clear]");
		await shown(SHEET);
		await passClock(phone, ANSWER_NEW_MILLISECONDS);
	}
	const planLeft = async () => (await engine.readCrewPlan(TIMBER))!.approved;
	const counts = () => phone.evaluate<string[]>(`[...document.querySelectorAll("[data-clear-count]")].map(each => each.textContent)`);

	test("Clear plan asks first, fits at 320 wide both ways, and the plan leaves the desktop's board too (issue 1560)", async () => {
		await approved("Keep me", "And me");
		const heard: unknown[] = [];
		const stop = engine.onCrewPlanChanged(view => void heard.push(view.approved));
		await askClear();
		for (const words of [CLEAR_PLAN_TEXT.title, CLEAR_PLAN_TEXT.note]) await says(SHEET, words);
		expect(await counts()).toEqual(["2 tasks not handed out."]);
		for (const way of ["sideways", "upright"] as const) {
			await phone.turn(way, true);
			// The sheet lies over the whole screen, not inside the board that scrolls.
			expect(await phone.evaluate<boolean>(`(box => box.left === 0 && box.top === 0 && box.width === innerWidth && box.height === innerHeight)(document.querySelector(".sheet-backdrop").getBoundingClientRect())`)).toBe(true);
			expect([way, await fits(), await small("orchestration")]).toEqual([way, true, []]);
		}
		await phone.turn("upright");
		await press(`${SHEET} [data-action=cancel]`);
		await gone(SHEET);
		expect(await planLeft()).not.toBeNull();
		await askClear();
		await phone.evaluate(`history.back()`);
		await gone(SHEET);
		await screen("orchestration");
		await askClear();
		await press(CLEAR);
		await gone(SHEET);
		await gone("[data-plan-clear]");
		expect(await planLeft()).toBeNull();
		expect(heard.at(-1)).toBeNull();
		expect(await phone.evaluate<boolean>(`document.querySelector("[data-worker-notice]") !== null`)).toBe(false);
		stop();
	});

	test("a collapsed plan is cleared too, and a task that did not start says so and is counted (issue 1560)", async () => {
		const view = await approved("Never ran", "Runs fine");
		const [one, two] = view.approved!.rows;
		const branch = (row: typeof one) => row!.issue.kind === "none" ? row!.issue.branch : "";
		bridge.send("crewPlanChanged", { ...view, approved: { ...view.approved!, rows: [one!, two!].map(row => ({ ...row, delegatedBy: "d" })) } });
		bridge.send("dispatchesTold", {
			repository: TIMBER, starting: [], queue: [], failures: [], notStarted: [`worker:${branch(one)}`], limit: 3, taken: 1, notOffered: [],
			workers: [{ branch: branch(two), delegated: `worker:${branch(two)}`, brief: "", agent: null, workflow: null, worktree: "/work/two", place: true }],
		});
		await says(PLAN_CARD, "Did not start");
		await phone.tap(FOLD);
		await folded(false);
		// At 320 wide the collapsed heading and the button share a line, and neither is cut off by the card.
		await phone.turn("upright", true);
		expect(await phone.evaluate<boolean>(`(card => [...card.querySelectorAll(".plan-approved-head button")].every(each => { const box = each.getBoundingClientRect(); return box.right <= card.getBoundingClientRect().right && box.width >= 43.5 && box.height >= 43.5 && each.scrollWidth <= each.clientWidth; }))(document.querySelector(${json(PLAN_CARD)}))`)).toBe(true);
		await phone.turn("upright");
		await askClear();
		expect(await counts()).toEqual(["1 task still running.", "1 task did not start."]);
		await press(CLEAR);
		await gone(SHEET);
		await gone("[data-plan-clear]");
		expect(await planLeft()).toBeNull();
	});

	test("a plan replaced since the phone showed it is not cleared, and the phone says why (issue 1560)", async () => {
		await approved("First plan");
		await askClear();
		// Unheard: the desktop refuses the press.
		told = false;
		await propose("Second plan", [{ title: "Second plan", brief: "Do it.", branch: "second-plan" }]);
		const { proposed } = (await engine.readCrewPlan(TIMBER))!;
		await engine.decideCrewPlan({ repository: TIMBER, planId: proposed!.id, revision: proposed!.revision, decision: "approve", rows: proposed!.rows });
		await press(CLEAR);
		await says("[data-worker-notice]", PLAN_CHANGED);
		await gone(SHEET);
		await says(PLAN_CARD, "Second plan");
		expect((await planLeft())!.id).toBe(proposed!.id);
		told = true;

		// Heard while the sheet is open: nothing is left to press but Close.
		await askClear();
		await approved("Third plan");
		await says(SHEET, PLAN_CHANGED);
		expect(await phone.evaluate<boolean>(`document.querySelector(${json(CLEAR)}) !== null`)).toBe(false);
		await press(`${SHEET} [data-action=cancel]`);
		await gone(SHEET);

		// Cleared at the desktop: the sheet goes.
		await askClear();
		await engine.decideCrewPlan({ repository: TIMBER, planId: (await planLeft())!.id, decision: "clear" });
		await gone(SHEET);
	});

	test("a connection lost during a clear says it is not known whether the plan was cleared, and the plan is read again (issue 1560)", async () => {
		await approved("Lost one");
		await askClear();
		let release = () => {};
		held = new Promise<void>(done => void (release = done));
		await press(CLEAR);
		await says(CLEAR, CLEAR_PLAN_TEXT.clearing);
		const { port } = bridge;
		bridge.stop();
		await says("[data-worker-notice]", CLEAR_UNKNOWN);
		await gone(SHEET);
		// The desktop clears it with no phone to hear, so only a read can tell the phone.
		release();
		held = null;
		await phone.until(`document.querySelector("[data-connection]").textContent === "Not connected"`, "the page said it lost the desktop");
		expect(await phone.evaluate<boolean>(`document.querySelector("[data-plan-clear]")?.disabled === true`)).toBe(true);
		for (let round = 0; round < 100 && await planLeft() !== null; round += 1) await Bun.sleep(20);
		expect(await planLeft()).toBeNull();
		bridge = serve(port);
		await phone.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
		await gone("[data-plan-clear]");
	});

	test("a race wider than Workers at once says so on its task, and is not approved (issue 1325)", async () => {
		await propose("Race it.", [{ title: "Race the port", brief: "Do it.", branch: "race-port" }]);
		await says(PLAN_CARD, "Race the port");
		await press("[data-plan-review]");
		await shown(TITLE);
		const view = (await engine.readCrewPlan(TIMBER))!;
		const rows = view.proposed!.rows.map(row => ({ ...row, agent: "", racers: [{ agent: "Claude Code" }, { agent: "Codex" }] }));
		bridge.send("crewPlanChanged", { ...view, proposed: { ...view.proposed!, revision: view.proposed!.revision + 1, rows } });
		await shown("[data-plan-race]");
		await enabled(APPROVE);
		bridge.send("dispatchesTold", { repository: TIMBER, starting: [], workers: [], queue: [], failures: [], limit: 1, taken: 0, notOffered: [] });
		await says("[data-plan-row] [role=alert]", "Workers at once is 1.");
		await phone.until(`document.querySelector(${json(APPROVE)}).disabled === true`, "Approve takes no press");
	});

	test("forgetting the desktop forgets what was collapsed (issue 1513)", async () => {
		expect(await kept()).not.toBeNull();
		await phone.tap("button[aria-label=Back]");
		await screen("orchestration");
		await phone.tap("button[aria-label='Back to Workspace']");
		await screen("workspace");
		await phone.tap("[data-open=settings]");
		await screen("settings");
		await phone.tap("[data-action=disconnect]");
		await screen("welcome");
		expect(await kept()).toBeNull();
	});
});
