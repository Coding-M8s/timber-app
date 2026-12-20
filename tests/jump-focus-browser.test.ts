import { afterAll, beforeAll, beforeEach, describe, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Every way of jumping to an agent ends with the keyboard in that agent's
 * terminal (issue 1008), in a real browser over the mock engine: a click on
 * its desktop notification, the working agents menu, the next-working and
 * next-waiting keys, the palette, the agent's mark on its sidebar row, an
 * arena's tile, and a sleeping chip woken by showing it. Each starts with
 * the keyboard somewhere else: another worktree's terminal, the sidebar,
 * another pane, or the Pull request tab. Focus and real keys need a browser,
 * so this is skipped where none is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const skipped = browserPath === null || process.platform === "win32";

/** The id of the session whose terminal has the keyboard, or null. */
const IN_TERMINAL = `document.activeElement?.closest(".terminal-screen")?.getAttribute("data-drop-session") ?? null`;
const shown = (id: string) => `document.querySelector('.terminal-screen[data-drop-session="${id}"] .xterm') !== null`;
const worktreeAt = (index: number) => `${STORE}.getState().repositories[0].worktrees[${index}]`;
const MENU_ITEM_FOCUSED = `document.activeElement?.getAttribute("role") === "menuitem"`;
const PALETTE_OPEN = `document.activeElement?.classList.contains("palette-input") === true`;
const NO_DIALOG = `document.querySelector("dialog[open]") === null`;
/** The window loses the focus to another app, and gets it back, as `followFocusReturn` hears it. */
const LEAVE = `window.dispatchEvent(new Event("blur"))`;
const COME_BACK = `window.dispatchEvent(new Event("focus"))`;

/** The middle of the agent mark on the sidebar row of the worktree at `index`. */
const markAt = (index: number) => `(() => {
	const pick = document.querySelector('.sidebar [data-worktree-path="' + ${worktreeAt(index)}.path + '"] .row-agent-pick');
	if (!pick) return null;
	const box = pick.firstElementChild.getBoundingClientRect();
	return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
})()`;

/** Open an agent session in the worktree at `index` of the first repository, and answer its id. */
const openAgent = (index: number, agent = "Codex") => `(async () => {
	const store = ${STORE};
	const worktree = ${worktreeAt(index)};
	store.select(worktree.id);
	store.showTab("workspace");
	await store.openTerminal({ repository: store.getState().repositories[0].path, worktree: worktree.path, cols: 80, rows: 24, agent: ${JSON.stringify(agent)} });
	return store.getState().terminals.at(-1).id;
})()`;

/** Wait for the keyboard in `id`'s terminal, then a little more, so a focus taken back after the jump would show. */
async function landsIn(page: BrowserPage, id: string, what: string): Promise<void> {
	await page.until(`${IN_TERMINAL} === ${JSON.stringify(id)}`, `${what} put the keyboard in the agent's terminal`);
	await Bun.sleep(200);
	await page.until(`${IN_TERMINAL} === ${JSON.stringify(id)}`, `the keyboard stayed in the agent's terminal after ${what}`);
}

async function clickMark(page: BrowserPage, index: number): Promise<void> {
	await page.until(`${markAt(index)} !== null`, "the agent's mark showed");
	await page.clickAt(await page.evaluate<{ x: number; y: number }>(markAt(index)));
}

describe.skipIf(skipped)("jumping to an agent puts the keyboard in its terminal", () => {
	let page: BrowserPage;
	/** An agent in the first worktree, the one jumped to. */
	let target = "";
	/** An agent in the second worktree, shown with the keyboard before each jump. */
	let other = "";

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(1200, 640);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.until(`${STORE}.getState().repositories.length > 0 && ${STORE}.getState().selection !== null`, "a worktree was selected");
		target = await page.evaluate<string>(openAgent(0));
		await page.until(shown(target), "the target agent showed");
		other = await page.evaluate<string>(openAgent(1, "Claude Code"));
		await page.until(shown(other), "the other agent showed");
		await page.until(`${IN_TERMINAL} === ${JSON.stringify(other)}`, "the other agent's terminal had the keyboard");
	}, 30_000);

	const work = (state: string) => page.evaluate(`${ENGINE}.agentStatus(${JSON.stringify(target)}, ${JSON.stringify(state)})`);
	/** Show the target's worktree, its terminal on screen, with the keyboard on the sidebar. */
	const targetShownKeyboardOnSidebar = async () => {
		await page.evaluate(`${STORE}.select(${worktreeAt(0)}.id)`);
		await page.until(shown(target), "the target showed");
		await page.evaluate(`document.querySelector(".group-header").focus()`);
	};
	const backToOther = async () => {
		await page.evaluate(`${STORE}.select(${worktreeAt(1)}.id)`);
		await page.until(`${IN_TERMINAL} === ${JSON.stringify(other)}`, "the other agent's terminal had the keyboard again");
	};
	const paletteRun = async (words: string) => {
		await page.press("P", "ctrlShift");
		await page.until(PALETTE_OPEN, "the palette opened");
		await page.type(words);
		await page.press("Enter");
		await page.until(NO_DIALOG, "the palette closed");
	};

	test("a click on its desktop notification, from another worktree and with its terminal on screen", async () => {
		await page.evaluate(`${ENGINE}.clickNotice(${JSON.stringify(target)})`);
		await landsIn(page, target, "the notification");
		await targetShownKeyboardOnSidebar();
		await page.evaluate(`${ENGINE}.clickNotice(${JSON.stringify(target)})`);
		await landsIn(page, target, "the notification with the agent on screen");
	}, 30_000);

	test("a notification clicked while a dialog is open lands once it closes, also when nothing in the dialog has the keyboard", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings" })`);
		await page.until(`document.querySelector("dialog[open]") !== null`, "Settings opened");
		// As while an operation runs with its buttons disabled.
		await page.evaluate(`document.activeElement?.blur()`);
		await page.evaluate(`${ENGINE}.clickNotice(${JSON.stringify(target)})`);
		await page.until(shown(target), "the agent showed behind the dialog");
		await page.press("Escape");
		await page.until(NO_DIALOG, "Settings closed");
		await landsIn(page, target, "closing the dialog");
	}, 30_000);

	test("a notification that brings the window back, whether the window's focus or the session comes first", async () => {
		await page.evaluate(`${LEAVE}; ${ENGINE}.clickNotice(${JSON.stringify(target)}); ${COME_BACK}`);
		await landsIn(page, target, "the session, then the window's return,");
		await backToOther();
		await page.evaluate(`${LEAVE}; ${COME_BACK}; ${ENGINE}.clickNotice(${JSON.stringify(target)})`);
		await landsIn(page, target, "the window's return, then the session,");
	}, 30_000);

	test("an entry of the working agents menu, by Enter and by click, not handing the keyboard back to the button", async () => {
		await work("state=working");
		await page.until(`document.querySelector(".titlebar-working") !== null`, "the working button showed");
		await page.click(".titlebar-working");
		await page.until(MENU_ITEM_FOCUSED, "the menu opened");
		await page.press("Enter");
		await landsIn(page, target, "Enter in the menu");
		await targetShownKeyboardOnSidebar();
		await page.click(".titlebar-working");
		await page.until(MENU_ITEM_FOCUSED, "the menu opened again");
		await page.click(`[role="menuitem"]`);
		await landsIn(page, target, "a click in the menu with the agent on screen");
	}, 30_000);

	test("the next-working and next-waiting keys", async () => {
		await work("state=working");
		await page.press("M", "ctrlShift");
		await landsIn(page, target, "Ctrl+Shift+M");
		await backToOther();
		await page.evaluate(`document.querySelector(".group-header").focus()`);
		await work("state=blocked:kind=permission");
		await page.press("J", "ctrlShift");
		await landsIn(page, target, "Ctrl+Shift+J");
	}, 30_000);

	test("the palette's agent entry and its next entries, also with the agent already on screen", async () => {
		await work("state=working");
		const name = await page.evaluate<string>(`${STORE}.getState().terminals.find(session => session.id === ${JSON.stringify(target)}).name`);
		await paletteRun(`Go to agent: ${name}`);
		await landsIn(page, target, "the palette's agent entry");
		await targetShownKeyboardOnSidebar();
		await paletteRun(`Go to agent: ${name}`);
		await landsIn(page, target, "the palette's agent entry with the agent on screen");
		await targetShownKeyboardOnSidebar();
		await paletteRun("next working");
		await landsIn(page, target, "the palette's next-working entry with the agent on screen");
		await work("state=blocked:kind=permission");
		await targetShownKeyboardOnSidebar();
		await paletteRun("next session that needs you");
		await landsIn(page, target, "the palette's next-waiting entry with the agent on screen");
	}, 30_000);

	test("the agent's mark on its sidebar row, from another worktree, with it on screen, and from the Pull request tab", async () => {
		await page.evaluate(`document.querySelector(".group-header").focus()`);
		await clickMark(page, 0);
		await landsIn(page, target, "the sidebar mark");
		await targetShownKeyboardOnSidebar();
		await clickMark(page, 0);
		await landsIn(page, target, "the sidebar mark with the agent on screen");
		await backToOther();
		await page.evaluate(`${STORE}.showTab("pull-request")`);
		await page.until(`${IN_TERMINAL} === null`, "the Pull request tab showed");
		await clickMark(page, 0);
		await landsIn(page, target, "the sidebar mark from the Pull request tab");
	}, 30_000);

	test("with several panes, only the jumped agent's pane takes the keyboard", async () => {
		await page.evaluate(`${STORE}.select(${worktreeAt(0)}.id)`);
		await page.until(shown(target), "the target showed");
		await page.evaluate(`document.querySelector('.terminal-screen[data-drop-session="${target}"] textarea').focus()`);
		await page.press("D", "ctrlShift");
		await page.until(`document.querySelectorAll("[data-pane] .terminal-screen .xterm").length === 2`, "a second pane opened");
		const beside = await page.evaluate<string>(`${STORE}.getState().terminals.at(-1).id`);
		await page.until(`${IN_TERMINAL} === ${JSON.stringify(beside)}`, "the new pane had the keyboard");
		// From the other pane of the same worktree.
		await page.evaluate(`${ENGINE}.clickNotice(${JSON.stringify(target)})`);
		await landsIn(page, target, "a jump from the pane beside it");
		await page.evaluate(`${ENGINE}.clickNotice(${JSON.stringify(beside)})`);
		await landsIn(page, beside, "a jump to the pane beside it");
		// From another worktree to the pane that was not focused, with the keyboard in a terminal and then on the page.
		await backToOther();
		await page.evaluate(`${ENGINE}.clickNotice(${JSON.stringify(target)})`);
		await landsIn(page, target, "a jump from another worktree to the pane that was not focused");
		await page.evaluate(`${ENGINE}.clickNotice(${JSON.stringify(beside)})`);
		await landsIn(page, beside, "a jump to the pane beside it again");
		await backToOther();
		await page.evaluate(`document.activeElement.blur()`);
		await page.evaluate(`${ENGINE}.clickNotice(${JSON.stringify(target)})`);
		await landsIn(page, target, "a jump from the page to the pane that was not focused");
	}, 30_000);
});

