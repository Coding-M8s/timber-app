import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Showing and hiding the sections at the foot of the Changes view in a real
 * browser, over the mock engine (issues 1110 and 1215): from ⋯ and from a
 * heading's menu, by mouse and by keyboard, where the menus and the keyboard
 * go, the room the files take and the open sections share, that a hidden or
 * folded section reads nothing, and the ways back. What is drawn for each choice is tested without a window in
 * ./changes-sections.test.tsx. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const MORE = '[aria-label="More changes actions"]';
const STILL = `document.scrollingElement.scrollHeight <= window.innerHeight && document.scrollingElement.scrollWidth <= window.innerWidth`;
const shown = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;
const focusedEntry = (menu: string, label: string) => `document.activeElement?.closest(${JSON.stringify(menu)}) != null && document.activeElement.querySelector(".session-menu-label")?.textContent === ${JSON.stringify(label)}`;

const LABELS = ["Graph", "Branches", "Stashes", "Remotes", "Repository", "Review"];
/** The four sections between Graph and Review. */
const FACTS = ["branches", "stashes", "remotes", "repository"] as const;
const head = (section: string) => `[data-section-head="${section}"]`;
const HIDE_FACTS = { changesBranches: false, changesStashes: false, changesRemotes: false, changesRepository: false };

