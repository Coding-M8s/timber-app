import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { MOCK_REVIEW_WORKTREE } from "../src/mainview/engine/mock-review-artifacts";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Where the keyboard goes after a switch from the command palette or by a
 * worktree's row (issue 1145), and when the window gets the focus back
 * (issue 392), in a real browser over the
 * mock engine. A headless browser cannot lose the window's focus to another
 * app, so the window's own blur and focus events are fired in the page; the
 * desktop webview's real events are checked by hand (docs/verification.md).
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";

/** Open a session in the worktree at `index` of the first repository, and answer its id once its terminal shows. */
const openSession = (index: number) => `(async () => {
	const store = ${STORE};
	const worktree = store.getState().repositories[0].worktrees[${index}];
	store.select(worktree.id);
	store.showTab("workspace");
	const session = await store.openTerminal({ repository: store.getState().repositories[0].path, worktree: worktree.path, cols: 80, rows: 24 });
	return session?.id ?? store.getState().terminals.at(-1).id;
})()`;

/** The id of the session whose terminal has the keyboard, or null. */
const IN_TERMINAL = `document.activeElement?.closest(".terminal-screen")?.getAttribute("data-drop-session") ?? null`;
const shown = (id: string) => `document.querySelector('.terminal-screen[data-drop-session="${id}"] .xterm') !== null`;
/** The window loses the focus to another app, and the webview leaves the keyboard on the page, then the window gets it back. */
const LEAVE = `window.dispatchEvent(new Event("blur"))`;
const COME_BACK = `window.dispatchEvent(new Event("focus"))`;

