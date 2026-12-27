import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { PLAN_TEXT } from "../src/mainview/crew-plan-format";
import { ANSWER_NEW_MILLISECONDS } from "../src/shared/answer-question";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/*
 * The review loop on a worker's card of the Orchestration board (issue 1245),
 * in a real browser over the mock engine: the plan says who reviews, the
 * reviewer starts once the pull request is there, and Take over ends it.
 */

setDefaultTimeout(60_000);

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const REPOSITORY = "/work/timber";
const PLAN = ".crew-plan";
const CARD = `document.querySelector('.orchestration-board [aria-label="Review loop"]')`;
/** Longer than a new or moved card takes no press. */
const SETTLE = ANSWER_NEW_MILLISECONDS + 200;
const report = (state: string) => `\x1b]7501;state=${state}\x1b\\`;
const button = (scope: string, words: string) => `[...${scope}.querySelectorAll("button")].find(one => one.textContent === ${JSON.stringify(words)})`;

describe.skipIf(browserPath === null || process.platform === "win32")("the review loop on the board", () => {
	let page: BrowserPage;
	let orchestrator = "";

	/** A command of the orchestrator's, which the mock runs when its reply is read. */
	const send = (command: object) => page.evaluate(`${ENGINE}.crewCommand(${JSON.stringify(orchestrator)}, ${JSON.stringify(command)}).then(id => ${ENGINE}.crewReply(id))`);
	const worker = () => page.evaluate<string>(`(${STORE}.getState().dispatches[${JSON.stringify(REPOSITORY)}]?.workers ?? [])[0]?.worktree ?? ""`);
	const running = (path: string) => page.evaluate<{ id: string; reviewer: boolean }[]>(`${STORE}.getState().terminals.filter(session => session.path === ${JSON.stringify(path)} && session.state.kind === "running" && session.kind === "agent").map(session => ({ id: session.id, reviewer: session.reviewer === true }))`);
	const print = (id: string, state: string) => page.evaluate(`${ENGINE}.printInto(${JSON.stringify(id)}, ${JSON.stringify(report(state))})`);

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(1100, 700);
		await page.evaluate(`(async () => {
			await ${STORE}.savePreferences({ showOrchestration: true });
			await ${STORE}.runOrchestrator(${JSON.stringify(REPOSITORY)}, { kind: "new", agent: "Claude Code" }, null);
			await ${STORE}.openOrchestration(${JSON.stringify(REPOSITORY)});
		})()`);
		await page.until(`${STORE}.getState().terminals.some(one => one.orchestrator)`, "the orchestrator");
		orchestrator = await page.evaluate<string>(`${STORE}.getState().terminals.find(one => one.orchestrator).id`);
	});

	afterAll(async () => {
		await page?.close();
	});

	test("the plan says who reviews and how often before it is approved", async () => {
		await send({ command: "propose", text: JSON.stringify({ goal: "Tidy up.", tasks: [{ title: "Fix a typo", brief: "Fix it.", branch: "fix-typo" }] }) });
		await page.until(`document.querySelector("${PLAN} .crew-plan-row")`, "the plan");
		expect(await page.evaluate<string>(`document.querySelector("${PLAN}").textContent`)).toContain("reviews it up to 3 times");
		const approve = button(`document.querySelector("${PLAN}")`, PLAN_TEXT.approve);
		await page.until(`${approve} && !${approve}.disabled`, "Approve");
		await page.evaluate(`${approve}.click()`);
		await page.until(`document.querySelector('${PLAN} [aria-label="${PLAN_TEXT.approved}"]')`, "the approved plan");
	});

	test("a reviewer starts once the pull request is there, and the window keeps its height", async () => {
		await send({ command: "delegate", worker: "worker:fix-typo", text: "Fix it." });
		await page.until(`(${STORE}.getState().dispatches[${JSON.stringify(REPOSITORY)}]?.workers ?? []).length === 1`, "the worker");
		const path = await worker();
		await page.until(`${STORE}.getState().terminals.some(session => session.path === ${JSON.stringify(path)} && session.kind === "agent")`, "the worker's agent");
		const [agent] = await running(path);
		await page.evaluate(`${ENGINE}.setPullRequests(${JSON.stringify(REPOSITORY)}, { ok: true, worktrees: [{ path: ${JSON.stringify(path)}, branch: "fix-typo", outcome: "found", pullRequest: { number: 7, url: "https://github.com/example/timber/pull/7", title: "Fix a typo", state: "open", baseBranch: "main", checks: { summary: "none", passing: 0, failing: 0, pending: 0, runs: [] }, review: "none", reviewers: [], reviewersComplete: true, description: "", viewerIsAuthor: true } }] })`);
		await print(agent!.id, "working");
		await print(agent!.id, "done");
		await page.until(`${CARD}?.textContent.includes("Review round 1 of 3: reviewing.")`, "the reviewer at work");
		expect((await running(path)).filter(session => session.reviewer)).toHaveLength(1);
		expect(await page.evaluate<boolean>("document.scrollingElement.scrollHeight <= window.innerHeight")).toBe(true);
	});

	test("a reviewer that ends a turn with no review waits for you, and Take over closes it", async () => {
		const path = await worker();
		const reviewer = (await running(path)).find(session => session.reviewer)!;
		await print(reviewer.id, "working");
		await print(reviewer.id, "done");
		await page.until(`${CARD}?.textContent.includes("the reviewer waits for you.")`, "the waiting reviewer");
		const takeOver = button(CARD, "Take over");
		await page.evaluate(`${takeOver}.setAttribute("data-under-test", "")`);
		await page.middle("[data-under-test]");
		await Bun.sleep(SETTLE);
		await page.clickAt(await page.middle("[data-under-test]"));
		await page.until(`${CARD}?.textContent.includes("You took this worker over.")`, "taken over");
		expect((await running(path)).filter(session => session.reviewer)).toEqual([]);
	});
});
