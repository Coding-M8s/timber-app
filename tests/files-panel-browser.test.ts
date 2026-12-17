import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { MIN_CHOPS_WIDTH } from "../src/shared/layout";
import { COLLAPSE_FOLDERS_LABEL, NEW_FILE_LABEL } from "../src/mainview/files-panel-format";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The file explorer in a real browser, over the mock engine: the Files
 * button and shortcut, the switch to the chops, and the tree by keyboard
 * and pointer, opening a file in the File tab. The rest is tested without a
 * window. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const FILES_SHOWN = `document.querySelector('[data-view="files"]') !== null`;
const PANEL_HIDDEN = `document.getElementById("chops-panel") === null`;
const BUTTON = "#side-panel-rail-files";
const FOCUS_IN_PANEL = `document.getElementById("chops-panel")?.contains(document.activeElement) === true`;
const ACTIVE = `(() => {
	const active = document.activeElement;
	if (!active || active === document.body) return "nothing";
	return active.dataset.row || active.id || active.getAttribute("aria-label") || active.className;
})()`;
/** The sum of the page background's red, green, and blue: over 600 once a light theme shows, under 200 for a dark one. */
const BRIGHTNESS = `getComputedStyle(document.body).backgroundColor.match(/[\\d.]+/g).slice(0, 3).map(Number).reduce((sum, part) => sum + part, 0)`;
const ROW = (path: string) => `[data-row=${JSON.stringify(path)}]`;
const OPEN_FILE = `(() => { const state = ${STORE}.getState(); const id = state.selection?.worktree; return state.tab === "workspace" && id ? state.files[state.shownDocs[id]]?.path ?? null : null; })()`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("the file explorer in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.until(`document.querySelector(${JSON.stringify(BUTTON)}) !== null`, "the Files button showed");
	}, 30_000);

	test("the rail button shows the files and keeps the keyboard, as a tab does; pressed again it hides them", async () => {
		await page.click(BUTTON);
		await page.until(FILES_SHOWN, "the files showed");
		expect(await page.evaluate<string>(ACTIVE)).toBe("side-panel-rail-files");
		expect(await page.evaluate<string | null>(`document.querySelector(${JSON.stringify(BUTTON)}).getAttribute("aria-pressed")`)).toBe("true");
		await page.click(BUTTON);
		await page.until(PANEL_HIDDEN, "the panel hid");
		expect(await page.evaluate<string>(ACTIVE)).toBe("side-panel-rail-files");
	}, 30_000);

	test("the shortcut shows the files and gives them the keyboard; pressed again it hides them and gives it back", async () => {
		await page.evaluate(`document.querySelector(".sidebar .filter")?.focus()`);
		const before = await page.evaluate<string>(ACTIVE);
		await page.press("E", "ctrlShift");
		await page.until(FILES_SHOWN, "the files showed");
		await page.until(FOCUS_IN_PANEL, "the panel took the keyboard");
		await page.press("E", "ctrlShift");
		await page.until(PANEL_HIDDEN, "the panel hid");
		expect(await page.evaluate<string>(ACTIVE)).toBe(before);
	}, 30_000);

	test("the tree works by keyboard: the arrows move, open, and close, and Enter opens a file in the File tab", async () => {
		// The bot runner lists the bots at start, which puts the sample bot files in .timber on the pretend disk: wait for it, so the tree is the same each time.
		await page.until(`window.timberTestEngine.botCalls().some(call => call.method === "listBots" && call.repository === "/work/timber")`, "the bots were listed");
		await page.press("E", "ctrlShift");
		await page.until(`document.querySelector(${JSON.stringify(ROW("docs"))}) !== null`, "the tree was read");
		// Tab goes through Collapse all folders, New file, Close, and the filter, then reaches the tree's one tab stop: its first row.
		for (const expected of [COLLAPSE_FOLDERS_LABEL, NEW_FILE_LABEL, "Hide the files panel", "Filter files", ".timber"]) {
			await page.press("Tab");
			expect(await page.evaluate<string>(ACTIVE)).toBe(expected);
		}
		await page.press("ArrowDown");
		expect(await page.evaluate<string>(ACTIVE)).toBe("docs");
		await page.press("ArrowRight");
		await page.until(`document.querySelector(${JSON.stringify(ROW("docs/plan.md"))}) !== null`, "docs opened");
		expect(await page.evaluate<string | null>(`document.querySelector(${JSON.stringify(ROW("docs"))}).getAttribute("aria-expanded")`)).toBe("true");
		await page.press("ArrowRight");
		expect(await page.evaluate<string>(ACTIVE)).toBe("docs/plan.md");
		await page.press("Enter");
		await page.until(`${OPEN_FILE} === "docs/plan.md"`, "the file opened in the File tab");
		// The keyboard stays in the tree, to open the next one.
		expect(await page.evaluate<string>(ACTIVE)).toBe("docs/plan.md");
		await page.press("ArrowLeft");
		expect(await page.evaluate<string>(ACTIVE)).toBe("docs");
		await page.press("ArrowLeft");
		await page.until(`document.querySelector(${JSON.stringify(ROW("docs/plan.md"))}) === null`, "docs closed");
		await page.press("End");
		const last = await page.evaluate<string>(ACTIVE);
		await page.press("Home");
		expect(await page.evaluate<string>(ACTIVE)).toBe(".timber");
		await page.press("ArrowDown");
		expect(await page.evaluate<string>(ACTIVE)).toBe("docs");
		expect(last).not.toBe(".timber");
	}, 30_000);

	test("a click on a file opens it, and a click on a folder opens it", async () => {
		await page.click(BUTTON);
		await page.until(`document.querySelector(${JSON.stringify(ROW("README.md"))}) !== null`, "the tree was read");
		await page.click(ROW("README.md"));
		await page.until(`${OPEN_FILE} === "README.md"`, "README.md opened");
		await page.until(`document.querySelector('${ROW("README.md")}[aria-current="true"]') !== null`, "the open file is marked");
		await page.click(ROW("docs"));
		await page.until(`document.querySelector(${JSON.stringify(ROW("docs/plan.md"))}) !== null`, "docs opened");
	}, 30_000);

	test("what Git ignores shows dimmed by default, Settings, Layout, Show ignored files hides it once saved, and on again it shows", async () => {
		const NODE_MODULES = `document.querySelector(${JSON.stringify(ROW("node_modules"))})`;
		await page.click(BUTTON);
		await page.until(`${NODE_MODULES} !== null`, "ignored entries showed");
		expect(await page.evaluate<boolean>(`${NODE_MODULES}.classList.contains("ignored")`)).toBe(true);
		expect(await page.evaluate<string | null>(`${NODE_MODULES}.getAttribute("aria-description")`)).toBe("Ignored");
		// Dimmed: in each theme, drawn in another color than a tracked row.
		for (const theme of ["timber-light", "timber-dark"]) {
			await page.evaluate(`${STORE}.savePreferences({ theme: { mode: "fixed", theme: ${JSON.stringify(theme)} } })`);
			await page.until(theme === "timber-light" ? `${BRIGHTNESS} > 600` : `${BRIGHTNESS} < 200`, `${theme} showed`);
			expect(await page.evaluate<boolean>(`getComputedStyle(${NODE_MODULES}).color !== getComputedStyle(document.querySelector(${JSON.stringify(ROW("docs"))})).color`)).toBe(true);
		}
		const CHECKBOX = `[...document.querySelectorAll(".settings-dialog label.check")].find(label => label.querySelector(".check-text")?.firstChild?.textContent === "Show ignored files")?.querySelector("input")`;
		const SAVE = `[...document.querySelectorAll(".settings-dialog button")].find(button => button.textContent === "Save")`;
		for (const shown of [false, true]) {
			await page.evaluate(`${STORE}.openDialog({ kind: "settings" })`);
			await page.until(`${CHECKBOX} !== undefined`, "Layout showed Show ignored files");
			expect(await page.evaluate<boolean>(`${CHECKBOX}.checked`)).toBe(!shown);
			await page.evaluate(`${CHECKBOX}.click()`);
			await page.evaluate(`${SAVE}.click()`);
			await page.until(`${STORE}.getState().preferences.showIgnoredFiles === ${shown}`, "the setting was saved");
			await page.evaluate(`${STORE}.closeDialog()`);
			await page.until(`(${NODE_MODULES} !== null) === ${shown}`, shown ? "ignored entries showed again" : "ignored entries hid");
		}
		await page.click("#side-panel-rail-chops");
		await page.until(`document.querySelector('[data-view="chops"]') !== null`, "the chops showed");
		await page.until(`document.activeElement?.id === "side-panel-rail-chops"`, "the keyboard stayed on the rail");
		await page.press("Home");
		await page.press("Enter");
		await page.until(FILES_SHOWN, "the files showed again");
		await page.until(`document.activeElement?.id === "side-panel-rail-files"`, "the keyboard stayed on the rail");
		// The tree is as it was: what was read is kept while the chops show.
		expect(await page.evaluate<boolean>(`document.querySelector(${JSON.stringify(ROW("node_modules"))}) !== null`)).toBe(true);
	}, 30_000);

	test("Filter files lists the files that match under their folders; Escape clears it, and no match says so", async () => {
		const FILTER = `document.querySelector('#chops-panel input[aria-label="Filter files"]')`;
		const MATCHES = `[...document.querySelectorAll("[data-filtered-row]")].map(row => row.dataset.filteredRow)`;
		await page.click(BUTTON);
		await page.until(`document.querySelector(${JSON.stringify(ROW("docs"))}) !== null`, "the tree was read");
		await page.evaluate(`${FILTER}.focus()`);
		await page.type("plan");
		await page.until(`${MATCHES}.includes("docs/plan.md")`, "the matching file showed");
		expect(await page.evaluate<string[]>(MATCHES)).toEqual(["docs", "docs/plan.md"]);
		expect(await page.evaluate<boolean>(`document.querySelector(${JSON.stringify(ROW("docs"))}) === null`)).toBe(true);
		// The clear button keeps its own size over the icon button's, which comes later in the stylesheet (issue 960).
		expect(await page.evaluate<string>(`(() => { const box = document.querySelector("#chops-panel .side-panel-search-clear").getBoundingClientRect(); return box.width + "x" + box.height; })()`)).toBe("24x24");
		// Enter on a matching file opens it in the File tab.
		await page.evaluate(`document.querySelector('[data-filtered-row="docs/plan.md"]').focus()`);
		await page.press("Enter");
		await page.until(`${OPEN_FILE} === "docs/plan.md"`, "the file opened");
		await page.evaluate(`${FILTER}.focus()`);
		await page.type("zzz");
		await page.until(`document.querySelector("#chops-panel .side-panel-empty h3")?.textContent === "No files match"`, "the filter said nothing matches");
		await page.press("Escape");
		await page.until(`${FILTER}.value === "" && document.querySelector(${JSON.stringify(ROW("docs"))}) !== null`, "Escape cleared the filter and the tree came back");
		expect(await page.evaluate<boolean>(`document.getElementById("chops-panel") !== null`)).toBe(true);
	}, 30_000);

	test("each row's icon is drawn from the app's own files, only the ones that show load, and a light theme takes its light drawings", async () => {
		const ICON = (path: string) => `document.querySelector(${JSON.stringify(`${ROW(path)} .files-tree-icon`)})`;
		const LOADED = `[...document.querySelectorAll(".files-tree-icon")].every(icon => icon.complete && icon.naturalWidth > 0)`;
		// The page's own resource list is full of the dev server's modules by now, so the icons are counted as they load.
		await page.evaluate(`(() => {
			window.iconRequests = [];
			new PerformanceObserver(list => {
				for (const entry of list.getEntries()) if (entry.name.includes("/material-icons/")) window.iconRequests.push(entry.name);
			}).observe({ type: "resource" });
		})()`);
		await page.evaluate(`window.timberTestEngine.setWorktreeFile(${STORE}.getState().repositories[0].worktrees[0].path, "bun.lock", "{}\\n")`);
		await page.click(BUTTON);
		await page.until(`${ICON("bun.lock")} !== null`, "the tree was read");
		await page.until(LOADED, "every icon that shows was drawn");
		expect(await page.evaluate<string>(`${ICON("docs")}.getAttribute("src")`)).toBe("/assets/material-icons/folder-docs.svg");
		await page.click(ROW("docs"));
		await page.until(`${ICON("docs")}.getAttribute("src") === "/assets/material-icons/folder-docs-open.svg"`, "the folder's icon opened with it");
		await page.until(LOADED, "the opened folder's icons were drawn");
		await page.until(`window.iconRequests.length > 3`, "the icons that show were counted");
		const requests = await page.evaluate<string[]>("window.iconRequests");
		// Same origin as the page, never the network, and a handful of the theme's more than a thousand icons.
		const origin = await page.evaluate<string>("location.origin");
		for (const request of requests) expect(request.startsWith(`${origin}/assets/material-icons/`)).toBe(true);
		expect(requests.length).toBeGreaterThan(3);
		expect(requests.length).toBeLessThan(20);
		expect(await page.evaluate<string>(`${ICON("bun.lock")}.getAttribute("src")`)).toBe("/assets/material-icons/bun.svg");
		await page.evaluate(`${STORE}.savePreferences({ theme: { mode: "fixed", theme: "timber-light" } })`);
		await page.until(`${ICON("bun.lock")}.getAttribute("src") === "/assets/material-icons/bun_light.svg"`, "the light theme took the light drawing");
		await page.until(LOADED, "the light drawing was drawn");
		await page.evaluate(`${STORE}.savePreferences({ theme: { mode: "fixed", theme: "timber-dark" } })`);
		await page.until(`${ICON("bun.lock")}.getAttribute("src") === "/assets/material-icons/bun.svg"`, "the dark theme took the dark drawing back");
	}, 30_000);

	const COLLAPSE = ".files-panel-collapse";
	const NESTED_ROWS = `[...document.querySelectorAll("[data-row]")].filter(row => row.getAttribute("aria-level") !== "1").length`;
	const COLLAPSE_OFF = `document.querySelector("${COLLAPSE}").getAttribute("aria-disabled") === "true"`;
	const TAB_STOPS = `[...document.querySelectorAll('[role="treeitem"][tabindex="0"]')].map(row => row.dataset.row)`;
	/** Show the files with node_modules and its left-pad open, and docs, and the row of `node_modules/left-pad/index.js` with the keyboard. */
	async function openNested() {
		await page.click(BUTTON);
		await page.until(`document.querySelector(${JSON.stringify(ROW("docs"))}) !== null`, "the tree was read");
		expect(await page.evaluate<boolean>(COLLAPSE_OFF)).toBe(true);
		for (const path of ["node_modules", "node_modules/left-pad", "docs"]) {
			await page.until(`document.querySelector(${JSON.stringify(ROW(path))}) !== null`, `${path} showed`);
			await page.click(ROW(path));
		}
		await page.until(`document.querySelector(${JSON.stringify(ROW("docs/plan.md"))}) !== null`, "docs opened");
		await page.evaluate(`document.querySelector(${JSON.stringify(ROW("node_modules/left-pad/index.js"))}).focus()`);
		expect(await page.evaluate<string>(ACTIVE)).toBe("node_modules/left-pad/index.js");
	}

	test("a click on Collapse all folders closes every folder, and the tree's tab stop is the top-level folder of the row that had it", async () => {
		await openNested();
		await page.click(COLLAPSE);
		await page.until(`${NESTED_ROWS} === 0`, "every folder closed");
		expect(await page.evaluate<boolean>(COLLAPSE_OFF)).toBe(true);
		expect(await page.evaluate<string[]>(TAB_STOPS)).toEqual(["node_modules"]);
		// From Collapse all folders in the header, past New file, Close, and the filter.
		for (let step = 0; step < 4; step += 1) await page.press("Tab");
		expect(await page.evaluate<string>(ACTIVE)).toBe("node_modules");
		await page.press("ArrowRight");
		await page.until(`document.querySelector(${JSON.stringify(ROW("node_modules/left-pad"))}) !== null`, "the folder opened again");
		expect(await page.evaluate<boolean>(COLLAPSE_OFF)).toBe(false);
	}, 30_000);

	test("pressed by keyboard, Collapse all folders keeps the keyboard, and pressed again while off it does nothing", async () => {
		await openNested();
		await page.evaluate(`document.querySelector("${COLLAPSE}").focus()`);
		await page.press("Enter");
		await page.until(`${NESTED_ROWS} === 0`, "every folder closed");
		expect(await page.evaluate<string>(ACTIVE)).toBe(COLLAPSE_FOLDERS_LABEL);
		await page.press("Enter");
		expect(await page.evaluate<string>(ACTIVE)).toBe(COLLAPSE_FOLDERS_LABEL);
		expect(await page.evaluate<string[]>(TAB_STOPS)).toEqual(["node_modules"]);
	}, 30_000);

	test("a press that leaves the keyboard on the hidden row, or on the panel, puts it on the top-level folder; one from elsewhere leaves it", async () => {
		// As a screen reader's press, which moves no focus.
		const press = `document.querySelector("${COLLAPSE}").click()`;
		await openNested();
		await page.evaluate(press);
		await page.until(`document.activeElement?.dataset?.row === "node_modules"`, "the keyboard went from the row to the top-level folder");
		await page.press("ArrowRight");
		await page.until(`${NESTED_ROWS} > 0`, "the folder opened again");
		// As a webview that gives a click on a button to the panel around it.
		await page.evaluate(`document.querySelector("#chops-panel").focus()`);
		await page.evaluate(press);
		await page.until(`document.activeElement?.dataset?.row === "node_modules"`, "the keyboard went from the panel to the top-level folder");
		await page.press("ArrowRight");
		await page.until(`${NESTED_ROWS} > 0`, "the folder opened once more");
		await page.evaluate(`document.querySelector(".group-header").focus()`);
		const before = await page.evaluate<string>(ACTIVE);
		await page.evaluate(press);
		await page.until(`${NESTED_ROWS} === 0`, "every folder closed");
		await Bun.sleep(50);
		expect(await page.evaluate<string>(ACTIVE)).toBe(before);
	}, 30_000);

	test("chosen in the command palette from a nested row, the keyboard lands on that row's top-level folder", async () => {
		await openNested();
		await page.press("P", "ctrlShift");
		await page.until(`document.querySelector("dialog.palette[open]") !== null`, "the palette opened");
		await page.type("collapse all");
		await page.press("Enter");
		await page.until(`${NESTED_ROWS} === 0`, "every folder closed");
		await page.until(`document.activeElement?.dataset?.row === "node_modules"`, "the keyboard went to the top-level folder");
	}, 30_000);

	test("at the narrowest panel, the header, the row, and the tree do not overlap, in Timber Light and Timber Dark", async () => {
		await openNested();
		await page.evaluate(`${STORE}.resizeChopsPanel(${MIN_CHOPS_WIDTH})`);
		for (const theme of ["timber-light", "timber-dark"]) {
			await page.evaluate(`${STORE}.savePreferences({ theme: { mode: "fixed", theme: ${JSON.stringify(theme)} } })`);
			await page.until(theme === "timber-light" ? `${BRIGHTNESS} > 600` : `${BRIGHTNESS} < 200`, `${theme} showed`);
			// The header holds Collapse all folders and Close, side by side inside it, with no Ignored button.
			const parts = await page.evaluate<{ head: { left: number; right: number }; children: { left: number; right: number; top: number; bottom: number }[]; buttons: string[] }>(`(() => {
				const head = document.querySelector(".files-panel .chops-panel-head");
				const box = element => { const { left, right, top, bottom } = element.getBoundingClientRect(); return { left, right, top, bottom }; };
				return { head: box(head), children: [...head.children].map(box), buttons: [...head.querySelectorAll("button")].map(button => button.textContent.trim() || button.getAttribute("aria-label")) };
			})()`);
			expect(parts.buttons).toEqual([COLLAPSE_FOLDERS_LABEL, NEW_FILE_LABEL, "Hide the files panel"]);
			for (const [index, child] of parts.children.entries()) {
				expect(child.left).toBeGreaterThanOrEqual(parts.head.left);
				expect(child.right).toBeLessThanOrEqual(parts.head.right);
				const next = parts.children[index + 1];
				if (next) expect(child.right).toBeLessThanOrEqual(next.left);
			}
			const drawn = await page.evaluate<Record<"panel" | "head" | "tools" | "button" | "close" | "body", { left: number; right: number; top: number; bottom: number }> & { reached: boolean }>(`(() => {
				const box = selector => { const { left, right, top, bottom } = document.querySelector(selector).getBoundingClientRect(); return { left, right, top, bottom }; };
				const button = box("${COLLAPSE}");
				const reached = document.elementFromPoint((button.left + button.right) / 2, (button.top + button.bottom) / 2);
				return {
					panel: box("#chops-panel"), head: box(".files-panel .chops-panel-head"), tools: box(".files-panel .side-panel-toolbar"), button,
					close: box(".files-panel .chops-panel-close"), body: box(".files-panel-body"), reached: document.querySelector("${COLLAPSE}").contains(reached),
				};
			})()`);
			expect(drawn.panel.right - drawn.panel.left).toBe(MIN_CHOPS_WIDTH);
			expect(drawn.head.bottom).toBeLessThanOrEqual(drawn.tools.top);
			expect(drawn.tools.bottom).toBeLessThanOrEqual(drawn.body.top);
			// In the header, before Close.
			expect(drawn.button.top).toBeGreaterThanOrEqual(drawn.head.top);
			expect(drawn.button.bottom).toBeLessThanOrEqual(drawn.head.bottom);
			expect(drawn.button.right).toBeLessThanOrEqual(drawn.close.left);
			expect(drawn.reached).toBe(true);
		}
	}, 30_000);

	test("change marks stay readable beside long names at the narrowest panel, in Timber Light and Timber Dark", async () => {
		const LONG = "src/a-very-long-file-name-that-cannot-fit-in-the-narrowest-files-panel.ts";
		await page.evaluate(`(() => {
			const worktree = ${STORE}.getState().repositories[0].worktrees[0];
			const change = { area: "untracked", kind: "untracked", path: ${JSON.stringify(LONG)}, previousPath: null, added: 1, removed: 0, version: "" };
			window.timberTestEngine.setFileChanges(worktree.path, [{ change, patch: "" }]);
			window.timberTestEngine.announceChange(${STORE}.getState().repositories[0].path);
		})()`);
		await page.click(BUTTON);
		await page.until(`document.querySelector(${JSON.stringify(`${ROW("src")} .files-tree-dot`)}) !== null`, "the closed folder got its dot");
		await page.click(ROW("src"));
		await page.until(`document.querySelector(${JSON.stringify(`${ROW(LONG)} .change-letter`)}) !== null`, "the file got its letter");
		await page.evaluate(`${STORE}.resizeChopsPanel(${MIN_CHOPS_WIDTH})`);
		for (const theme of ["timber-light", "timber-dark"]) {
			await page.evaluate(`${STORE}.savePreferences({ theme: { mode: "fixed", theme: ${JSON.stringify(theme)} } })`);
			const brightness = `getComputedStyle(document.body).backgroundColor.match(/[\\d.]+/g).slice(0, 3).map(Number).reduce((sum, part) => sum + part, 0)`;
			await page.until(theme === "timber-light" ? `${brightness} > 600` : `${brightness} < 200`, `${theme} showed`);
			const drawn = await page.evaluate<{
				row: { left: number; right: number }; name: { right: number }; letter: { left: number; right: number; width: number }; dot: { left: number; right: number; width: number; height: number };
				folderRow: { right: number }; cut: boolean; letterText: string; contrast: number; dotContrast: number; description: string | null;
			}>(`(() => {
				const box = element => { const { left, right, width, height } = element.getBoundingClientRect(); return { left, right, width, height }; };
				const row = document.querySelector(${JSON.stringify(ROW(LONG))});
				const folder = document.querySelector(${JSON.stringify(ROW("src"))});
				const name = row.querySelector(".files-tree-name");
				const letter = row.querySelector(".change-letter");
				const dot = folder.querySelector(".files-tree-dot");
				const rgb = color => color.match(/[\\d.]+/g).slice(0, 3).map(Number);
				const luminance = ([r, g, b]) => { const c = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b); };
				const background = element => { for (let at = element; at; at = at.parentElement) { const color = getComputedStyle(at).backgroundColor; if (!/rgba\\(.*, 0\\)$/.test(color) && color !== "transparent") return color; } return "rgb(255, 255, 255)"; };
				const ratio = (a, b) => { const [x, y] = [luminance(rgb(a)), luminance(rgb(b))].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
				return {
					row: box(row), name: box(name), letter: box(letter), dot: box(dot), folderRow: box(folder),
					cut: name.scrollWidth > name.clientWidth, letterText: letter.textContent,
					contrast: ratio(getComputedStyle(letter).color, background(row)),
					dotContrast: ratio(getComputedStyle(dot).backgroundColor, background(folder)),
					description: row.getAttribute("aria-description"),
				};
			})()`);
			// The name gives way, cut short, and the letter keeps its place at the row's end, inside the panel.
			expect(drawn.cut).toBe(true);
			expect(drawn.letterText).toBe("U");
			expect(drawn.letter.width).toBeGreaterThan(0);
			expect(drawn.name.right).toBeLessThanOrEqual(drawn.letter.left);
			expect(drawn.letter.right).toBeLessThanOrEqual(drawn.row.right);
			expect(drawn.dot.width).toBeGreaterThan(0);
			expect(drawn.dot.height).toBeGreaterThan(0);
			expect(drawn.dot.right).toBeLessThanOrEqual(drawn.folderRow.right);
			// Readable against the row: text at least 3:1, as large-text and UI marks need, and the dot visible.
			expect(drawn.contrast).toBeGreaterThanOrEqual(3);
			expect(drawn.dotContrast).toBeGreaterThanOrEqual(1.5);
			expect(drawn.description).toBe("Untracked");
		}
	}, 30_000);

	test("the shortcut hides the files and gives the keyboard back where it was", async () => {
		await page.evaluate(`document.querySelector(".group-header").focus()`);
		const before = await page.evaluate<string>(ACTIVE);
		await page.press("E", "ctrlShift");
		await page.until(FOCUS_IN_PANEL, "the panel took the keyboard");
		await page.press("E", "ctrlShift");
		await page.until(PANEL_HIDDEN, "the panel hid");
		expect(await page.evaluate<string>(ACTIVE)).toBe(before);
	}, 30_000);
});