describe.skipIf(skipped)("jumping to an arena attempt's agent from its dashboard", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(1100, 640);
		await page.evaluate(`${STORE}.newArena({ repository: "/work/timber", name: "demo", task: "make login faster", base: null, groups: [
			{ kind: "tool", tool: "codex", model: null, effort: null, runs: 2 },
		] })`);
		await page.until(`document.querySelector(".arena-head") !== null`, "the arena's header");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	const dashboard = async () => {
		await page.click(".arena-head");
		await page.until(`document.querySelector('.arena-dashboard [aria-label="Open codex-2"]') !== null`, "the dashboard");
	};
	const attempt = (name: string) => page.evaluate<string>(`${STORE}.getState().terminals.find(session => session.name === ${JSON.stringify(name)}).id`);

	test("Open by click and by Enter, and a click on a tile's screen", async () => {
		await dashboard();
		await page.click(`[aria-label="Open codex-2"]`);
		await landsIn(page, await attempt("codex-2"), "Open on a tile");
		await dashboard();
		await page.evaluate(`document.querySelector('[aria-label="Open codex-1"]').focus()`);
		await page.press("Enter");
		await landsIn(page, await attempt("codex-1"), "Enter on a tile's Open");
		await dashboard();
		const screen = `[...document.querySelectorAll(".screen-tile")].find(tile => tile.querySelector(".screen-tile-label")?.textContent === "codex-2").querySelector(".screen-tile-screen")`;
		await page.clickAt(await page.evaluate<{ x: number; y: number }>(`(() => { const box = ${screen}.getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; })()`));
		await landsIn(page, await attempt("codex-2"), "a click on a tile's screen");
	}, 30_000);
});

describe.skipIf(skipped)("jumping to a sleeping agent wakes it with the keyboard in its terminal", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage("saved-chips-page.tsx");
		await page.resize(1100, 640);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.until(`${markAt(1)} !== null`, "the sleeping agent's mark showed");
	}, 30_000);

	const woken = async () => {
		await page.until(`${STORE}.getState().terminals.some(session => session.worktree === ${worktreeAt(1)}.id)`, "the agent woke");
		return page.evaluate<string>(`${STORE}.getState().terminals.find(session => session.worktree === ${worktreeAt(1)}.id).id`);
	};

	test("its mark on the sidebar, with the keyboard on the sidebar", async () => {
		await page.evaluate(`document.querySelector(".group-header").focus()`);
		await clickMark(page, 1);
		await landsIn(page, await woken(), "the sleeping agent's mark");
	}, 30_000);

	test("its mark on the sidebar, from the Pull request tab", async () => {
		await page.evaluate(`${STORE}.showTab("pull-request")`);
		await clickMark(page, 1);
		await landsIn(page, await woken(), "the sleeping agent's mark from the Pull request tab");
	}, 30_000);
});
