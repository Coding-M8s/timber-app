import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * File and diff tabs with long and short names, in a real browser over the
 * mock engine. Since issue 746 they are tabs of the Workspace panes, beside
 * the sessions' chips, and the top row holds Workspace and Pull request only
 * (it held them from issue 421 until then). A long name ends in an ellipsis
 * inside its chip and is whole in its tooltip, a preview tab's name is in
 * italics until a double click keeps it, the unsaved mark follows the name,
 * and the diff's Unified | Split switch and each close button answer to a
 * real click at the narrowest width. Layout needs a real browser, so this is
 * skipped where none is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const LONG = "docs/plans/What-to-ask-in-the-questionnaire-abu-949-sales-leads-query-and-every-follow-up-question.md";
const LONG_FILE = "docs/plans/the-second-long-named-plan-that-is-open-in-the-file-tab-beside-the-diff.md";

/** Window widths, down to the narrowest that still has the sidebar beside the workspace. */
const WIDTHS = [1544, 1044, 800, 641] as const;

/** The id of the shown worktree's open file or diff tab of a path. */
const DOC = (kind: "file" | "diff", path: string) => `(() => {
	const state = ${STORE}.getState();
	const tabs = Object.values(state.${kind === "file" ? "files" : "diffs"});
	return tabs.find(tab => tab.worktree === state.selection.worktree && ${kind === "file" ? "tab.path" : "tab.file.path"} === ${JSON.stringify(path)})?.id ?? null;
})()`;

/** The chip of a doc tab, by id. */
const CHIP = (id: string) => `[data-chip="${id}"]`;

/** What of a chip passes the workspace's edges, or is not what a press at its middle reaches. Empty when all fits. */
const MISFITS = (id: string) => `(() => {
	const workspace = document.querySelector(".workspace").getBoundingClientRect();
	const misfits = [];
	for (const element of document.querySelectorAll('${CHIP(id)}, ${CHIP(id)} .session-chip-tab, ${CHIP(id)} .session-chip-close')) {
		const box = element.getBoundingClientRect();
		if (box.width <= 0 || box.height <= 0) misfits.push(element.className + " is not drawn");
		if (box.left < workspace.left - 0.5 || box.right > workspace.right + 0.5) misfits.push(element.className + " passes the workspace's edge");
		const reached = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
		if (!reached || !element.contains(reached)) misfits.push(element.className + " is under something");
	}
	if (document.documentElement.scrollWidth > document.documentElement.clientWidth) misfits.push("the page scrolls sideways");
	return misfits;
})()`;

