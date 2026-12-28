import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/*
 * Merge conflicts in the Changes view, against the mock engine (issue 1416):
 * Ours and Theirs on a conflicted file, Continue and Abort once none is left,
 * each asked first with its command, and where the keyboard goes afterwards.
 * The commands and Git itself are tested in ./phone-conflicts.test.ts and
 * ./conflicts.test.ts. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const DIALOG_OPEN = `document.querySelector("dialog[open]") !== null`;
const TEXT = (selector: string) => `document.querySelector(${JSON.stringify(selector)})?.textContent ?? null`;
const TEXTS = (selector: string) => `[...document.querySelectorAll(${JSON.stringify(selector)})].map(element => element.textContent)`;
const ROW = (path: string) => `[...document.querySelectorAll(".change-row")].find(row => row.querySelector(".change-file").title === ${JSON.stringify(path)})`;
const SIDE = (path: string, side: "ours" | "theirs") => `${ROW(path)}.querySelector('[data-side="${side}"]')`;
const FINISH = (action: "continue" | "abort") => `document.querySelector('[data-action="${action}-operation"]')`;
const SUBMIT = `[...document.querySelectorAll("dialog[open] .dialog-buttons button")].at(-1).click()`;
const TOASTS = `${STORE}.getState().toasts.map(toast => toast.text)`;

const conflicted = (path: string, submodule = false) => ({ change: { area: "conflicted", kind: "conflicted", path, previousPath: null, added: null, removed: null, conflict: { ours: true, theirs: true, submodule } }, patch: "" });

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("merge conflicts in the Changes view", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	/** A worktree whose pretend rebase stopped on two files, with Changes showing it. */
	beforeEach(async () => {
		await page.resize(1400, 900);
		await page.reload();
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		await page.evaluate(`(async () => {
			const repository = ${STORE}.getState().repositories[0];
			const stopped = repository.worktrees[1];
			window.stoppedPath = stopped.path;
			${ENGINE}.setOperation(stopped.path, "rebase");
			${ENGINE}.setFileChanges(stopped.path, ${JSON.stringify([conflicted("src/rates.ts"), conflicted("src/rules.ts")])});
			${STORE}.select(stopped.id);
			${STORE}.showSidePanel("changes");
			await ${STORE}.readChanges(repository.path, stopped.id);
			await ${STORE}.compareChanges("uncommitted");
		})()`);
		await page.until(`document.querySelectorAll('[data-side="ours"]').length === 2`, "the conflicts were listed");
	}, 30_000);

	const paths = () => page.evaluate<string[]>(`[...document.querySelectorAll(".change-row .change-file")].map(button => button.title)`);

	const keep = async (path: string, side: "ours" | "theirs") => {
		await page.evaluate(`(() => { const button = ${SIDE(path, side)}; button.focus(); button.click(); })()`);
		await page.until(DIALOG_OPEN, "the question opened");
		await page.evaluate(SUBMIT);
		await page.until(`!(${DIALOG_OPEN})`, "the side was kept and the dialog closed");
	};

	/** Read the list again after the pretend files or operation changed. */
	const relist = (setup: string) => page.evaluate(`(async () => {
		${setup}
		const state = ${STORE}.getState();
		await ${STORE}.readChanges(state.changes.repository, state.changes.worktree);
	})()`);

	test("each conflicted file offers Ours and Theirs, says what each means, and shows the commands before they run", async () => {
		const [first] = await paths() as [string];
		expect(await page.evaluate<string>(TEXT(".change-sides"))).toBe("Ours is the base this branch is rebased onto. Theirs is this branch's own commit.");
		expect(await page.evaluate<string>(`${SIDE(first, "theirs")}.title`)).toBe(`Runs git checkout --theirs -- ${first}, then git add -- ${first}`);
		expect(await page.evaluate<boolean>(`${ROW(first)}.textContent.includes("Mark resolved")`)).toBe(true);
		expect(await page.evaluate<string>(TEXT(".changes-finish-text"))).toBe("A rebase is in progress, with 2 files in conflict. Resolve each, then continue or abort.");
		expect(await page.evaluate<boolean>(`${FINISH("continue")} === null && ${FINISH("abort")} === null`)).toBe(true);

		await page.evaluate(`(() => { const button = ${SIDE(first, "ours")}; button.focus(); button.click(); })()`);
		await page.until(DIALOG_OPEN, "the question opened");
		expect(await page.evaluate<string>(TEXT("dialog[open] .dialog-title"))).toBe(`Keep ours: ${first}`);
		expect(await page.evaluate<string>(TEXT("dialog[open] .dialog-command"))).toBe(`git checkout --ours -- ${first}\ngit add -- ${first}`);
		expect(await page.evaluate<string[]>(TEXTS("dialog[open] .dialog-note"))).toEqual(["Ours is the base this branch is rebased onto. The whole file becomes that version.", "Anything already edited in this file to resolve it by hand is lost."]);
		await page.press("Escape");
		await page.until(`!(${DIALOG_OPEN})`, "Escape closed the dialog");
		expect(await page.evaluate<number>(`document.querySelectorAll('[data-side="ours"]').length`)).toBe(2);
	}, 30_000);

	test("Continue and Abort appear once no file is in conflict, Abort says what is lost, and aborting ends the rebase", async () => {
		const [first, second] = await paths() as [string, string];
		await keep(first, "ours");
		expect(await page.evaluate<boolean>(`${FINISH("continue")} === null`)).toBe(true);
		await keep(second, "theirs");
		await page.until(`${FINISH("continue")} !== null && ${FINISH("abort")} !== null`, "Continue and Abort were offered");
		expect(await page.evaluate<string[]>(TOASTS)).toContain(`Kept theirs in ${second}.`);
		expect(await page.evaluate<string>(`${FINISH("continue")}.title`)).toBe("Runs git rebase --continue");

		await page.evaluate(`(() => { const button = ${FINISH("abort")}; button.focus(); button.click(); })()`);
		await page.until(DIALOG_OPEN, "the question opened");
		expect(await page.evaluate<string>(TEXT("dialog[open] .dialog-command"))).toBe("git rebase --abort");
		expect(await page.evaluate<string>(TEXT("dialog[open] .dialog-note"))).toContain("Every conflict you resolved is lost. So is every other uncommitted change");
		await page.until(`document.activeElement?.textContent === "Cancel"`, "the keyboard is on Cancel");
		await page.evaluate(SUBMIT);
		await page.until(`!(${DIALOG_OPEN}) && document.querySelector(".changes-finish") === null`, "the rebase was aborted");
		expect(await page.evaluate<string[]>(TOASTS)).toContain("The rebase is aborted.");
		await page.until(`document.activeElement !== document.body`, "the keyboard went somewhere");
	}, 30_000);

	test("Continue runs after its question, with the filter hiding nothing it should count", async () => {
		const [first, second] = await paths() as [string, string];
		// A filter that hides every conflict does not make them resolved.
		await page.evaluate(`${STORE}.setChangesFilter(${STORE}.getState().changes.worktree, "no such file")`);
		await page.until(`document.querySelectorAll(".change-file").length === 0`, "the filter hid the files");
		expect(await page.evaluate<boolean>(`document.querySelector(".changes-finish") !== null && ${FINISH("continue")} === null`)).toBe(true);
		await page.evaluate(`${STORE}.setChangesFilter(${STORE}.getState().changes.worktree, "")`);
		await keep(first, "ours");
		await keep(second, "ours");
		await page.evaluate(`(() => { const button = ${FINISH("continue")}; button.focus(); button.click(); })()`);
		await page.until(DIALOG_OPEN, "the question opened");
		expect(await page.evaluate<string>(TEXT("dialog[open] .dialog-command"))).toBe("git rebase --continue");
		await page.evaluate(SUBMIT);
		await page.until(`!(${DIALOG_OPEN}) && document.querySelector(".changes-finish") === null`, "the rebase went on");
		expect(await page.evaluate<string[]>(TOASTS)).toContain("The rebase is finished.");
		await page.until(`document.activeElement !== document.body`, "the keyboard went somewhere");
	}, 30_000);

	test("when a kept side leaves nothing listed, the keyboard goes to Continue", async () => {
		const [first] = await paths() as [string];
		await relist(`${ENGINE}.setFileChanges(window.stoppedPath, [${JSON.stringify(conflicted(first))}]);
			const resolve = ${ENGINE}.resolveConflict;
			${ENGINE}.resolveConflict = async request => {
				const result = await resolve(request);
				${ENGINE}.setFileChanges(window.stoppedPath, []);
				return result;
			};`);
		await keep(first, "ours");
		await page.until(`${FINISH("continue")} !== null && document.activeElement === ${FINISH("continue")}`, "the keyboard went to Continue");
	}, 30_000);

	test("a merge says its own sides, and a submodule cannot be chosen here", async () => {
		await relist(`${ENGINE}.setOperation(window.stoppedPath, "merge");
			${ENGINE}.setFileChanges(window.stoppedPath, [${JSON.stringify(conflicted("vendor/lib", true))}]);`);
		await page.until(`${TEXT(".change-sides")} === "Ours is this branch. Theirs is the branch being merged in."`, "the merge's sides were told");
		expect(await page.evaluate<unknown>(`(() => { const button = ${SIDE("vendor/lib", "ours")}; button.click(); return [button.getAttribute("aria-disabled"), button.title]; })()`)).toEqual(["true", "vendor/lib is a submodule. Resolve it in a terminal."]);
		expect(await page.evaluate<boolean>(DIALOG_OPEN)).toBe(false);
	}, 30_000);

	test("conflicts with nothing in progress have no Continue or Abort, and Base has no choices", async () => {
		await relist(`${ENGINE}.setOperation(window.stoppedPath, null);`);
		await page.until(`document.querySelector(".changes-finish") === null`, "no operation is in progress");
		expect(await page.evaluate<number>(`document.querySelectorAll('[data-side="ours"]').length`)).toBe(2);
		await page.evaluate(`${ENGINE}.setOperation(window.stoppedPath, "rebase")`);
		await page.evaluate(`${STORE}.compareChanges("base")`);
		await page.until(`${STORE}.getState().changes.compared === "base"`, "Base is compared");
		expect(await page.evaluate<boolean>(`document.querySelector('[data-side], .changes-finish, .change-sides') === null`)).toBe(true);
	}, 30_000);

	/** Every conflicted row's buttons: shown, under the name, uncut, ending no further than the file row's content, each line starting where the name does. */
	const BUTTONS_IN_PLACE = `[...document.querySelectorAll(".change-row:has([data-side])")].every(row => {
		const name = row.querySelector(".change-file-name").getBoundingClientRect();
		const file = row.querySelector(".change-file").getBoundingClientRect();
		const bounds = row.getBoundingClientRect();
		const buttons = [...row.querySelectorAll(".change-file-action")];
		const boxes = buttons.map(button => button.getBoundingClientRect());
		return buttons.length === 3 && buttons.every((button, index) => {
			const box = boxes[index];
			const startsLine = index === 0 || box.top >= boxes[index - 1].bottom;
			return getComputedStyle(button).visibility === "visible" && button.scrollWidth <= button.clientWidth
				&& box.top >= file.bottom && box.left >= bounds.left && box.right <= file.right - 8 + 0.5
				&& (!startsLine || Math.abs(box.left - name.left) < 0.5);
		});
	})`;

	test("the row's buttons show without hover, on a line of their own that starts where the name does", async () => {
		await page.resize(1000, 700);
		expect(await page.evaluate<boolean>(BUTTONS_IN_PLACE)).toBe(true);
	}, 30_000);

	test("at the panel's narrowest, with a scrollbar, the row's buttons wrap and stay whole", async () => {
		await page.resize(1000, 700);
		// Enough files that the list scrolls, so its scrollbar takes from the width.
		await relist(`${ENGINE}.setFileChanges(window.stoppedPath, ${JSON.stringify(Array.from({ length: 30 }, (_, index) => conflicted(`src/file-${index}.ts`)))});`);
		await page.evaluate(`${STORE}.resizeChopsPanel(0)`);
		await page.until(`document.querySelectorAll(".change-row").length === 30 && document.querySelector(".changes-panel").getBoundingClientRect().width <= 260`, "the panel went to its narrowest");
		expect(await page.evaluate<boolean>(`(() => { const list = document.querySelector(".change-groups"); return list.clientWidth < list.offsetWidth && list.scrollWidth <= list.clientWidth; })()`)).toBe(true);
		expect(await page.evaluate<boolean>(BUTTONS_IN_PLACE)).toBe(true);
		// A wider label, so that they need a second line whatever the font.
		expect(await page.evaluate<boolean>(`(() => {
			const buttons = document.querySelector(".change-row").querySelectorAll(".change-file-action");
			buttons[2].textContent = "Mark resolved, at length";
			return buttons[2].getBoundingClientRect().top >= buttons[0].getBoundingClientRect().bottom;
		})()`)).toBe(true);
		expect(await page.evaluate<boolean>(BUTTONS_IN_PLACE)).toBe(true);
	}, 30_000);

	test("keeping a side leaves an open tab's unsaved edits", async () => {
		const [first] = await paths() as [string];
		await page.evaluate(`(async () => {
			const worktree = ${STORE}.getState().changes.worktree;
			${ENGINE}.setWorktreeFile(window.stoppedPath, ${JSON.stringify(first)}, "conflicted\\n");
			${STORE}.openFile(worktree, ${JSON.stringify(first)});
		})()`);
		await page.until(`document.querySelector(".cm-content")?.textContent === "conflicted"`, "the file showed");
		await page.evaluate(`document.querySelector(".cm-content").focus()`);
		await page.type("mine ");
		await page.until(`document.querySelector(".cm-content").textContent.includes("mine")`, "the edit was typed");
		// As the real command does: keeping a side changes the file on disk.
		await page.evaluate(`(() => {
			const resolve = ${ENGINE}.resolveConflict;
			${ENGINE}.resolveConflict = async request => {
				const result = await resolve(request);
				${ENGINE}.setWorktreeFile(window.stoppedPath, request.path, "ours\\n");
				const watched = ${ENGINE}.watchedShownFiles();
				if (watched) for (const file of watched.files) ${ENGINE}.tellShownFile({ ask: watched.ask, file });
				return result;
			};
		})()`);
		await keep(first, "ours");
		await page.until(`document.body.textContent.includes("changed on disk since you started editing")`, "the tab said the file changed on disk");
		expect(await page.evaluate<boolean>(`document.querySelector(".cm-content").textContent.includes("mine")`)).toBe(true);
	}, 30_000);
});
