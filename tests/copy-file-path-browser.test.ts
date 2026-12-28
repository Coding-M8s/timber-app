import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { MOCK_NOTES_FOLDER } from "../src/mainview/engine/mock-worktree-files";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";
import { ENGINE, STORE } from "./support/text-editor";

/**
 * Copy path in a file tab's title (issue 1418), in a real browser over the
 * mock engine: the path relative to the worktree, the complete path of a file
 * outside it, and what the toast says. Skipped where no browser is installed.
 */

const FEATURE = sampleRepositories[0]!.worktrees[1]!;
const BUTTON = `[...document.querySelectorAll(".file-viewer-title button")].find(button => button.textContent === "Copy path")`;
const TOASTS = `[...document.querySelectorAll(".toast")].map(toast => ({ text: toast.querySelector(".toast-text").textContent, problem: toast.classList.contains("problem") }))`;
/** Keep what is put on the clipboard in the page, to be read back. */
const KEEP_COPIES = `(() => { window.copied = null; ${ENGINE}.writeClipboard = async text => { window.copied = text; }; })()`;
const REFUSE_COPIES = `(() => { ${ENGINE}.writeClipboard = async () => { throw new Error("no clipboard"); }; })()`;

describe.skipIf(browserPath === null || process.platform === "win32")("Copy path in a file tab, in a real browser", () => {
	let page: BrowserPage;
	const open = async (path: string) => {
		await page.evaluate(`(() => {
			${STORE}.select(${JSON.stringify(FEATURE.id)});
			${STORE}.openFile(${JSON.stringify(FEATURE.id)}, ${JSON.stringify(path)});
		})()`);
		await page.until(`document.querySelector(".file-viewer")?.getAttribute("aria-label") === ${JSON.stringify(`File ${path}`)}`, "the file showed");
	};
	const write = (path: string) => page.evaluate(`${ENGINE}.setWorktreeFile(${JSON.stringify(FEATURE.path)}, ${JSON.stringify(path)}, "one\\n")`);
	const copy = () => page.evaluate(`${BUTTON}.click()`);
	const copied = (path: string) => page.until(`window.copied === ${JSON.stringify(path)}`, `${path} was copied`);
	const says = (text: string) => page.until(`${TOASTS}.some(toast => toast.text === ${JSON.stringify(text)})`, `a toast said "${text}"`);

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
	}, 60_000);
	afterAll(async () => {
		await page?.close();
	});

	test("copies a worktree file's path relative to the worktree, and says so", async () => {
		await write("notes/todo.txt");
		await open("notes/todo.txt");
		await page.evaluate(KEEP_COPIES);
		await copy();
		await copied("notes/todo.txt");
		await says("Copied the path notes/todo.txt.");
	}, 30_000);

	test("copies the complete path of a file outside the worktree", async () => {
		const path = `${MOCK_NOTES_FOLDER}/run.log`;
		await open(path);
		await page.evaluate(KEEP_COPIES);
		await copy();
		await copied(path);
		await says(`Copied the path ${path}.`);
	}, 30_000);

	test("copies the target's complete path for a link that leads out", async () => {
		const target = `${MOCK_NOTES_FOLDER}/plan.md`;
		await page.evaluate(`${ENGINE}.setWorktreeFile(${JSON.stringify(FEATURE.path)}, "away.md", ${JSON.stringify({ kind: "link", target })})`);
		await page.evaluate(`(() => {
			${STORE}.select(${JSON.stringify(FEATURE.id)});
			${STORE}.openFile(${JSON.stringify(FEATURE.id)}, "away.md");
		})()`);
		await page.until(`document.querySelector(".file-viewer")?.getAttribute("aria-label") === ${JSON.stringify(`File ${target}`)}`, "the link's target showed");
		await page.evaluate(KEEP_COPIES);
		await copy();
		await copied(target);
	}, 30_000);

	test("says so when the path could not be copied", async () => {
		await write("notes/refused.txt");
		await open("notes/refused.txt");
		await page.evaluate(REFUSE_COPIES);
		await copy();
		const failed = "The path notes/refused.txt could not be put on the clipboard.";
		await says(failed);
		const toasts = await page.evaluate<{ text: string; problem: boolean }[]>(TOASTS);
		expect(toasts.filter(toast => toast.text.includes("notes/refused.txt"))).toEqual([{ text: failed, problem: true }]);
	}, 30_000);
});
