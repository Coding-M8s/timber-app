import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MIN_SIDEBAR_WIDTH } from "../src/shared/layout";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The plan limits with more accounts than there is room for (issue 1177):
 * the button shows those that fit whole and counts the rest, the sidebar
 * never scrolls sideways, and a click on the count opens every account in a
 * panel that scrolls inside itself. Layout needs a real browser, so this is
 * skipped where none is installed. Which accounts fit is tested without a
 * window in ./plan-limits.test.tsx.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const NAMES = ["Claude Code", "Claude Personal", "Codex", "Antigravity CLI"];

interface Shown {
	accounts: number;
	count: string | null;
	warning: boolean;
	/** What passes the button's edge, or is squeezed. */
	cut: string[];
	/** How far the sidebar and the page scroll past their size. */
	sideways: number;
	page: number[];
	label: string;
}

const SHOWN = `(() => {
	const button = document.querySelector(".limits-button");
	const edge = button.getBoundingClientRect();
	const sidebar = document.querySelector(".sidebar");
	const parts = [...button.children];
	const count = button.querySelector(".limits-count");
	return {
		accounts: button.querySelectorAll(".limits-glance").length,
		count: count?.textContent ?? null,
		warning: count?.querySelector(".limits-warning") != null,
		cut: parts.filter(part => {
			const box = part.getBoundingClientRect();
			return box.left < edge.left || box.right > edge.right + 0.1 || part.scrollWidth > part.clientWidth + 1 || [...part.querySelectorAll(".limits-glance-name")].some(name => name.scrollWidth > name.clientWidth);
		}).map(part => part.textContent),
		sideways: sidebar.scrollWidth - sidebar.clientWidth,
		page: [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight],
		label: button.getAttribute("aria-label"),
	};
})()`;