describe.skipIf(browserPath === null || process.platform === "win32")("the keyboard after a switch or a return to the window, in a real browser", () => {
	let page: BrowserPage;
	let first = "";
	let second = "";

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

	const branchOf = (index: number) => page.evaluate<string>(`${STORE}.getState().repositories[0].worktrees[${index}].branch`);
	const choose = async (index: number) => {
		await page.press("P", "ctrlShift");
		await page.until(`document.activeElement?.classList.contains("palette-input") === true`, "the palette opened");
		await page.type(await branchOf(index));
		await page.press("Enter");
		await page.until(`document.querySelector("dialog[open]") === null`, "the palette closed");
	};

	test("choosing another worktree in the palette puts the keyboard in its shown terminal", async () => {
		await page.evaluate(`document.querySelector(".group-header").focus()`);
		await choose(1);
		await page.until(`${IN_TERMINAL} === ${JSON.stringify(second)}`, "the chosen worktree's terminal took the keyboard");
	}, 30_000);

	test("choosing the worktree already shown also puts the keyboard in its terminal", async () => {
		await page.evaluate(`document.querySelector(".group-header").focus()`);
		await choose(0);
		await page.until(`${IN_TERMINAL} === ${JSON.stringify(first)}`, "the shown terminal took the keyboard");
	}, 30_000);

	test("choosing an agent in the palette with its terminal already on screen puts the keyboard there, not on the opener (issue 1008)", async () => {
		const agent = await page.evaluate<string>(`(async () => {
			const store = ${STORE};
			await store.openTerminal({ repository: store.getState().repositories[0].path, worktree: store.getState().repositories[0].worktrees[0].path, cols: 80, rows: 24, agent: "Codex" });
			const id = store.getState().terminals.at(-1).id;
			${ENGINE}.agentStatus(id, "state=working");
			return id;
		})()`);
		await page.until(shown(agent), "the agent showed");
		await page.evaluate(`document.querySelector(".group-header").focus()`);
		await page.press("P", "ctrlShift");
		await page.until(`document.activeElement?.classList.contains("palette-input") === true`, "the palette opened");
		await page.type("next working");
		await page.press("Enter");
		await page.until(`document.querySelector("dialog[open]") === null`, "the palette closed");
		await page.until(`${IN_TERMINAL} === ${JSON.stringify(agent)}`, "the agent's terminal took the keyboard");
		await Bun.sleep(200);
		expect(await page.evaluate<string | null>(IN_TERMINAL)).toBe(agent);
	}, 30_000);

	test("arrows in the sidebar keep the keyboard there", async () => {
		await page.evaluate(`document.querySelector(".row:not(.issues-row)").focus()`);
		await page.press("ArrowDown");
		await Bun.sleep(100);
		expect(await page.evaluate<boolean>(`document.activeElement?.classList.contains("row") === true`)).toBe(true);
	}, 30_000);

	test("arrows on the session chips keep the keyboard on the chips", async () => {
		const third = await page.evaluate<string>(openSession(0));
		await page.until(shown(third), "the new session showed");
		await page.evaluate(`document.querySelector('.session-chip-tab[aria-selected="true"]').focus()`);
		await page.press("ArrowLeft");
		await Bun.sleep(100);
		expect(await page.evaluate<boolean>(`document.activeElement?.classList.contains("session-chip-tab") === true`)).toBe(true);
		expect(await page.evaluate<string | null>(IN_TERMINAL)).toBeNull();
	}, 30_000);

	test("back in the window, the keyboard returns to the shown terminal it was in", async () => {
		await page.evaluate(`document.querySelector('.terminal-screen[data-drop-session="${first}"] textarea').focus()`);
		await page.until(`${IN_TERMINAL} === ${JSON.stringify(first)}`, "the terminal had the keyboard");
		await page.evaluate(`${LEAVE}; document.activeElement.blur(); ${COME_BACK}`);
		await page.until(`${IN_TERMINAL} === ${JSON.stringify(first)}`, "the terminal took the keyboard back");
	}, 30_000);

	test("back in the window after the keyboard's spot went, the shown session's terminal takes it", async () => {
		await page.evaluate(`document.querySelector('.terminal-screen[data-drop-session="${first}"] textarea').focus()`);
		await page.evaluate(LEAVE);
		// While the window was away, another worktree came to show, and with it its session.
		await page.evaluate(`${STORE}.select(${STORE}.getState().repositories[0].worktrees[1].id)`);
		await page.until(shown(second), "the second session showed");
		await page.evaluate(`document.activeElement?.blur(); ${COME_BACK}`);
		await page.until(`${IN_TERMINAL} === ${JSON.stringify(second)}`, "the shown terminal took the keyboard");
	}, 30_000);

	test("a sidebar row that still shows keeps the keyboard", async () => {
		await page.evaluate(`document.querySelector(".row:not(.issues-row)").focus()`);
		await page.evaluate(`${LEAVE}; ${COME_BACK}`);
		await Bun.sleep(100);
		expect(await page.evaluate<boolean>(`document.activeElement?.classList.contains("row") === true`)).toBe(true);
	}, 30_000);

	test("an open dialog keeps the keyboard", async () => {
		await page.press("P", "ctrlShift");
		await page.until(`document.activeElement?.classList.contains("palette-input") === true`, "the palette opened");
		await page.evaluate(`${LEAVE}; ${COME_BACK}`);
		await Bun.sleep(100);
		expect(await page.evaluate<boolean>(`document.activeElement?.closest("dialog[open]") !== null`)).toBe(true);
		await page.press("Escape");
	}, 30_000);

	test("with a file in the editor on the shown tab, the editor takes it, not a terminal", async () => {
		await page.evaluate(`(() => {
			const worktree = ${STORE}.getState().repositories[0].worktrees[0];
			${ENGINE}.setWorktreeFile(worktree.path, "notes.txt", "hello\\n");
			${STORE}.openFile(worktree.id, "notes.txt");
		})()`);
		await page.until(`document.querySelector(".cm-content") === document.activeElement`, "the editor took the keyboard");
		// The keyboard was on the page when the window left, so the editor gets it by the rule, not as the spot it was in.
		await page.evaluate(`document.activeElement.blur(); ${LEAVE}; ${COME_BACK}`);
		await page.until(`document.querySelector(".cm-content") === document.activeElement`, "the editor took the keyboard back");
		expect(await page.evaluate<string | null>(IN_TERMINAL)).toBeNull();
	}, 30_000);

	test("with no session showing, the keyboard stays where the page left it", async () => {
		await page.evaluate(`${STORE}.select(${STORE}.getState().repositories[0].worktrees.at(-1).id)`);
		expect(await page.evaluate<number>(`${STORE}.getState().terminals.filter(session => session.worktree === ${STORE}.getState().selection.worktree).length`)).toBe(0);
		await page.evaluate(`${LEAVE}; document.activeElement?.blur(); ${COME_BACK}`);
		await Bun.sleep(100);
		expect(await page.evaluate<boolean>(`document.activeElement === document.body`)).toBe(true);
	}, 30_000);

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

	describe("choosing a worktree's row (issue 1145)", () => {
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
			await page.evaluate(`document.querySelector(".row:not(.issues-row)").focus()`);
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
});
