import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Stage and Unstage in the Changes view in a real browser, over the mock
 * engine: the buttons show on hover and keyboard focus, Space on a file does
 * the same, and the keyboard stays on the file in its new group. The words
 * and the store are tested without a window in ./stage-files.test.tsx, and
 * Git itself in ./index-writes.test.ts. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";

const FILES = [
	{ change: { area: "conflicted", kind: "conflicted", path: "src/rates.ts", previousPath: null }, patch: "" },
	{ change: { area: "staged", kind: "modified", path: "src/rules.ts", previousPath: null }, patch: "diff --git a/src/rules.ts b/src/rules.ts\n--- a/src/rules.ts\n+++ b/src/rules.ts\n@@ -1 +1 @@\n-a\n+b\n" },
	{ change: { area: "unstaged", kind: "modified", path: "src/total.ts", previousPath: null }, patch: "diff --git a/src/total.ts b/src/total.ts\n--- a/src/total.ts\n+++ b/src/total.ts\n@@ -1 +1 @@\n-a\n+b\n" },
	{ change: { area: "unstaged", kind: "modified", path: "src/lines.ts", previousPath: null }, patch: "diff --git a/src/lines.ts b/src/lines.ts\n--- a/src/lines.ts\n+++ b/src/lines.ts\n@@ -1 +1 @@\n-a\n+b\n" },
	{ change: { area: "untracked", kind: "untracked", path: "notes/todo.md", previousPath: null }, patch: "diff --git a/notes/todo.md b/notes/todo.md\nnew file mode 100644\n--- /dev/null\n+++ b/notes/todo.md\n@@ -0,0 +1 @@\n+todo\n" },
];

