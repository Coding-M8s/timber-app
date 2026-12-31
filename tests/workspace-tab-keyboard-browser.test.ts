import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Where the keyboard goes after a click on the Workspace tab (issue 747), in
 * a real browser over the mock engine: into the shown session's terminal, as
 * a click on the worktree's row does, while the arrows in the tab row keep it
 * on the tabs.
 */

const STORE = "window.timberTestStore";

/** Open a session in the selected worktree, and answer its id once the store has it. */
const OPEN_SESSION = `(async () => {
	const store = ${STORE};
	const state = store.getState();
	const worktree = state.repositories[0].worktrees.find(candidate => candidate.id === state.selection.worktree);
	const session = await store.openTerminal({ repository: state.repositories[0].path, worktree: worktree.path, cols: 80, rows: 24 });
	return session?.id ?? store.getState().terminals.at(-1).id;
})()`;

/** The id of the session whose terminal has the keyboard, or null. */
const IN_TERMINAL = `document.activeElement?.closest(".terminal-screen")?.getAttribute("data-drop-session") ?? null`;
const ON_TAB = (id: string) => `document.activeElement?.id === ${JSON.stringify(id)}`;
const shown = (id: string) => `document.querySelector('.terminal-screen[data-drop-session="${id}"] .xterm') !== null`;

