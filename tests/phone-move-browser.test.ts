import { describe, expect, test } from "bun:test";
import type { PhoneBridge, PhoneHandlers } from "../src/bun/phone-bridge";
import { LIST_CHANGED, MOVE_OFFLINE } from "../src/phone/moves";
import { PRESS_MS } from "../src/phone/press";
import type { Repository, Worktree } from "../src/shared/model";
import { type RepositoryGroups, moveGroupAmong, placeInOrder } from "../src/shared/repository-groups";
import { applyOrder } from "../src/shared/repository-order";
import { DEFAULT_TAGS, emptySidebarTags } from "../src/shared/worktree-tags";
import type { SidebarState } from "../src/shared/sidebar-state";
import { browserPath } from "./support/browser";
import { EMPTY, onScreen, pairWith, phone, setUpPhonePage, startBridge } from "./support/phone-page";

/*
 * Moving in the phone's Workspace list, in a real page (issue 913): a swipe scrolls and moves nothing; a press and hold
 * lifts, and a drag drops a worktree, a repository, or a group, with the exact call; let go without moving it opens
 * the thing's sheet (its tags and colors are tested in ./phone-color-sheet-browser.test.ts); an edge scrolls; the desktop
 * changing the list during a drag ends it; offline nothing moves and the sheet says why; the sheet moves step by step
 * and gives the focus back; a folded group stays folded; every More shows, and a tap on one opens its sheet; the new targets are 44px,
 * upright and sideways. The rules of the hold are tested without a page in ./phone-move-drag.test.ts. Nothing here waits for time: it waits for
 * what the page shows.
 */

setUpPhonePage();

const worktree = (repository: string, branch: string, primary: boolean): Worktree => ({
	id: `${repository}:${branch}`, path: `/r/${repository}/${branch}`, canonicalPath: `/r/${repository}/${branch}`, branch, head: "abc1234", primary, detached: false, locked: false, prunable: false, pathExists: true,
	changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
});

const repository = (name: string, branches: string[]): Repository => ({
	path: `/r/${name}`, name, available: true, failure: null, setup: "unknown", fallbackBase: null, worktrees: branches.map((branch, index) => worktree(name, branch, index === 0)),
});

/** Enough rows to overflow the screen: web has eight worktrees. Work holds api and billing; Tools is empty; web and docs are loose. */
function model() {
	return {
		repositories: [repository("api", ["main", "fix", "wip"]), repository("billing", ["main", "two"]), repository("web", ["main", "a", "b", "c", "d", "e", "f", "g"]), repository("docs", ["main"])],
		groups: { groups: [{ id: "w", name: "Work" }, { id: "t", name: "Tools" }], membership: { "/r/api": "w", "/r/billing": "w" } } as RepositoryGroups,
		sidebarTags: emptySidebarTags(),
	};
}

type Model = ReturnType<typeof model>;

const stateOf = (desktop: Model): SidebarState => ({
	rowArrangement: { groupByTag: true, sort: "my-order" },
	repositories: desktop.repositories.map(each => each.path),
	worktreeOrders: Object.fromEntries(desktop.repositories.map(each => [each.path, each.worktrees.map(row => row.path)])),
	groups: desktop.groups, sidebarTags: desktop.sidebarTags, tags: [...DEFAULT_TAGS], mergedName: "purple",
});

