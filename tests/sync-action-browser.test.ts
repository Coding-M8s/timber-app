import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Pull and Push in a real browser, over the mock engine: the control beside
 * the row, the dialog's commands, the counts afterwards, where the keyboard
 * goes, and each from the row's menu by keyboard. The rest is tested without
 * a window. Skipped where no browser is installed.
 */

const CONTROL = ".sync.behind.row-sync-button";
/** The sample worktree that is ahead of its upstream and not behind. */
const AHEAD = "/work/timber-worktrees/feat-github-issue-lookup";
/** Its Push control. Another row, on a branch never published, has one too. */
const PUSH_CONTROL = `[data-worktree-path="${AHEAD}"] .sync.ahead.row-sync-button`;
/** The sample worktree on a branch never published, with one commit no remote has. */
const UNPUBLISHED = "/work/timber-worktrees/spike-new-idea";
const UNPUBLISHED_CONTROL = `[data-worktree-path="${UNPUBLISHED}"] .sync.ahead.row-sync-button`;
const DIALOG_OPEN = `document.querySelector("dialog[open]") !== null`;
const DIALOG_CLOSED = `document.querySelector("dialog[open]") === null`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("Pull in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.until(`document.querySelector(${JSON.stringify(CONTROL)}) !== null`, "a Pull control showed");
	}, 30_000);

	test("the control sits beside the row's button, shows both commands, and after a pull the counts follow and the keyboard is on the row", async () => {
		expect(await page.evaluate<boolean>(`document.querySelector(${JSON.stringify(CONTROL)}).closest("button.row") === null`)).toBe(true);
		expect(await page.evaluate<string>(`document.querySelector(${JSON.stringify(CONTROL)}).getAttribute("aria-label")`)).toBe("Pull 2 commits into main from origin/main");
		await page.click(CONTROL);
		await page.until(DIALOG_OPEN, "the dialog opened");
		const commands = await page.evaluate<string[]>(`[...document.querySelectorAll("dialog[open] .dialog-command")].map(command => command.textContent)`);
		expect(commands).toEqual(["git fetch origin", "git merge --ff-only --no-autostash refs/remotes/origin/main"]);
		await page.click("dialog[open] button[type=submit]");
		await page.until(DIALOG_CLOSED, "the dialog closed");
		await page.until(`document.querySelector(${JSON.stringify(CONTROL)}) === null`, "the control went once the branch caught up");
		await page.until(`[...document.querySelectorAll(".toast-text")].some(toast => toast.textContent === "Pulled origin/main into main.")`, "the toast said so");
		await page.until(`document.activeElement?.classList.contains("row") === true`, "the keyboard went to the row");
		expect(await page.evaluate<string>(`document.activeElement.closest("[data-worktree-path]").dataset.worktreePath`)).toBe("/work/timber");
	}, 30_000);

	test("a pull whose fetch failed closes with a problem toast that has Git's words", async () => {
		await page.evaluate(`window.timberTestEngine.endSyncActions("fetch-failed")`);
		await page.click(CONTROL);
		await page.until(DIALOG_OPEN, "the dialog opened");
		await page.click("dialog[open] button[type=submit]");
		await page.until(`document.querySelector(".toast.problem") !== null`, "a problem toast showed");
		expect(await page.evaluate<string>(`document.querySelector(".toast.problem .toast-text").textContent`)).toContain("The fetch failed, so these are the commits fetched last. Git said:");
	}, 30_000);

	test("a refusal stays in the dialog with Git's words and the way on", async () => {
		await page.evaluate(`window.timberTestEngine.endSyncActions("diverged")`);
		await page.click(CONTROL);
		await page.until(DIALOG_OPEN, "the dialog opened");
		await page.click("dialog[open] button[type=submit]");
		await page.until(`document.querySelector("dialog[open]")?.textContent.includes("Not possible to fast-forward") === true`, "Git's words showed");
		// The sample primary checkout's base is its own upstream, so the way on is not Rebase, which it does not offer.
		expect(await page.evaluate<string>(`document.querySelector("dialog[open]").textContent`)).toContain("decide in a terminal");
		expect(await page.evaluate<string>(`document.querySelector("dialog[open]").textContent`)).not.toContain("Rebase it onto its upstream");
		expect(await page.evaluate<boolean>(`document.querySelector(${JSON.stringify(CONTROL)}) !== null`)).toBe(true);
	}, 30_000);

	test("Pull is in the row's menu, by keyboard", async () => {
		await page.evaluate(`document.querySelector('[data-worktree-path="/work/timber"] .row').focus()`);
		await page.press("F10", "shift");
		await page.until(`document.querySelector("[role=menu]") !== null`, "the menu opened");
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll("[role=menuitem]")].map(item => item.textContent.trim())`)).toEqual(["Pull", "Merge in base\u2026", "Copy path", expect.stringMatching(/^Show in (Files|Finder|Explorer)$/), "Open terminal here", "Pin", "Tag\u203a", "Start workflow\u2026", "Snooze", "Done"]);
		// The keyboard starts on the first entry.
		expect(await page.evaluate<string>(`document.activeElement.getAttribute("role") + " " + document.activeElement.textContent.trim()`)).toBe("menuitem Pull");
		await page.press("Enter");
		await page.until(DIALOG_OPEN, "the dialog opened");
		expect(await page.evaluate<string>(`document.querySelector("dialog[open] .dialog-title").textContent`)).toBe("Pull main");
	}, 30_000);
});

describe.skipIf(browserPath === null || process.platform === "win32")("Push in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.until(`document.querySelector(${JSON.stringify(PUSH_CONTROL)}) !== null`, "a Push control showed");
	}, 30_000);

	test("the control replaces the ahead count, shows the timber publish command, and after a push the counts follow", async () => {
		expect(await page.evaluate<string>(`document.querySelector(${JSON.stringify(PUSH_CONTROL)}).closest("[data-worktree-path]").dataset.worktreePath`)).toBe(AHEAD);
		expect(await page.evaluate<string>(`document.querySelector(${JSON.stringify(PUSH_CONTROL)}).getAttribute("aria-label")`)).toBe("Push 2 commits from feat/github-issue-lookup to origin/feat/github-issue-lookup");
		await page.click(PUSH_CONTROL);
		await page.until(DIALOG_OPEN, "the dialog opened");
		const commands = await page.evaluate<string[]>(`[...document.querySelectorAll("dialog[open] .dialog-command")].map(command => command.textContent)`);
		expect(commands).toEqual([`timber publish --result-file <temporary file> -- ${AHEAD}`]);
		await page.click("dialog[open] button[type=submit]");
		await page.until(DIALOG_CLOSED, "the dialog closed");
		await page.until(`document.querySelector(${JSON.stringify(PUSH_CONTROL)}) === null`, "the control went once the branch was pushed");
		await page.until(`[...document.querySelectorAll(".toast-text")].some(toast => toast.textContent === "Pushed feat/github-issue-lookup to origin/feat/github-issue-lookup.")`, "the toast said so");
		await page.until(`document.activeElement?.classList.contains("row") === true`, "the keyboard went to the row");
		expect(await page.evaluate<string>(`document.activeElement.closest("[data-worktree-path]").dataset.worktreePath`)).toBe(AHEAD);
	}, 30_000);

	test("the control stays where it is drawn when the pointer comes to it, so the row's other controls never take its click", async () => {
		const middle = `(() => { const box = document.querySelector(${JSON.stringify(PUSH_CONTROL)}).getBoundingClientRect(); return [box.x + box.width / 2, box.y + box.height / 2]; })()`;
		const [x, y] = await page.evaluate<[number, number]>(middle);
		// Not selected, so its other controls show only once the pointer is on the row.
		expect(await page.evaluate<boolean>(`document.querySelector('[data-worktree-path="${AHEAD}"]').classList.contains("selected")`)).toBe(false);
		await page.hover(PUSH_CONTROL);
		expect(await page.evaluate<[number, number]>(middle)).toEqual([x, y]);
		expect(await page.evaluate<boolean>(`document.elementFromPoint(${x}, ${y}).closest("button")?.matches(${JSON.stringify(PUSH_CONTROL)}) === true`)).toBe(true);
	}, 30_000);

	test("a refusal and an offline failure stay in the dialog with Timber's words, and the control stays", async () => {
		await page.evaluate(`window.timberTestEngine.endSyncActions("remote-moved")`);
		await page.click(PUSH_CONTROL);
		await page.until(DIALOG_OPEN, "the dialog opened");
		await page.click("dialog[open] button[type=submit]");
		await page.until(`document.querySelector("dialog[open]")?.textContent.includes("has moved on") === true`, "Timber's words showed");
		expect(await page.evaluate<string>(`document.querySelector("dialog[open]").textContent`)).toContain("Timber refused, so nothing was pushed and no branch changed.");
		await page.evaluate(`window.timberTestEngine.endSyncActions("offline")`);
		await page.click("dialog[open] button[type=submit]");
		await page.until(`document.querySelector("dialog[open]")?.textContent.includes("Git push to origin/feat/github-issue-lookup failed") === true`, "Timber's words for an offline push showed");
		expect(await page.evaluate<boolean>(`document.querySelector(${JSON.stringify(PUSH_CONTROL)}) !== null`)).toBe(true);
	}, 30_000);

	test("Push is in the row's menu, by keyboard", async () => {
		await page.evaluate(`document.querySelector('[data-worktree-path="${AHEAD}"] .row').focus()`);
		await page.press("F10", "shift");
		await page.until(`document.querySelector("[role=menu]") !== null`, "the menu opened");
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll("[role=menuitem]")].map(item => item.textContent.trim())`)).toEqual(["Rebase\u2026", "Merge in origin/main\u2026", "Push", "Copy path", expect.stringMatching(/^Show in (Files|Finder|Explorer)$/), "Open terminal here", "Pin", "Tag\u203a", "Run setup", "Start workflow\u2026", "Snooze", "Done"]);
		// Rebase comes first (issue 758), then Merge in (issue 1629), off but reachable; Push is next.
		await page.press("ArrowDown");
		await page.press("ArrowDown");
		expect(await page.evaluate<string>(`document.activeElement.getAttribute("role") + " " + document.activeElement.textContent.trim()`)).toBe("menuitem Push");
		await page.press("Enter");
		await page.until(DIALOG_OPEN, "the dialog opened");
		expect(await page.evaluate<string>(`document.querySelector("dialog[open] .dialog-title").textContent`)).toBe("Push feat/github-issue-lookup");
	}, 30_000);

	test("a branch never published gets the control in place of local only, by keyboard from its menu too, and after publishing it tracks its new upstream", async () => {
		expect(await page.evaluate<string>(`document.querySelector(${JSON.stringify(UNPUBLISHED_CONTROL)}).getAttribute("aria-label")`)).toBe("Push 1 commit from spike/new-idea, publishing it");
		expect(await page.evaluate<boolean>(`document.querySelector('[data-worktree-path="${UNPUBLISHED}"]').textContent.includes("local only")`)).toBe(false);
		await page.evaluate(`document.querySelector('[data-worktree-path="${UNPUBLISHED}"] .row').focus()`);
		await page.press("F10", "shift");
		await page.until(`document.querySelector("[role=menu]") !== null`, "the menu opened");
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll("[role=menuitem]")].map(item => item.textContent.trim())`)).toEqual(["Rebase\u2026", "Merge in main\u2026", "Push", "Copy path", expect.stringMatching(/^Show in (Files|Finder|Explorer)$/), "Open terminal here", "Pin", "Tag\u203a", "Run setup", "Start workflow\u2026", "Snooze", "Done"]);
		await page.press("ArrowDown");
		await page.press("ArrowDown");
		await page.press("Enter");
		await page.until(DIALOG_OPEN, "the dialog opened");
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll("dialog[open] .dialog-command")].map(command => command.textContent)`)).toEqual([`timber publish --result-file <temporary file> -- ${UNPUBLISHED}`]);
		expect(await page.evaluate<string>(`document.querySelector("dialog[open]").textContent`)).toContain("publishes spike/new-idea under its own name and sets its upstream");
		await page.click("dialog[open] button[type=submit]");
		await page.until(DIALOG_CLOSED, "the dialog closed");
		await page.until(`document.querySelector(${JSON.stringify(UNPUBLISHED_CONTROL)}) === null`, "the control went once the branch was published");
		await page.until(`[...document.querySelectorAll(".toast-text")].some(toast => toast.textContent === "Published spike/new-idea to origin/spike/new-idea and set its upstream.")`, "the toast named the new upstream");
		expect(await page.evaluate<boolean>(`document.querySelector('[data-worktree-path="${UNPUBLISHED}"]').textContent.includes("local only")`)).toBe(false);
	}, 30_000);
});

