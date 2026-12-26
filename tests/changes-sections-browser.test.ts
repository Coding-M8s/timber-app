import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Showing and hiding Graph and Review at the foot of the Changes view in a
 * real browser, over the mock engine (issue 1110): from ⋯ and from either
 * heading's menu, by mouse and by keyboard, where the menus and the keyboard
 * go, the room the files take, that a hidden graph reads nothing, and the
 * ways back. What is drawn for each choice is tested without a window in
 * ./changes-sections.test.tsx. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const MORE = '[aria-label="More changes actions"]';
const STILL = `document.scrollingElement.scrollHeight <= window.innerHeight && document.scrollingElement.scrollWidth <= window.innerWidth`;
const shown = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;
const focusedEntry = (menu: string, label: string) => `document.activeElement?.closest(${JSON.stringify(menu)}) != null && document.activeElement.querySelector(".session-menu-label")?.textContent === ${JSON.stringify(label)}`;

type Box = { left: number; top: number; right: number; bottom: number; height: number };

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("hiding Graph and Review in a real browser", () => {
	let page: BrowserPage;

	const box = (selector: string) => page.evaluate<Box>(`(() => { const { left, top, right, bottom, height } = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { left, top, right, bottom, height }; })()`);
	const filesHeight = async () => (await box(".changes-panel-body")).height;

	/** Choose a section in the ⋯ menu with the mouse. */
	async function choose(label: "Graph" | "Review") {
		await page.click(MORE);
		await page.until(shown(".side-panel-menu"), "⋯ opened its menu");
		await page.evaluate(`[...document.querySelectorAll('.side-panel-menu [role="menuitemcheckbox"]')].find(entry => entry.querySelector(".session-menu-label").textContent === "${label}").click()`);
		await page.until(`!${shown(".side-panel-menu")}`, "the menu closed");
	}

	/** Right-click a heading, away from its buttons. Answers where. */
	async function rightClick(heading: string) {
		const { left, top } = await box(heading);
		const at = { left: Math.round(left) + 4, top: Math.round(top) + 6 };
		await page.evaluate(`document.querySelector(${JSON.stringify(heading)}).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: ${at.left}, clientY: ${at.top} }))`);
		await page.until(shown(".worktree-menu"), "the heading's menu opened");
		return at;
	}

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
		await page.evaluate(`(() => {
			${STORE}.select(${STORE}.getState().repositories[0].worktrees[1].id);
			${STORE}.showSidePanel("changes");
		})()`);
		await page.until(`${shown(".change-file")} && ${shown(".graph-row")} && ${shown(".review-panel")}`, "the files, the graph, and Review showed");
	}, 30_000);

	test("⋯ hides each at once and the files take its room; with both hidden the foot goes, and ⋯ brings them back", async () => {
		const both = await filesHeight();
		const review = (await box(".review-panel")).height;
		await choose("Review");
		await page.until(`!${shown(".review-panel")}`, "Review went, heading included");
		// The room is the files', not the graph's.
		expect(await filesHeight()).toBeGreaterThanOrEqual(both + review - 8);
		await choose("Graph");
		await page.until(`!${shown(".graph-panel")}`, "Graph went, heading included");
		expect(await page.evaluate<boolean>(shown(".side-panel-footer"))).toBe(false);
		expect((await box(".changes-panel-body")).bottom).toBeGreaterThanOrEqual((await box(".changes-panel")).bottom - 2);
		await choose("Review");
		await page.until(shown(".review-panel"), "Review came back");
		expect(await page.evaluate<boolean>(shown(".graph-panel"))).toBe(false);
		await choose("Graph");
		await page.until(shown(".graph-row"), "Graph came back and read");
		expect(await filesHeight()).toBe(both);
		expect(await page.evaluate<boolean>(STILL)).toBe(true);
	}, 30_000);

	test("by keyboard: the arrows reach both entries, Enter hides one, and ⋯ has the keyboard again", async () => {
		await page.evaluate(`document.querySelector('${MORE}').focus()`);
		await page.press("Enter");
		await page.until(shown(".side-panel-menu"), "⋯ opened its menu");
		await page.press("End");
		await page.until(focusedEntry(".side-panel-menu", "Review"), "End went to Review");
		await page.press("ArrowUp");
		await page.until(focusedEntry(".side-panel-menu", "Graph"), "Up went to Graph");
		expect(await page.evaluate<string>(`document.activeElement.getAttribute("role") + " " + document.activeElement.getAttribute("aria-checked")`)).toBe("menuitemcheckbox true");
		await page.press("Enter");
		await page.until(`!${shown(".graph-panel")} && document.activeElement === document.querySelector('${MORE}')`, "Graph went and ⋯ had the keyboard");
	}, 30_000);

	test("the menus open at the button and at the pointer with the side panel on either side, also in an engine where the panel holds fixed boxes", async () => {
		for (const { side, contain } of [{ side: "right", contain: "" }, { side: "left", contain: "" }, { side: "right", contain: "layout" }, { side: "left", contain: "layout" }]) {
			await page.evaluate(`${STORE}.savePreferences({ sidePanelSide: "${side}" })`);
			await page.until(shown(`.side-panel-rail.at-${side}`), `the panel was on the ${side}`);
			// Layout containment makes the panel hold fixed boxes, as a size container did in older engines.
			await page.evaluate(`document.querySelector(".changes-panel").style.contain = "${contain}"`);
			await page.click(MORE);
			await page.until(shown(".side-panel-menu"), "⋯ opened its menu");
			const button = await box(MORE);
			const menu = await box(".side-panel-menu");
			expect(Math.abs(menu.right - button.right)).toBeLessThanOrEqual(1);
			expect(Math.abs(menu.top - button.bottom - 4)).toBeLessThanOrEqual(1);
			await page.press("Escape");
			await page.until(`!${shown(".side-panel-menu")}`, "the menu closed");
			const at = await rightClick(".graph-head");
			await page.until(focusedEntry(".worktree-menu", "Graph"), "the heading's menu took the keyboard and stayed");
			const list = await box(".worktree-menu");
			expect(Math.abs(list.left - at.left)).toBeLessThanOrEqual(1);
			expect(Math.abs(list.top - at.top)).toBeLessThanOrEqual(1);
			await page.press("Escape");
			await page.until(`!${shown(".worktree-menu")}`, "the heading's menu closed");
		}
	}, 30_000);

	test("a right-click on either heading opens the same list at the pointer; a heading that hides itself gives ⋯ the keyboard, and one that stays keeps it", async () => {
		for (const heading of [".graph-head", ".review-head"]) {
			const at = await rightClick(heading);
			expect(await page.evaluate<string[]>(`[...document.querySelectorAll('.worktree-menu [role="menuitemcheckbox"]')].map(entry => entry.querySelector(".session-menu-label").textContent + " " + entry.getAttribute("aria-checked"))`)).toEqual(["Graph true", "Review true"]);
			const menu = await box(".worktree-menu");
			expect(Math.abs(menu.left - at.left)).toBeLessThanOrEqual(1);
			// Under the pointer, or higher where the window ends.
			expect(menu.top <= at.top + 1 && menu.bottom <= 900).toBe(true);
			await page.press("Escape");
			await page.until(`!${shown(".worktree-menu")} && document.activeElement?.closest("${heading}") != null`, "Escape gave the heading the keyboard");
		}
		await rightClick(".graph-head");
		await page.press("ArrowDown");
		await page.until(focusedEntry(".worktree-menu", "Review"), "Down went to Review");
		await page.press("Enter");
		await page.until(`!${shown(".review-panel")} && document.activeElement?.closest(".graph-head") != null`, "Review went and Graph's heading had the keyboard");
		await rightClick(".graph-head");
		await page.press("Enter");
		await page.until(`!${shown(".graph-panel")} && document.activeElement === document.querySelector('${MORE}')`, "Graph went and ⋯ had the keyboard");
	}, 30_000);

	test("Shift+F10 on a heading opens its list under the heading's button, and a contextmenu event after it moves nothing", async () => {
		await page.evaluate(`document.querySelector(".review-fold").focus()`);
		await page.press("F10", "shift");
		await page.until(focusedEntry(".worktree-menu", "Graph"), "the menu opened with the keyboard on Graph");
		const before = await box(".worktree-menu");
		expect(Math.abs(before.left - (await box(".review-fold")).left)).toBeLessThanOrEqual(1);
		await page.evaluate(`document.querySelector(".review-head").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 700, clientY: 300 }))`);
		expect(await box(".worktree-menu")).toEqual(before);
		await page.press("Escape");
		await page.until(`document.activeElement === document.querySelector(".review-fold")`, "Escape gave the heading the keyboard");
	}, 30_000);

	test("a hidden graph reads nothing, and a branch chosen in the trial sections shows it again on that branch", async () => {
		await page.evaluate(`${STORE}.savePreferences({ changesTrialSections: true, changesGraph: false })`);
		await page.until(`!${shown(".graph-panel")} && ${shown(".trial-sections")}`, "Graph went and the trial sections stayed");
		// They get all of the foot that Review leaves.
		expect(Math.abs((await box(".trial-sections")).bottom - (await box(".review-panel")).top)).toBeLessThanOrEqual(1);
		const asked = await page.evaluate<number>(`${ENGINE}.historyRequests().length`);
		await page.evaluate(`${STORE}.reloadRepository(${STORE}.getState().repositories[0].path)`);
		await page.evaluate(`[...document.querySelectorAll(".trial-head .section-fold")].find(button => button.textContent === "Branches").click()`);
		await page.until(shown(".trial-row"), "the branches showed");
		const branch = await page.evaluate<string>(`document.querySelector(".trial-row .trial-name").textContent`);
		await page.click(".trial-row");
		await page.until(`${shown(".graph-row")} && document.querySelector(".graph-ref-name")?.textContent === ${JSON.stringify(branch)}`, "the graph showed the branch");
		// The first read since it was hidden is this branch's.
		expect(await page.evaluate<unknown>(`${ENGINE}.historyRequests()[${asked}]`)).toMatchObject({ scope: "ref", ref: branch });
	}, 30_000);

	test("with Review hidden its notes stay, ⋯ counts them, and the diff's Review button shows the section again", async () => {
		await page.click(".change-file");
		await page.until(shown(".diff-note-target"), "the diff showed");
		await page.click(".diff-note-target");
		await page.until(`document.querySelector(".diff-body .note-field") === document.activeElement`, "the note's field took the keyboard");
		await page.type("Why this line?");
		await page.evaluate(`[...document.querySelectorAll(".diff-body button")].find(button => button.textContent === "Save note").click()`);
		await page.until(shown(".review-item"), "the note was listed");
		expect(await page.evaluate<boolean>(shown(".review-toggle"))).toBe(false);
		await choose("Review");
		await page.until(`!${shown(".review-panel")} && ${shown(".review-toggle")}`, "Review went and the diff offered it");
		await page.click(MORE);
		await page.until(shown(".side-panel-menu"), "⋯ opened its menu");
		await page.evaluate(`[...document.querySelectorAll('.side-panel-menu [role="menuitemcheckbox"]')].at(-1).id = "hidden-review"`);
		expect(await page.accessibleName("#hidden-review")).toBe("Review 1 review note");
		expect(await page.evaluate<string>(`document.querySelector("#hidden-review .worktree-menu-count").textContent`)).toBe("1");
		await page.press("Escape");
		expect(await page.evaluate<string>(`document.querySelector(".review-toggle").getAttribute("aria-label")`)).toBe("Review, 1 review note. Show the Review section");
		await page.click(".review-toggle");
		await page.until(`${shown(".review-item")} && !${shown(".review-toggle")}`, "Review came back with its note");
		// The view stayed on screen and took the keyboard, since the button went.
		expect(await page.evaluate<boolean>(`document.querySelector(".changes-panel").contains(document.activeElement)`)).toBe(true);
	}, 30_000);

	test("in a short window the heading that is left stays in sight, the files keep their room, and the window never scrolls", async () => {
		await page.resize(1400, 420);
		await page.until(`window.innerHeight === 420`, "the window was short");
		const cases = [
			{ change: { changesGraph: false, changesReview: true }, head: ".review-head" },
			{ change: { changesGraph: true, changesReview: false }, head: ".graph-head" },
			{ change: { changesGraph: false, changesReview: false, changesTrialSections: true }, head: ".trial-head" },
		];
		for (const { change, head } of cases) {
			await page.evaluate(`${STORE}.savePreferences(${JSON.stringify(change)})`);
			await page.until(`${shown(".graph-panel")} === ${change.changesGraph} && ${shown(".review-panel")} === ${change.changesReview} && ${shown(head)}`, `only ${head} was left`);
			expect((await box(head)).bottom).toBeLessThanOrEqual((await box(".changes-panel")).bottom + 1);
			expect(await filesHeight()).toBeGreaterThanOrEqual(72);
			expect(await page.evaluate<boolean>(STILL)).toBe(true);
		}
	}, 30_000);
});