/** A desktop that really reorders what it is asked to and, as the real one does, tells the phones the new order before it answers. */
function fakeDesktop(options: { silent?: boolean } = {}) {
	const desktop = model();
	const calls: Array<Record<string, unknown>> = [];
	const holder: { bridge: PhoneBridge | null } = { bridge: null };
	const tell = () => {
		if (options.silent !== true) holder.bridge?.send("sidebarChanged", stateOf(desktop));
	};
	const handlers: PhoneHandlers = {
		...EMPTY,
		listRepositories: async () => structuredClone(desktop.repositories),
		listRepositoryGroups: async () => structuredClone(desktop.groups),
		// Found, and none: a read that fails writes a line under each header once it answers, which moves the rows under a finger.
		readPullRequests: async () => ({ ok: true, host: "github", worktrees: [] }),
		async reorderRepositories({ order }) {
			calls.push({ method: "reorderRepositories", order });
			desktop.repositories = applyOrder(desktop.repositories, order);
			tell();
			return { outcome: "saved" };
		},
		async reorderWorktrees({ repository: path, order }) {
			calls.push({ method: "reorderWorktrees", repository: path, order });
			desktop.repositories = desktop.repositories.map(each => (each.path === path ? { ...each, worktrees: applyOrder(each.worktrees, order) } : each));
			tell();
			return { outcome: "saved" };
		},
		async placeRepository({ path, group, order }) {
			calls.push({ method: "placeRepository", path, group, order });
			const membership = { ...desktop.groups.membership };
			if (group === null) delete membership[path];
			else membership[path] = group;
			desktop.groups = { ...desktop.groups, membership };
			desktop.repositories = applyOrder(desktop.repositories, order ?? desktop.repositories.map(each => each.path));
			tell();
			return { outcome: "saved", groups: desktop.groups };
		},
		async moveRepositoryGroup({ id, parent, before }) {
			calls.push({ method: "moveRepositoryGroup", id, parent, before });
			const moved = moveGroupAmong(desktop.groups.groups, id, parent, before);
			if (moved.outcome !== "changed") return { outcome: "saved", groups: desktop.groups };
			desktop.groups = { ...desktop.groups, groups: moved.groups };
			tell();
			return { outcome: "saved", groups: desktop.groups };
		},
	};
	const start = () => {
		const started = startBridge({ handlers });
		holder.bridge = started.bridge;
		return started;
	};
	/** Tell the phones the list as it is, whatever `silent` says. */
	const announce = () => holder.bridge?.send("sidebarChanged", stateOf(desktop));
	return { desktop, calls, handlers, start, announce };
}

/** Pairs a phone with a fake desktop and waits until the list is drawn. */
async function openList(options: { silent?: boolean; handlers?: Partial<PhoneHandlers> } = {}) {
	const fake = fakeDesktop(options);
	Object.assign(fake.handlers, options.handlers);
	const started = fake.start();
	await pairWith(started.link());
	await onScreen("workspace");
	await phone!.until(`document.querySelectorAll("[data-worktree-path]").length === 14`, "every worktree was listed");
	// The Home Screen hint comes after the list, over it, and moves every row down: a finger put down before it would be on another row after it.
	await phone!.until(`document.querySelector("[data-home-hint]") !== null`, "the Home Screen hint showed");
	return { ...fake, started };
}

const quote = JSON.stringify;

/** The middle of a thing's text, scrolled into view first, so a finger can be put on it. */
async function at(selector: string, where: "middle" | "top" = "middle", scroll = true) {
	if (scroll) {
		// The scroll event comes with the next frame, and a scroll ends a press: wait two, so it has passed.
		await phone!.evaluate(`(async () => { document.querySelector(${quote(selector)}).scrollIntoView({ block: "center" }); await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); })()`);
	}
	return phone!.evaluate<{ x: number; y: number }>(`(() => {
		const element = document.querySelector(${quote(selector)});
		const box = element.getBoundingClientRect();
		return { x: box.left + Math.min(box.width / 2, 80), y: box.top + ${where === "top" ? "Math.min(box.height / 4, 12)" : "box.height / 2"} };
	})()`);
}

/** Press on a thing and keep the finger there until it is lifted off the list. */
async function hold(selector: string) {
	const from = await at(selector);
	await phone!.finger.down(from);
	await phone!.until(`document.querySelector("[data-lifted]") !== null`, "the thing was lifted");
	return from;
}

/** Where a finger must be to land at the top quarter of a thing or just below its middle. */
const over = (selector: string, where: "middle" | "top" = "top") => at(selector, where, false);

