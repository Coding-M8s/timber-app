import { describe, expect, test } from "bun:test";
import { MOCK_REVIEW_WORKTREE } from "../src/mainview/engine/mock-review-artifacts";
import { browserPath } from "./support/browser";
import { ENGINE, IN_TERMINAL, STORE, first, openSession, page, second, shown, useTwoSessions } from "./support/focus-return";

/**
 * Where the keyboard goes after a switch by a worktree's row (issue 1145), in a
 * real browser over the mock engine. A switch from the command palette and the
 * window getting the focus back are focus-return-browser.test.ts's.
 */

describe.skipIf(browserPath === null || process.platform === "win32")("choosing a worktree's row (issue 1145), in a real browser", () => {
	useTwoSessions();

	/** The sidebar row of a worktree, by its place in the first repository. */
	const rowOf = async (index: number) => `.row-item[data-worktree-path="${await page.evaluate<string>(`${STORE}.getState().repositories[0].worktrees.at(${index}).path`)}"]`;
	const clickRow = async (index: number) => page.click(`${await rowOf(index)} .row`);
	/** A point of a row's second line clear of the marks and links on it: its far end. */
	const secondLine = async (index: number) => page.evaluate<{ x: number; y: number }>(`(() => {
		const line = document.querySelector(${JSON.stringify(`${await rowOf(index)} .row-meta`)}).getBoundingClientRect();
		return { x: line.right - 3, y: line.top + line.height / 2 };
	})()`);
	const showPullRequest = async () => {
		await page.click("#tab-pull-request");
		await page.until(`${STORE}.getState().tab === "pull-request" && document.activeElement?.id === "tab-pull-request"`, "the Pull request tab showed");
	};
	/** The Workspace tab shows for the worktree, with the keyboard in this session's terminal. */
	const inWorkspace = async (index: number, session: string) => {
		await page.until(`${IN_TERMINAL} === ${JSON.stringify(session)}`, "the shown session's terminal took the keyboard");
		expect(await page.evaluate<boolean>(`${STORE}.getState().tab === "workspace" && ${STORE}.getState().selection.worktree === ${STORE}.getState().repositories[0].worktrees[${index}].id`)).toBe(true);
	};

	test("on the Workspace tab, a click on another row puts the keyboard in its terminal", async () => {
		await clickRow(1);
		await inWorkspace(1, second);
	}, 30_000);

	test("from the Pull request tab, a click on another row, and on the selected one, shows the Workspace tab with the keyboard in its terminal", async () => {
		await showPullRequest();
		await clickRow(1);
		await inWorkspace(1, second);
		await showPullRequest();
		await clickRow(1);
		await inWorkspace(1, second);
	}, 30_000);

	test("from the Review tab, a click on another row, and on the selected one, does the same", async () => {
		const reviewed = await page.evaluate<number>(`${STORE}.getState().repositories[0].worktrees.findIndex(worktree => worktree.path === ${JSON.stringify(MOCK_REVIEW_WORKTREE)})`);
		const session = await page.evaluate<string>(openSession(reviewed));
		await page.until(shown(session), "the reviewed worktree's session showed");
		const showReview = async () => {
			await page.evaluate(`${STORE}.showReview(${STORE}.getState().repositories[0].worktrees[${reviewed}].id)`);
			await page.until(`document.querySelector("#tab-review")?.getAttribute("aria-selected") === "true"`, "the Review tab showed");
			await page.click("#tab-review");
		};
		await showReview();
		await clickRow(reviewed);
		await inWorkspace(reviewed, session);
		await showReview();
		await clickRow(0);
		await inWorkspace(0, first);
	}, 30_000);

	test("a click on the second line does the same, for another row and the selected one", async () => {
		await showPullRequest();
		await page.clickAt(await secondLine(1));
		await inWorkspace(1, second);
		await showPullRequest();
		await page.clickAt(await secondLine(1));
		await inWorkspace(1, second);
	}, 30_000);

	for (const [name, key] of [["Enter", "Enter"], ["Space", " "]] as const) {
		test(`${name} does the same, for another row and the selected one`, async () => {
			await showPullRequest();
			const focusRow = async () => page.evaluate(`document.querySelector(${JSON.stringify(`${await rowOf(1)} .row`)}).focus()`);
			await focusRow();
			await page.press(key);
			await inWorkspace(1, second);
			await showPullRequest();
			await focusRow();
			await page.press(key);
			await inWorkspace(1, second);
		}, 30_000);
	}

	test("with two panes, the focused pane's shown session takes the keyboard", async () => {
		await page.click(`.terminal-screen[data-drop-session="${first}"]`);
		await page.press("D", "ctrlShift");
		await page.until(`document.querySelectorAll(".terminal-screen .xterm").length === 2`, "a second pane showed its terminal");
		const beside = await page.evaluate<string>(`${STORE}.getState().terminals.at(-1).id`);
		await page.until(`${IN_TERMINAL} === ${JSON.stringify(beside)}`, "the new pane's terminal took the keyboard");
		await showPullRequest();
		await clickRow(0);
		await inWorkspace(0, beside);
		// The first pane has the focus after a click in it, and then its session is the one.
		await page.click(`.terminal-screen[data-drop-session="${first}"]`);
		await page.until(`${IN_TERMINAL} === ${JSON.stringify(first)}`, "the first pane's terminal had the keyboard");
		await showPullRequest();
		await clickRow(0);
		await inWorkspace(0, first);
	}, 30_000);

	for (const line of ["first", "second"] as const) test(`a worktree with no session, clicked on its ${line} line, shows its Workspace tab, and a session started later does not take the keyboard`, async () => {
		const click = async () => line === "first" ? clickRow(-1) : page.clickAt(await secondLine(-1));
		await showPullRequest();
		await click();
		await page.until(`${STORE}.getState().tab === "workspace"`, "the Workspace tab showed");
		// Again, now that it is the selected one.
		await click();
		await Bun.sleep(100);
		const onRow = `document.activeElement === document.querySelector(${JSON.stringify(`${await rowOf(-1)} .row`)})`;
		expect(await page.evaluate<boolean>(onRow)).toBe(true);
		const later = await page.evaluate<string>(`(async () => {
			const repository = ${STORE}.getState().repositories[0];
			await ${STORE}.openTerminal({ repository: repository.path, worktree: repository.worktrees.at(-1).path, cols: 80, rows: 24 });
			return ${STORE}.getState().terminals.at(-1).id;
		})()`);
		await page.until(shown(later), "the later session showed");
		await Bun.sleep(200);
		expect(await page.evaluate<boolean>(onRow)).toBe(true);
	}, 30_000);

	test("a worktree whose shown tab is a file still shows it", async () => {
		await page.evaluate(`(() => {
			const worktree = ${STORE}.getState().repositories[0].worktrees[1];
			${ENGINE}.setWorktreeFile(worktree.path, "notes.txt", "hello\\n");
			${STORE}.select(worktree.id);
			${STORE}.openFile(worktree.id, "notes.txt");
		})()`);
		await page.until(`document.querySelector(".doc-pane .cm-content") !== null`, "the file showed");
		await page.evaluate(`${STORE}.select(${STORE}.getState().repositories[0].worktrees[0].id)`);
		await showPullRequest();
		await clickRow(1);
		await page.until(`document.querySelector(".doc-pane .cm-content") !== null`, "the file showed again");
		await Bun.sleep(100);
		expect(await page.evaluate<string | null>(IN_TERMINAL)).toBeNull();
	}, 30_000);

	test("a worktree whose shown tab is a diff still shows it", async () => {
		await page.evaluate(`(async () => {
			const repository = ${STORE}.getState().repositories[0];
			const worktree = repository.worktrees[1];
			const file = { area: "unstaged", kind: "modified", path: "notes.txt", previousPath: null };
			const patch = "diff --git a/notes.txt b/notes.txt\\n--- a/notes.txt\\n+++ b/notes.txt\\n@@ -1 +1 @@\\n-old\\n+new\\n";
			${ENGINE}.setFileChanges(worktree.path, [{ change: file, patch }]);
			${STORE}.select(worktree.id);
			${STORE}.showSidePanel("changes");
			await ${STORE}.readChanges(repository.path, worktree.id);
			${STORE}.compareChanges("uncommitted");
		})()`);
		const file = `[...document.querySelectorAll(".change-file")].find(button => button.title === "notes.txt")`;
		await page.until(`${file} !== undefined`, "the changed file was listed");
		await page.evaluate(`${file}.click()`);
		await page.until(`document.querySelector(".doc-pane .diff-line") !== null`, "the diff showed");
		await page.evaluate(`${STORE}.select(${STORE}.getState().repositories[0].worktrees[0].id)`);
		await showPullRequest();
		await clickRow(1);
		await page.until(`document.querySelector(".doc-pane .diff-line") !== null`, "the diff showed again");
		await Bun.sleep(100);
		expect(await page.evaluate<string | null>(IN_TERMINAL)).toBeNull();
	}, 30_000);

	test("arrows in the sidebar keep the keyboard there, and the Pull request tab", async () => {
		await showPullRequest();
		const before = await page.evaluate<string>(`${STORE}.getState().selection.worktree`);
		await page.evaluate(`document.querySelector("[data-worktree-path] .row").focus()`);
		for (const key of ["ArrowDown", "ArrowUp"] as const) {
			await page.press(key);
			await Bun.sleep(100);
			expect(await page.evaluate<boolean>(`document.activeElement?.classList.contains("row") === true`)).toBe(true);
		}
		expect(await page.evaluate<string>(`${STORE}.getState().tab`)).toBe("pull-request");
		expect(await page.evaluate<string>(`${STORE}.getState().selection.worktree`)).toBe(before);
	}, 30_000);

	test("a click with Ctrl or Shift picks rows, and changes neither the tab nor the selection", async () => {
		await showPullRequest();
		const before = await page.evaluate<string>(`${STORE}.getState().selection.worktree`);
		for (const modifier of ["ctrl", "shift"] as const) {
			await page.clickAt(await page.middle(`${await rowOf(1)} .row`), 1, modifier);
			await page.clickAt(await secondLine(1), 1, modifier);
			await page.until(`document.activeElement === document.querySelector(${JSON.stringify(`${await rowOf(1)} .row`)})`, "the picked row had the keyboard");
			await Bun.sleep(100);
			expect(await page.evaluate<string>(`${STORE}.getState().selection.worktree`)).toBe(before);
			expect(await page.evaluate<string>(`${STORE}.getState().tab`)).toBe("pull-request");
			expect(await page.evaluate<string | null>(IN_TERMINAL)).toBeNull();
		}
	}, 30_000);
});
