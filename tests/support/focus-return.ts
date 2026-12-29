import { afterAll, beforeAll, beforeEach } from "bun:test";
import { type BrowserPage, openSidebarPage } from "./browser";

/**
 * What the two files of keyboard focus tests in a real browser share: the page
 * over the mock engine, loaded again for each test with a session open in each
 * of the first two worktrees, the first one shown.
 */

export const STORE = "window.timberTestStore";
export const ENGINE = "window.timberTestEngine";

/** Open a session in the worktree at `index` of the first repository, and answer its id once its terminal shows. */
export const openSession = (index: number) => `(async () => {
	const store = ${STORE};
	const worktree = store.getState().repositories[0].worktrees[${index}];
	store.select(worktree.id);
	store.showTab("workspace");
	const session = await store.openTerminal({ repository: store.getState().repositories[0].path, worktree: worktree.path, cols: 80, rows: 24 });
	return session?.id ?? store.getState().terminals.at(-1).id;
})()`;

/** The id of the session whose terminal has the keyboard, or null. */
export const IN_TERMINAL = `document.activeElement?.closest(".terminal-screen")?.getAttribute("data-drop-session") ?? null`;
export const shown = (id: string) => `document.querySelector('.terminal-screen[data-drop-session="${id}"] .xterm') !== null`;

/** The file's page, and the sessions of its first two worktrees, set by `useTwoSessions`. */
export let page: BrowserPage;
export let first = "";
export let second = "";

/** One page for the file, loaded again before each test with the two sessions. */
export function useTwoSessions(): void {
	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.until(`${STORE}.getState().repositories.length > 0 && ${STORE}.getState().selection !== null`, "a worktree was selected");
		second = await page.evaluate<string>(openSession(1));
		await page.until(shown(second), "the second session showed");
		first = await page.evaluate<string>(openSession(0));
		await page.until(shown(first), "the first session showed");
	}, 30_000);
}
