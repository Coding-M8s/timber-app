import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The pointer acts on the row it is over (issue 902): after a repository is
 * expanded or collapsed, after the list scrolls, and after rows are added
 * while a repository is open, a click at a point of the screen selects the
 * row drawn there, and the hover mark is on that row too. Not covered here:
 * right-click and drag, and the tooltip itself, which the browser draws.
 *
 * Headless Chrome does not show the bug as reported: there, WebKitGTK drew
 * the list in one place while it hit-tested another. So this checks the
 * app's side (rows sit where the layout says, and nothing moves them after
 * a draw), not the engine's painting. See docs/verification.md.
 */

const TIMBER = "/work/timber";
const DOCS = "/work/docs-site";
// The last repository in the list: its header stays in sight at the end of the list.
const LAST = "/work/old-prototype";
const PARENT = "/work/docs-site-worktrees/feat-search-page";
// The agent worktree listed under PARENT once its agent list is open.
const AGENT = "/work/docs-site/.claude/worktrees/agent-b7e09f1233aa4c21";

const STORE = "window.timberTestStore";
const ROW = (path: string) => `document.querySelector(${JSON.stringify(`.sidebar [data-worktree-path="${path}"]`)})`;
const LIST = `document.querySelector(".sidebar .groups")`;
// A repository's header button, found by the path its tooltip names.
const HEADER = (path: string) => `[...document.querySelectorAll(".sidebar .group-header")].find(header => (header.getAttribute("title") ?? "").includes(${JSON.stringify(`(${path})`)}))`;

/** The middle of each worktree row wholly in sight in the list, and the path it stands for. */
const ROWS_IN_SIGHT = `(() => {
	const list = ${LIST}.getBoundingClientRect();
	return [...document.querySelectorAll(".sidebar [data-worktree-path]")].flatMap(row => {
		const box = row.getBoundingClientRect();
		if (box.height === 0 || box.top < list.top || box.bottom > list.bottom) return [];
		// The row's first line, left of its badges: lower down, a pull request's link may take the click.
		return [{ path: row.getAttribute("data-worktree-path"), x: box.left + 24, y: box.top + 10 }];
	});
})()`;

/** The path of the worktree that is selected now. */
const SELECTED_PATH = `(() => {
	const state = ${STORE}.getState();
	return state.repositories.flatMap(repository => repository.worktrees).find(worktree => worktree.id === state.selection?.worktree)?.path ?? null;
})()`;