const noProblem = () => phone!.until(`document.querySelector("[data-problem=move]") === null`, "no problem was shown");
const sheetShown = `document.querySelector("[data-sheet=color]") !== null`;
const sheetGone = `document.querySelector("[data-sheet=color]") === null`;
/** Put the focus on a thing's More button and press Enter there, as a keyboard does. */
async function pressMore(selector: string) {
	await phone!.evaluate(`document.querySelector(${quote(selector)}).focus()`);
	await phone!.until(`document.activeElement === document.querySelector(${quote(selector)})`, "More had the focus");
	await phone!.evaluate(`document.querySelector(${quote(selector)}).click()`);
	await phone!.until(`${sheetShown} && document.activeElement === document.querySelector("[role=dialog]")`, "the sheet opened with the focus in it");
}
const row = (repositoryName: string, branch: string) => `[data-worktree-path="/r/${repositoryName}/${branch}"]`;
const names = () => phone!.evaluate<string[]>(`[...document.querySelectorAll("[data-worktree-path]")].map(item => item.getAttribute("data-worktree-path"))`);
const clicks = () => phone!.evaluate<number>(`window.timberClicks.length`);

describe.skipIf(browserPath === null)("moving in the phone's list", () => {
	test("a swipe from a row scrolls the list and calls nothing, even where the hold's timer would have run", async () => {
		const { calls } = await openList();
		// A slow machine must not turn the swipe into a hold: a timer with the hold's delay never runs.
		await phone!.evaluate(`(() => { const real = window.setTimeout; window.setTimeout = function (handler, delay, ...rest) { return delay === ${PRESS_MS} ? 0 : real.call(this, handler, delay, ...rest); }; })()`);
		await phone!.evaluate(`document.querySelector(".workspace-list").scrollTop = 0`);
		const start = await phone!.evaluate<{ x: number; y: number }>(`(() => { const box = document.querySelector(${quote(row("api", "main") + " .row-name")}).getBoundingClientRect(); return { x: box.left + 20, y: box.top + 8 }; })()`);
		await phone!.finger.down(start);
		for (let step = 1; step <= 10; step += 1) await phone!.finger.move({ x: start.x, y: start.y - step * 30 });
		await phone!.finger.up();
		await phone!.until(`document.querySelector(".workspace-list").scrollTop > 0`, "the list scrolled");
		expect(await phone!.evaluate(`document.querySelector("[data-lifted]")`)).toBeNull();
		expect(calls).toEqual([]);
		expect(await phone!.evaluate(`document.querySelector("[data-screen=workspace]") !== null`)).toBe(true);
	});

	test("hold then drag moves a worktree, with the exact call, no click, and no problem line", async () => {
		const { calls, desktop } = await openList();
		await phone!.evaluate(`window.timberClicks = []; addEventListener("click", event => window.timberClicks.push(event.target.tagName), true)`);
		await hold(row("api", "wip") + " .row-name");
		const target = await over(row("api", "fix"));
		await phone!.finger.move(target);
		await phone!.until(`document.querySelector("[data-drop=before]") !== null`, "a line showed where it lands");
		await phone!.finger.up();
		await phone!.until(`document.querySelector("[data-lifted]") === null`, "the lift ended");
		expect(calls).toEqual([{ method: "reorderWorktrees", repository: "/r/api", order: ["/r/api/main", "/r/api/wip", "/r/api/fix"] }]);
		expect(desktop.repositories[0]!.worktrees.map(each => each.branch)).toEqual(["main", "wip", "fix"]);
		expect(await names()).toContain("/r/api/wip");
		await noProblem();
		expect(await clicks()).toBe(0);
		// A drag opens no sheet.
		expect(await phone!.evaluate(sheetGone)).toBe(true);
		expect(await phone!.evaluate(`document.querySelector("[data-screen=workspace]") !== null`)).toBe(true);
		// What was moved is said to a screen reader, from the list the desktop told.
		await phone!.until(`document.querySelector("[data-move-said]").textContent === "wip moved, 2 of 3"`, "the move was said");
	});

	test("rows of one tag sit together, a tag set on the desktop moves its row at once, and a drag stays among its tag (issue 1526)", async () => {
		const { calls, desktop, announce } = await openList();
		desktop.sidebarTags = { ...emptySidebarTags(), worktrees: { "/r/web": { "/r/web/main": "review", "/r/web/b": "review" } } };
		announce();
		const drawn = `[...document.querySelectorAll("[data-worktree-path^='/r/web/']")].map(item => item.getAttribute("data-worktree-path").slice(7)).join(",")`;
		await phone!.until(`${drawn} === "a,c,d,e,f,g,main,b"`, "the Review rows moved after the Work rows");
		await hold(row("web", "main") + " .row-name");
		// Over a Work row nothing of it shows a line: the first Review place is where the row is already.
		await phone!.finger.move(await over(row("web", "e")));
		expect(await phone!.evaluate(`document.querySelector("[data-drop]") === null`)).toBe(true);
		const last = await phone!.evaluate<{ x: number; y: number }>(`(() => { const box = document.querySelector(${quote(row("web", "b"))}).getBoundingClientRect(); return { x: box.left + 80, y: box.bottom - 4 }; })()`);
		await phone!.finger.move(last);
		await phone!.until(`document.querySelector("[data-drop=after]") !== null`, "a line showed under the last Review row");
		await phone!.finger.up();
		await phone!.until(`${drawn} === "a,c,d,e,f,g,b,main"`, "the row went to the end of Review");
		// Only the Review rows changed places in the saved order (issue 1635).
		expect(calls).toEqual([{ method: "reorderWorktrees", repository: "/r/web", order: ["b", "a", "main", "c", "d", "e", "f", "g"].map(name => `/r/web/${name}`) }]);
		await phone!.until(`document.querySelector("[data-move-said]").textContent === "main moved, 2 of 2 in Review"`, "the move was said");
	});

	test("a repository dropped on a group goes into it, and a group dropped before another moves", async () => {
		const { calls, desktop } = await openList();
		await hold(`[data-press=repository][data-press-repository="/r/web"] .repository-name`);
		await phone!.finger.move(await over(`[data-press-group="t"]`, "middle"));
		await phone!.until(`document.querySelector("[data-drop=into]") !== null`, "the group showed where it goes");
		await phone!.finger.up();
		await phone!.until(`document.querySelector("[data-lifted]") === null && document.querySelector("[data-group=t] [data-repository='/r/web']") !== null`, "web is in Tools");
		const paths = ["/r/api", "/r/billing", "/r/web", "/r/docs"];
		expect(calls).toEqual([{ method: "placeRepository", path: "/r/web", group: "t", order: placeInOrder(paths, { groups: desktop.groups.groups, membership: { "/r/api": "w", "/r/billing": "w" } }, "/r/web", "t", null) }]);
		expect(desktop.groups.membership["/r/web"]).toBe("t");
		await noProblem();

		await hold(`[data-press-group="t"] .repository-group-name`);
		await phone!.finger.move(await over(`[data-press-group="w"]`));
		await phone!.until(`document.querySelector("[data-drop=before]") !== null`, "a line showed above Work");
		await phone!.finger.up();
		await phone!.until(`document.querySelector("[data-lifted]") === null && [...document.querySelectorAll("[data-group]")].map(each => each.getAttribute("data-group")).join() === "t,w"`, "Tools is first");
		expect(calls.at(-1)).toEqual({ method: "moveRepositoryGroup", id: "t", parent: null, before: "w" });
		expect(desktop.groups.groups.map(each => each.id)).toEqual(["t", "w"]);
		await noProblem();
	});

	test("holding near the bottom edge scrolls the list", async () => {
		await openList();
		await phone!.evaluate(`document.querySelector(".workspace-list").scrollTop = 0`);
		await hold(row("api", "wip") + " .row-name");
		const bottom = await phone!.evaluate<number>(`document.querySelector(".workspace-list").getBoundingClientRect().bottom`);
		await phone!.finger.move({ x: 100, y: bottom - 12 });
		await phone!.until(`document.querySelector(".workspace-list").scrollTop > 40`, "the list scrolled while the finger stayed at the edge");
		await phone!.finger.up();
	});

	test("a list changed on the desktop during the drag ends it with the note, calls nothing, and loses no row", async () => {
		const { calls, desktop, announce } = await openList({ silent: true });
		const before = await names();
		await hold(row("api", "wip") + " .row-name");
		await phone!.finger.move(await over(row("api", "fix")));
		await phone!.until(`document.querySelector("[data-drop=before]") !== null`, "a line showed where it lands");
		// Someone moved a worktree of web on the desktop.
		desktop.repositories = desktop.repositories.map(each => (each.path === "/r/web" ? { ...each, worktrees: [...each.worktrees.slice(1), each.worktrees[0]!] } : each));
		announce();
		await phone!.until(`document.querySelector("[data-problem=move]") !== null`, "the note showed");
		expect(await phone!.evaluate(`document.querySelector("[data-problem=move]").textContent`)).toContain(LIST_CHANGED);
		await phone!.finger.up();
		expect(calls).toEqual([]);
		expect(await phone!.evaluate(`document.querySelector("[data-lifted]")`)).toBeNull();
		expect([...(await names())].sort()).toEqual([...before].sort());
	});

	test("with the desktop gone, a press and hold lifts nothing and opens the sheet, which says why nothing can move", async () => {
		const { calls, started } = await openList();
		started.bridge.stop();
		await phone!.until(`document.querySelector("[data-connection]").textContent !== "Live"`, "the page lost the desktop");
		await phone!.finger.down(await at(row("api", "wip") + " .row-name"));
		await phone!.until(sheetShown, "the sheet opened");
		expect(await phone!.evaluate(`document.querySelector("[data-lifted]")`)).toBeNull();
		await phone!.finger.up();
		expect(await phone!.evaluate(`[...document.querySelectorAll("[data-move-step]")].map(each => [each.getAttribute("aria-disabled"), each.textContent.includes(${quote(MOVE_OFFLINE)})])`)).toEqual([["true", true], ["true", true]]);
		await phone!.tap(`[data-move-step=up]`);
		expect(calls).toEqual([]);
	});

	test("held and let go without moving, a thing opens its sheet with Move up and Move down, and nothing moved", async () => {
		const { calls } = await openList();
		await hold(row("api", "wip") + " .row-name");
		expect(await phone!.evaluate(sheetGone)).toBe(true);
		await phone!.finger.up();
		await phone!.until(sheetShown, "the sheet opened");
		expect(await phone!.evaluate(`document.querySelector("[data-lifted]")`)).toBeNull();
		expect(await phone!.evaluate(`document.querySelector("[data-sheet=color] .sheet-title").textContent`)).toBe("Tag of wip");
		expect(await phone!.evaluate(`document.querySelectorAll("[data-sheet=color] [data-choice]").length > 0`)).toBe(true);
		expect(await phone!.evaluate(`[...document.querySelectorAll("[data-move-step] .row-name")].map(each => each.textContent)`)).toEqual(["Move up", "Move down"]);
		expect(calls).toEqual([]);
	});

	test("the system's own long press while the finger is down opens nothing, and with no finger down it opens the sheet", async () => {
		await openList();
		const name = row("api", "wip") + " .row-name";
		/** The system asks for its menu on the row. Answers whether the page kept the browser's own from showing. */
		const menu = () => phone!.evaluate<boolean>(`!document.querySelector(${quote(name)}).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))`);
		const from = await hold(name);
		expect(await menu()).toBe(true);
		expect(await phone!.evaluate(`document.querySelector("[data-lifted]") !== null && ${sheetGone}`)).toBe(true);
		// It can still be dragged, and put down where it was it opens nothing.
		await phone!.finger.move(await over(row("api", "fix")));
		await phone!.until(`document.querySelector("[data-drop=before]") !== null`, "a line showed where it lands");
		await phone!.finger.move(from);
		await phone!.until(`document.querySelector("[data-drop]") === null`, "it was back where it came from");
		await phone!.finger.up();
		await phone!.until(`document.querySelector("[data-lifted]") === null`, "the drag ended");
		expect(await phone!.evaluate(sheetGone)).toBe(true);
		expect(await menu()).toBe(true);
		await phone!.until(sheetShown, "the sheet opened");
	});

	test("the sheet moves step by step, says where the thing is, closes with the back gesture, and gives the focus back", async () => {
		const { calls } = await openList();
		const more = `[data-move="worktree:/r/api/wip"]`;
		await pressMore(more);
		expect(await phone!.evaluate(`document.querySelector("[data-move-here]").textContent`)).toBe("Place: 3 of 3");
		expect(await phone!.evaluate(`document.querySelector("[data-move-step=down]").getAttribute("aria-disabled")`)).toBe("true");
		await phone!.tap(`[data-move-step=up]`);
		// The desktop tells the new order before it answers, and a row waits for the answer.
		await phone!.until(`document.querySelector("[data-move-here]").textContent === "Place: 2 of 3" && document.querySelector("[data-move-step=up]").getAttribute("aria-disabled") === "false"`, "it moved up once");
		await phone!.tap(`[data-move-step=up]`);
		await phone!.until(`document.querySelector("[data-move-here]").textContent === "Place: 1 of 3"`, "it moved up again");
		expect(calls.map(call => call.method)).toEqual(["reorderWorktrees", "reorderWorktrees"]);
		expect(await phone!.evaluate(`document.querySelector("[data-move-step=up]").getAttribute("aria-disabled")`)).toBe("true");
		expect(await phone!.evaluate(`document.querySelector("[data-move-step=up]").textContent`)).toContain("Already at the top");
		// A step that cannot be taken calls nothing and keeps the focus where it is.
		await phone!.tap(`[data-move-step=up]`);
		expect(calls).toHaveLength(2);
		await phone!.tap(`[data-sheet=color] [data-action=cancel]`);
		await phone!.until(`${sheetGone} && document.activeElement === document.querySelector(${quote(more)})`, "the sheet closed and the focus went back to More");
		// The back gesture closes it too.
		await pressMore(more);
		await phone!.evaluate(`history.back()`);
		await phone!.until(`${sheetGone}`, "the back gesture closed it");
		await phone!.until(`document.activeElement === document.querySelector(${quote(more)})`, "the focus went back to More");
	});

	test("a group folds by its arrow, stays folded over a reload, and a repository hidden in it gives the focus to the group's More", async () => {
		const { started } = await openList();
		await phone!.tap(`[data-fold="group:w"]`);
		await phone!.until(`document.querySelector("[data-fold='group:w']").getAttribute("aria-expanded") === "false" && document.querySelector("[data-repository='/r/api']") === null`, "Work folded");
		expect(await phone!.evaluate(`localStorage.getItem("timber-phone-folded")`)).toBe(JSON.stringify(["group:w"]));
		await phone!.open(`${started.origin}/`);
		await phone!.until(`document.querySelector("[data-fold='group:w']") !== null`, "the list drew again");
		expect(await phone!.evaluate(`document.querySelector("[data-fold='group:w']").getAttribute("aria-expanded")`)).toBe("false");
		expect(await phone!.evaluate(`document.querySelector("[data-repository='/r/api']")`)).toBeNull();
		// A repository moved into a folded group goes out of sight, so closing its sheet gives the focus to the group's More.
		await phone!.tap(`[data-fold="group:t"]`);
		await phone!.until(`document.querySelector("[data-fold='group:t']").getAttribute("aria-expanded") === "false"`, "Tools folded");
		await pressMore(`[data-move="repository:/r/web"]`);
		await phone!.tap(`[data-move-step=up]`);
		await phone!.until(`document.querySelector("[data-repository='/r/web']") === null`, "web went into Tools");
		await phone!.tap(`[data-sheet=color] [data-action=cancel]`);
		await phone!.until(`document.activeElement === document.querySelector("[data-move='group:t']")`, "the focus went to the group's More");
	});

	test("every header and row shows its More, 44 by 44 and inside the screen, and a tap on it opens its sheet", async () => {
		const { calls } = await openList();
		/** Each More's size, whether it is on the screen, and whether what is drawn at its middle and corners is itself. */
		const mores = () => phone!.evaluate<{ width: number; height: number; inside: boolean; onTop: boolean }[]>(`[...document.querySelectorAll("[data-move]")].map(button => {
			button.scrollIntoView({ block: "center" });
			const { left, right, top, bottom, width, height } = button.getBoundingClientRect();
			const points = [[left + width / 2, top + height / 2], [left + 6, top + 6], [right - 6, bottom - 6]];
			return { width, height, inside: left >= 0 && right <= innerWidth, onTop: points.every(([x, y]) => button.contains(document.elementFromPoint(x, y))) };
		})`);
		for (const width of [320, 390]) {
			await phone!.resize(width);
			await phone!.until(`window.innerWidth === ${width}`, `the page was ${width}px wide`);
			const each = await mores();
			// Two groups, four repositories, and fourteen worktrees.
			expect(each).toHaveLength(20);
			expect(each.filter(more => more.width < 44 || more.height < 44 || !more.inside || !more.onTop)).toEqual([]);
			expect(await phone!.evaluate<number>(`document.documentElement.scrollWidth - innerWidth`)).toBeLessThanOrEqual(0);
		}
		const sheets = [
			{ more: `[data-move="worktree:/r/api/wip"]`, title: "Tag of wip", rows: ["Move up", "Move down"] },
			{ more: `[data-move="repository:/r/web"]`, title: "Color of web", rows: ["Move up", "Move down", "Clean up merged", "Remove repository"] },
			{ more: `[data-move="group:w"]`, title: "Color of Work", rows: ["Move up", "Move down"] },
		];
		for (const { more, title, rows } of sheets) {
			await phone!.evaluate(`document.querySelector(${quote(more)}).scrollIntoView({ block: "center" })`);
			await phone!.tap(more);
			await phone!.until(sheetShown, "the tap opened the sheet");
			expect(await phone!.evaluate(`document.querySelector("[data-sheet=color] .sheet-title").textContent`)).toBe(title);
			expect(await phone!.evaluate(`[...document.querySelectorAll("[data-sheet=color] .action-row .row-name")].map(each => each.textContent)`)).toEqual(rows);
			await phone!.tap(`[data-sheet=color] [data-action=cancel]`);
			await phone!.until(sheetGone, "the sheet closed");
		}
		expect(calls).toEqual([]);
	});

	test("a press and hold on More opens the sheet with the finger down, and its release does not open it again", async () => {
		await openList();
		await phone!.finger.down(await at(`[data-move="worktree:/r/api/wip"]`));
		await phone!.until(sheetShown, "the hold opened the sheet");
		await phone!.evaluate(`void (window.timberSheet = document.querySelector("[data-sheet=color]"))`);
		await phone!.finger.up();
		expect(await phone!.evaluate(`window.timberSheet === document.querySelector("[data-sheet=color]") && document.querySelector("[data-lifted]") === null`)).toBe(true);
	});

	test("the arrow and the name of a group are 44px, upright and sideways, and the page stays the window's height", async () => {
		await openList();
		const small = () => phone!.evaluate<number>(`Math.min(...[...document.querySelectorAll(".group-fold")].flatMap(button => { const box = button.getBoundingClientRect(); return [box.width, box.height]; }), ...[...document.querySelectorAll(".repository-group-name, .repository-group-header")].map(each => each.getBoundingClientRect().height))`);
		const stays = () => phone!.evaluate<boolean>(`document.documentElement.scrollHeight <= innerHeight && document.body.scrollHeight <= innerHeight && document.querySelector(".workspace-list").scrollHeight > document.querySelector(".workspace-list").clientHeight`);
		// The arrow ends where the name begins, so a tap on one is never the other's.
		const apart = () => phone!.evaluate<boolean>(`[...document.querySelectorAll(".repository-group-header")].every(head => head.querySelector(".group-fold").getBoundingClientRect().right <= head.querySelector(".repository-group-name").getBoundingClientRect().left + 0.5)`);
		for (const width of [320, 390]) {
			await phone!.resize(width);
			await phone!.until(`window.innerWidth === ${width}`, `the page was ${width}px wide`);
			expect(await small()).toBeGreaterThanOrEqual(44);
			expect(await apart()).toBe(true);
			// Whole names at every width: no repository or group name is cut.
			expect(await phone!.evaluate(`[...document.querySelectorAll(".repository-name, .repository-group-name")].every(name => name.scrollWidth <= name.clientWidth)`)).toBe(true);
		}
		expect(await stays()).toBe(true);
		await phone!.turn("sideways");
		await phone!.until(`window.innerWidth === 844`, "the page was turned");
		expect(await small()).toBeGreaterThanOrEqual(44);
		expect(await stays()).toBe(true);
		// The arrow is drawn beside the notch, not under it.
		expect(await phone!.evaluate(`[...document.querySelectorAll(".group-fold svg")].every(arrow => arrow.getBoundingClientRect().left >= 47)`)).toBe(true);
		await phone!.turn("upright");
		await phone!.until(`window.innerWidth === 390`, "the page was upright again");
		expect(await stays()).toBe(true);
	});
});
