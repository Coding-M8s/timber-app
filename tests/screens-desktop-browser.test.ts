import { afterAll, beforeAll, beforeEach, test } from "bun:test";
import { type BrowserPage, openSidebarPage } from "./support/browser";
import { SCREENS_READY, describeScreens, expectScreen } from "./support/screens";

/**
 * Screenshot tests of the desktop window's main screens (issue 928): each is
 * the app over the mock engine's usual sample, held still, at 1280 by 800,
 * compared with its kept image in tests/screens. Settings is in
 * ./screens-settings-browser.test.ts and the phone in
 * ./screens-phone-browser.test.ts, so no one file holds a CI shard up.
 * Linux x64 only, on the pinned Chrome: see describeScreens.
 */

const STORE = "window.timberTestStore";
const TIMBER = JSON.stringify("/work/timber");

/** The terminal's text, which xterm.js draws with WebGL: the GPU's own drawing, not the app's, and not the same on every machine. */
const TERMINAL = ".terminal-screen";

/** Select the timber sample's worktree on this branch. */
const selectBranch = (branch: string) => `(() => {
	const repository = ${STORE}.getState().repositories.find(candidate => candidate.path === ${TIMBER});
	${STORE}.select(repository.worktrees.find(candidate => candidate.branch === ${JSON.stringify(branch)}).id);
})()`;

const FEATURE = "feat/github-issue-lookup";

describeScreens("the desktop window's main screens", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage("sidebar-page.tsx", {}, { still: true });
		await page.resize(1280, 800);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.until(SCREENS_READY, "the sample was listed and Timber found");
	});

	test("the sidebar, as the app opens", async () => {
		await expectScreen(page, "sidebar");
	});

	test("two runs in a row match: the page loaded again draws the same pixels", async () => {
		await expectScreen(page, "sidebar");
	});

	test("the workspace with session chips", async () => {
		await page.evaluate(selectBranch(FEATURE));
		await page.evaluate(`(async () => {
			const { repository } = ${STORE}.getState().selection;
			const path = ${STORE}.getState().repositories.find(candidate => candidate.path === repository).worktrees.find(candidate => candidate.branch === ${JSON.stringify(FEATURE)}).path;
			await ${STORE}.openTerminal({ repository, worktree: path, cols: 80, rows: 24, agent: "Claude Code" });
			await ${STORE}.openTerminal({ repository, worktree: path, cols: 80, rows: 24 });
		})()`);
		await page.until(`document.querySelectorAll(".session-chip").length === 2 && document.querySelector(".terminal-screen .xterm") !== null`, "two chips and a terminal showed");
		await page.evaluate(`document.activeElement?.blur()`);
		await expectScreen(page, "workspace-sessions", { mask: [TERMINAL] });
	});

	const showChanges = async () => {
		await page.evaluate(selectBranch(FEATURE));
		await page.evaluate(`${STORE}.showSidePanel("changes")`);
		// Read, and no longer turning: the spinner and the Refresh button are held a moment after a read.
		await page.until(`document.querySelectorAll(".change-file").length > 0 && document.querySelector(".changes-spinner") === null && document.querySelector(".side-panel-refresh[aria-disabled=true]") === null`, "the changes were read");
	};

	test("Changes", async () => {
		await showChanges();
		await expectScreen(page, "changes");
	});

	test("a diff opened from Changes", async () => {
		await showChanges();
		await page.evaluate(`document.querySelector(".change-file").click()`);
		await page.until(`document.querySelectorAll(".diff-line").length > 0`, "the diff showed");
		await expectScreen(page, "diff");
	});

	test("Files", async () => {
		await page.evaluate(selectBranch(FEATURE));
		await page.click("#side-panel-rail-files");
		await page.until(`document.querySelector(".files-tree [role=treeitem]") !== null`, "the files showed");
		await expectScreen(page, "files");
	});

	test("New worktree", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "new-worktree", repository: ${TIMBER} })`);
		await page.until(`document.querySelector("dialog[open]") !== null`, "New worktree opened");
		await expectScreen(page, "new-worktree");
	});

	test("Rebase", async () => {
		await page.evaluate(selectBranch("spike/new-idea"));
		await page.evaluate(`${STORE}.openDialog({ kind: "rebase-worktree", repository: ${TIMBER}, worktree: ${STORE}.getState().selection.worktree })`);
		await page.until(`document.querySelectorAll("dialog[open] .branch-option").length > 1`, "the branches were listed");
		await expectScreen(page, "rebase");
	});

	test("Done", async () => {
		await page.evaluate(selectBranch(FEATURE));
		await page.evaluate(`${STORE}.openDialog({ kind: "done-worktree", repository: ${TIMBER}, worktree: ${STORE}.getState().selection.worktree })`);
		await page.until(`document.querySelector("dialog[open] .done-preview .done-line") !== null`, "the preview showed");
		await expectScreen(page, "done");
	});

	test("Chops", async () => {
		await page.until(`document.querySelector("#side-panel-rail-chops") !== null`, "chops were offered");
		await page.click("#side-panel-rail-chops");
		await page.until(`document.querySelector("#chops-panel .chops-panel-item") !== null`, "the chops showed");
		await page.evaluate(`document.activeElement?.blur()`);
		await expectScreen(page, "chops");
	});

	test("the Issues board", async () => {
		await page.evaluate(`${STORE}.openBoard(${TIMBER})`);
		await page.until(`document.querySelectorAll(".issues-board .issue-row, .issues-board .issue-card").length > 0`, "the issues showed");
		await expectScreen(page, "issues-board");
	});
});
