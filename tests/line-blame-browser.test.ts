import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { MOCK_LINE_COMMITS } from "../src/mainview/engine/mock-line-blame";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";
import { ENGINE, STORE, VIEW } from "./support/text-editor";

/**
 * Who last changed the cursor's line, in the status line of a file tab
 * (issue 856), in a real browser over the mock engine, whose lines take
 * turns at three commits. Skipped where no browser is installed.
 */

const FEATURE = sampleRepositories[0]!.worktrees[1]!;
const BLAME = `document.querySelector(".text-editor-blame")`;
const TEXT = `${BLAME}?.textContent`;
const FIRST = "Rafal, 3 weeks ago: List worktrees from timber ls --json (1cfe712)";
const SECOND = "Ada Example, 3 days ago: Read the config once (8d20b4e)";

describe.skipIf(browserPath === null || process.platform === "win32")("who last changed the cursor's line, in a real browser", () => {
	let page: BrowserPage;
	const open = async (path: string, text: string) => {
		await page.evaluate(`(() => {
			${ENGINE}.setWorktreeFile(${JSON.stringify(FEATURE.path)}, ${JSON.stringify(path)}, ${JSON.stringify(text)});
			${STORE}.select(${JSON.stringify(FEATURE.id)});
			${STORE}.openFile(${JSON.stringify(FEATURE.id)}, ${JSON.stringify(path)});
		})()`);
		await page.until(`document.querySelector(".file-viewer")?.getAttribute("aria-label") === ${JSON.stringify(`File ${path}`)}`, "the file showed");
	};
	const toLine = (line: number) => page.evaluate(`${VIEW}.dispatch({ selection: { anchor: ${VIEW}.state.doc.line(${line}).from } })`);
	const shows = (text: string) => page.until(`${TEXT} === ${JSON.stringify(text)}`, `the status line said "${text}"`);

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
	}, 60_000);
	afterAll(async () => {
		await page?.close();
	});

	test("shows the commit of each line the cursor is on, with the details on hover, and a click copies the full hash", async () => {
		await open("a.txt", "one\ntwo\nthree\nfour\n");
		await shows(FIRST);
		await toLine(2);
		await shows(SECOND);
		await toLine(1);
		await shows(FIRST);
		const tooltip = await page.evaluate<string>(`${BLAME}.querySelector("button").title`);
		expect(tooltip.split("\n").slice(0, 2)).toEqual([MOCK_LINE_COMMITS[0]!.hash, "Rafal"]);
		expect(tooltip).toContain("List worktrees from timber ls --json");
		await page.evaluate(`(() => { window.copied = null; ${ENGINE}.writeClipboard = async text => { window.copied = text; }; })()`);
		await page.evaluate(`${BLAME}.querySelector("button").click()`);
		await page.until(`window.copied === ${JSON.stringify(MOCK_LINE_COMMITS[0]!.hash)}`, "the full hash was copied");
		await page.until(`document.querySelector(".text-editor-hint").textContent === "Copied 1cfe712"`, "the status line said so");
	}, 30_000);

	test("with unsaved lines above, the line keeps its commit, and a new line is not committed yet", async () => {
		await open("b.txt", "one\ntwo\nthree\n");
		await shows(FIRST);
		await page.evaluate(`${VIEW}.dispatch({ changes: { from: 0, insert: "new\\nnewer\\n" }, selection: { anchor: 0 } })`);
		await shows("Not committed yet");
		expect(await page.evaluate<boolean>(`${BLAME}.querySelector("button") === null`)).toBe(true);
		await toLine(4);
		await shows(SECOND);
		// Saved, the new lines are still not committed.
		await page.evaluate(`${STORE}.saveFile(${STORE}.getState().shownDocs[${JSON.stringify(FEATURE.id)}])`);
		await toLine(2);
		await shows("Not committed yet");
	}, 30_000);

	test("an answer for a line that was left is dropped, and typing goes on while Git has not answered", async () => {
		await open("c.txt", "one\ntwo\nthree\n");
		await shows(FIRST);
		await page.evaluate(`${ENGINE}.holdLineBlame(2)`);
		await toLine(2);
		await page.until(`${ENGINE}.lineBlames().at(-1).line === 2`, "line 2 was asked about");
		expect(await page.evaluate<string>(TEXT)).toBe("");
		await page.evaluate(`${VIEW}.focus()`);
		await page.type("x");
		expect(await page.evaluate<string>(`${VIEW}.state.doc.line(2).text`)).toBe("xtwo");
		await toLine(1);
		await shows(FIRST);
		await page.evaluate(`${ENGINE}.releaseLineBlame(2)`);
		await Bun.sleep(100);
		expect(await page.evaluate<string>(TEXT)).toBe(FIRST);
	}, 30_000);

	test("moving through many lines asks only about the one stopped at", async () => {
		await open("d.txt", "line\n".repeat(50));
		await shows(FIRST);
		const before = await page.evaluate<number>(`${ENGINE}.lineBlames().length`);
		await page.evaluate(`(() => { const view = ${VIEW}; for (let line = 2; line <= 41; line++) view.dispatch({ selection: { anchor: view.state.doc.line(line).from } }); })()`);
		await shows(SECOND);
		expect(await page.evaluate<number[]>(`${ENGINE}.lineBlames().slice(${before}).map(asked => asked.line)`)).toEqual([41]);
	}, 30_000);

	test("asks again when the worktree is at another commit, with the cursor where it was", async () => {
		await open("g.txt", "one\ntwo\n");
		await shows(FIRST);
		const before = await page.evaluate<number>(`${ENGINE}.lineBlames().length`);
		// A commit made elsewhere: the next listing has another head, and the line another answer.
		await page.evaluate(`(() => {
			const list = ${ENGINE}.listRepositories, load = ${ENGINE}.loadRepository;
			const moved = repository => repository && { ...repository, worktrees: repository.worktrees.map(worktree => worktree.id === ${JSON.stringify(FEATURE.id)} ? { ...worktree, head: "c".repeat(40) } : worktree) };
			${ENGINE}.listRepositories = async () => (await list()).map(moved);
			${ENGINE}.loadRepository = async path => moved(await load(path));
			return ${STORE}.refresh();
		})()`);
		await page.until(`${ENGINE}.lineBlames().length === ${before + 1}`, "the line was asked about again");
		await shows(FIRST);
	}, 30_000);

	test("shows in Markdown's Source and Edit, and not in Rendered", async () => {
		await open("notes.md", "# Notes\n\ntext\n");
		await page.until(`document.querySelector(".file-viewer-rendered") !== null`, "the file showed rendered");
		expect(await page.evaluate<boolean>(`${BLAME} === null`)).toBe(true);
		const id = `${STORE}.getState().shownDocs[${JSON.stringify(FEATURE.id)}]`;
		await page.evaluate(`${STORE}.showFileAs(${id}, "source")`);
		await shows(FIRST);
		await page.evaluate(`${STORE}.editFile(${id})`);
		await page.until(`${VIEW}.state.readOnly === false`, "the editor could be typed in");
		await shows(FIRST);
	}, 30_000);

	test("shows nothing for a file outside the worktree, an ignored one, or with the setting off", async () => {
		await page.evaluate(`${STORE}.openFile(${JSON.stringify(FEATURE.id)}, "/tmp/timber-notes/run.log")`);
		await page.until(`document.querySelector(".file-viewer")?.getAttribute("aria-label") === "File /tmp/timber-notes/run.log" && document.querySelector(".cm-content") !== null`, "the file outside showed");
		expect(await page.evaluate<boolean>(`${BLAME} === null`)).toBe(true);
		await open("debug.log", "checked\n");
		await page.until(`${ENGINE}.lineBlames().at(-1).path === "debug.log"`, "the ignored file was asked about");
		await Bun.sleep(50);
		expect(await page.evaluate<string>(TEXT)).toBe("");

		await open("e.txt", "one\n");
		await shows(FIRST);
		await page.evaluate(`${STORE}.savePreferences({ showLineBlame: false })`);
		await page.until(`${BLAME} === null`, "it went with the setting off");
		const asked = await page.evaluate<number>(`${ENGINE}.lineBlames().length`);
		await toLine(2);
		await Bun.sleep(300);
		expect(await page.evaluate<number>(`${ENGINE}.lineBlames().length`)).toBe(asked);
		await page.evaluate(`${STORE}.savePreferences({ showLineBlame: true })`);
	}, 30_000);

	test("an answer never moves the text, and a long subject is cut before the hash", async () => {
		await open("f.txt", "one\ntwo\nthree\n");
		await shows(FIRST);
		const height = () => page.evaluate<number>(`document.querySelector(".text-editor-status").getBoundingClientRect().height`);
		const full = await height();
		await page.evaluate(`${ENGINE}.holdLineBlame(3)`);
		await toLine(3);
		await page.until(`${TEXT} === ""`, "the old answer went");
		expect(await height()).toBe(full);
		await page.evaluate(`${ENGINE}.releaseLineBlame(3)`);
		await page.until(`${TEXT}.endsWith("(f3a91c0)")`, "the long subject showed");
		expect(await height()).toBe(full);
		const fits = await page.evaluate<boolean>(`(() => {
			const place = ${BLAME}.getBoundingClientRect();
			const hash = ${BLAME}.querySelector("button").lastElementChild.getBoundingClientRect();
			return hash.width > 0 && hash.right <= place.right + 1;
		})()`);
		expect(fits).toBe(true);
	}, 30_000);
});