describe.skipIf(browserPath === null || process.platform === "win32")("folding the parts of the Changes view, across a restart", () => {
	let page: BrowserPage;
	const savedFolds = `JSON.stringify(JSON.parse(localStorage.getItem("timber-app.test.layout") ?? "{}").foldedSections)`;
	const branches = `[...document.querySelectorAll(".trial-head .section-fold")].find(button => button.textContent === "Branches")`;

	/** A reload is a restart here: the layout is read back, the side panel with it. The preferences are not kept. */
	async function restart() {
		await page.reload();
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		await page.evaluate(`(async () => {
			${STORE}.select(${STORE}.getState().repositories[0].worktrees[1].id);
			await ${STORE}.savePreferences({ changesTrialSections: true });
		})()`);
		await page.until(`${shown(".change-file")} && ${shown(".graph-head")} && ${shown(".trial-sections")}`, "the Changes view showed, as it was left");
	}

	beforeAll(async () => {
		page = await openSidebarPage("saved-layout-page.tsx");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("a folded Graph stays folded and reads nothing, an opened trial section stays open, and an opened Graph stays open", async () => {
		await page.resize(1400, 900);
		await page.evaluate(`(() => {
			${STORE}.select(${STORE}.getState().repositories[0].worktrees[1].id);
			${STORE}.showSidePanel("changes");
			return ${STORE}.savePreferences({ changesTrialSections: true });
		})()`);
		await page.until(`${shown(".graph-row")} && ${shown(".trial-sections")}`, "the graph and the trial sections showed");
		await page.evaluate(`document.querySelector(".graph-head .section-fold").click()`);
		await page.evaluate(`${branches}.click()`);
		await page.until(`${savedFolds} === '{"graph":true,"branches":false}'`, "the folds were saved");

		await restart();
		await page.until(shown(".trial-row"), "Branches stayed open");
		expect(await page.evaluate<boolean>(shown(".graph-row"))).toBe(false);
		expect(await page.evaluate<number>(`${ENGINE}.historyRequests().length`)).toBe(0);

		await page.evaluate(`document.querySelector(".graph-head .section-fold").click()`);
		await page.until(shown(".graph-row"), "the graph opened and read");
		await page.until(`${savedFolds} === '{"graph":false,"branches":false}'`, "the open graph was saved");

		await restart();
		await page.until(shown(".graph-row"), "the graph stayed open");
	}, 60_000);
});