describe.skipIf(browserPath === null || process.platform === "win32")("plan limits that do not all fit, in a real browser", () => {
	let page: BrowserPage;
	const shown = () => page.evaluate<Shown>(SHOWN);
	const frames = () => page.evaluate("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))");
	const widen = async (width: number) => {
		await page.evaluate(`document.querySelector(".body").style.setProperty("--sidebar-width", "${width}px")`);
		await frames();
	};
	const use = async (agent: string, percentUsed: number) => {
		await page.evaluate(`(async () => {
			${ENGINE}.setUsage("${agent}", { state: "read", windows: [{ label: "5-hour", percentUsed: ${percentUsed}, resetsAt: null, model: null }] });
			await ${STORE}.refreshAgentUsage();
		})()`);
		await frames();
	};

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(1200, 700);
		await page.evaluate(`${STORE}.savePreferences({ planLimitsPlace: "sidebar", agents: [
			{ name: "Claude Code", command: "claude" },
			{ name: "Claude Personal", command: "claude-personal", agent: "claude", configFolder: "~/.claude-personal" },
			{ name: "Codex", command: "codex" },
			{ name: "Antigravity CLI", command: "agy" },
		] })`);
		await page.until(`${STORE}.getState().agentUsage?.length === 4 && document.querySelector(".limits-sidebar .limits-button") !== null`, "four accounts were read");
		await use("codex", 10);
	}, 60_000);
	afterAll(async () => {
		await page?.close();
	});

	test("at every sidebar width the accounts that fit are whole, the rest are counted, and nothing scrolls sideways", async () => {
		const seen: number[] = [];
		for (let width = MIN_SIDEBAR_WIDTH; width <= 420; width += 7) {
			await widen(width);
			const now = await shown();
			expect({ width, cut: now.cut, sideways: now.sideways, page: now.page }).toEqual({ width, cut: [], sideways: 0, page: [0, 0] });
			expect(now.count).toBe(now.accounts === 4 ? null : `+${4 - now.accounts}`);
			for (const name of NAMES) expect(now.label).toContain(`${name}: `);
			seen.push(now.accounts);
		}
		// Wider never shows fewer, and what was counted comes back.
		expect(seen).toEqual([...seen].sort((one, other) => one - other));
		expect(seen[0]).toBeLessThan(4);
		expect(seen.at(-1)).toBe(4);
		await widen(MIN_SIDEBAR_WIDTH);
		expect((await shown()).accounts).toBe(seen[0]!);
	}, 30_000);

	test("when not even one account fits, the count of all of them shows", async () => {
		await widen(MIN_SIDEBAR_WIDTH);
		const rename = (from: string, to: string) => page.evaluate(`(async () => {
			const agents = ${STORE}.getState().preferences.agents;
			await ${STORE}.savePreferences({ agents: agents.map(agent => agent.name === "${from}" ? { ...agent, name: "${to}" } : agent) });
			await ${STORE}.refreshAgentUsage();
		})()`);
		await rename("Claude Code", "Claude Subscription of the whole team");
		await page.until(`document.querySelector(".limits-button").getAttribute("aria-label").includes("whole team")`, "the long name was read");
		await frames();
		expect(await shown()).toMatchObject({ accounts: 0, count: "+4", cut: [], sideways: 0 });
		await rename("Claude Subscription of the whole team", "Claude Code");
		await page.until(`document.querySelector(".limits-button").getAttribute("aria-label").includes("Claude Code")`, "the name came back");
	});

	test("the count warns only while an account it counts is at 80% or more, and what fits follows the readings", async () => {
		await widen(MIN_SIDEBAR_WIDTH);
		expect((await shown()).warning).toBe(false);
		await use("antigravity", 79);
		expect((await shown()).warning).toBe(false);
		await use("antigravity", 80);
		const warned = await shown();
		expect(warned).toMatchObject({ warning: true, cut: [], sideways: 0 });
		expect(await page.evaluate<boolean>(`(() => {
			const count = document.querySelector(".limits-button .limits-count");
			const row = document.querySelector(".limits-sizer .limits-glance-warn");
			return getComputedStyle(count).color === getComputedStyle(row).color && getComputedStyle(count.lastElementChild).color === getComputedStyle(row.querySelector(".limits-glance-value")).color;
		})()`)).toBe(true);
		// Longer numbers take more room, with the sidebar as wide as before: at the narrowest width that shows all, they no longer fit.
		await use("antigravity", 5);
		await use("claude", 1);
		let width = MIN_SIDEBAR_WIDTH;
		while ((await shown()).accounts < 4) await widen(width += 1);
		await use("claude", 100);
		expect((await shown()).accounts).toBeLessThan(4);
		await use("claude", 1);
		expect(await shown()).toMatchObject({ accounts: 4, count: null });
		await widen(MIN_SIDEBAR_WIDTH);
	}, 30_000);

	test("a click on the count opens every account, in a panel that scrolls inside the window", async () => {
		await page.resize(1200, 380);
		await frames();
		await page.click(".limits-button .limits-count");
		await page.until(`document.querySelector(".limits-popover") !== null`, "the panel opened");
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll(".limits-agent")].map(section => section.getAttribute("aria-label"))`)).toEqual(NAMES);
		const box = await page.evaluate<{ top: number; bottom: number; left: number; right: number; taller: boolean }>(`(() => {
			const panel = document.querySelector(".limits-popover");
			const { top, bottom, left, right } = panel.getBoundingClientRect();
			return { top, bottom, left, right, taller: panel.scrollHeight > panel.clientHeight };
		})()`);
		expect(box.taller).toBe(true);
		expect(box.top).toBeGreaterThanOrEqual(0);
		expect(box.left).toBeGreaterThanOrEqual(0);
		expect(box.right).toBeLessThanOrEqual(1200);
		await page.wheelAt({ x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 }, 5000);
		await page.until(`(() => { const panel = document.querySelector(".limits-popover"); return panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 1; })()`, "the panel scrolled to its end");
		expect(await page.evaluate<boolean>(`(() => {
			const last = [...document.querySelectorAll(".limits-agent")].at(-1).getBoundingClientRect();
			const panel = document.querySelector(".limits-popover").getBoundingClientRect();
			return last.bottom <= panel.bottom && last.top >= panel.top;
		})()`)).toBe(true);
		expect((await shown()).page).toEqual([0, 0]);
		await page.press("Escape");
		await page.resize(1200, 700);
	});

	test("in the title bar every account shows while the names can give way, then the rest are counted", async () => {
		await page.evaluate(`${STORE}.savePreferences({ planLimitsPlace: "title-bar" })`);
		for (const place of ["right", "after-name"]) {
			await page.evaluate(`${STORE}.savePreferences({ agentChipsPlace: "${place}" })`);
			await page.resize(1200, 700);
			await page.until(`document.querySelector(".limits-title-bar .limits-button") !== null`, "the readout moved to the title bar");
			await frames();
			expect(await shown()).toMatchObject({ accounts: 4, count: null, cut: [] });
			await page.resize(500, 700);
			await frames();
			expect(await shown()).toMatchObject({ accounts: 4, count: null, cut: [] });
			await page.resize(260, 700);
			await frames();
			const narrow = await shown();
			expect(narrow.accounts).toBeLessThan(4);
			expect(narrow).toMatchObject({ count: `+${4 - narrow.accounts}`, cut: [] });
			// The palette button beside it stays in the window.
			expect(await page.evaluate<boolean>(`document.querySelector(".titlebar-palette").getBoundingClientRect().right <= innerWidth`)).toBe(true);
		}
		await page.resize(1200, 380);
		await frames();
		await page.click(".limits-button");
		await page.until(`document.querySelector(".limits-popover") !== null`, "the panel opened under the title bar");
		const box = await page.evaluate<{ x: number; y: number; bottom: number }>(`(() => { const box = document.querySelector(".limits-popover").getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2, bottom: box.bottom }; })()`);
		expect(box.bottom).toBeLessThanOrEqual(380);
		await page.wheelAt(box, 5000);
		await page.until(`(() => { const panel = document.querySelector(".limits-popover"); return panel.scrollTop > 0 && panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 1; })()`, "it scrolled to its end");
		expect((await shown()).page).toEqual([0, 0]);
		await page.press("Escape");
		await page.resize(1200, 700);
	});
});
