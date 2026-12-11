import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The title bar's agent status at its left or its right (issue 783), in a
 * real browser: Settings, Layout, Agent status moves the Needs you button
 * and the working agents on Save, with no restart, and in a narrow window
 * the branch in the breadcrumb is cut short while the chips keep their whole
 * words, in both places. Layout needs a browser, so this is skipped where
 * none is installed.
 */

const DOCS = "/work/docs-site";
const AGENT = "/work/docs-site/.claude/worktrees/agent-b7e09f1233aa4c21";
const API = "/work/api-server";
const TIMBER = "/work/timber";

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const PANEL = `document.querySelector(".settings-panel:not([hidden])")`;
const SAVE = `[...${PANEL}.querySelectorAll("button")].find(button => button.textContent === "Save")`;
/** The title bar's parts that matter here, left to right as drawn. */
const ORDER = `(() => {
	const parts = { logo: ".titlebar-logo", waiting: ".titlebar-waiting", working: ".titlebar-working", breadcrumb: ".breadcrumb", palette: ".titlebar-palette" };
	return Object.entries(parts)
		.map(([name, selector]) => [name, document.querySelector(".titlebar " + selector).getBoundingClientRect().left])
		.sort((one, other) => one[1] - other[1])
		.map(([name]) => name);
})()`;
/** Whether an element shows all of its content, on one line. */
const WHOLE = (selector: string) => `(() => {
	const element = document.querySelector(${JSON.stringify(selector)});
	return element.scrollWidth <= element.clientWidth && element.getBoundingClientRect().height < 30;
})()`;

describe.skipIf(browserPath === null || process.platform === "win32")("the title bar's agent status, at its left or right", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage("browser-sample-page.tsx");
		await page.resize(1200, 560);
		await page.evaluate(`(async () => {
			const store = ${STORE};
			const engine = ${ENGINE};
			const open = async (repository, worktree, agent) => {
				await store.openTerminal({ repository, worktree, cols: 80, rows: 24, agent });
				return store.getState().terminals.at(-1).id;
			};
			engine.agentStatus(await open(${JSON.stringify(DOCS)}, ${JSON.stringify(AGENT)}, "Codex"), "state=working");
			engine.agentStatus(await open(${JSON.stringify(API)}, ${JSON.stringify(API)}, "Claude Code"), "state=working");
			engine.agentStatus(await open(${JSON.stringify(TIMBER)}, ${JSON.stringify(TIMBER)}, "Codex"), "state=blocked:kind=permission");
			store.select(store.getState().repositories.flatMap(repository => repository.worktrees).find(worktree => worktree.path === ${JSON.stringify(AGENT)}).id);
		})()`);
		await page.until(`document.querySelector(".titlebar-working")?.textContent === "2 working" && document.querySelector(".titlebar-waiting") !== null`, "the title bar showed the agents");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("Agent status, Top left, moves the chips after the logo on Save, and Top right puts them back", async () => {
		expect(await page.evaluate<string[]>(ORDER)).toEqual(["logo", "breadcrumb", "waiting", "working", "palette"]);
		for (const [value, order] of [
			["left", ["logo", "waiting", "working", "breadcrumb", "palette"]],
			["right", ["logo", "breadcrumb", "waiting", "working", "palette"]],
		] as const) {
			await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "layout" })`);
			await page.until(`${PANEL}?.querySelector('input[name="agent-chips-place"]') != null`, "Layout showed Agent status");
			await page.evaluate(`${PANEL}.querySelector('input[name="agent-chips-place"][value="${value}"]').click()`);
			await page.until(`${SAVE}.getAttribute("aria-disabled") === "false"`, "Save was offered");
			await page.evaluate(`${SAVE}.click()`);
			await page.until(`${STORE}.getState().preferences.agentChipsPlace === "${value}"`, "the place was saved");
			await page.evaluate(`${STORE}.closeDialog()`);
			await page.until(`document.querySelector("dialog[open]") === null`, "Settings closed");
			expect(await page.evaluate<string[]>(ORDER)).toEqual([...order]);
		}
	}, 30_000);

	test("in a narrow window the branch is cut short, never the chips, in both places", async () => {
		try {
			await page.resize(560, 560);
			for (const value of ["left", "right"]) {
				await page.evaluate(`${STORE}.savePreferences({ agentChipsPlace: "${value}" })`);
				await page.until(`${STORE}.getState().preferences.agentChipsPlace === "${value}"`, "the place was saved");
				const branch = `document.querySelector(".titlebar-branch")`;
				expect(await page.evaluate<boolean>(`${branch}.scrollWidth > ${branch}.clientWidth`)).toBe(true);
				expect(await page.evaluate<boolean>(WHOLE(".titlebar-waiting"))).toBe(true);
				expect(await page.evaluate<boolean>(WHOLE(".titlebar-working"))).toBe(true);
				// Nothing runs past the title bar, and the window does not scroll.
				expect(await page.evaluate<boolean>(`document.querySelector(".titlebar").scrollWidth <= document.querySelector(".titlebar").clientWidth`)).toBe(true);
				expect(await page.evaluate<boolean>(`document.documentElement.scrollWidth <= window.innerWidth`)).toBe(true);
			}
		} finally {
			await page.evaluate(`${STORE}.savePreferences({ agentChipsPlace: "right" })`);
			await page.resize(1200, 560);
		}
	}, 30_000);
});
