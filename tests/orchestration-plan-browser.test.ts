import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { PLAN_TEXT } from "../src/mainview/crew-plan-format";
import { MEMBERSHIP_TEXT } from "../src/mainview/plan-membership-format";
import { ADD_EXPLANATION } from "../src/shared/crew-added";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/*
 * The orchestrator's plan on the Orchestration board (issue 1238), in a real browser over the mock engine: the
 * commands `timber crew` would send, the person's edits and approval, Pause, and the window that does not scroll.
 */

setDefaultTimeout(60_000);

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const REPOSITORY = "/work/timber";
const CARD = ".crew-plan";
const field = (label: string) => `${CARD} [aria-label=${JSON.stringify(label)}]`;
const button = (words: string) => `[...document.querySelectorAll("${CARD} button")].find(one => one.textContent === ${JSON.stringify(words)})`;

describe.skipIf(browserPath === null || process.platform === "win32")("the orchestrator's plan on the board", () => {
	let page: BrowserPage;
	let session = "";

	const run = (command: object) => page.evaluate<string>(`${ENGINE}.crewCommand(${JSON.stringify(session)}, ${JSON.stringify(command)})`);
	const reply = (id: string) => page.evaluate<Record<string, unknown> | null>(`${ENGINE}.crewReply(${JSON.stringify(id)})`);
	const text = () => page.evaluate<string>(`document.querySelector("${CARD}").textContent`);
	const made = () => page.evaluate<number>(`(${STORE}.getState().dispatches[${JSON.stringify(REPOSITORY)}]?.workers ?? []).length`);
	const windowHeight = () => page.evaluate<number[]>(`[document.documentElement.scrollHeight, innerHeight]`);
	async function press(words: string): Promise<void> {
		await page.until(`${button(words)} && !${button(words)}.disabled`, `the button ${words}`);
		await page.evaluate(`${button(words)}.click()`);
	}

	const tasks = [
		{ title: "Fix the port", brief: "Make the port 8080.", issue: "GH-77" },
		{ title: "Fix a typo", brief: Array.from({ length: 80 }, (_, line) => `Line ${line}`).join("\n"), branch: "fix-typo" },
		...Array.from({ length: 6 }, (_, index) => ({ title: `Task ${index}`, brief: "Do it.", branch: `tidy-part-${"abcdef"[index]}` })),
	];
	let proposal = "";

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(1100, 800);
		await page.evaluate(`(async () => {
			await ${STORE}.savePreferences({ showOrchestration: true });
			await ${STORE}.runOrchestrator(${JSON.stringify(REPOSITORY)}, { kind: "new", agent: "Claude Code" }, null);
			await ${STORE}.openOrchestration(${JSON.stringify(REPOSITORY)});
		})()`);
		await page.until(`${STORE}.getState().terminals.some(one => one.orchestrator)`, "the orchestrator");
		session = await page.evaluate<string>(`${STORE}.getState().terminals.find(one => one.orchestrator).id`);
	});

	afterAll(async () => {
		await page?.close();
	});

	test("a proposed plan shows each task with its command, and nothing is made", async () => {
		proposal = await run({ command: "propose", text: JSON.stringify({ goal: "Tidy up.", tasks }) });
		expect(await reply(proposal)).toBeNull();
		await page.until(`document.querySelector("${CARD} .crew-plan-row")`, "the plan");
		expect(await text()).toContain("--no-agent -- github:77");
		expect(await text()).toContain("--no-agent -- fix-typo");
		expect(await made()).toBe(0);
	});

	test("a long plan scrolls in the board, and the window keeps its height", async () => {
		const [box, content] = await page.evaluate<number[]>(`(groups => [groups.clientHeight, groups.scrollHeight])(document.querySelector(".orchestration-groups"))`);
		expect(content!).toBeGreaterThan(box!);
		expect(await windowHeight()).toEqual([800, 800]);
	});

	test("the person's edits are kept while the board is away, and approving sends them back", async () => {
		await page.click(field("Title of task 1"));
		await page.press("End");
		await page.type(" today");
		await page.evaluate(`${STORE}.select(${STORE}.getState().repositories.find(one => one.path === ${JSON.stringify(REPOSITORY)}).worktrees[0].id)`);
		await page.until(`!document.querySelector("${CARD}")`, "the board is away");
		await page.evaluate(`${STORE}.openOrchestration(${JSON.stringify(REPOSITORY)})`);
		await page.until(`document.querySelector(${JSON.stringify(field("Title of task 1"))})?.value === "Fix the port today"`, "the kept edit");
		await page.evaluate(`document.querySelector(${JSON.stringify(field("Remove task 8"))}).click()`);
		await press(PLAN_TEXT.approve);
		await page.until(`document.querySelector(${JSON.stringify(`${CARD} [aria-label="${PLAN_TEXT.approved}"]`)})`, "the approved plan");
		const answered = (await reply(proposal))!;
		expect(answered.decision).toBe("changed");
		const approved = JSON.parse(answered.text as string) as { tasks: { title: string }[] };
		expect(approved.tasks).toHaveLength(7);
		expect(approved.tasks[0]!.title).toBe("Fix the port today");
		expect(await made()).toBe(0);
	});

	test("Pause holds what is handed out, and Resume starts it", async () => {
		await press(PLAN_TEXT.pause);
		await page.until(`${button(PLAN_TEXT.resume)}`, "paused");
		expect(await text()).toContain(PLAN_TEXT.paused);
		expect(await reply(await run({ command: "delegate", worker: "worker:fix-typo", text: tasks[1]!.brief }))).toMatchObject({ outcome: "answered" });
		expect(await made()).toBe(0);
		await press(PLAN_TEXT.resume);
		await page.until(`(${STORE}.getState().dispatches[${JSON.stringify(REPOSITORY)}]?.workers ?? []).length === 1`, "the worker");
	});

	test("the approved plan collapses to one line by keyboard, stays so, and opens again (issue 1513)", async () => {
		const fold = `${CARD} .section-fold`;
		const heading = () => page.evaluate<{ words: string; open: string; top: number; focused: boolean }>(`(one => ({ words: one.textContent, open: one.getAttribute("aria-expanded"), top: Math.round(one.getBoundingClientRect().top), focused: document.activeElement === one }))(document.querySelector("${fold}"))`);
		const folded = (open: boolean) => page.until(`document.querySelector("${fold}")?.getAttribute("aria-expanded") === "${open}"`, open ? "the plan opened" : "the plan collapsed");
		const tasksShown = () => page.evaluate<number>(`document.querySelectorAll("${CARD} .crew-plan-row").length`);
		const handedOut = (count: number) => page.until(`(of => [...of?.queue ?? [], ...of?.workers ?? []])(${STORE}.getState().dispatches[${JSON.stringify(REPOSITORY)}]).length === ${count}`, `${count} tasks handed out`);
		await page.evaluate(`document.querySelector(".orchestration-groups").scrollTop = 0`);
		await page.evaluate(`document.querySelector("${fold}").focus({ preventScroll: true })`);
		const open = await heading();
		expect(open).toMatchObject({ words: PLAN_TEXT.approved, open: "true" });
		await page.press("Enter");
		await folded(false);
		expect(await heading()).toEqual({ words: "Approved plan: 7 tasks", open: "false", top: open.top, focused: true });
		expect(await tasksShown()).toBe(0);
		expect(await page.evaluate<boolean>(`Boolean(${button(PLAN_TEXT.clear)}) && Boolean(${button(PLAN_TEXT.pause)})`)).toBe(true);
		expect(await windowHeight()).toEqual([800, 800]);
		// Another task starts, and the board is left and come back to: the choice holds.
		expect(await reply(await run({ command: "delegate", worker: "worker:tidy-part-a", text: "Do it." }))).toMatchObject({ outcome: "answered" });
		await handedOut(2);
		await page.evaluate(`${STORE}.select(${STORE}.getState().repositories.find(one => one.path === ${JSON.stringify(REPOSITORY)}).worktrees[0].id)`);
		await page.until(`!document.querySelector("${CARD}")`, "the board is away");
		await page.evaluate(`${STORE}.openOrchestration(${JSON.stringify(REPOSITORY)})`);
		await folded(false);
		await page.evaluate(`document.querySelector(".orchestration-groups").scrollTop = 0`);
		const { top } = await heading();
		await page.click(fold);
		await folded(true);
		expect((await heading()).top).toBe(top);
		expect(await tasksShown()).toBe(7);
		expect(await windowHeight()).toEqual([800, 800]);
	});

	test("a task outside the plan asks, and is refused", async () => {
		const asked = await run({ command: "delegate", worker: "GH-99", text: "More work." });
		expect(await reply(asked)).toBeNull();
		await page.until(`document.querySelector(${JSON.stringify(`${CARD} [aria-label="${PLAN_TEXT.asks}"]`)})`, "the question");
		expect(await text()).toContain("GH-99 is not in the approved plan.");
		await page.evaluate(`document.querySelector(${JSON.stringify(field("Refuse: GH-99"))}).click()`);
		await page.until(`!document.querySelector(${JSON.stringify(`${CARD} [aria-label="${PLAN_TEXT.asks}"]`)})`, "the question went");
		expect(await reply(asked)).toMatchObject({ outcome: "refused" });
		expect(await windowHeight()).toEqual([800, 800]);
	});

	test("a worker that runs is added from its card, after saying what that means, and removed", async () => {
		await page.evaluate(`(async () => {
			await ${ENGINE}.newWorktree({ repository: ${JSON.stringify(REPOSITORY)}, name: "github:41", base: null });
			await ${STORE}.refresh();
		})()`);
		await page.until(`${STORE}.getState().repositories.find(one => one.path === ${JSON.stringify(REPOSITORY)}).worktrees.some(one => one.issue?.key === "41")`, "the worktree");
		const path = await page.evaluate<string>(`${STORE}.getState().repositories.find(one => one.path === ${JSON.stringify(REPOSITORY)}).worktrees.find(one => one.issue?.key === "41").path`);
		await page.evaluate(`${STORE}.openTerminal({ repository: ${JSON.stringify(REPOSITORY)}, worktree: ${JSON.stringify(path)}, cols: 80, rows: 24, agent: "Claude Code" })`);
		const shown = (words: string) => `[...document.querySelectorAll(".card-plan button")].find(one => one.getAttribute("aria-label")?.startsWith(${JSON.stringify(`${words}: `)}) && one.getAttribute("aria-label").includes("41") && !one.disabled)`;
		await page.until(shown(MEMBERSHIP_TEXT.add), "Add to plan");
		await page.evaluate(`${shown(MEMBERSHIP_TEXT.add)}.click()`);
		await page.until(shown(MEMBERSHIP_TEXT.confirm), "the confirmation");
		expect(await page.evaluate<boolean>(`document.body.textContent.includes(${JSON.stringify(ADD_EXPLANATION)})`)).toBe(true);
		await page.evaluate(`${shown(MEMBERSHIP_TEXT.confirm)}.click()`);
		await page.until(`document.querySelector("${CARD}").textContent.includes(${JSON.stringify(PLAN_TEXT.added)})`, "the added task");
		expect(await windowHeight()).toEqual([800, 800]);
		await page.until(shown(MEMBERSHIP_TEXT.remove), "Remove from plan");
		await page.evaluate(`${shown(MEMBERSHIP_TEXT.remove)}.click()`);
		await page.until(`!document.querySelector("${CARD}").textContent.includes(${JSON.stringify(PLAN_TEXT.added)})`, "the task is gone");
		expect(await page.evaluate<boolean>(`${STORE}.getState().terminals.some(one => one.path === ${JSON.stringify(path)} && one.state.kind === "running")`)).toBe(true);
	});
});
