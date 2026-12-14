import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The title bar's agent status right after the repository and branch (issue
 * 887) or at its right (issue 783), in a real browser: Settings, Layout,
 * Agent status moves the Needs you button and the working agents on Save,
 * with no restart, and in a narrow window the branch in the breadcrumb is
 * cut short while the chips keep their whole words, in both places. Layout
 * needs a browser, so this is skipped where none is installed.
 */

const DOCS = "/work/docs-site";
const AGENT = "/work/docs-site/.claude/worktrees/agent-b7e09f1233aa4c21";
const API = "/work/api-server";
const TIMBER = "/work/timber";

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const PANEL = `document.querySelector(".settings-panel:not([hidden])")`;
const SAVE = `[...${PANEL}.querySelectorAll("button")].find(button => button.textContent === "Save")`;
/** Where the title bar's parts that matter here start and end, in pixels. */
const EDGES = `(() => {
	const parts = { logo: ".titlebar-logo", repo: ".titlebar-repo", branch: ".titlebar-branch", waiting: ".titlebar-waiting", working: ".titlebar-working", palette: ".titlebar-palette" };
	return Object.fromEntries(Object.entries(parts).map(([name, selector]) => {
		const box = document.querySelector(".titlebar " + selector).getBoundingClientRect();
		return [name, { left: box.left, right: box.right }];
	}));
})()`;
type Edges = Record<"logo" | "repo" | "branch" | "waiting" | "working" | "palette", { left: number; right: number }>;
/** Whether an element shows all of its content, on one line. */
const WHOLE = (selector: string) => `(() => {
	const element = document.querySelector(${JSON.stringify(selector)});
	return element.scrollWidth <= element.clientWidth && element.getBoundingClientRect().height < 30;
})()`;

