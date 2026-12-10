import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The file icons of the Changes list in a real browser, over the mock
 * engine: each row's icon is drawn from the app's own files, a light theme
 * takes the light drawings as the Files panel does, and a long name still
 * ends in an ellipsis with its letter in the row. Which icon a row gets is
 * tested in ./changes-panel.test.tsx. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";

const patch = (path: string) => `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-a\n+b\n`;
const LONG = `src/${"a-very-long-file-name-".repeat(8)}end.ts`;
const DEEP = `${"a-deep-folder/".repeat(20)}short-name.ts`;
const FILES = [
	{ change: { area: "staged", kind: "modified", path: "bun.lock", previousPath: null }, patch: patch("bun.lock") },
	{ change: { area: "unstaged", kind: "modified", path: "src/total.ts", previousPath: null }, patch: patch("src/total.ts") },
	{ change: { area: "unstaged", kind: "modified", path: LONG, previousPath: null }, patch: patch(LONG) },
	{ change: { area: "unstaged", kind: "modified", path: DEEP, previousPath: null }, patch: patch(DEEP) },
	{ change: { area: "untracked", kind: "untracked", path: "notes/plan.md", previousPath: null }, patch: "diff --git a/notes/plan.md b/notes/plan.md\nnew file mode 100644\n--- /dev/null\n+++ b/notes/plan.md\n@@ -0,0 +1 @@\n+todo\n" },
];

const BUTTON = (path: string) => `[...document.querySelectorAll(".change-file")].find(button => button.title === ${JSON.stringify(path)})`;
const ICON = (path: string) => `${BUTTON(path)}.querySelector(".change-file-icon")`;
const LOADED = `[...document.querySelectorAll(".change-file-icon")].every(icon => icon.complete && icon.naturalWidth > 0)`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("the Changes list's file icons in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.resize(1400, 900);
		await page.reload();
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		// The page's own resource list is full of the dev server's modules by now, so the icons are counted as they load.
		await page.evaluate(`(() => {
			window.iconRequests = [];
			new PerformanceObserver(list => {
				for (const entry of list.getEntries()) if (entry.name.includes("/material-icons/")) window.iconRequests.push(entry.name);
			}).observe({ type: "resource" });
		})()`);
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

	test("each row's icon is drawn from the app's own files, and a light theme takes its light drawings", async () => {
		await page.until(LOADED, "every icon was drawn");
		expect(await page.evaluate<string>(`${ICON("src/total.ts")}.getAttribute("src")`)).toBe("/assets/material-icons/typescript.svg");
		expect(await page.evaluate<string>(`${ICON("notes/plan.md")}.getAttribute("src")`)).toBe("/assets/material-icons/markdown.svg");
		expect(await page.evaluate<string>(`${ICON("bun.lock")}.getAttribute("src")`)).toBe("/assets/material-icons/bun.svg");
		await page.until(`window.iconRequests.length >= 3`, "the icons were counted");
		const origin = await page.evaluate<string>("location.origin");
		for (const request of await page.evaluate<string[]>("window.iconRequests")) expect(request.startsWith(`${origin}/assets/material-icons/`)).toBe(true);
		await page.evaluate(`${STORE}.savePreferences({ theme: { mode: "fixed", theme: "timber-light" } })`);
		await page.until(`${ICON("bun.lock")}.getAttribute("src") === "/assets/material-icons/bun_light.svg"`, "the light theme took the light drawing");
		await page.until(LOADED, "the light drawing was drawn");
		await page.evaluate(`${STORE}.savePreferences({ theme: { mode: "fixed", theme: "timber-dark" } })`);
		await page.until(`${ICON("bun.lock")}.getAttribute("src") === "/assets/material-icons/bun.svg"`, "the dark theme took the dark drawing back");
	}, 30_000);

	test("the icon sits in the middle of its row, a long name ends in an ellipsis with its counts and letter still in the row, and a long folder gives way first", async () => {
		await page.until(LOADED, "every icon was drawn");
		const box = await page.evaluate<{ icon: { width: number; top: number; bottom: number }; button: { top: number; bottom: number; right: number }; name: { scroll: number; client: number; right: number }; letter: { left: number; right: number }; counts: { right: number } }>(`(() => {
			const button = ${BUTTON(LONG)};
			const rect = element => { const { top, bottom, left, right, width } = element.getBoundingClientRect(); return { top, bottom, left, right, width }; };
			const name = button.querySelector(".change-file-name");
			return {
				icon: rect(button.querySelector(".change-file-icon")),
				button: rect(button),
				name: { scroll: name.scrollWidth, client: name.clientWidth, right: rect(name).right },
				letter: rect(button.querySelector(".change-letter")),
				counts: rect(button.querySelector(".change-counts")),
			};
		})()`);
		expect(box.icon.width).toBe(16);
		// Centered: the space above the icon and below it differ by at most a pixel.
		expect(Math.abs((box.icon.top - box.button.top) - (box.button.bottom - box.icon.bottom))).toBeLessThanOrEqual(1);
		// The name is cut short, and what follows it stays inside the row.
		expect(box.name.scroll).toBeGreaterThan(box.name.client);
		expect(box.letter.right).toBeLessThanOrEqual(box.button.right);
		expect(box.counts.right).toBeLessThanOrEqual(box.letter.left);
		// Under a long folder the folder gives way first, and a short name shows whole.
		// Measured to the fraction of a pixel, since a name box a hair narrower than its text already draws an ellipsis.
		const deep = await page.evaluate<{ box: number; text: number }>(`(() => {
			const name = ${BUTTON(DEEP)}.querySelector(".change-file-name");
			const range = document.createRange();
			range.selectNodeContents(name);
			return { box: name.getBoundingClientRect().width, text: range.getBoundingClientRect().width };
		})()`);
		expect(deep.box).toBeGreaterThanOrEqual(deep.text);
		// The icon does not make any row taller: every row, long name or short, is the same height.
		const heights = await page.evaluate<number[]>(`[...document.querySelectorAll(".change-file")].map(button => Math.round(button.getBoundingClientRect().height))`);
		expect(new Set(heights).size).toBe(1);
	}, 30_000);
});