/** Whether a chip's name is cut short with an ellipsis. */
const SHORTENED = (id: string) => `(() => {
	const name = document.querySelector('${CHIP(id)} .session-name');
	return name.scrollWidth > name.clientWidth && getComputedStyle(name).textOverflow === "ellipsis";
})()`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("file and diff tabs with long names in the Workspace panes, in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.resize(1500, 900);
		await page.reload();
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		await page.evaluate(`${ENGINE}.setReviewSupport(false)`);
	}, 30_000);

	/** List both paths as changed, keep the diff of `diff` open with a double click, and open `file` as a preview. Answers their tab ids. */
	async function open(diff: string, file: string): Promise<{ diff: string; file: string }> {
		await page.evaluate(`(async () => {
			const repository = ${STORE}.getState().repositories[0];
			const feature = repository.worktrees[1];
			const patch = path => ["diff --git a/" + path + " b/" + path, "index 1111111..2222222 100644", "--- a/" + path, "+++ b/" + path, "@@ -1 +1 @@", "-old", "+new", ""].join("\\n");
			${ENGINE}.setFileChanges(feature.path, ${JSON.stringify([diff, file])}.map(path => ({ change: { area: "unstaged", kind: "modified", path, previousPath: null }, patch: patch(path) })));
			${STORE}.select(feature.id);
			${STORE}.showSidePanel("changes");
			await ${STORE}.readChanges(repository.path, feature.id);
		})()`);
		await page.until(`${STORE}.getState().changes?.compared != null`, "the changes were read");
		await page.evaluate(`${STORE}.compareChanges("uncommitted")`);
		const row = `[...document.querySelectorAll(".change-file")].find(button => button.title === ${JSON.stringify(diff)})`;
		await page.until(`${row} !== undefined`, "the file was listed");
		const at = await page.evaluate<{ x: number; y: number }>(`(() => { const box = ${row}.getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2 }; })()`);
		await page.clickAt(at, 2);
		await page.until(`${DOC("diff", diff)} !== null && document.querySelector(".diff-layout") !== null`, "the diff tab showed");
		await page.evaluate(`${STORE}.openFile(${STORE}.getState().selection.worktree, ${JSON.stringify(file)})`);
		await page.until(`${DOC("file", file)} !== null`, "the file tab showed");
		const ids = { diff: (await page.evaluate<string>(DOC("diff", diff)))!, file: (await page.evaluate<string>(DOC("file", file)))! };
		// In a narrow window the side panel lies on top of the workspace (issue 757); the tabs are seen with it hidden.
		await page.evaluate(`${STORE}.hideChopsPanel()`);
		await page.until(`document.querySelector(".chops-panel") === null`, "the side panel hid");
		return ids;
	}

	test("the top row has Workspace and Pull request only; the tabs are chips of the pane, a preview's name in italics until a double click keeps it", async () => {
		const ids = await open(LONG, LONG_FILE);
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll(".tabs [role=tab]")].map(tab => tab.id)`)).toEqual(["tab-workspace", "tab-pull-request"]);
		// The double click in the Changes list kept the diff; the file opened with one call is a preview.
		const italic = (id: string) => page.evaluate<string>(`getComputedStyle(document.querySelector('${CHIP(id)} .session-name')).fontStyle`);
		expect(await italic(ids.diff)).toBe("normal");
		expect(await italic(ids.file)).toBe("italic");
		const chip = await page.middle(`${CHIP(ids.file)} .session-chip-tab`);
		await page.clickAt(chip, 2);
		await page.until(`${STORE}.getState().files[${JSON.stringify(ids.file)}].preview === false`, "the double click kept the file's tab");
		expect(await italic(ids.file)).toBe("normal");
	}, 30_000);

	test("a long name ends in an ellipsis inside its chip at any width, and hovering gives the full path", async () => {
		const ids = await open(LONG, LONG_FILE);
		for (const width of WIDTHS) {
			await page.resize(width, 900);
			for (const id of [ids.diff, ids.file]) {
				await page.evaluate(`${STORE}.showSession(${JSON.stringify(id)})`);
				await page.until(`document.querySelector('${CHIP(id)}.selected') !== null`, `${id} showed`);
				expect({ width, id, misfits: await page.evaluate<string[]>(MISFITS(id)) }).toEqual({ width, id, misfits: [] });
				expect({ width, id, shortened: await page.evaluate<boolean>(SHORTENED(id)) }).toEqual({ width, id, shortened: true });
			}
		}
		for (const [id, path] of [[ids.diff, `Diff of ${LONG}`], [ids.file, LONG_FILE]] as const) {
			await page.hover(`${CHIP(id)} .session-name`);
			expect(await page.evaluate<string>(`[...document.querySelectorAll(":hover")].at(-1).closest("[title]")?.title ?? ""`)).toStartWith(path);
		}
	}, 60_000);

	test("the Diff layout switch and both close buttons answer to a real click at the narrowest width", async () => {
		const ids = await open(LONG, LONG_FILE);
		await page.resize(WIDTHS.at(-1)!, 900);
		await page.evaluate(`${STORE}.showSession(${JSON.stringify(ids.diff)})`);
		await page.until(`document.querySelector(".diff-layout") !== null`, "the diff showed");
		await page.click(".diff-layout .mode-option:last-child");
		await page.until(`${STORE}.getState().layout.diffLayout === "split"`, "Split was chosen");
		await page.click(".diff-layout .mode-option:first-child");
		await page.until(`${STORE}.getState().layout.diffLayout === "unified"`, "Unified was chosen");
		await page.click(`${CHIP(ids.file)} .session-chip-close`);
		await page.until(`document.querySelector('${CHIP(ids.file)}') === null`, "the file's tab closed");
		await page.click(`${CHIP(ids.diff)} .session-chip-close`);
		await page.until(`document.querySelector('${CHIP(ids.diff)}') === null`, "the diff's tab closed");
		expect(await page.evaluate<number>(`Object.keys(${STORE}.getState().diffs).length`)).toBe(0);
	}, 30_000);

	test("the unsaved mark is whole after a long name at any width, says so, and goes with a save", async () => {
		const ids = await open(LONG, LONG_FILE);
		const MARK = `document.querySelector('${CHIP(ids.file)} .tab-unsaved')`;
		const name = LONG_FILE.slice(LONG_FILE.lastIndexOf("/") + 1);
		expect(await page.evaluate<boolean>(`${MARK} === null`)).toBe(true);
		await page.evaluate(`${STORE}.editFile(${JSON.stringify(ids.file)}); ${STORE}.changeDraft(${JSON.stringify(ids.file)}, "edited\\n")`);
		await page.until(`${MARK} !== null`, "the mark showed");
		// Typing kept the preview tab.
		expect(await page.evaluate<boolean>(`${STORE}.getState().files[${JSON.stringify(ids.file)}].preview`)).toBe(false);
		for (const width of WIDTHS) {
			await page.resize(width, 900);
			const mark = await page.evaluate<{ drawn: boolean; afterName: boolean; inChip: boolean }>(`(() => {
				const box = ${MARK}.getBoundingClientRect();
				const chip = document.querySelector('${CHIP(ids.file)} .session-chip-tab').getBoundingClientRect();
				return {
					drawn: box.width > 3 && box.height > 3,
					afterName: box.left >= document.querySelector('${CHIP(ids.file)} .session-name').getBoundingClientRect().right,
					inChip: box.right <= chip.right && box.top >= chip.top && box.bottom <= chip.bottom,
				};
			})()`);
			expect({ width, ...mark }).toEqual({ width, drawn: true, afterName: true, inChip: true });
		}
		expect(await page.accessibleName(`${CHIP(ids.file)} .session-chip-tab`)).toBe(`${name} (unsaved)`);
		expect(await page.accessibleName(`${CHIP(ids.file)} .session-chip-close`)).toBe(`Close ${name}`);
		await page.evaluate(`${STORE}.saveFile(${JSON.stringify(ids.file)})`);
		await page.until(`${MARK} === null`, "the save took the mark away");
		expect(await page.accessibleName(`${CHIP(ids.file)} .session-chip-tab`)).toBe(name);
	}, 60_000);
});
