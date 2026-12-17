import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MIN_SIDEBAR_WIDTH } from "../src/shared/layout";
import { THEME_STYLE_ID, themeStyleSheet } from "../src/shared/theme";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * A sidebar row stays inside the sidebar at its narrowest width (issue 240),
 * with six agents, an upstream that is gone, a merged pull request, and a
 * removal Timber refused, whose Details shows without pointing at the row.
 * Layout needs a real browser, so this is skipped where none is installed.
 */

const REPOSITORY = "/work/storefront";
// Its pull request merged, its upstream is gone, and Timber refuses to remove it (see the mock's sampleRemovalRefusals).
const WORKTREE = "/work/storefront-worktrees/fix-currency-rounding";
const AGENTS = 6;

const STORE = "window.timberTestStore";
const ITEM = `[...document.querySelectorAll(".row-item")].find(item => item.querySelector(".row-name")?.textContent === "fix/currency-rounding")`;
// A worktree with a linked Linear issue and no pull request (see the mock's sampleIssueLinks).
const ISSUE_ITEM = `[...document.querySelectorAll(".row-item")].find(item => item.querySelector(".row-name")?.textContent === "feat/tax-rules")`;

/**
 * What spills: each element in the row's item whose right edge passes the
 * sidebar's inner right edge, and how far, plus the sidebar's own sideways
 * overflow. Empty when everything fits.
 */
const SPILLS = `(() => {
	const sidebar = document.querySelector(".sidebar");
	const edge = sidebar.getBoundingClientRect().left + sidebar.clientWidth;
	const spills = [...${ITEM}.querySelectorAll("*")]
		.filter(element => element.getBoundingClientRect().width > 0 && element.getBoundingClientRect().right > edge + 0.5)
		.map(element => (element.className.baseVal ?? element.className) + " by " + Math.round(element.getBoundingClientRect().right - edge) + "px");
	if (sidebar.scrollWidth > sidebar.clientWidth) spills.push("sidebar scrolls sideways by " + (sidebar.scrollWidth - sidebar.clientWidth) + "px");
	return spills;
})()`;

/** Every row's name with what of it spills past the sidebar's edge, and with any flag whose words are cut short. Empty when all fit. */
const EVERY_ROW = `(() => {
	const sidebar = document.querySelector(".sidebar");
	const edge = sidebar.getBoundingClientRect().left + sidebar.clientWidth;
	return [...document.querySelectorAll(".rows > li")].flatMap(item => {
		const name = item.querySelector(".row-name")?.textContent ?? item.textContent.slice(0, 20);
		const spills = [...item.querySelectorAll("*")].filter(element => element.getBoundingClientRect().right > edge + 0.5).map(element => name + ": spills " + (element.className.baseVal ?? element.className));
		const cut = [...item.querySelectorAll(".row-flag, .sync-note")].filter(element => element.scrollWidth > element.clientWidth).map(element => name + ": cut " + element.textContent);
		return [...spills, ...cut];
	});
})()`;

/** Whether Details shows, and what in the row it covers. */
const DETAILS = `(() => {
	const item = ${ITEM};
	const details = item.querySelector(".row-removal-details");
	if (!details) return { shown: false, covers: ["no Details button"] };
	const box = details.getBoundingClientRect();
	const covers = [...item.querySelectorAll(".row *, .row-meta *")]
		.filter(element => element.children.length === 0 || element.matches(".row-agent, .row-flag, .sync-note"))
		.filter(element => {
			const other = element.getBoundingClientRect();
			return other.width > 0 && other.left < box.right && other.right > box.left && other.top < box.bottom && other.bottom > box.top;
		})
		.map(element => element.className.baseVal ?? element.className);
	return { shown: getComputedStyle(item.querySelector(".row-actions")).opacity === "1", covers };
})()`;

