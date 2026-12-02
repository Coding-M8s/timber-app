import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The jump to a session that needs you scrolls the sidebar to its worktree's
 * row (issue 524): from Ctrl+Shift+J and from the title bar's button, with
 * its repository collapsed and its agent list closed, the row shows,
 * selected, inside the sidebar. A row already in sight does not move, and a
 * plain selection scrolls nothing. Scrolling needs a real browser, so this is
 * skipped where none is installed.
 */

const DOCS = "/work/docs-site";
const PARENT = "/work/docs-site-worktrees/feat-search-page";
const AGENT = "/work/docs-site/.claude/worktrees/agent-b7e09f1233aa4c21";
const TIMBER = "/work/timber";

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
// The list of repositories scrolls inside the sidebar; its tools and foot stay put.
const SIDEBAR = `document.querySelector(".sidebar .groups")`;
const ITEM = (path: string) => `document.querySelector(${JSON.stringify(`.sidebar [data-worktree-path="${path}"]`)})`;
const idOf = (path: string) => `${STORE}.getState().repositories.flatMap(repository => repository.worktrees).find(worktree => worktree.path === ${JSON.stringify(path)}).id`;

/** Whether the row of the worktree at `path` is drawn and wholly inside the visible part of the sidebar's list. */
const IN_SIGHT = (path: string) => `(() => {
	const item = ${ITEM(path)};
	if (!item) return false;
	const box = item.getBoundingClientRect();
	const sidebar = ${SIDEBAR}.getBoundingClientRect();
	return box.top >= sidebar.top - 0.5 && box.bottom <= sidebar.bottom + 0.5;
})()`;

describe.skipIf(browserPath === null || process.platform === "win32")("the jump to a session scrolls the sidebar to its row", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage("browser-sample-page.tsx");
		await page.resize(1000, 520);
		await page.evaluate(`(async () => {
			await ${STORE}.openTerminal({ repository: ${JSON.stringify(DOCS)}, worktree: ${JSON.stringify(AGENT)}, cols: 80, rows: 24, agent: "Codex" });
		})()`);
		await page.until(`${STORE}.getState().terminals.length === 1`, "the session started");
		await page.evaluate(`${ENGINE}.agentStatus(${STORE}.getState().terminals[0].id, "state=blocked:kind=permission")`);
		await page.until(`document.querySelector(".titlebar-waiting") !== null`, "the title bar showed the waiting session");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	/** Select the timber primary checkout, hide the agent's row (its repository collapsed, its agent list closed), and scroll the sidebar to the top. */
	async function hideTheRow() {
		await page.evaluate(`(() => {
			const store = ${STORE};
			store.select(${idOf(TIMBER)});
			if (store.getState().layout.openAgentLists.includes(${JSON.stringify(PARENT)})) store.toggleAgentList(${JSON.stringify(PARENT)});
			if (!store.getState().layout.collapsed.includes(${JSON.stringify(DOCS)})) store.toggleGroup(${JSON.stringify(DOCS)});
		})()`);
		await page.until(`${ITEM(AGENT)} === null && ${ITEM(PARENT)} === null`, "the agent's row was hidden");
		await page.evaluate(`${SIDEBAR}.scrollTop = 0`);
		// The sidebar must be long enough to scroll, or this proves nothing.
		expect(await page.evaluate<boolean>(`${SIDEBAR}.scrollHeight > ${SIDEBAR}.clientHeight`)).toBe(true);
	}

	/** The agent's row shows, selected, inside the sidebar, with its repository expanded and its agent list open. */
	async function expectInSight(how: string) {
		await page.until(`${ITEM(AGENT)}?.classList.contains("selected") && ${IN_SIGHT(AGENT)}`, `${how} scrolled to the row`);
		const layout = await page.evaluate<{ collapsed: string[]; openAgentLists: string[] }>(`${STORE}.getState().layout`);
		expect(layout.collapsed).not.toContain(DOCS);
		expect(layout.openAgentLists).toContain(PARENT);
		expect(await page.evaluate<number>(`${SIDEBAR}.scrollTop`)).toBeGreaterThan(0);
	}

	test("Ctrl+Shift+J expands the repository, opens the agent list, and scrolls the row into sight", async () => {
		await hideTheRow();
		await page.evaluate(`document.activeElement?.blur()`);
		await page.press("J", "ctrlShift");
		await expectInSight("Ctrl+Shift+J");
	});

	test("the title bar's button does the same", async () => {
		await hideTheRow();
		await page.click(".titlebar-waiting");
		await expectInSight("the title bar's button");
	});

	test("a row already in sight does not move", async () => {
		await hideTheRow();
		await page.click(".titlebar-waiting");
		await expectInSight("the first jump");
		const before = await page.evaluate<number>(`${SIDEBAR}.scrollTop`);
		await page.click(".titlebar-waiting");
		// Let the draw and its scroll, if any, happen.
		await page.evaluate(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))`);
		expect(await page.evaluate<number>(`${SIDEBAR}.scrollTop`)).toBe(before);
		expect(await page.evaluate<boolean>(IN_SIGHT(AGENT))).toBe(true);
	});

	test("a plain selection of a row out of sight, or a click on a row, scrolls nothing", async () => {
		await page.evaluate(`${SIDEBAR}.scrollTop = 0`);
		await page.until(`!${IN_SIGHT(AGENT)}`, "the row went out of sight");
		await page.evaluate(`${STORE}.select(${idOf(AGENT)})`);
		await page.until(`${ITEM(AGENT)}?.classList.contains("selected")`, "the row was selected");
		await page.evaluate(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))`);
		expect(await page.evaluate<number>(`${SIDEBAR}.scrollTop`)).toBe(0);
		await page.evaluate(`${ITEM(TIMBER)}.querySelector(".row").click()`);
		await page.until(`${ITEM(TIMBER)}.classList.contains("selected")`, "the clicked row was selected");
		await page.evaluate(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))`);
		expect(await page.evaluate<number>(`${SIDEBAR}.scrollTop`)).toBe(0);
	});
});