const SKIP_BOX = `[...document.querySelectorAll("dialog[open] label.check")].find(label => label.textContent.startsWith("Don't ask before pulling in "))?.querySelector("input")`;
const SKIPPED = `window.timberTestStore.getState().preferences.pull.skip`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("Skipping the Pull dialog in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.until(`document.querySelector(${JSON.stringify(CONTROL)}) !== null`, "a Pull control showed");
	}, 30_000);

	test("the dialog's box, ticked when Pull is submitted, skips the dialog in the repository from then on", async () => {
		await page.click(CONTROL);
		await page.until(DIALOG_OPEN, "the dialog opened");
		expect(await page.evaluate<string>(`(${SKIP_BOX}).closest("label").querySelector(".check-text").textContent`)).toStartWith("Don't ask before pulling in timberTurned on when you pull.");
		expect(await page.evaluate<boolean>(`(${SKIP_BOX}).checked`)).toBe(false);
		await page.evaluate(`(${SKIP_BOX}).click()`);
		await page.click("dialog[open] button[type=submit]");
		await page.until(DIALOG_CLOSED, "the dialog closed");
		await page.until(`${SKIPPED}.includes("/work/timber")`, "the repository skips the dialog now");
		expect(await page.evaluate<string[]>(`window.timberTestEngine.loadPreferences().then(saved => saved.pull.skip)`)).toEqual(["/work/timber"]);
	}, 30_000);

	test("cancelling with the box ticked saves nothing", async () => {
		await page.click(CONTROL);
		await page.until(DIALOG_OPEN, "the dialog opened");
		await page.evaluate(`(${SKIP_BOX}).click()`);
		await page.click("dialog[open] .dialog-buttons button.quiet");
		await page.until(DIALOG_CLOSED, "the dialog closed");
		expect(await page.evaluate<string[]>(SKIPPED)).toEqual([]);
		expect(await page.evaluate<string[]>(`window.timberTestEngine.loadPreferences().then(saved => saved.pull.skip)`)).toEqual([]);
	}, 30_000);

	test("unticking the box and pulling again after a refusal turns the setting back off", async () => {
		await page.evaluate(`window.timberTestEngine.endSyncActions("diverged")`);
		await page.click(CONTROL);
		await page.until(DIALOG_OPEN, "the dialog opened");
		await page.evaluate(`(${SKIP_BOX}).click()`);
		await page.click("dialog[open] button[type=submit]");
		await page.until(`document.querySelector("dialog[open]")?.textContent.includes("Not possible to fast-forward") === true`, "Git's words showed");
		await page.until(`${SKIPPED}.includes("/work/timber")`, "the tick was saved");
		await page.evaluate(`(${SKIP_BOX}).click()`);
		await page.click("dialog[open] button[type=submit]");
		await page.until(`${SKIPPED}.length === 0`, "the untick was saved");
	}, 30_000);

	test("with the dialog skipped, the control pulls at once, the toast says so, and the keyboard goes to the row", async () => {
		await page.evaluate(`window.timberTestStore.savePreferences({ pull: { ask: true, skip: ["/work/timber"] } })`);
		await page.until(`document.querySelector(${JSON.stringify(CONTROL)}).getAttribute("aria-haspopup") === null`, "the control no longer says it opens a dialog");
		await page.evaluate(`document.querySelector(${JSON.stringify(CONTROL)}).focus()`);
		await page.click(CONTROL);
		await page.until(`[...document.querySelectorAll(".toast-text")].some(toast => toast.textContent === "Pulled origin/main into main.")`, "the toast said so");
		expect(await page.evaluate<boolean>(DIALOG_CLOSED)).toBe(true);
		await page.until(`document.querySelector(${JSON.stringify(CONTROL)}) === null`, "the control went once the branch caught up");
		await page.until(`document.activeElement?.classList.contains("row") === true`, "the keyboard went to the row");
	}, 30_000);

	test("with the dialog skipped, a refusal opens it with Git's words and the commands that ran", async () => {
		await page.evaluate(`window.timberTestStore.savePreferences({ pull: { ask: false, skip: [] } })`);
		await page.evaluate(`window.timberTestEngine.endSyncActions("diverged")`);
		await page.until(`document.querySelector(${JSON.stringify(CONTROL)}).getAttribute("aria-haspopup") === null`, "the control no longer says it opens a dialog");
		await page.click(CONTROL);
		await page.until(DIALOG_OPEN, "the dialog opened on the refusal");
		await page.until(`document.querySelector("dialog[open]").textContent.includes("Not possible to fast-forward")`, "Git's words showed");
		const commands = await page.evaluate<string[]>(`[...document.querySelectorAll("dialog[open] .dialog-command")].map(command => command.textContent)`);
		expect(commands).toEqual(["git fetch origin", "git merge --ff-only --no-autostash refs/remotes/origin/main"]);
		// The sample primary checkout's base is its own upstream, so the way on is not Rebase, which it does not offer.
		expect(await page.evaluate<string>(`document.querySelector("dialog[open]").textContent`)).toContain("decide in a terminal");
		expect(await page.evaluate<string>(`document.querySelector("dialog[open]").textContent`)).not.toContain("Rebase it onto its upstream");
		// It already skips, so the box is not offered.
		expect(await page.evaluate<boolean>(`(${SKIP_BOX}) === undefined`)).toBe(true);
	}, 30_000);
});

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("A pull without the dialog, on its row, in a real browser", () => {
	let page: BrowserPage;

	const MAIN = "/work/timber";
	const row = (path: string) => `[data-worktree-path="${path}"]`;
	const pullControl = (path: string) => `${row(path)} .sync.behind.row-sync-button`;
	const MARK = `.sync.behind.row-sync-button .status-glyph.status-working`;
	/** Where the row, its name, its lines, its markers, and its controls are drawn. */
	const drawn = (path: string) => page.evaluate<number[][]>(`[...document.querySelectorAll(${JSON.stringify(["", " .row-name", " .row-meta", " .row > .row-line .sync:not(.row-sync-button)", " .sync.ahead.row-sync-button"].map(part => `${row(path)}${part}`).join(","))})]
		.map(element => { const box = element.getBoundingClientRect(); return [box.x, box.y, box.width, box.height]; })`);
	const box = (selector: string) => page.evaluate<number[]>(`(() => { const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [box.x, box.y, box.width, box.height]; })()`);
	const style = (selector: string) => page.evaluate<string[]>(`(() => { const style = getComputedStyle(document.querySelector(${JSON.stringify(selector)})); return [style.cursor, style.backgroundColor]; })()`);
	const requests = () => page.evaluate<number>(`window.timberTestEngine.syncActionRequests().length`);
	const release = () => page.evaluate(`window.timberTestEngine.releaseSyncActions()`);
	const shows = (selector: string, what: string) => page.until(`document.querySelector(${JSON.stringify(selector)}) !== null`, what);
	const gone = (selector: string, what: string) => page.until(`document.querySelector(${JSON.stringify(selector)}) === null`, what);
	/** Start a pull as the menu, More, and the palette do: through the store's `openDialog`. */
	const startPull = (path: string) => page.evaluate(`(() => {
		const store = window.timberTestStore;
		const repository = store.getState().repositories.find(candidate => candidate.path === ${JSON.stringify(MAIN)});
		store.openDialog({ kind: "sync-action", action: "pull", repository: repository.path, worktree: repository.worktrees.find(candidate => candidate.path === ${JSON.stringify(path)}).id });
	})()`);
	/** Give worktrees of the sample's first repository these counts against their upstream, and read it again. */
	const setCounts = (counts: Record<string, { ahead: number; behind: number }>) => page.evaluate(`(async () => {
		const store = window.timberTestStore;
		const repositories = structuredClone(store.getState().repositories);
		const counts = ${JSON.stringify(counts)};
		for (const worktree of repositories.find(candidate => candidate.path === ${JSON.stringify(MAIN)}).worktrees) {
			const given = counts[worktree.path];
			if (given) worktree.sync = { ...worktree.sync, ...given, forcePushed: undefined };
		}
		window.timberTestEngine.setRepositories(repositories);
		await store.reloadRepository(${JSON.stringify(MAIN)});
	})()`);

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.evaluate(`window.timberTestStore.savePreferences({ pull: { ask: false, skip: [] } })`);
		await page.evaluate(`window.timberTestEngine.holdSyncActions()`);
		await shows(pullControl(MAIN), "a Pull control showed");
	}, 30_000);

	test("the arrow turns into the working mark at once, nothing moves, and the button ignores the pointer but keeps the keyboard", async () => {
		const before = [await drawn(MAIN), await box(pullControl(MAIN))];
		await page.click(pullControl(MAIN));
		await shows(MARK, "the mark showed");
		expect([await drawn(MAIN), await box(pullControl(MAIN))]).toEqual(before);
		expect(await page.evaluate<string[]>(`(() => { const control = document.querySelector(${JSON.stringify(pullControl(MAIN))}); return [control.textContent, control.getAttribute("aria-busy"), control.getAttribute("aria-disabled")]; })()`)).toEqual(["2", "true", "true"]);
		await page.click(pullControl(MAIN));
		expect(await requests()).toBe(1);
		expect(await style(pullControl(MAIN))).toEqual(["default", "rgba(0, 0, 0, 0)"]);
		expect(await page.evaluate<boolean>(`document.activeElement.matches(${JSON.stringify(pullControl(MAIN))})`)).toBe(true);
		await release();
		await gone(pullControl(MAIN), "the control went once the branch caught up");
		await page.until(`document.activeElement?.classList.contains("row") === true`, "the keyboard went to the row");
	}, 30_000);

	test("the mark goes after a refusal and after a failure, and the arrow is back where it was", async () => {
		for (const ending of ["local-changes", "failed"]) {
			await page.evaluate(`window.timberTestEngine.endSyncActions(${JSON.stringify(ending)})`);
			await page.evaluate(`window.timberTestEngine.holdSyncActions()`);
			const before = await drawn(MAIN);
			await startPull(MAIN);
			await shows(MARK, "the mark showed");
			await release();
			await page.until(DIALOG_OPEN, "the dialog opened on what Git said");
			await gone(MARK, "the mark went");
			expect(await drawn(MAIN)).toEqual(before);
			await page.press("Escape");
			await page.until(DIALOG_CLOSED, "the dialog closed");
		}
	}, 30_000);

	test("a primary checkout with no arrow shows the mark only while it pulls, level or diverged, and nothing on the row moves, narrow sidebar too", async () => {
		for (const width of [null, 1]) {
			// The store keeps the width no narrower than the narrowest sidebar.
			if (width !== null) await page.evaluate(`window.timberTestStore.resizeSidebar(${width})`);
			for (const counts of [{ ahead: 0, behind: 0 }, { ahead: 1, behind: 2 }]) {
				await setCounts({ [MAIN]: counts });
				await gone(pullControl(MAIN), "no Pull control at rest");
				await page.evaluate(`window.timberTestEngine.endSyncActions(${JSON.stringify(counts.ahead > 0 ? "diverged" : "pulled")})`);
				await page.evaluate(`window.timberTestEngine.holdSyncActions()`);
				const before = await drawn(MAIN);
				await startPull(MAIN);
				await shows(MARK, "the mark showed");
				expect(await drawn(MAIN)).toEqual(before);
				// The mark covers neither the name nor a marker.
				expect(await page.evaluate<boolean>(`(() => { const mark = document.querySelector(${JSON.stringify(pullControl(MAIN))}).getBoundingClientRect(); return [...document.querySelectorAll(${JSON.stringify(`${row(MAIN)} .row-name, ${row(MAIN)} .row > .row-line .sync`)})].every(element => element.getBoundingClientRect().right <= mark.left); })()`)).toBe(true);
				await release();
				await gone(MARK, "the mark went");
				if (counts.ahead > 0) {
					await page.until(DIALOG_OPEN, "the dialog opened on the refusal");
					await page.press("Escape");
					await page.until(DIALOG_CLOSED, "the dialog closed");
				}
				expect(await drawn(MAIN)).toEqual(before);
			}
		}
	}, 30_000);

	test("a control that goes while another stays gives the keyboard to the row, and Push never moves for the mark", async () => {
		await setCounts({ [MAIN]: { ahead: 2, behind: 0 } });
		const push = `${row(MAIN)} .sync.ahead.row-sync-button`;
		await shows(push, "a Push control showed");
		const before = await drawn(MAIN);
		await startPull(MAIN);
		await shows(MARK, "the mark showed");
		expect(await drawn(MAIN)).toEqual(before);
		expect(await page.evaluate<boolean>(`(() => { const mark = document.querySelector(${JSON.stringify(pullControl(MAIN))}).getBoundingClientRect(); return document.querySelector(${JSON.stringify(`${row(MAIN)} .row-name`)}).getBoundingClientRect().right <= mark.left && mark.right <= document.querySelector(${JSON.stringify(push)}).getBoundingClientRect().left; })()`)).toBe(true);
		await page.evaluate(`document.querySelector(${JSON.stringify(push)}).focus()`);
		// The counts are read again while the pull runs, and Push goes.
		await setCounts({ [MAIN]: { ahead: 0, behind: 0 } });
		await gone(push, "the Push control went");
		await page.until(`document.activeElement?.matches(${JSON.stringify(`${row(MAIN)} .row`)}) === true`, "the keyboard went to the row");
		await release();
	}, 30_000);

	test("the keyboard on a mark that goes with a refusal is on the row once the dialog closes", async () => {
		await setCounts({ [MAIN]: { ahead: 2, behind: 0 } });
		await startPull(MAIN);
		await shows(MARK, "the mark showed");
		await page.evaluate(`document.querySelector(${JSON.stringify(pullControl(MAIN))}).focus()`);
		await release();
		await page.until(DIALOG_OPEN, "the dialog opened on the refusal");
		await gone(MARK, "the mark went");
		await page.press("Escape");
		await page.until(DIALOG_CLOSED, "the dialog closed");
		await page.until(`document.activeElement?.matches(${JSON.stringify(`${row(MAIN)} .row`)}) === true`, "the keyboard went to the row");
	}, 30_000);

	test("two worktrees pulling at once each show their own mark, and no other row does", async () => {
		await setCounts({ [AHEAD]: { ahead: 0, behind: 4 } });
		await shows(pullControl(AHEAD), "a second Pull control showed");
		await page.click(pullControl(MAIN));
		await page.click(pullControl(AHEAD));
		await page.until(`document.querySelectorAll(${JSON.stringify(MARK)}).length === 2`, "both showed their mark");
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll(${JSON.stringify(MARK)})].map(mark => mark.closest("[data-worktree-path]").dataset.worktreePath).sort()`)).toEqual([MAIN, AHEAD].sort());
		await release();
		await gone(MARK, "both marks went");
	}, 30_000);
});

const PUSH_BOX = `[...document.querySelectorAll("dialog[open] label.check")].find(label => label.textContent.startsWith("Don't ask before pushing in "))?.querySelector("input")`;
const PUSH_SETTING = `window.timberTestStore.getState().preferences.push`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("Skipping the Push dialog in a real browser", () => {
	let page: BrowserPage;

	const COMMAND = `timber publish --result-file <temporary file> -- ${AHEAD}`;
	const MARK = `${PUSH_CONTROL} .status-glyph.status-working`;
	const shows = (selector: string, what: string) => page.until(`document.querySelector(${JSON.stringify(selector)}) !== null`, what);
	const gone = (selector: string, what: string) => page.until(`document.querySelector(${JSON.stringify(selector)}) === null`, what);
	const requests = () => page.evaluate<number>(`window.timberTestEngine.syncActionRequests().length`);
	/** Where the row, its name, its second line, and its Push control are drawn. */
	const drawn = () => page.evaluate<number[][]>(`[...document.querySelectorAll(${JSON.stringify(["", " .row-name", " .row-meta", " .sync.ahead.row-sync-button"].map(part => `[data-worktree-path="${AHEAD}"]${part}`).join(","))})]
		.map(element => { const box = element.getBoundingClientRect(); return [box.x, box.y, box.width, box.height]; })`);
	const skipEverywhere = async () => {
		await page.evaluate(`window.timberTestStore.savePreferences({ push: { ask: false, skip: [] } })`);
		await page.until(`document.querySelector(${JSON.stringify(PUSH_CONTROL)}).getAttribute("aria-haspopup") === null`, "the control no longer says it opens a dialog");
	};

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await shows(PUSH_CONTROL, "a Push control showed");
	}, 30_000);

	test("the box saves nothing on Cancel, and on Push it skips the dialog there, leaving Pull's setting alone", async () => {
		await page.click(PUSH_CONTROL);
		await page.until(DIALOG_OPEN, "the dialog opened");
		await page.evaluate(`(${PUSH_BOX}).click()`);
		await page.click("dialog[open] .dialog-buttons button.quiet");
		await page.until(DIALOG_CLOSED, "the dialog closed");
		expect(await page.evaluate<unknown>(PUSH_SETTING)).toEqual({ ask: true, skip: [] });
		await page.click(PUSH_CONTROL);
		await page.until(DIALOG_OPEN, "the dialog opened again");
		expect(await page.evaluate<boolean>(`(${PUSH_BOX}).checked`)).toBe(false);
		await page.evaluate(`(${PUSH_BOX}).click()`);
		await page.click("dialog[open] button[type=submit]");
		await page.until(DIALOG_CLOSED, "the dialog closed");
		await page.until(`${PUSH_SETTING}.skip.includes("/work/timber")`, "the repository skips the dialog now");
		expect(await page.evaluate<unknown>(`window.timberTestEngine.loadPreferences().then(saved => [saved.push, saved.pull])`)).toEqual([{ ask: true, skip: ["/work/timber"] }, { ask: true, skip: [] }]);
	}, 30_000);

	test("the control shows its command, then the working mark until the push ends, nothing moves, and a second click does nothing", async () => {
		await skipEverywhere();
		await page.evaluate(`window.timberTestEngine.holdSyncActions()`);
		expect(await page.evaluate<string>(`document.querySelector(${JSON.stringify(PUSH_CONTROL)}).title`)).toEndWith(`Runs ${COMMAND}`);
		const before = await drawn();
		await page.click(PUSH_CONTROL);
		await shows(MARK, "the mark showed");
		expect(await drawn()).toEqual(before);
		await page.click(PUSH_CONTROL);
		expect(await requests()).toBe(1);
		await page.evaluate(`window.timberTestEngine.releaseSyncActions()`);
		await page.until(`[...document.querySelectorAll(".toast-text")].some(toast => toast.textContent === "Pushed feat/github-issue-lookup to origin/feat/github-issue-lookup.")`, "the toast said so");
		await gone(PUSH_CONTROL, "the control went once the branch was pushed");
		expect(await page.evaluate<boolean>(DIALOG_CLOSED)).toBe(true);
		await page.until(`document.activeElement?.classList.contains("row") === true`, "the keyboard went to the row");
	}, 30_000);

	test("a refusal opens the dialog with Timber's words and the command that ran, without the box, and the arrow is back", async () => {
		await skipEverywhere();
		await page.evaluate(`window.timberTestEngine.endSyncActions("remote-moved")`);
		await page.click(PUSH_CONTROL);
		await page.until(`document.querySelector("dialog[open]")?.textContent.includes("has moved on") === true`, "Timber's words showed");
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll("dialog[open] .dialog-command")].map(command => command.textContent)`)).toEqual([COMMAND]);
		expect(await page.evaluate<boolean>(`(${PUSH_BOX}) === undefined`)).toBe(true);
		await gone(MARK, "the mark went");
		await shows(PUSH_CONTROL, "the control is back");
	}, 30_000);

	test("the row's menu and the palette show the whole command in view before Push runs", async () => {
		await skipEverywhere();
		await page.evaluate(`document.querySelector('[data-worktree-path="${AHEAD}"] .row').focus()`);
		await page.press("F10", "shift");
		await shows("[role=menu]", "the menu opened");
		/** Whether an element is drawn with all of its text inside its box. */
		const whole = (element: string) => page.evaluate<boolean>(`(() => { const element = ${element}; return element.getBoundingClientRect().height > 0 && element.scrollWidth <= element.clientWidth && element.scrollHeight <= element.clientHeight; })()`);
		// Push's note: Merge in above it says why it is off on the sample Timber.
		const note = `[...document.querySelectorAll("[role=menu] .worktree-menu-note")].find(note => note.textContent.startsWith("Pushes"))`;
		expect(await page.evaluate<string>(`${note}.textContent`)).toBe(`Pushes now, without asking first. Runs ${COMMAND}`);
		expect(await whole(note)).toBe(true);
		await page.press("Escape");
		await gone("[role=menu]", "the menu closed");

		await page.evaluate(`(() => { const store = window.timberTestStore; store.select(store.getState().repositories[0].worktrees.find(worktree => worktree.path === ${JSON.stringify(AHEAD)}).id); store.openPalette(); })()`);
		await shows(".palette-hint", "the palette opened");
		await page.type("Push");
		const hint = `document.querySelector(".palette-hint")`;
		await page.until(`${hint}.textContent.endsWith(${JSON.stringify(COMMAND)})`, "Push is highlighted");
		expect(await whole(hint)).toBe(true);
		await page.press("Enter");
		await page.until(`window.timberTestEngine.syncActionRequests().length === 1`, "Push ran");
		await page.until(DIALOG_CLOSED, "the palette closed, and no dialog took its place");
	}, 30_000);

	test("publishing a branch never published still opens its dialog, without the box", async () => {
		await skipEverywhere();
		await page.click(UNPUBLISHED_CONTROL);
		await page.until(DIALOG_OPEN, "the dialog opened");
		expect(await page.evaluate<boolean>(`(${PUSH_BOX}) === undefined`)).toBe(true);
		expect(await requests()).toBe(0);
		// With Ask on, the box is not offered either.
		await page.evaluate(`window.timberTestStore.closeDialog()`);
		await page.evaluate(`window.timberTestStore.savePreferences({ push: { ask: true, skip: [] } })`);
		await page.click(UNPUBLISHED_CONTROL);
		await page.until(DIALOG_OPEN, "the dialog opened");
		expect(await page.evaluate<boolean>(`(${PUSH_BOX}) === undefined`)).toBe(true);
	}, 30_000);
});