/** The file row the keyboard is on, as `area path`, from the list's own label. */
const FOCUSED = `(() => {
	const row = document.activeElement?.closest(".change-row");
	const button = row?.querySelector(".change-file");
	if (!button) return null;
	return button.closest(".change-group").getAttribute("aria-label") + " " + button.title;
})()`;
const ROW = (path: string) => `[...document.querySelectorAll(".change-row")].find(row => row.querySelector(".change-file").title === ${JSON.stringify(path)})`;
/** The row's file button, for a real click or hover. */
const FILE = (group: string, nth = 1) => `.change-group[aria-label="${group}"] .change-row:nth-of-type(${nth}) .change-file`;
/** What the end of a file's row shows: its buttons or its counts. An invisible button can still take Tab, so its opacity counts too. */
const ROW_END = (path: string) => `(() => {
	const shows = element => {
		const style = getComputedStyle(element);
		return style.visibility === "visible" && style.opacity !== "0";
	};
	const row = ${ROW(path)};
	return [shows(row.querySelector(".change-file-actions")) ? "buttons" : null, shows(row.querySelector(".change-counts")) ? "counts" : null].filter(Boolean).join(" and ");
})()`;
/** A point over no file row. */
const AWAY = { x: 500, y: 500 };
const ACTION_SHOWN = (path: string) => `getComputedStyle(${ROW(path)}.querySelector(".change-file-action")).visibility === "visible"`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("staging and unstaging in a real browser", () => {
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
		await page.evaluate(`(async () => {
			const repository = ${STORE}.getState().repositories[0];
			const feature = repository.worktrees[1];
			${ENGINE}.setFileChanges(feature.path, ${JSON.stringify(FILES)});
			${STORE}.select(feature.id);
			${STORE}.showSidePanel("changes");
			await ${STORE}.readChanges(repository.path, feature.id);
			await ${STORE}.compareChanges("uncommitted");
		})()`);
		await page.until(`document.querySelectorAll(".change-file").length === 5`, "the files were listed");
	}, 30_000);

	test("a file's button shows on hover and keyboard focus only, and its tooltip is the command", async () => {
		expect(await page.evaluate<boolean>(ACTION_SHOWN("src/total.ts"))).toBe(false);
		await page.hover(`.change-group[aria-label="Unstaged"] .change-row:nth-of-type(1) .change-file`);
		// A conflicted file's buttons show without it (issue 1416); elsewhere only the hovered row's Stage and Discard.
		await page.until(`[...document.querySelectorAll(".change-row:not(:has([data-side])) .change-file-action")].filter(button => getComputedStyle(button).visibility === "visible").length === 2`, "one row's buttons showed on hover");
		await page.evaluate(`${ROW("src/total.ts")}.querySelector(".change-file").focus()`);
		await page.until(ACTION_SHOWN("src/total.ts"), "the focused file's button showed");
		expect(await page.evaluate<string>(`${ROW("src/total.ts")}.querySelector(".change-file-action").title`)).toBe("Runs git add -- src/total.ts");
		expect(await page.evaluate<string[]>(`[...${ROW("src/rates.ts")}.querySelectorAll(".change-file-action")].map(button => button.textContent)`)).toEqual(["Ours", "Theirs", "Mark resolved"]);
		// The button stays inside its row, and the row does not scroll sideways.
		const fits = await page.evaluate<boolean>(`(() => {
			const row = ${ROW("src/total.ts")}.getBoundingClientRect();
			const button = ${ROW("src/total.ts")}.querySelector(".change-file-action").getBoundingClientRect();
			return button.left >= row.left && button.right <= row.right && button.top >= row.top - 1 && button.bottom <= row.bottom + 1;
		})()`);
		expect(fits).toBe(true);
	}, 30_000);

	test("a clicked file shows its counts once the pointer leaves, its buttons on hover, and Tab still reaches them (issue 1517)", async () => {
		await page.click(FILE("Unstaged"));
		await page.until(`${ROW("src/total.ts")}.querySelector(".change-file.selected") !== null`, "the diff opened");
		// The pointer is still on the open file's row.
		expect(await page.evaluate<string>(ROW_END("src/total.ts"))).toBe("buttons");
		await page.pointAt(AWAY);
		await page.until(`${ROW_END("src/total.ts")} === "counts"`, "the counts came back once the pointer left");
		expect(await page.evaluate<string | null>(FOCUSED)).toBe("Unstaged src/total.ts");
		await page.hover(FILE("Unstaged"));
		await page.until(`${ROW_END("src/total.ts")} === "buttons"`, "the open file's buttons showed on hover");
		await page.pointAt(AWAY);
		await page.until(`${ROW_END("src/total.ts")} === "counts"`, "the counts came back again");
		await page.press("Tab");
		expect(await page.evaluate<string>(`document.activeElement.getAttribute("aria-label")`)).toBe("Stage src/total.ts");
		expect(await page.evaluate<string>(ROW_END("src/total.ts"))).toBe("buttons");
		await page.press("Tab");
		expect(await page.evaluate<string>(`document.activeElement.getAttribute("aria-label")`)).toBe("Discard src/total.ts");
	}, 30_000);

	test("the arrow keys show the buttons of the file they move to, also after a mouse click (issue 1517)", async () => {
		await page.click(FILE("Unstaged"));
		await page.pointAt(AWAY);
		await page.press("ArrowDown");
		await page.until(`${FOCUSED} === "Unstaged src/lines.ts" && ${ROW_END("src/lines.ts")} === "buttons"`, "the next file's buttons showed");
		expect(await page.evaluate<string>(ROW_END("src/total.ts"))).toBe("counts");
		await page.press("Tab");
		expect(await page.evaluate<string>(`document.activeElement.getAttribute("aria-label")`)).toBe("Stage src/lines.ts");
	}, 30_000);

	test("Stage and Unstage pressed with the mouse leave the file's counts showing (issue 1517)", async () => {
		await page.hover(FILE("Unstaged"));
		await page.click(`.change-file-action[aria-label="Stage src/total.ts"]`);
		await page.pointAt(AWAY);
		await page.until(`${FOCUSED} === "Staged src/total.ts"`, "the keyboard followed the file into Staged");
		expect(await page.evaluate<string>(ROW_END("src/total.ts"))).toBe("counts");
		await page.hover(`.change-file[title="src/total.ts"]`);
		await page.click(`.change-file-action[aria-label="Unstage src/total.ts"]`);
		await page.pointAt(AWAY);
		await page.until(`${FOCUSED} === "Unstaged src/total.ts"`, "the keyboard followed the file back into Unstaged");
		expect(await page.evaluate<string>(ROW_END("src/total.ts"))).toBe("counts");
	}, 30_000);

	test("Tab goes through a group heading's buttons as they read, Discard all last (issue 1517)", async () => {
		await page.evaluate(`document.querySelector('.change-group[aria-label="Unstaged"] .change-group-action').focus()`);
		expect(await page.evaluate<string>(`document.activeElement.textContent`)).toBe("Stage all");
		await page.press("Tab");
		expect(await page.evaluate<string>(`document.activeElement.textContent`)).toBe("Discard all");
		// On screen too, left to right.
		const lefts = await page.evaluate<number[]>(`[...document.querySelectorAll('.change-group[aria-label="Unstaged"] .change-group-action')].map(button => button.getBoundingClientRect().left)`);
		expect(lefts[0]!).toBeLessThan(lefts[1]!);
	}, 30_000);

	test("Space stages the focused file and Space again unstages it, the keyboard staying on it in its new group", async () => {
		await page.evaluate(`${ROW("src/total.ts")}.querySelector(".change-file").focus()`);
		await page.press(" ");
		await page.until(`${FOCUSED} === "Staged src/total.ts"`, "the keyboard followed the file into Staged");
		// Space did not open the diff, as Enter does.
		expect(await page.evaluate<string>(`${STORE}.getState().tab`)).not.toBe("diff");
		await page.press(" ");
		await page.until(`${FOCUSED} === "Unstaged src/total.ts"`, "the keyboard followed the file back into Unstaged");
		// The arrows go on from where it is now.
		await page.press("ArrowUp");
		expect(await page.evaluate<string | null>(FOCUSED)).toBe("Unstaged src/lines.ts");
	}, 30_000);

	test("Mark resolved by Tab and Enter moves the file out of Merge conflicts, with the keyboard on it", async () => {
		await page.evaluate(`${ROW("src/rates.ts")}.querySelector(".change-file").focus()`);
		// Past Ours and Theirs.
		for (let presses = 0; presses < 3; presses += 1) await page.press("Tab");
		expect(await page.evaluate<string>(`document.activeElement.textContent`)).toBe("Mark resolved");
		await page.press("Enter");
		await page.until(`${FOCUSED} === "Staged src/rates.ts"`, "the keyboard followed the file into Staged");
		expect(await page.evaluate<boolean>(`[...document.querySelectorAll(".change-group")].some(group => group.getAttribute("aria-label") === "Merge conflicts")`)).toBe(false);
	}, 30_000);

	test("a group's Stage all stages what it shows, and a failure shows Git's message and moves nothing", async () => {
		await page.evaluate(`${ENGINE}.failIndexWrites("fatal: Unable to create '/work/.git/index.lock': File exists.")`);
		await page.evaluate(`[...document.querySelectorAll(".change-group-action")].find(button => button.getAttribute("aria-label").startsWith("Stage all: 2 files in Unstaged")).click()`);
		await page.until(`document.querySelector(".changes-files [role=alert]")?.textContent.includes("index.lock': File exists.") === true`, "the failure showed");
		expect(await page.evaluate<string>(`document.querySelector(".changes-files [role=alert]").textContent`)).toContain("Could not stage");
		expect(await page.evaluate<number>(`document.querySelectorAll(".change-group[aria-label=Unstaged] .change-file").length`)).toBe(2);
		await page.evaluate(`${ENGINE}.failIndexWrites(null)`);
		await page.evaluate(`[...document.querySelectorAll(".change-group-action")].find(button => button.getAttribute("aria-label").startsWith("Stage all: 2 files in Unstaged")).click()`);
		await page.until(`document.querySelectorAll(".change-group[aria-label=Staged] .change-file").length === 3`, "both files were staged");
		expect(await page.evaluate<boolean>(`document.querySelector(".changes-files [role=alert]") === null`)).toBe(true);
	}, 30_000);

	test("the list's Stage all stages Unstaged and Untracked in one press, leaves the conflict, and the keyboard goes to the first file staged", async () => {
		const all = `document.querySelector(".changes-bar .changes-stage-all")`;
		expect(await page.evaluate<string>(`${all}.title`)).toBe("Runs git add -- src/total.ts src/lines.ts notes/todo.md");
		expect(await page.evaluate<string>(`${all}.getAttribute("aria-label")`)).toBe("Stage all: 3 files");
		await page.evaluate(`${all}.focus()`);
		await page.press("Enter");
		await page.until(`document.querySelectorAll(".change-group[aria-label=Staged] .change-file").length === 4`, "every unstaged and untracked file was staged");
		expect(await page.evaluate<string[]>(`${ENGINE}.indexWrites().map(write => write.command)`)).toEqual(["git add -- src/total.ts src/lines.ts notes/todo.md"]);
		expect(await page.evaluate<number>(`document.querySelectorAll(".change-group[aria-label='Merge conflicts'] .change-file").length`)).toBe(1);
		expect(await page.evaluate<boolean>(`${all} === null`)).toBe(true);
		await page.until(`${FOCUSED} === "Staged src/total.ts"`, "the keyboard went to the first file staged");
	}, 30_000);

	test("each group heading's button ends its text level with the content of the file rows", async () => {
		const ends = await page.evaluate<[string, number][]>(`(() => {
			const contentEnd = element => element.getBoundingClientRect().right - parseFloat(getComputedStyle(element).paddingRight);
			return [...document.querySelectorAll(".change-group")].map(group => {
				const action = [...group.querySelectorAll(".change-group-action")].at(-1);
				return [action.textContent, contentEnd(action) - contentEnd(group.querySelector(".change-file"))];
			});
		})()`);
		expect(ends.map(([label]) => label).sort()).toEqual(["Discard all", "Discard all", "Discard all", "Mark all resolved"]);
		for (const [, apart] of ends) expect(Math.abs(apart)).toBeLessThan(0.5);
	}, 30_000);

	test("at the panel's narrowest the bar keeps Stage all inside it, the count giving way, and Refresh stays in the header", async () => {
		await page.evaluate(`${STORE}.resizeChopsPanel(0)`);
		await page.until(`document.querySelector(".changes-panel").getBoundingClientRect().width <= 260`, "the panel went to its narrowest");
		const fits = await page.evaluate<boolean>(`(() => {
			const bar = document.querySelector(".changes-bar");
			const box = bar.getBoundingClientRect();
			const inside = [...bar.querySelectorAll(".text-button")].every(button => {
				const own = button.getBoundingClientRect();
				return own.left >= box.left && own.right <= box.right && own.top >= box.top && own.bottom <= box.bottom;
			});
			const refresh = document.querySelector(".changes-panel .side-panel-refresh");
			return inside && bar.querySelectorAll(".text-button").length === 1 && bar.scrollWidth <= bar.clientWidth && refresh !== null && !bar.contains(refresh);
		})()`);
		expect(fits).toBe(true);
	}, 30_000);

	test("Base shows no write buttons", async () => {
		await page.evaluate(`${STORE}.compareChanges("base")`);
		await page.until(`${STORE}.getState().changes?.compared === "base" && document.querySelectorAll(".change-file").length > 0`, "Base was listed");
		expect(await page.evaluate<number>(`document.querySelectorAll(".change-file-action, .change-group-action, .changes-stage-all").length`)).toBe(0);
	}, 30_000);
});