describe.skipIf(browserPath === null || process.platform === "win32")("the title bar's agent status, after the name or at the right", () => {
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

	test("Agent status, After the name, puts the chips right after the branch on Save, and Top right puts them back", async () => {
		const atRight = await page.evaluate<Edges>(EDGES);
		// Top right: the breadcrumb takes the free space, so the chips sit well after the branch, next to the palette.
		expect(atRight.waiting.left - atRight.branch.right).toBeGreaterThan(100);
		for (const value of ["after-name", "right"] as const) {
			await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "layout" })`);
			await page.until(`${PANEL}?.querySelector('input[name="agent-chips-place"]') != null`, "Layout showed Agent status");
			await page.evaluate(`${PANEL}.querySelector('input[name="agent-chips-place"][value="${value}"]').click()`);
			await page.until(`${SAVE}.getAttribute("aria-disabled") === "false"`, "Save was offered");
			await page.evaluate(`${SAVE}.click()`);
			await page.until(`${STORE}.getState().preferences.agentChipsPlace === "${value}"`, "the place was saved");
			await page.evaluate(`${STORE}.closeDialog()`);
			await page.until(`document.querySelector("dialog[open]") === null`, "Settings closed");
			const edges = await page.evaluate<Edges>(EDGES);
			const order = Object.entries(edges).sort((one, other) => one[1].left - other[1].left).map(([name]) => name);
			expect(order).toEqual(["logo", "repo", "branch", "waiting", "working", "palette"]);
			// The names are whole in a wide window, in both places.
			expect(await page.evaluate<boolean>(WHOLE(".titlebar-repo"))).toBe(true);
			expect(await page.evaluate<boolean>(WHOLE(".titlebar-branch"))).toBe(true);
			if (value === "after-name") {
				// Only the title bar's gap between the branch and the chips; the free space falls after them, before the palette.
				expect(Math.abs(edges.waiting.left - edges.branch.right - 8)).toBeLessThanOrEqual(1);
				expect(edges.palette.left - edges.working.right).toBeGreaterThan(100);
			} else {
				// Back where they were. The chips' own width can change by a pixel or two as their words do, so only the names and the palette must match exactly.
				for (const part of ["logo", "repo", "branch", "palette"] as const) expect(edges[part]).toEqual(atRight[part]);
				expect(Math.abs(edges.waiting.left - atRight.waiting.left)).toBeLessThanOrEqual(10);
			}
		}
	}, 30_000);

	test("in a narrow window the branch is cut short, never the chips, in both places", async () => {
		try {
			await page.resize(560, 560);
			for (const value of ["after-name", "right"]) {
				await page.evaluate(`${STORE}.savePreferences({ agentChipsPlace: "${value}" })`);
				await page.until(`${STORE}.getState().preferences.agentChipsPlace === "${value}"`, "the place was saved");
				const branch = `document.querySelector(".titlebar-branch")`;
				expect(await page.evaluate<boolean>(`${branch}.scrollWidth > ${branch}.clientWidth`)).toBe(true);
				// A long branch cannot squeeze a short repository name down to an ellipsis: it keeps at least two fifths of the names' room, about as at the right.
				const names = await page.evaluate<{ repo: number; branch: number }>(`({ repo: document.querySelector(".titlebar-repo").getBoundingClientRect().width, branch: document.querySelector(".titlebar-branch").getBoundingClientRect().width })`);
				expect(names.repo).toBeGreaterThanOrEqual(0.4 * (names.repo + names.branch));
				expect(await page.evaluate<boolean>(WHOLE(".titlebar-waiting"))).toBe(true);
				expect(await page.evaluate<boolean>(WHOLE(".titlebar-working"))).toBe(true);
				// The chips do not run into the palette button.
				const edges = await page.evaluate<Edges>(EDGES);
				expect(edges.working.right).toBeLessThanOrEqual(edges.palette.left);
				// Nothing runs past the title bar, and the window does not scroll.
				expect(await page.evaluate<boolean>(`document.querySelector(".titlebar").scrollWidth <= document.querySelector(".titlebar").clientWidth`)).toBe(true);
				expect(await page.evaluate<boolean>(`document.documentElement.scrollWidth <= window.innerWidth`)).toBe(true);
			}
		} finally {
			await page.evaluate(`${STORE}.savePreferences({ agentChipsPlace: "right" })`);
			await page.resize(1200, 560);
		}
	}, 30_000);

	test("after the name, a long repository name is cut short too, and the chips stay whole", async () => {
		const repo = `document.querySelector(".titlebar-repo")`;
		const name = await page.evaluate<string>(`${repo}.textContent`);
		try {
			await page.resize(560, 560);
			await page.evaluate(`${STORE}.savePreferences({ agentChipsPlace: "after-name" })`);
			await page.until(`${STORE}.getState().preferences.agentChipsPlace === "after-name"`, "the place was saved");
			// A name far longer than the sample's, written into the title bar as it is drawn.
			await page.evaluate(`${repo}.textContent = "a-repository-whose-name-goes-on-and-on-and-on-and-on"`);
			expect(await page.evaluate<boolean>(`${repo}.scrollWidth > ${repo}.clientWidth`)).toBe(true);
			const edges = await page.evaluate<Edges>(EDGES);
			// The branch still shows some of itself, right after the repository.
			expect(edges.branch.right - edges.branch.left).toBeGreaterThan(20);
			expect(Math.abs(edges.waiting.left - edges.branch.right - 8)).toBeLessThanOrEqual(1);
			expect(await page.evaluate<boolean>(WHOLE(".titlebar-waiting"))).toBe(true);
			expect(await page.evaluate<boolean>(WHOLE(".titlebar-working"))).toBe(true);
			expect(edges.working.right).toBeLessThanOrEqual(edges.palette.left);
		} finally {
			await page.evaluate(`${repo}.textContent = ${JSON.stringify(name)}`);
			await page.evaluate(`${STORE}.savePreferences({ agentChipsPlace: "right" })`);
			await page.resize(1200, 560);
		}
	}, 30_000);

	test("in a window too narrow for everything, the chips are never drawn under anything, in both places", async () => {
		/** Whether the element on top at the middle of each chip is that chip, so a click reaches it. */
		const onTop = `[".titlebar-waiting", ".titlebar-working"].every(selector => {
			const chip = document.querySelector(selector);
			const box = chip.getBoundingClientRect();
			return chip.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
		})`;
		try {
			for (const width of [440, 360]) {
				await page.resize(width, 560);
				for (const value of ["after-name", "right"]) {
					await page.evaluate(`${STORE}.savePreferences({ agentChipsPlace: "${value}" })`);
					await page.until(`${STORE}.getState().preferences.agentChipsPlace === "${value}"`, "the place was saved");
					expect(await page.evaluate<boolean>(onTop)).toBe(true);
					expect(await page.evaluate<boolean>(WHOLE(".titlebar-waiting"))).toBe(true);
					expect(await page.evaluate<boolean>(WHOLE(".titlebar-working"))).toBe(true);
				}
			}
		} finally {
			await page.evaluate(`${STORE}.savePreferences({ agentChipsPlace: "right" })`);
			await page.resize(1200, 560);
		}
	}, 30_000);
});
