import { afterAll, beforeAll, beforeEach } from "bun:test";
import { type BrowserPage, openSidebarPage } from "./browser";

/**
 * What the two files of dialog tests in a real browser share: the page over the
 * mock engine, loaded again for each test, and how a test opens, moves, and
 * measures a dialog.
 */

export const STORE = "window.timberTestStore";
export const NEW_WORKTREE = "dialog.worktree-dialog";
export const SETTINGS = "dialog.settings-dialog";
export const PALETTE = "dialog.palette";
export const OPEN = (selector: string) => `document.querySelector(${JSON.stringify(`${selector}[open]`)}) !== null`;
export const CLOSED = (selector: string) => `document.querySelector(${JSON.stringify(`${selector}[open]`)}) === null`;

export interface Box { left: number; top: number; right: number; bottom: number; width: number; height: number }

/** The file's page, set by `useDialogPage`. */
export let page: BrowserPage;

/** One page for the file, loaded again before each test with remembering off. */
export function useDialogPage(): void {
	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.resize(1280, 820);
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		// Off, so a dialog opens where its stylesheet puts it; the tests of remembering turn it on.
		await page.evaluate(`${STORE}.savePreferences({ rememberDialogs: false }).then(() => null)`);
	}, 30_000);
}

export const box = (selector: string) => page.evaluate<Box>(`(() => { const { left, top, right, bottom, width, height } = document.querySelector(${JSON.stringify(`${selector}[open]`)}).getBoundingClientRect(); return { left, top, right, bottom, width, height }; })()`);

export const openNewWorktree = async () => {
	await page.evaluate(`${STORE}.openDialog({ kind: "new-worktree", repository: ${STORE}.getState().repositories[0].path, mode: "new" })`);
	await page.until(`document.querySelector("${NEW_WORKTREE}[open] input[name=name]") === document.activeElement`, "New worktree opened");
};

export const openSettings = async () => {
	await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "notifications" })`);
	await page.until(`document.querySelector("${SETTINGS}[open] .settings-panel:not([hidden]) input[type=checkbox]") !== null`, "Settings showed Notifications");
};

/** Where on a dialog's edge or corner a press takes it: a pixel inside its box, a corner's own pixel at the corner. */
export const edgePoint = (edge: string, at: Box) => ({
	x: edge.includes("w") ? at.left + 1 : edge.includes("e") ? at.right - 1 : (at.left + at.right) / 2,
	y: edge.includes("n") ? at.top + 1 : edge.includes("s") ? at.bottom - 1 : (at.top + at.bottom) / 2,
});

export const closeDialog = async (selector: string) => {
	await page.press("Escape");
	await page.until(CLOSED(selector), "closed");
};

/** Move a dialog by its title, without closing it. */
export const moveBy = async (selector: string, title: string, dx: number, dy: number) => {
	const grip = await page.middle(`${selector}[open] ${title}`);
	await page.dragTo(grip, { x: grip.x + dx, y: grip.y + dy });
	await page.release();
};
export const NEW_TITLE = ".dialog-title";
export const SETTINGS_TITLE = ".settings-nav .dialog-title";

export const remembering = () => page.evaluate(`${STORE}.savePreferences({ rememberDialogs: true }).then(() => null)`);