describe.skipIf(browserPath === null || process.platform === "win32")("a crowded sidebar row in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage("browser-sample-page.tsx");
		await page.evaluate(`(async () => {
			const store = ${STORE};
			for (let index = 0; index < ${AGENTS}; index += 1) {
				await store.openTerminal({ repository: ${JSON.stringify(REPOSITORY)}, worktree: ${JSON.stringify(WORKTREE)}, cols: 80, rows: 24, agent: "Codex" });
			}
			// A plain shell too, shown as a count beside the agents.
			await store.openTerminal({ repository: ${JSON.stringify(REPOSITORY)}, worktree: ${JSON.stringify(WORKTREE)}, cols: 80, rows: 24 });
			store.resizeSidebar(${MIN_SIDEBAR_WIDTH});
		})()`);
		await page.until(`${ITEM}?.querySelector(".row-agents-more") && document.querySelector(".sidebar").getBoundingClientRect().width === ${MIN_SIDEBAR_WIDTH}`, "the crowded row showed at the narrowest width");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	/** Select the crowded row, or another one, and check that nothing spills either way. */
	async function fitsSelectedOrNot() {
		await page.evaluate(`${ITEM}.querySelector(".row").click()`);
		await page.until(`${ITEM}.classList.contains("selected")`, "the row was selected");
		expect(await page.evaluate<string[]>(SPILLS)).toEqual([]);
		await page.evaluate(`document.querySelector(".row-item:not(.selected) .row").click(); document.activeElement.blur()`);
		await page.until(`!${ITEM}.classList.contains("selected")`, "another row was selected");
		expect(await page.evaluate<string[]>(SPILLS)).toEqual([]);
	}

	test("with six agents, a shell, a merged pull request, and its upstream gone, nothing passes the sidebar's edge", async () => {
		const shown = await page.evaluate<string>(`${ITEM}.textContent`);
		// The pull request leads the second line in place of "Worktree" (issue 477), its number once.
		expect(await page.evaluate<string>(`${ITEM}.querySelector(".row-meta > .row-pull-link").textContent`)).toBe("PR #64");
		expect(await page.evaluate<string>(`${ITEM}.querySelector(".row-meta").textContent`)).not.toContain("Worktree");
		expect(await page.evaluate<number>(`${ITEM}.querySelector(".row-meta").textContent.split("#64").length - 1`)).toBe(1);
		expect(await page.evaluate<string>(`${ITEM}.querySelector(".row-flag.pr").textContent`)).toBe("merged");
		// Merged wins over the upstream that went with it.
		expect(await page.evaluate<string>(`${ITEM}.querySelector(".row-progress").className`)).toBe("row-progress progress-merged");
		expect(shown).toContain("upstream gone");
		expect(shown).toContain("+4");
		await fitsSelectedOrNot();
	});

	test("Clean up merged in the repository's header is 24px tall and as wide as its mark and count, not an icon button's 30 by 30", async () => {
		const box = await page.evaluate<{ width: number; height: number }>(`(() => {
			const box = [...document.querySelectorAll("section.group")].find(section => section.querySelector(".group-name")?.textContent === "storefront").querySelector(".group-clean-up").getBoundingClientRect();
			return { width: box.width, height: box.height };
		})()`);
		expect(box.height).toBe(24);
		expect(box.width).toBeGreaterThanOrEqual(24);
		expect(box.width).not.toBe(30);
	});

	test("after Timber refused to remove it, the row says so, and still nothing passes the edge", async () => {
		await page.evaluate(`(async () => {
			const store = ${STORE};
			const worktree = store.getState().repositories.find(repository => repository.path === ${JSON.stringify(REPOSITORY)})
				.worktrees.find(worktree => worktree.path === ${JSON.stringify(WORKTREE)});
			const preview = await store.previewDone({ repository: ${JSON.stringify(REPOSITORY)}, path: worktree.path, options: { keepBranch: false, keepIgnored: false, base: null, review: "keep" } });
			await store.removeWorktree({ repository: ${JSON.stringify(REPOSITORY)}, worktree, preview: preview.id, toast: "Removed", announce: false });
		})()`);
		await page.until(`${ITEM}?.classList.contains("removal-failed")`, "the removal failed");
		expect(await page.evaluate<string>(`${ITEM}.querySelector(".row-meta").textContent`)).toContain("removal failed");
		// Details keeps its own margin, not a text button's 3px on top (issue 961).
		expect(await page.evaluate<string>(`getComputedStyle(${ITEM}.querySelector(".row-removal-details")).margin`)).toBe("0px 4px 0px 0px");
		await fitsSelectedOrNot();
	});

	test("every sample row fits, and no flag is cut short while a line of its own holds it", async () => {
		expect(await page.evaluate<string[]>(EVERY_ROW)).toEqual([]);
	});

	test("a click on the second line selects the worktree, and one on its pull request's number opens it instead", async () => {
		await page.evaluate(`document.querySelector(".row-item:not(.selected) .row").click(); window.opened = []; ${STORE}.openLink = async url => { window.opened.push(url); }`);
		await page.until(`!${ITEM}.classList.contains("selected")`, "another row was selected");
		await page.evaluate(`${ITEM}.querySelector(".row-pull-link").click()`);
		expect(await page.evaluate<string[]>("window.opened")).toEqual(["https://github.com/example/storefront/pull/64"]);
		expect(await page.evaluate<boolean>(`${ITEM}.classList.contains("selected")`)).toBe(false);
		await page.evaluate(`${ITEM}.querySelector(".row-meta .row-flags").click()`);
		await page.until(`${ITEM}.classList.contains("selected")`, "the second line selected the row");
		expect(await page.evaluate<string[]>("window.opened")).toHaveLength(1);
	});

	test("the row's tint and its focus ring go around both lines", async () => {
		// The test page has no saved settings, so the theme is put on it here, as the main process would.
		const sheet = themeStyleSheet({ mode: "fixed", theme: "timber-dark" });
		await page.evaluate(`(() => {
			const style = document.getElementById(${JSON.stringify(THEME_STYLE_ID)}) ?? document.head.appendChild(Object.assign(document.createElement("style"), { id: ${JSON.stringify(THEME_STYLE_ID)} }));
			style.textContent = ${JSON.stringify(sheet)};
		})()`);
		await page.until(`${ITEM}.classList.contains("selected")`, "the row is selected");
		// A key first, so the browser treats the focus as the keyboard's and shows the ring.
		await page.press("Escape");
		await page.evaluate(`${ITEM}.querySelector(".row").focus()`);
		const look = await page.evaluate<{ item: string; button: string; outline: string }>(`(() => {
			const item = ${ITEM};
			return { item: getComputedStyle(item).backgroundColor, button: getComputedStyle(item.querySelector(".row")).backgroundColor, outline: getComputedStyle(item).outlineStyle };
		})()`);
		expect(look.button).toBe("rgba(0, 0, 0, 0)");
		expect(look.item).not.toBe("rgba(0, 0, 0, 0)");
		expect(look.outline).toBe("solid");
		// Tab goes from the row to its pull request's number, the next thing on the row.
		await page.press("Tab");
		await page.until(`document.activeElement === ${ITEM}.querySelector(".row-pull-link")`, "Tab reached the pull request's number");
		// The link's focus ring shows whole: nothing around it cuts it off.
		expect(await page.evaluate<string>(`getComputedStyle(document.activeElement).outlineStyle`)).not.toBe("none");
		expect(await page.evaluate<string>(`getComputedStyle(${ITEM}.querySelector(".row-meta")).overflow`)).toBe("visible");
	});

	test("an issue with no pull request leads its row's second line, opens without selecting the row, and Tab reaches it after the row", async () => {
		await page.evaluate(`document.querySelector(".row-item:not(.selected) .row").click(); window.opened = []; ${STORE}.openLink = async url => { window.opened.push(url); }`);
		await page.until(`${ISSUE_ITEM} && !${ISSUE_ITEM}.classList.contains("selected")`, "the issue's row showed, not selected");
		expect(await page.evaluate<string>(`${ISSUE_ITEM}.querySelector(".row-meta > .row-issue-link").textContent`)).toBe("Issue BILL-30");
		expect(await page.evaluate<string>(`${ISSUE_ITEM}.querySelector(".row-issue-link").getAttribute("aria-label")`)).toBe("Open Linear issue BILL-30 in the browser");
		await page.evaluate(`${ISSUE_ITEM}.querySelector(".row-issue-link").click()`);
		expect(await page.evaluate<string[]>("window.opened")).toEqual(["https://linear.app/example/issue/BILL-30/tax-rules"]);
		expect(await page.evaluate<boolean>(`${ISSUE_ITEM}.classList.contains("selected")`)).toBe(false);
		await page.press("Escape");
		await page.evaluate(`${ISSUE_ITEM}.querySelector(".row").focus()`);
		await page.press("Tab");
		await page.until(`document.activeElement === ${ISSUE_ITEM}.querySelector(".row-issue-link")`, "Tab reached the issue's key");
		await page.evaluate("document.activeElement.blur()");
	});

	test("a key too long for the narrowest sidebar wraps instead of passing its edge", async () => {
		// The samples' keys are short, so the link is given a long one in place, to try the layout.
		const spills = await page.evaluate<string[]>(`(() => {
			const item = ${ISSUE_ITEM};
			const link = item.querySelector(".row-issue-link");
			const text = link.firstChild;
			const was = text.textContent;
			text.textContent = "Issue PLATFORMWIDEINFRASTRUCTURE-1234567";
			const sidebar = document.querySelector(".sidebar");
			const edge = sidebar.getBoundingClientRect().left + sidebar.clientWidth;
			const out = [...item.querySelectorAll("*")].filter(element => element.getBoundingClientRect().right > edge + 0.5).map(element => element.className.baseVal ?? element.className);
			if (link.scrollWidth > link.clientWidth) out.push("cut " + link.textContent);
			text.textContent = was;
			return out;
		})()`);
		expect(spills).toEqual([]);
	});

	test("Details shows without pointing at the row, and covers nothing in it", async () => {
		// Another row selected, and the pointer and keyboard elsewhere.
		await page.evaluate(`document.querySelector(".row-item:not(.selected) .row").click(); document.activeElement.blur()`);
		await page.until(`!${ITEM}.classList.contains("selected")`, "another row was selected");
		expect(await page.evaluate<{ shown: boolean; covers: string[] }>(DETAILS)).toEqual({ shown: true, covers: [] });
		expect(await page.evaluate<string[]>(SPILLS)).toEqual([]);
	});
});