describe.skipIf(browserPath === null || process.platform === "win32")("the keyboard after a click on the Workspace tab, in a real browser", () => {
	let page: BrowserPage;
	let session = "";

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.until(`${STORE}.getState().repositories.length > 0 && ${STORE}.getState().selection !== null`, "a worktree was selected");
		session = await page.evaluate<string>(OPEN_SESSION);
		await page.until(shown(session), "the session showed");
	}, 30_000);

	test("coming back from the Pull request tab, the shown session's terminal takes the keyboard", async () => {
		await page.click("#tab-pull-request");
		await page.until(ON_TAB("tab-pull-request"), "the Pull request tab had the keyboard");
		await page.click("#tab-workspace");
		await page.until(`${IN_TERMINAL} === ${JSON.stringify(session)}`, "the shown terminal took the keyboard");
	}, 30_000);

	test("a click on the Workspace tab already shown moves the keyboard into its terminal", async () => {
		await page.click("#tab-workspace");
		await page.until(`${IN_TERMINAL} === ${JSON.stringify(session)}`, "the shown terminal took the keyboard");
	}, 30_000);

	test("the arrows in the tab row keep the keyboard on the tabs", async () => {
		await page.click("#tab-pull-request");
		await page.until(ON_TAB("tab-pull-request"), "the Pull request tab had the keyboard");
		await page.press("ArrowLeft");
		await page.until(`${STORE}.getState().tab === "workspace"`, "the Workspace tab showed");
		await page.until(shown(session), "the session showed again");
		await Bun.sleep(100);
		expect(await page.evaluate<boolean>(ON_TAB("tab-workspace"))).toBe(true);
		expect(await page.evaluate<string | null>(IN_TERMINAL)).toBeNull();
	}, 30_000);

	test("with no session in the worktree, the keyboard stays on the tab", async () => {
		await page.evaluate(`${STORE}.select(${STORE}.getState().repositories[0].worktrees.at(-1).id)`);
		expect(await page.evaluate<number>(`${STORE}.getState().terminals.filter(session => session.worktree === ${STORE}.getState().selection.worktree).length`)).toBe(0);
		await page.click("#tab-workspace");
		await Bun.sleep(100);
		expect(await page.evaluate<boolean>(ON_TAB("tab-workspace"))).toBe(true);
	}, 30_000);

	/** Note each time a terminal takes the keyboard, in window.terminalsFocused, once per page. */
	const watchTerminalFocus = () => page.evaluate(`(() => {
		window.terminalsFocused = [];
		if (window.watchingTerminalFocus) return;
		window.watchingTerminalFocus = true;
		document.addEventListener("focusin", event => {
			const id = event.target.closest?.(".terminal-screen")?.getAttribute("data-drop-session");
			if (id) window.terminalsFocused.push(id);
		});
	})()`);

	/** Wait until this session's terminal has the keyboard and no terminal has taken it for half a second. */
	const keyboardSettled = async (expected: string) => {
		for (let round = 0; round < 20; round += 1) {
			await watchTerminalFocus();
			await page.until(`${IN_TERMINAL} === ${JSON.stringify(expected)}`, `the terminal of ${expected} took the keyboard`);
			await Bun.sleep(500);
			if (await page.evaluate<boolean>(`window.terminalsFocused.length === 0 && (${IN_TERMINAL}) === ${JSON.stringify(expected)}`)) return;
		}
		throw new Error(`The keyboard never settled in the terminal of ${expected}`);
	};

	/** Do something, and check that only this session's terminal took the keyboard, not another pane's first. */
	const onlyTerminalFocused = async (expected: string, act: () => Promise<unknown>) => {
		await watchTerminalFocus();
		await act();
		await page.until(`${IN_TERMINAL} === ${JSON.stringify(expected)}`, `the terminal of ${expected} took the keyboard`);
		await Bun.sleep(200);
		expect(await page.evaluate<string[]>(`window.terminalsFocused`)).toEqual([expected]);
	};
	const clickWorkspaceTab = (expected: string) => onlyTerminalFocused(expected, () => page.click("#tab-workspace"));

	/** Open a second pane beside the first, by its key in the shown terminal: its new session shows there, and that pane has the focus. Answers its session. */
	const splitPane = async () => {
		await page.evaluate(`document.querySelector('.terminal-screen[data-drop-session="${session}"] textarea').focus()`);
		await page.press("D", "ctrlShift");
		await page.until(`document.querySelectorAll(".terminal-screen .xterm").length === 2`, "a second pane showed its terminal");
		const second = await page.evaluate<string>(`${STORE}.getState().terminals.at(-1).id`);
		expect(second).not.toBe(session);
		await page.until(`${STORE}.getState().shownSessions[${STORE}.getState().selection.worktree] === ${JSON.stringify(second)}`, "the new pane's session was the shown one");
		// A new pane's terminal takes the keyboard by itself once it is drawn, which on a slow machine comes after its
		// session is the shown one: what a test does next would be counted with it.
		await keyboardSettled(second);
		return second;
	};

	test("with two panes, the focused pane's shown session takes the keyboard", async () => {
		const second = await splitPane();
		// The Workspace tab already shows, so the panes stay drawn: the wish must not go to the first pane, drawn first.
		await clickWorkspaceTab(second);
		await page.click("#tab-pull-request");
		await page.until(ON_TAB("tab-pull-request"), "the Pull request tab had the keyboard");
		await clickWorkspaceTab(second);

		// The first pane takes the focus back by a click in it, and then it is the one the Workspace tab gives the keyboard to.
		await page.click(`.terminal-screen[data-drop-session="${session}"]`);
		await page.until(`${STORE}.getState().shownSessions[${STORE}.getState().selection.worktree] === ${JSON.stringify(session)}`, "the first pane's session was the shown one");
		await clickWorkspaceTab(session);
		await page.click("#tab-pull-request");
		await page.until(ON_TAB("tab-pull-request"), "the Pull request tab had the keyboard");
		await clickWorkspaceTab(session);
	}, 30_000);

	test("with two panes, revealing the other pane's session, as the jump to a waiting one does, gives the keyboard to it only", async () => {
		await splitPane();
		// The keyboard leaves the terminals, so a wrong pane taking it shows.
		await page.evaluate(`document.querySelector("[data-worktree-path] .row").focus()`);
		await onlyTerminalFocused(session, () => page.evaluate(`${STORE}.revealSession(${JSON.stringify(session)})`));
	}, 30_000);
});
