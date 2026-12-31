import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The sidebar's Agents view (issue 1656) in a real browser, over the mock
 * engine: the switch and its memory, the filter, opening a chat, an
 * asleep one too, starting an orchestrator, the keyboard, and only the list
 * scrolling. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const TIMBER = "/work/timber";
const SPIKE = "/work/timber-worktrees/spike-new-idea";
const SWITCH = ".sidebar-switch button";
const CHAT = ".agent-chat";
const view = (label: string) => `[...document.querySelectorAll("${SWITCH}")].find(button => button.textContent === "${label}")`;
const chat = (title: string) => `[...document.querySelectorAll("${CHAT}")].find(row => row.querySelector(".agent-chat-title").textContent === ${JSON.stringify(title)})`;
const titles = `[...document.querySelectorAll("${CHAT} .agent-chat-title")].map(title => title.textContent)`;
const timber = `document.querySelector('.agent-groups [data-repository="${TIMBER}"]')`;
const windowSize = `[document.documentElement.scrollWidth, document.documentElement.scrollHeight]`;

describe.skipIf(browserPath === null || process.platform === "win32")("the sidebar's Agents view in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(1100, 520);
		await page.evaluate(`${STORE}.savePreferences({ showOrchestration: true })`);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	const open = (worktree: string, name: string) => page.evaluate(`${STORE}.openTerminal({ repository: ${JSON.stringify(TIMBER)}, worktree: ${JSON.stringify(worktree)}, cols: 80, rows: 24, agent: "Claude Code", name: ${JSON.stringify(name)} }).then(() => null)`);

	test("the switch changes the list by keyboard, and the choice is saved", async () => {
		await page.evaluate(`${view("Agents")}.focus()`);
		await page.press("Enter");
		await page.until(`document.querySelector(".sidebar.agents .agent-offer") !== null`, "the Agents view");
		expect(await page.evaluate<string>(`document.querySelector(".sidebar .filter").placeholder`)).toBe("Filter chats");
		expect(await page.evaluate<string>(`${view("Agents")}.getAttribute("aria-pressed")`)).toBe("true");
		await page.until(`window.timberTestEngine.loadLayout().then(layout => layout.sidebarView === "agents")`, "the choice saved");
	}, 30_000);

	test("a repository with no orchestrator offers to start one, and its chat opens", async () => {
		const start = `${timber}.querySelector(".agent-offer button")`;
		await page.until(`${start}?.disabled === false && ${start}.title.startsWith("Runs: claude")`, "the offer with its command");
		await page.evaluate(`${start}.focus()`);
		await page.press("Enter");
		await page.until(`${chat("Orchestrator")}?.getAttribute("aria-current") === "true"`, "the orchestrator, on screen");
		expect(await page.evaluate<boolean>(`${timber}.querySelector(".agent-offer") === null`)).toBe(true);
		expect(await page.evaluate<boolean>(`${timber}.querySelector(".agent-lead .session-chip-pick") !== null`)).toBe(true);
	}, 30_000);

	test("a worker's chat sits further in than its orchestrator's", async () => {
		await open("/work/timber-worktrees/feat-github-issue-lookup", "worker chat");
		const left = (row: string) => `${row}.querySelector(".agent-chat-title").getBoundingClientRect().left`;
		const worker = `${timber}.querySelector(".agent-workers .agent-chat")`;
		await page.until(`${worker} !== null`, "a worker");
		expect(await page.evaluate<number>(`${left(worker)} - ${left(chat("Orchestrator"))}`)).toBe(15);
	}, 30_000);

	test("a click opens a chat in its worktree, a sleeping one too", async () => {
		await open(SPIKE, "spike chat");
		await open(TIMBER, "main chat");
		await page.until(`${chat("spike chat")} !== undefined && ${chat("main chat")} !== undefined`, "both listed");
		await page.evaluate(`${chat("spike chat")}.click()`);
		await page.until(`${chat("spike chat")}.getAttribute("aria-current") === "true" && ${STORE}.getState().selection.worktree.endsWith(${JSON.stringify(SPIKE)})`, "opened in its worktree");
		await page.evaluate(`${STORE}.sleepSession(${STORE}.getState().terminals.find(session => session.name === "spike chat").id).then(() => null)`);
		await page.until(`${chat("spike chat")}?.querySelector(".row-agent.asleep") != null`, "listed once, asleep");
		expect((await page.evaluate<string[]>(titles)).filter(title => title === "spike chat")).toHaveLength(1);
		await page.evaluate(`${chat("main chat")}.click()`);
		await page.evaluate(`${chat("spike chat")}.click()`);
		await page.until(`${chat("spike chat")}?.getAttribute("aria-current") === "true" && ${chat("spike chat")}.querySelector(".row-agent.asleep") === null`, "started again by the click");
	}, 30_000);

	test("a row that moves as its state changes keeps the keyboard", async () => {
		await open(SPIKE, "other chat");
		await page.until(`${chat("other chat")} !== undefined`, "listed");
		await page.evaluate(`(() => {
			for (const session of ${STORE}.getState().terminals) window.timberTestEngine.agentStatus(session.id, "state=idle");
		})()`);
		const last = `[...${timber}.querySelectorAll(".agent-chats:last-of-type .agent-chat")].at(-1)`;
		await page.until(`${last} !== undefined && ${last}.querySelector(".row-agent.status-idle") !== null`, "idle");
		const name = await page.evaluate<string>(`${last}.querySelector(".agent-chat-title").textContent`);
		await page.evaluate(`${last}.focus()`);
		await page.evaluate(`window.timberTestEngine.agentStatus(document.activeElement.dataset.chat, "state=blocked:kind=permission")`);
		const first = `${timber}.querySelector(".agent-chats:last-of-type .agent-chat")`;
		await page.until(`${first}.querySelector(".agent-chat-title").textContent === ${JSON.stringify(name)}`, "first now");
		await page.until(`document.activeElement === ${first}`, "still focused");
	}, 30_000);

	test("the filter searches chats", async () => {
		await page.evaluate(`document.querySelector(".sidebar .filter").focus()`);
		await page.type("spike");
		await page.until(`JSON.stringify(${titles}) === '["spike chat","other chat"]' || JSON.stringify(${titles}) === '["other chat","spike chat"]'`, "the worktree's chats");
		await page.evaluate(`document.querySelector(".sidebar .filter").select()`);
		await page.type("zzz");
		await page.until(`document.querySelector(".sidebar").textContent.includes("Nothing matches.")`, "nothing");
		await page.evaluate(`document.querySelector(".sidebar .filter").select()`);
		await page.press("Delete");
		await page.until(`${chat("main chat")} !== undefined`, "all again");
	}, 30_000);

	test("a repository folds, saying what its agents need", async () => {
		const header = `${timber}.querySelector(".group-header")`;
		await page.evaluate(`${header}.click()`);
		await page.until(`${header}.getAttribute("aria-expanded") === "false" && ${timber}.querySelector("${CHAT}") === null`, "folded");
		expect(await page.evaluate<string>(`${header}.textContent`)).toContain("needs you");
		await page.evaluate(`${header}.click()`);
		await page.until(`${timber}.querySelector("${CHAT}") !== null`, "open");
	}, 30_000);

	test("only the list scrolls, never the window", async () => {
		for (let index = 0; index < 10; index += 1) await open(SPIKE, `extra ${index}`);
		await page.until(`${chat("extra 9")} !== undefined`, "a long list");
		expect(await page.evaluate<boolean>(`(() => { const list = document.querySelector(".agent-groups"); return list.scrollHeight > list.clientHeight; })()`)).toBe(true);
		expect(await page.evaluate<number[]>(windowSize)).toEqual([1100, 520]);
		await page.evaluate(`${view("Worktrees")}.click()`);
		await page.until(`document.querySelector(".sidebar .row[data-row], .sidebar .row-item") !== null && document.querySelector(".agent-groups") === null`, "the worktrees");
	}, 30_000);
});