type Box = { left: number; top: number; right: number; bottom: number; height: number };

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("hiding the sections in a real browser", () => {
	let page: BrowserPage;

	const box = (selector: string) => page.evaluate<Box>(`(() => { const { left, top, right, bottom, height } = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { left, top, right, bottom, height }; })()`);
	const filesHeight = async () => (await box(".changes-panel-body")).height;

	/** Choose a section in the ⋯ menu with the mouse, and close the menu. */
	async function choose(label: string) {
		await page.click(MORE);
		await page.until(shown(".side-panel-menu"), "⋯ opened its menu");
		await page.evaluate(`[...document.querySelectorAll('.side-panel-menu [role="menuitemcheckbox"]')].find(entry => entry.querySelector(".session-menu-label").textContent === "${label}").click()`);
		await page.press("Escape");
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

	test("⋯ hides each at once, heading included, and the files take its room; with none left the foot goes, and ⋯ brings them back", async () => {
		for (const label of LABELS.slice(1, -1)) {
			const section = head(label.toLowerCase());
			expect(await page.evaluate<boolean>(shown(section))).toBe(true);
			await choose(label);
			await page.until(`!${shown(section)}`, `${label} went, heading included`);
		}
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

	test("the ⋯ menu stays open while sections are clicked, until ⋯ or a press outside closes it; an entry that opens a dialog closes it", async () => {
		const entry = (label: string) => page.evaluate<Box>(`(() => { const { left, top, right, bottom, height } = [...document.querySelectorAll(".side-panel-menu .session-menu-item")].find(item => item.textContent.startsWith(${JSON.stringify(label)})).getBoundingClientRect(); return { left, top, right, bottom, height }; })()`);
		const press = async (label: string) => {
			const { left, right, top, bottom } = await entry(label);
			await page.clickAt({ x: Math.round((left + right) / 2), y: Math.round((top + bottom) / 2) });
		};
		await page.click(MORE);
		await page.until(shown(".side-panel-menu"), "⋯ opened its menu");
		const place = await box(".side-panel-menu");
		for (const label of ["Graph", "Stashes", "Review"]) {
			await press(label);
			await page.until(`!${shown(head(label.toLowerCase()))}`, `${label} went`);
			expect(await page.evaluate<boolean>(focusedEntry(".side-panel-menu", label))).toBe(true);
		}
		await press("Stashes");
		await page.until(shown(head("stashes")), "Stashes came back from the same menu");
		const line = await box(".side-panel-menu .session-menu-separator");
		await page.clickAt({ x: Math.round(line.left) + 20, y: Math.round(line.top) });
		expect(await box(".side-panel-menu")).toEqual(place);
		await page.click(MORE);
		await page.until(`!${shown(".side-panel-menu")}`, "⋯ closed its menu");
		await page.click(MORE);
		await page.until(shown(".side-panel-menu"), "⋯ opened it again");
		await page.click(".changes-count");
		await page.until(`!${shown(".side-panel-menu")}`, "a press outside closed it");
		await page.click(MORE);
		await page.until(shown(".side-panel-menu"), "⋯ opened it again");
		await press("Change base");
		await page.until(`!${shown(".side-panel-menu")} && ${shown("dialog[open]")}`, "Change base… closed it and opened its dialog");
	}, 30_000);

	test("by keyboard: the arrows reach the entries, Enter hides one after another, and Escape gives ⋯ the keyboard", async () => {
		await page.evaluate(`document.querySelector('${MORE}').focus()`);
		await page.press("Enter");
		await page.until(shown(".side-panel-menu"), "⋯ opened its menu");
		await page.press("End");
		await page.until(focusedEntry(".side-panel-menu", "Review"), "End went to Review");
		for (const label of LABELS.toReversed().slice(1)) {
			await page.press("ArrowUp");
			await page.until(focusedEntry(".side-panel-menu", label), `Up went to ${label}`);
		}
		expect(await page.evaluate<string>(`document.activeElement.getAttribute("role") + " " + document.activeElement.getAttribute("aria-checked")`)).toBe("menuitemcheckbox true");
		await page.press("Enter");
		await page.until(`!${shown(".graph-panel")} && ${focusedEntry(".side-panel-menu", "Graph")} && document.activeElement.getAttribute("aria-checked") === "false"`, "Graph went and its entry kept the keyboard, unchecked");
		await page.press("ArrowDown");
		await page.press("Enter");
		await page.until(`!${shown(head("branches"))} && ${focusedEntry(".side-panel-menu", "Branches")}`, "Branches went from the same menu");
		await page.press("Escape");
		await page.until(`!${shown(".side-panel-menu")} && document.activeElement === document.querySelector('${MORE}')`, "Escape closed the menu and ⋯ had the keyboard");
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

	test("a right-click on any heading opens the same list at the pointer; a heading that hides itself gives ⋯ the keyboard, and one that stays keeps it", async () => {
		for (const heading of [".graph-head", ...FACTS.map(head), ".review-head"]) {
			const at = await rightClick(heading);
			expect(await page.evaluate<string[]>(`[...document.querySelectorAll('.worktree-menu [role="menuitemcheckbox"]')].map(entry => entry.querySelector(".session-menu-label").textContent + " " + entry.getAttribute("aria-checked"))`)).toEqual(LABELS.map(label => `${label} true`));
			const menu = await box(".worktree-menu");
			expect(Math.abs(menu.left - at.left)).toBeLessThanOrEqual(1);
			// Under the pointer, or higher where the window ends.
			expect(menu.top <= at.top + 1 && menu.bottom <= 900).toBe(true);
			await page.press("Escape");
			await page.until(`!${shown(".worktree-menu")} && document.activeElement?.closest(${JSON.stringify(heading)}) != null`, "Escape gave the heading the keyboard");
		}
		await rightClick(".graph-head");
		await page.press("End");
		await page.until(focusedEntry(".worktree-menu", "Review"), "End went to Review");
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

	test("a hidden or folded section reads nothing, each open one only its own, and a branch chosen in Branches shows a hidden graph on it", async () => {
		const facts = () => page.evaluate<string[]>(`${ENGINE}.factsRequests()`);
		const reload = () => page.evaluate(`${STORE}.reloadRepository(${STORE}.getState().repositories[0].path)`);
		await page.evaluate(`${STORE}.savePreferences({ changesGraph: false, changesStashes: false })`);
		// Left open and then hidden, it reads nothing either.
		await page.evaluate(`${STORE}.setSectionFolded("stashes", false)`);
		await page.until(`!${shown(".graph-panel")} && !${shown(head("stashes"))} && ${shown(head("branches"))}`, "Graph and Stashes went and Branches stayed");
		const asked = await page.evaluate<number>(`${ENGINE}.historyRequests().length`);
		await reload();
		await Bun.sleep(400);
		expect(await facts()).toEqual([]);
		await page.click(`${head("branches")} .section-fold`);
		await page.until(shown(".facts-row"), "the branches showed");
		await reload();
		await page.until(`${ENGINE}.factsRequests().length > 1`, "Refresh read the branches again");
		expect([...new Set(await facts())]).toEqual(["readLocalBranches"]);
		const branch = await page.evaluate<string>(`document.querySelector(".facts-row .facts-name").textContent`);
		await page.click(".facts-row");
		await page.until(`${shown(".graph-row")} && document.querySelector(".graph-ref-name")?.textContent === ${JSON.stringify(branch)}`, "the graph showed the branch");
		// The first read since it was hidden is this branch's.
		expect(await page.evaluate<unknown>(`${ENGINE}.historyRequests()[${asked}]`)).toMatchObject({ scope: "ref", ref: branch });
	}, 30_000);

	/** Give the repository so many stashes that no section could hold them all, and open every section. */
	async function openAll() {
		await page.evaluate(`(() => {
			const read = ${ENGINE}.readStashes.bind(${ENGINE});
			${ENGINE}.readStashes = async request => ({ ...await read(request), stashes: Array.from({ length: 60 }, (_, index) => ({ index, message: "On main: try " + index, at: Date.now() })) });
			for (const section of ${JSON.stringify(FACTS)}) ${STORE}.setSectionFolded(section, false);
		})()`);
		await page.until(`document.querySelectorAll(".facts-row").length > 60 && ${shown(".facts-counts")} && ${shown(".graph-row")}`, "every section showed its rows");
	}

	test("with all six open every heading stays in sight, also in a laptop's window; each one's rows scroll by themselves, and the foot does not", async () => {
		await openAll();
		for (const height of [768, 700, 900]) {
			await page.resize(1400, height);
			const foot = await box(".side-panel-footer");
			let above = foot.top;
			for (const section of ["graph", ...FACTS, "review"]) {
				const at = await box(head(section));
				expect(at.top).toBeGreaterThanOrEqual(above - 1);
				expect(at.bottom).toBeLessThanOrEqual(foot.bottom + 1);
				above = at.bottom;
			}
			expect(await page.evaluate<boolean>(`(() => { const foot = document.querySelector(".side-panel-footer"); return foot.scrollHeight <= foot.clientHeight; })()`)).toBe(true);
			expect((await box(".change-file")).bottom).toBeLessThanOrEqual((await box(".changes-panel-body")).bottom);
		}
		// The long list is cut to its share, a row or more, and scrolls alone.
		const stashes = `document.querySelector('[data-section-head="stashes"]').nextElementSibling`;
		expect(await page.evaluate<boolean>(`${stashes}.clientHeight >= 22 && ${stashes}.scrollHeight > ${stashes}.clientHeight`)).toBe(true);
		const remotes = (await box(head("remotes"))).top;
		await page.evaluate(`${stashes}.scrollTop = 200`);
		expect(await page.evaluate<number>(`${stashes}.scrollTop`)).toBe(200);
		expect((await box(head("remotes"))).top).toBe(remotes);
		expect(await page.evaluate<number>(`document.querySelector(".graph-scroll").scrollTop`)).toBe(0);
		expect(await filesHeight()).toBeGreaterThanOrEqual(72);
		expect(await page.evaluate<boolean>(STILL)).toBe(true);
	}, 30_000);

	test("in a short window the files and the commit box stay in sight, and the foot scrolls to every section, open or folded", async () => {
		const reachable = async () => {
			for (const section of ["graph", ...FACTS, "review"]) {
				await page.evaluate(`document.querySelector('${head(section)}').scrollIntoView({ block: "nearest" })`);
				const [at, foot] = [await box(head(section)), await box(".side-panel-footer")];
				expect(at.top).toBeGreaterThanOrEqual(foot.top - 1);
				expect(at.bottom).toBeLessThanOrEqual(foot.bottom + 1);
			}
		};
		for (const height of [600, 420]) {
			await page.resize(1400, height);
			await page.until(`window.innerHeight === ${height}`, "the window was short");
			await reachable();
			expect(await filesHeight()).toBeGreaterThanOrEqual(72);
			// At 600 the first file shows too, before the headings all do.
			if (height === 600) expect((await box(".change-file")).bottom).toBeLessThanOrEqual((await box(".changes-panel-body")).bottom);
			expect((await box(".side-panel-footer")).bottom).toBeLessThanOrEqual((await box(".changes-panel")).bottom + 1);
			const pinned = await box(".side-panel-pinned");
			expect(pinned.height).toBeGreaterThanOrEqual(100);
			expect(pinned.bottom).toBeLessThanOrEqual((await box(".changes-panel-body")).top + 1);
			expect(await page.evaluate<boolean>(STILL)).toBe(true);
		}
		await openAll();
		await reachable();
		expect(await page.evaluate<boolean>(STILL)).toBe(true);
	}, 30_000);

	test("in a short window the wheel scrolls the foot over a heading, and only a section's rows over those", async () => {
		await page.resize(1400, 600);
		await openAll();
		const scrolls = () => page.evaluate<{ foot: number; rows: number }>(`({ foot: document.querySelector(".side-panel-footer").scrollTop, rows: document.querySelector(".graph-scroll").scrollTop })`);
		const over = async (selector: string) => {
			const { left, top } = await box(selector);
			return { x: Math.round(left) + 60, y: Math.round(top) + 12 };
		};
		expect(await scrolls()).toEqual({ foot: 0, rows: 0 });
		await page.wheelAt(await over(".graph-scroll"), 60);
		await page.until(`document.querySelector(".graph-scroll").scrollTop > 0`, "the wheel scrolled the graph's rows");
		expect((await scrolls()).foot).toBe(0);
		// The wheel goes on with what it scrolled last for a moment.
		await Bun.sleep(600);
		const { rows } = await scrolls();
		await page.wheelAt(await over(".graph-head"), 120);
		await page.until(`document.querySelector(".side-panel-footer").scrollTop > 0`, "the wheel scrolled the foot");
		expect((await scrolls()).rows).toBe(rows);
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
			{ change: { ...HIDE_FACTS, changesGraph: false, changesReview: true }, head: ".review-head" },
			{ change: { ...HIDE_FACTS, changesGraph: true, changesReview: false }, head: ".graph-head" },
			{ change: { ...HIDE_FACTS, changesGraph: false, changesReview: false, changesRemotes: true }, head: ".facts-head" },
		];
		for (const { change, head: left } of cases) {
			await page.evaluate(`${STORE}.savePreferences(${JSON.stringify(change)})`);
			await page.until(`${shown(".graph-panel")} === ${change.changesGraph} && ${shown(".review-panel")} === ${change.changesReview} && ${shown(left)}`, `only ${left} was left`);
			expect((await box(left)).bottom).toBeLessThanOrEqual((await box(".changes-panel")).bottom + 1);
			expect(await filesHeight()).toBeGreaterThanOrEqual(72);
			expect(await page.evaluate<boolean>(STILL)).toBe(true);
		}
	}, 30_000);
});

describe.skipIf(browserPath === null || process.platform === "win32")("folding the parts of the Changes view, across a restart", () => {
	let page: BrowserPage;
	const savedFolds = `JSON.stringify(JSON.parse(localStorage.getItem("timber-app.test.layout") ?? "{}").foldedSections)`;
	const branches = `document.querySelector('[data-section-head="branches"] .section-fold')`;

	/** A reload is a restart here: the layout is read back, the side panel with it. The preferences are not kept. */
	async function restart() {
		await page.reload();
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		await page.evaluate(`${STORE}.select(${STORE}.getState().repositories[0].worktrees[1].id)`);
		await page.until(`${shown(".change-file")} && ${shown(".graph-head")}`, "the Changes view showed, as it was left");
	}

	beforeAll(async () => {
		page = await openSidebarPage("saved-layout-page.tsx");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("a folded Graph stays folded and reads nothing, an opened Branches stays open, and an opened Graph stays open", async () => {
		await page.resize(1400, 900);
		await page.evaluate(`(() => {
			${STORE}.select(${STORE}.getState().repositories[0].worktrees[1].id);
			${STORE}.showSidePanel("changes");
		})()`);
		await page.until(`${shown(".graph-row")}`, "the graph showed");
		await page.evaluate(`document.querySelector(".graph-head .section-fold").click()`);
		await page.evaluate(`${branches}.click()`);
		await page.until(`${savedFolds} === '{"graph":true,"branches":false}'`, "the folds were saved");

		await restart();
		await page.until(shown(".facts-row"), "Branches stayed open");
		expect(await page.evaluate<boolean>(shown(".graph-row"))).toBe(false);
		expect(await page.evaluate<number>(`${ENGINE}.historyRequests().length`)).toBe(0);

		await page.evaluate(`document.querySelector(".graph-head .section-fold").click()`);
		await page.until(shown(".graph-row"), "the graph opened and read");
		await page.until(`${savedFolds} === '{"graph":false,"branches":false}'`, "the open graph was saved");

		await restart();
		await page.until(shown(".graph-row"), "the graph stayed open");
	}, 60_000);
});