describe.skipIf(browserPath === null || process.platform === "win32")("the pointer acts on the row under it", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage("browser-sample-page.tsx");
		await page.resize(1000, 560);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	/** The middle of a repository's header, by where it is drawn now. */
	async function headerMiddle(path: string): Promise<{ x: number; y: number }> {
		const at = await page.evaluate<{ x: number; y: number } | null>(`(() => {
			const header = ${HEADER(path)};
			if (!header) return null;
			const box = header.getBoundingClientRect();
			return { x: box.left + Math.min(box.width / 2, 60), y: box.top + box.height / 2 };
		})()`);
		if (!at) throw new Error(`No header for ${path}`);
		return at;
	}

	/** Whether the repository's worktrees are shown. */
	const expanded = (path: string) => page.evaluate<boolean>(`!${STORE}.getState().layout.collapsed.includes(${JSON.stringify(path)})`);

	/** Click every worktree row in sight by its place on the screen, and check each click selected that row and its hover mark is on it. */
	async function clickEachRowInSight() {
		const rows = await page.evaluate<{ path: string; x: number; y: number }[]>(ROWS_IN_SIGHT);
		expect(rows.length).toBeGreaterThan(1);
		for (const row of rows) {
			await page.clickAt(row);
			await page.until(`${SELECTED_PATH} === ${JSON.stringify(row.path)}`, `the click at ${row.x},${row.y} selected ${row.path}`);
			expect(await page.evaluate<string | null>(`[...document.querySelectorAll(":hover")].pop()?.closest("[data-worktree-path]")?.getAttribute("data-worktree-path") ?? null`)).toBe(row.path);
		}
	}

	test("after a repository is collapsed and expanded by its header, a click lands on the row under the pointer", async () => {
		await page.evaluate(`${LIST}.scrollTop = 0`);
		const header = await headerMiddle(TIMBER);
		await page.clickAt(header);
		await page.until(`${STORE}.getState().layout.collapsed.includes(${JSON.stringify(TIMBER)})`, "the timber repository collapsed");
		await page.clickAt(header);
		await page.until(`!${STORE}.getState().layout.collapsed.includes(${JSON.stringify(TIMBER)})`, "the timber repository expanded");
		// The pointer still over the header: the header has the hover mark, and no row under it does.
		await page.pointAt(header);
		expect(await page.evaluate<boolean>(`[...document.querySelectorAll(":hover")].pop()?.closest(".group-header") === ${HEADER(TIMBER)}`)).toBe(true);
		await clickEachRowInSight();
	});

	test("after the list scrolls and the last repository collapses, a click lands on the row under the pointer", async () => {
		// Scroll with the wheel to the end of the list, where a collapse also pulls the list back.
		const list = await page.evaluate<{ x: number; y: number }>(`(() => { const box = ${LIST}.getBoundingClientRect(); return { x: box.left + 60, y: box.top + box.height / 2 }; })()`);
		for (let turn = 0; turn < 30; turn += 1) await page.wheelAt(list, 120);
		await page.until(`${LIST}.scrollTop > 0 && Math.abs(${LIST}.scrollTop + ${LIST}.clientHeight - ${LIST}.scrollHeight) <= 1`, "the list scrolled to its end");
		expect(await expanded(LAST)).toBe(true);
		const scrolled = await page.evaluate<number>(`${LIST}.scrollTop`);
		await page.clickAt(await headerMiddle(LAST));
		await page.until(`${STORE}.getState().layout.collapsed.includes(${JSON.stringify(LAST)})`, "old-prototype collapsed");
		// The list got shorter at its end, so it was pulled back.
		await page.until(`${LIST}.scrollTop < ${scrolled}`, "the list was pulled back");
		await clickEachRowInSight();
		await page.clickAt(await headerMiddle(LAST));
		await page.until(`!${STORE}.getState().layout.collapsed.includes(${JSON.stringify(LAST)})`, "old-prototype expanded");
		await clickEachRowInSight();
	});

	test("after rows are added while a repository is open, a click lands on the row under the pointer", async () => {
		await page.evaluate(`(() => {
			const store = ${STORE};
			if (store.getState().layout.collapsed.includes(${JSON.stringify(DOCS)})) store.toggleGroup(${JSON.stringify(DOCS)});
			if (store.getState().layout.openAgentLists.includes(${JSON.stringify(PARENT)})) store.toggleAgentList(${JSON.stringify(PARENT)});
		})()`);
		await page.until(`${ROW(AGENT)} === null`, "the agent list was closed");
		await page.evaluate(`${ROW(PARENT)}.scrollIntoView({ block: "start" })`);
		// The row after the parent's agent list, which the opened list pushes down.
		const below = await page.evaluate<{ path: string; top: number }>(`(() => {
			const rows = [...document.querySelectorAll(".sidebar [data-worktree-path]")];
			const next = rows[rows.indexOf(${ROW(PARENT)}) + 1];
			return { path: next.getAttribute("data-worktree-path"), top: next.getBoundingClientRect().top };
		})()`);
		await page.evaluate(`${STORE}.toggleAgentList(${JSON.stringify(PARENT)})`);
		await page.until(`${ROW(AGENT)} !== null`, "the agent's row was added");
		expect(await page.evaluate<number>(`${ROW(below.path)}.getBoundingClientRect().top`)).toBeGreaterThan(below.top);
		await clickEachRowInSight();
	});
});
