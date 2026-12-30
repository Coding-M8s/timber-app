import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Several files of the Changes list selected as in VS Code (issue 1606), in a
 * real browser over the mock engine: Ctrl+click and Shift+click leave the
 * rows marked and open nothing, and the buttons, keys, and right-click menu
 * then take every selected file. The rules are tested in
 * ./changes-selection.test.ts. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const change = (area: string, path: string, kind = "modified") => ({
	change: { area, kind, path, previousPath: null },
	patch: area === "conflicted" ? "" : `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-a\n+b\n`,
});
const FILES = [
	change("conflicted", "src/rates.ts", "conflicted"),
	change("staged", "src/rules.ts"),
	change("unstaged", "src/lines.ts"),
	change("unstaged", "src/rules.ts"),
	change("unstaged", "src/total.ts"),
	change("untracked", "notes/todo.md", "untracked"),
];

const ROW = (area: string, path: string) => `.change-group[aria-label="${area}"] .change-file[title="${path}"]`;
const MARKED = `[...document.querySelectorAll(".change-file.selected")].map(row => row.closest(".change-group").getAttribute("aria-label") + " " + row.title)`;
const COMMANDS = `${ENGINE}.indexWrites().map(write => write.command)`;
const MENU = `document.querySelector(".worktree-menu")`;
const ITEMS = `[...document.querySelectorAll('.worktree-menu [role="menuitem"]')].map(item => item.querySelector(".session-menu-label").textContent)`;
const DIALOG = `document.querySelector("dialog[open]")`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("selecting several changed files", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.resize(1400, 1000);
		await page.reload();
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		await page.evaluate(`(async () => {
			const repository = ${STORE}.getState().repositories[0];
			const feature = repository.worktrees[1];
			${ENGINE}.setFileChanges(feature.path, ${JSON.stringify(FILES)});
			${STORE}.select(feature.id);
			${STORE}.showSidePanel("changes");
			await ${STORE}.readChanges(repository.path, feature.id);
			await ${STORE}.compareChanges("uncommitted");
		})()`);
		await page.until(`document.querySelectorAll(".change-file").length === ${FILES.length}`, "the files were listed");
	}, 30_000);

	const marked = (files: string[]) => page.until(`JSON.stringify(${MARKED}) === ${JSON.stringify(JSON.stringify(files))}`, `these are marked: ${files.join(", ")}`);
	const click = async (area: string, path: string, modifier?: "ctrl" | "shift") => {
		const at = await page.evaluate<{ x: number; y: number }>(`(() => {
			const row = document.querySelector(${JSON.stringify(ROW(area, path))});
			row.scrollIntoView({ block: "nearest" });
			const box = row.getBoundingClientRect();
			return { x: box.left + 40, y: box.top + box.height / 2 };
		})()`);
		await page.clickAt(at, 1, modifier);
	};
	const rightClick = (area: string, path: string) =>
		page.evaluate(`document.querySelector(${JSON.stringify(ROW(area, path))}).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 1100, clientY: 500 }))`);
	const open = () => page.evaluate<string | null>(`${STORE}.getState().changes.selected?.path ?? null`);

	test("a click opens a file; Ctrl+click and Shift+click add to it, open nothing, and a plain click ends it", async () => {
		await click("Unstaged", "src/lines.ts");
		await marked(["Unstaged src/lines.ts"]);
		await click("Untracked", "notes/todo.md", "ctrl");
		await marked(["Unstaged src/lines.ts", "Untracked notes/todo.md"]);
		expect(await open()).toBe("src/lines.ts");
		await click("Untracked", "notes/todo.md", "ctrl");
		await click("Staged", "src/rules.ts", "ctrl");
		// The same path in Unstaged is another file.
		await marked(["Staged src/rules.ts", "Unstaged src/lines.ts"]);
		await click("Unstaged", "src/total.ts", "shift");
		await marked(["Staged src/rules.ts", "Unstaged src/lines.ts", "Unstaged src/rules.ts", "Unstaged src/total.ts"]);
		expect(await open()).toBe("src/lines.ts");
		expect(await page.evaluate<string>(`getSelection().toString()`)).toBe("");
		await click("Unstaged", "src/total.ts");
		await marked(["Unstaged src/total.ts"]);
		expect(await open()).toBe("src/total.ts");
	}, 30_000);

	test("a selected row's Stage takes every selected file it can, and what is left stays selected", async () => {
		await click("Unstaged", "src/lines.ts", "ctrl");
		await click("Untracked", "notes/todo.md", "ctrl");
		await click("Staged", "src/rules.ts", "ctrl");
		await page.hover(ROW("Unstaged", "src/lines.ts"));
		await page.click(`.change-file-action[aria-label="Stage 2 files"]`);
		await page.until(`${COMMANDS}.length === 1`, "it was staged");
		expect(await page.evaluate<string[]>(COMMANDS)).toEqual(["git add -- src/lines.ts notes/todo.md"]);
		await marked(["Staged src/rules.ts"]);
	}, 30_000);

	test("the buttons of a row that is not selected take that file alone", async () => {
		await click("Unstaged", "src/lines.ts", "ctrl");
		await click("Untracked", "notes/todo.md", "ctrl");
		await page.hover(ROW("Unstaged", "src/total.ts"));
		await page.click(`.change-file-action[aria-label="Stage src/total.ts"]`);
		await page.until(`${COMMANDS}.length === 1`, "it was staged");
		expect(await page.evaluate<string[]>(COMMANDS)).toEqual(["git add -- src/total.ts"]);
		await marked(["Unstaged src/lines.ts", "Untracked notes/todo.md"]);
	}, 30_000);

	test("by keyboard: Shift+Down and Ctrl+Space select, Space stages them, Ctrl+A takes all, and Escape ends it", async () => {
		await page.evaluate(`document.querySelector(${JSON.stringify(ROW("Unstaged", "src/lines.ts"))}).focus()`);
		await page.press("ArrowDown", "shift");
		await marked(["Unstaged src/lines.ts", "Unstaged src/rules.ts"]);
		await page.press("ArrowDown");
		await page.press("ArrowDown");
		await page.press(" ", "ctrl");
		await marked(["Unstaged src/lines.ts", "Unstaged src/rules.ts", "Untracked notes/todo.md"]);
		await page.press(" ");
		await page.until(`${COMMANDS}.length === 1`, "Space staged them");
		expect(await page.evaluate<string[]>(COMMANDS)).toEqual(["git add -- notes/todo.md src/lines.ts src/rules.ts"]);
		await page.until(`document.activeElement?.classList.contains("change-file")`, "the keyboard is in the list");
		await page.press("A", "ctrl");
		await page.until(`${MARKED}.length === document.querySelectorAll(".change-file").length`, "every file is selected");
		await page.press("Escape");
		await marked([]);
		expect(await page.evaluate<boolean>(`document.querySelector(".changes-panel") !== null`)).toBe(true);
	}, 30_000);

	test("the menu is the selected files' on a selected row and the file's own on another, by right-click and Shift+F10", async () => {
		await click("Staged", "src/rules.ts", "ctrl");
		await click("Unstaged", "src/total.ts", "ctrl");
		await rightClick("Unstaged", "src/total.ts");
		await page.until(`${MENU} !== null`, "the menu opened");
		expect(await page.evaluate<string[]>(ITEMS)).toEqual(["Stage 1 file", "Unstage 1 file", "Stash 2 files…", "Discard 2 files…", "Clear selection"]);
		await page.press("Escape");
		await page.until(`${MENU} === null`, "Escape closed only the menu");
		await marked(["Staged src/rules.ts", "Unstaged src/total.ts"]);
		await rightClick("Merge conflicts", "src/rates.ts");
		await page.until(`${MENU} !== null`, "the other menu opened");
		// The list has a conflict, so Stash is there, off, and says why.
		expect(await page.evaluate<string[]>(ITEMS)).toEqual(["Open diff", "Mark resolved", "Stash…"]);
		await page.press("Escape");
		await page.until(`${MENU} === null`, "it closed");
		await page.evaluate(`document.querySelector(${JSON.stringify(ROW("Unstaged", "src/total.ts"))}).focus()`);
		await page.press("F10", "shift");
		await page.until(`${MENU} !== null`, "Shift+F10 opened it");
		await page.evaluate(`[...document.querySelectorAll('.worktree-menu [role="menuitem"]')].at(-1).click()`);
		await marked([]);
	}, 30_000);

	test("files the filter hides are left alone, and come back selected; another worktree starts with none", async () => {
		await click("Unstaged", "src/lines.ts", "ctrl");
		await click("Unstaged", "src/total.ts", "ctrl");
		const filter = (text: string) => page.evaluate(`${STORE}.setChangesFilter(${STORE}.getState().changes.worktree, ${JSON.stringify(text)})`);
		await filter("nothing like it");
		await page.until(`document.querySelector(".change-file") === null`, "nothing matches");
		await filter("total");
		await marked(["Unstaged src/total.ts"]);
		await page.evaluate(`document.querySelector(${JSON.stringify(ROW("Unstaged", "src/total.ts"))}).focus()`);
		await page.press("Delete");
		await page.until(`${DIALOG} !== null`, "Delete asked");
		expect(await page.evaluate<string>(`${DIALOG}.querySelector(".dialog-title").textContent`)).toBe("Discard changes to src/total.ts?");
		await page.press("Escape");
		await page.until(`${DIALOG} === null`, "it closed");
		await filter("");
		await marked(["Unstaged src/lines.ts", "Unstaged src/total.ts"]);
		await page.evaluate(`${STORE}.reloadRepository(${STORE}.getState().repositories[0].path)`);
		await marked(["Unstaged src/lines.ts", "Unstaged src/total.ts"]);
		// Each switch is waited for: one on a timer is missed by a slow runner.
		const select = (index: number) => page.evaluate(`${STORE}.select(${STORE}.getState().repositories[0].worktrees[${index}].id)`);
		await select(0);
		await page.until(`document.querySelectorAll(".change-file").length !== ${FILES.length}`, "the other worktree shows");
		await select(1);
		await page.until(`document.querySelectorAll(".change-file").length === ${FILES.length}`, "the files are back");
		await marked([]);
	}, 30_000);

	test("Delete asks once for files of several groups with every command, and a failure says what was discarded, then the rest can go", async () => {
		await page.evaluate(`document.querySelector(${JSON.stringify(ROW("Unstaged", "src/lines.ts"))}).focus()`);
		await page.press("A", "ctrl");
		await page.press("Delete");
		await page.until(`${DIALOG} !== null`, "the dialog opened");
		expect(await page.evaluate<string>(`${DIALOG}.querySelector(".dialog-title").textContent`)).toBe("Discard changes to 5 files?");
		expect(await page.evaluate<string[]>(`${DIALOG}.querySelector(".dialog-command").textContent.split("\\n")`)).toEqual([
			"git restore --worktree -- src/lines.ts src/rules.ts src/total.ts",
			"git clean -f -- notes/todo.md",
			"git restore --staged --worktree --source=HEAD -- src/rules.ts",
		]);
		// The second command fails.
		await page.evaluate(`(() => {
			const engine = ${ENGINE};
			const discard = engine.discardFiles.bind(engine);
			engine.discardFiles = async request => {
				const answer = await discard(request);
				engine.failIndexWrites("fatal: Unable to create '.git/index.lock': File exists.");
				return answer;
			};
		})()`);
		const confirm = () => page.evaluate(`[...${DIALOG}.querySelectorAll("button")].find(button => button.textContent === "Discard").click()`);
		await confirm();
		await page.until(`${DIALOG}?.textContent.includes("Not discarded:")`, "it says what is left");
		expect(await page.evaluate<string>(`${DIALOG}.textContent`)).toContain("Discarded: src/lines.ts (unstaged), src/rules.ts (unstaged), src/total.ts (unstaged). Not discarded: src/rules.ts (staged), notes/todo.md (untracked).");
		expect(await page.evaluate<string>(`${DIALOG}.querySelector(".dialog-title").textContent`)).toBe("Discard changes to 2 files?");
		await page.evaluate(`(() => { ${ENGINE}.failIndexWrites(null); ${ENGINE}.failIndexWrites = () => {}; })()`);
		await confirm();
		await page.until(`${DIALOG} === null && document.querySelectorAll(".change-file").length === 1`, "only the conflict is left");
	}, 30_000);
});
