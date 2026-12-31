import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type PhoneBridge, startPhoneBridge } from "../src/bun/phone-bridge";
import { type PhoneCore, phoneHandlers } from "../src/bun/phone-handlers";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { type MockEngine, type MockEngineOptions, browserSampleRepositories, createMockEngine } from "../src/mainview/engine/mock";
import type { Repository } from "../src/shared/model";
import { DEFAULT_TAGS, emptySidebarTags } from "../src/shared/worktree-tags";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { otherReads } from "./support/phone";
import { phonePageFolder } from "./support/phone-page-build";

/*
 * The layout of the phone's Workspace rows (issue 1190) in headless Chrome: the page as it ships, paired through the
 * real bridge with a desktop that is the mock engine, at the widths of current iPhones upright and sideways. The bar
 * of a row's tag runs its whole height, no line starts with a dot, the parts of a line are evenly spaced, rows with
 * the same number of lines are equally high, and a merged worktree's name follows the desktop's chosen color. Every
 * header and row has its ⋯ clear of everything else (issue 1496).
 */

setDefaultTimeout(90_000);

const LONG = "feat/a-very-long-branch-name-that-does-not-fit-on-the-screen-of-any-phone";
/** The gap between two parts of a line, and between the progress mark and the words it stands for. */
const GAP = 14;
const MARK_GAP = 6;

let root: string;
let pageFolder: string;
let stores = 0;
let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-row-layout-")));
	pageFolder = await phonePageFolder();
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

afterEach(async () => {
	await phone?.close();
	phone = null;
	bridge?.stop();
	bridge = null;
});

/** The browser build's sample, every row state, with one more merged repository's worktree under a name too long to fit. */
function repositories(): Repository[] {
	const listed = structuredClone(browserSampleRepositories);
	const storefront = listed.find(each => each.name === "storefront")!;
	const template = storefront.worktrees.find(each => each.branch === "feat/coupons")!;
	const path = `${template.path}-long`;
	storefront.worktrees.push({ ...template, id: `id:${path}`, path, canonicalPath: path, branch: LONG });
	return listed;
}

const pathOf = (listed: Repository[], branch: string) => listed.flatMap(each => each.worktrees).find(each => each.branch === branch)!.path;

/**
 * An expression that is true once the page shows, for every repository, its pull requests or why they could not be read.
 * The phone reads them one repository at a time and draws a whole repository's at once, so one row stands for each.
 * Until then rows change color and height.
 */
function pullRequestsShown(engine: MockEngine, listed: Repository[]): string {
	return listed.filter(repository => repository.available).flatMap(repository => {
		for (const { path } of repository.worktrees) {
			const entry = engine.pullRequestEntryOf(repository.path, path);
			const row = `document.querySelector(${JSON.stringify(item(path))})`;
			// No sample's primary checkout has a pull request, whose row would say "#1" without "PR".
			if (entry?.outcome === "found") return [`${row}?.textContent.includes("PR #${entry.pullRequest.number}") === true`];
			if (entry?.outcome === "failed") return [`${row}?.querySelector(".row-pull-problem") != null`];
		}
		return [];
	}).join(" && ");
}

/** A desktop with agents and shells in some worktrees, paired with the page. */
async function pairedDesktop(overrides: Partial<PhoneCore> = {}, options: MockEngineOptions = {}) {
	const listed = repositories();
	const engine: MockEngine = createMockEngine(listed, undefined, options);
	const open = async (branch: string, agent?: string) => {
		const repository = listed.find(each => each.worktrees.some(worktree => worktree.branch === branch))!;
		const opened = await engine.openTerminal({ repository: repository.path, worktree: pathOf(listed, branch), cols: 80, rows: 24, ...(agent === undefined ? {} : { agent }) });
		if (opened.outcome !== "opened") throw new Error("A session did not open.");
		engine.agentStatus(opened.session.id, "state=working");
	};
	for (const branch of ["feat/github-issue-lookup", "chore/ci-cache", "fix/sidebar-search"]) await open(branch, "Claude Code");
	await open("fix/sidebar-search");
	mkdirSync(join(root, `store-${stores += 1}`));
	const pairing = createPhonePairing({ file: join(root, `store-${stores}`, "phone.json"), desktopName: "Test desktop" });
	pairing.setEnabled(true);
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: 0, pageFolder, log: () => {}, pairing,
		handlers: { ...otherReads, ...phoneHandlers(Object.assign(engine as unknown as PhoneCore, overrides)) },
		terminals: { unsupported: null, redraw: () => undefined, size: () => ({ cols: 80, rows: 24 }), snapshot: () => ({ data: "", seq: 1 }) },
	});
	engine.onSidebarChanged(state => bridge?.send("sidebarChanged", state));
	phone = await openPhonePage(bridge.newOffer().link);
	await phone.until(`document.querySelector("[data-screen=confirm]")`, "the confirm screen showed");
	await phone.tap(".button-main");
	await phone.until(pullRequestsShown(engine, listed), "the rows showed with every repository's pull requests");
	return { engine, listed };
}

const item = (path: string) => `.worktree-item[data-worktree-path="${path}"]`;
const evaluate = <Value>(expression: string) => phone!.evaluate<Value>(expression);

interface Measured {
	problems: string[];
	/** How many lines the second lines of the rows take, and the heights found for each count. */
	heights: Record<string, number[]>;
	rows: number;
	wrapped: number;
}

/** Every row of the list as it is laid out now: what breaks the rules, and the heights by how many lines a row has. */
const measure = () => evaluate<Measured>(`(() => {
	const problems = [];
	const heights = {};
	let wrapped = 0;
	const rows = [...document.querySelectorAll(".worktree-item")];
	const probe = document.createElement("div");
	probe.style.cssText = "position:absolute;width:var(--safe-left)";
	document.body.append(probe);
	const safeLeft = probe.getBoundingClientRect().width;
	probe.remove();
	// Else the bar beside a notch would be checked against no notch.
	if (screen.orientation.type.startsWith("landscape") && innerWidth === 844 && safeLeft === 0) problems.push("sideways with no safe area");
	for (const row of rows) {
		const name = row.dataset.worktreePath.split("/").pop();
		const box = row.getBoundingClientRect();
		const stripe = row.querySelector(".stripe").getBoundingClientRect();
		if (Math.abs(stripe.top - box.top) > 0.5 || Math.abs(stripe.bottom - (box.bottom - 1)) > 0.5) problems.push(name + ": the bar is " + stripe.height + " of " + box.height);
		if (Math.abs(stripe.left - safeLeft) > 0.5) problems.push(name + ": the bar is at " + stripe.left);
		for (const mark of row.querySelectorAll(".worktree-row .row-line > :not(.row-name)")) {
			if (mark.scrollWidth > mark.clientWidth || mark.getBoundingClientRect().right > box.right) problems.push(name + ": cut " + mark.textContent);
		}
		const parts = row.querySelector(".row-parts");
		const left = parts.getBoundingClientRect().left;
		const children = [...parts.children].flatMap(each => each.matches(".row-flags") ? [...each.children] : [each]);
		const laid = children.map(each => {
			const rect = each.getBoundingClientRect();
			const flag = each.matches(".row-flag");
			return { each, flag, left: rect.left + (flag ? ${GAP} : 0), right: rect.right, middle: rect.top + Math.min(rect.height, 18) / 2, boxLeft: rect.left, trailing: each.matches(".row-sessions, .count") };
		});
		const lines = [];
		for (const part of laid) {
			const line = lines.find(each => Math.abs(each[0].middle - part.middle) < 9);
			if (line === undefined) lines.push([part]); else line.push(part);
		}
		if (lines.length > 1) wrapped += 1;
		for (const line of lines) {
			line.sort((one, other) => one.left - other.left);
			const first = line[0];
			const words = name + ": " + line.map(each => each.each.textContent).join(" | ");
			if (!first.trailing && Math.abs(first.left - left) > 0.5) problems.push(words + ": starts at " + (first.left - left));
			// A flag's dot is in the 14px before its words. One that starts a line must lie wholly in what is cut off.
			if (first.flag && first.boxLeft + ${GAP} / 2 + 2 > left - 3) problems.push(words + ": its dot shows");
			let trailed = first.trailing;
			for (let at = 1; at < line.length; at += 1) {
				const gap = line[at].left - line[at - 1].right;
				const want = line[at - 1].each.matches(".row-progress") ? ${MARK_GAP} : ${GAP};
				const free = line[at].trailing && !trailed;
				trailed ||= line[at].trailing;
				if (free ? gap < want - 0.5 : Math.abs(gap - want) > 0.5) problems.push(words + ": a gap of " + gap + " before " + line[at].each.textContent);
			}
		}
		if (getComputedStyle(parts).clipPath === "none") problems.push(name + ": nothing cuts off a dot");
		const push = row.querySelector(".row-sync-button")?.getBoundingClientRect();
		if (push !== undefined && push.bottom > parts.getBoundingClientRect().top) problems.push(name + ": the push button covers the second line by " + (push.bottom - parts.getBoundingClientRect().top));
		(heights[lines.length] ??= []).push(box.height);
	}
	return { problems, heights, rows: rows.length, wrapped };
})()`);

/** Each width upright, and the same phone sideways, so that width is its height. */
const LAYOUTS = [
	...[320, 360, 390, 402, 430].map(width => ({ way: "upright" as const, width, height: 844 })),
	...([[568, 320], [640, 360], [844, 390], [874, 402], [932, 430]] as const).map(([width, height]) => ({ way: "sideways" as const, width, height })),
];

describe.skipIf(browserPath === null)("the phone's Workspace rows", () => {
	test("have a whole bar, no dot at the start of a line, even gaps, and equal heights at every iPhone width, upright and sideways", async () => {
		await pairedDesktop();
		let wrapped = 0;
		for (const { way, width, height } of LAYOUTS) {
			await phone!.turn(way);
			await phone!.resize(width, height);
			const measured = await measure();
			wrapped += measured.wrapped;
			expect({ way, width, problems: measured.problems }).toEqual({ way, width, problems: [] });
			expect(measured.rows).toBeGreaterThan(20);
			// Rows with the same number of lines are equally high, with an agent's mark or without.
			for (const [lines, found] of Object.entries(measured.heights)) expect({ way, width, lines, heights: [...new Set(found.map(Math.round))].length }).toEqual({ way, width, lines, heights: 1 });
		}
		// Second lines did wrap, so the rule for the dot was put to the test.
		expect(wrapped).toBeGreaterThan(0);
	});

	test("give each agent's mark 32px to touch, keep every control tappable, and open the worktree from the edge of the second line", async () => {
		const { listed } = await pairedDesktop();
		for (const width of [320, 430]) {
			await phone!.resize(width);
			const missed = await evaluate<string[]>(`(() => {
				const missed = [];
				for (const control of document.querySelectorAll(".worktree-item .row-agent-button, .worktree-item .row-shells, .worktree-item .row-pull-link")) {
					control.scrollIntoView({ block: "center" });
					const rect = control.getBoundingClientRect();
					const x = rect.left + rect.width / 2;
					const at = y => { const hit = document.elementFromPoint(x, y); return hit !== null && control.contains(hit); };
					const middle = rect.top + rect.height / 2;
					if (!at(middle)) missed.push(control.textContent + ": not at its middle");
					if (control.matches(".row-pull-link")) {
						// Its touch area reaches right, over the gap before the next flag.
						const beside = document.elementFromPoint(rect.right + 10, middle);
						if (beside === null || !control.contains(beside)) missed.push(control.textContent + ": nothing to touch beside it");
						continue;
					}
					const reach = getComputedStyle(control, "::after");
					if (parseFloat(reach.height) < 32 || rect.width < 32) missed.push(control.textContent + ": " + rect.width + " by " + reach.height);
					// On a row whose second line is one line, the whole 32px is the mark's own.
					const lines = control.closest(".row-parts").getBoundingClientRect().height;
					if (lines <= 18 && (!at(middle - 15) || !at(middle + 15))) missed.push(control.textContent + ": not 32px high to a finger");
				}
				for (const name of document.querySelectorAll(".worktree-item .row-name")) {
					name.scrollIntoView({ block: "center" });
					const rect = name.getBoundingClientRect();
					// No control of the second line takes a touch meant for the name, at its middle or near its foot.
					for (let x = rect.left + 4; x < rect.right; x += 12) {
						for (const y of [rect.top + rect.height / 2, rect.bottom - 3]) {
							if (!document.elementFromPoint(x, y)?.closest(".worktree-row")) missed.push(name.textContent + ": its name is covered at " + Math.round(x - rect.left));
						}
					}
				}
				return missed;
			})()`);
			expect({ width, missed }).toEqual({ width, missed: [] });
		}
		const meta = `${item(pathOf(listed, "chore/ci-cache"))} .row-meta`;
		const at = await evaluate<{ x: number; y: number }>(`(() => {
			const meta = document.querySelector(${JSON.stringify(meta)});
			meta.scrollIntoView({ block: "center" });
			const rect = meta.getBoundingClientRect();
			return { x: rect.left + 6, y: rect.top + 9 };
		})()`);
		await phone!.finger.down(at);
		await phone!.finger.up();
		await phone!.until(`document.querySelector("[data-screen=worktree]")`, "the worktree opened");
	});

	test("keep every ⋯ 44px and clear of names and buttons, and headers as high as before, open, folded, and fetching, at every iPhone width", async () => {
		// The sample's timber, which has agents, in a group. A Fetch that never ends keeps its repository saying "fetching".
		const timber = repositories().find(each => each.name === "timber")!.path;
		await pairedDesktop({ fetchNow: () => new Promise<never>(() => undefined) }, { sidebar: { tags: [...DEFAULT_TAGS], sidebarTags: emptySidebarTags(), groups: [{ id: "g", name: "Client projects" }], membership: { [timber]: "g" } } });
		const measure = () => evaluate<{ problems: string[]; summarizedWithCleanUp: number; summarizedGroups: number; fetching: number }>(`(() => {
			const problems = [];
			const list = document.querySelector(".workspace-list");
			const probe = document.createElement("div");
			probe.style.cssText = "position:absolute;width:var(--safe-right)";
			document.body.append(probe);
			const right = innerWidth - probe.getBoundingClientRect().width;
			probe.remove();
			const box = element => element.getBoundingClientRect();
			const meet = (one, other) => one.left < other.right - 0.5 && other.left < one.right - 0.5 && one.top < other.bottom - 0.5 && other.top < one.bottom - 0.5;
			for (const head of list.querySelectorAll(".repository-head, .repository-group-header")) {
				const name = head.querySelector(".repository-name, .repository-group-name");
				const words = name.textContent;
				// A group's header is its 44px name under its own 4px.
				const high = head.matches(".repository-group-header") ? 48 : 44;
				if (Math.abs(box(head).height - high) > 0.5) problems.push(words + ": the header is " + box(head).height + " high");
				// Room for the name: all of it, or enough to tell which it is.
				if (name.scrollWidth > name.clientWidth && box(name).width < 60) problems.push(words + ": the name has " + box(name).width + " beside " + [...head.children].map(each => each.className + " " + Math.round(box(each).width)).join(", "));
				const more = head.querySelector(".more-button");
				if (box(more).width < 44 || box(more).height < 44) problems.push(words + ": More is " + box(more).width + " by " + box(more).height);
				if (box(more).right > right + 0.5) problems.push(words + ": More is under the notch");
				const parts = [...head.children].filter(each => box(each).width > 1);
				for (let at = 1; at < parts.length; at += 1) {
					if (box(parts[at]).left < box(parts[at - 1]).right - 0.5) problems.push(words + ": " + parts[at - 1].className + " lies over " + parts[at].className);
				}
				const summary = head.querySelector(".group-status");
				if (summary !== null && box(summary).bottom > box(head).bottom + 0.5) problems.push(words + ": the summary hangs below");
			}
			for (const row of list.querySelectorAll(".worktree-item")) {
				const words = row.dataset.worktreePath.split("/").pop();
				const more = box(row.querySelector(".more-button"));
				if (more.width < 44 || more.height < 44) problems.push(words + ": More is " + more.width + " by " + more.height);
				if (more.right > right + 0.5) problems.push(words + ": More is under the notch");
				for (const other of row.querySelectorAll(".row-line > .row-name, .row-parts, .row-sync-button")) {
					if (meet(more, box(other))) problems.push(words + ": More lies over " + other.className);
				}
			}
			if (document.documentElement.scrollWidth > innerWidth) problems.push("the page scrolls sideways");
			return {
				problems,
				summarizedWithCleanUp: list.querySelectorAll(".repository-head.summarized:has(.group-clean-up)").length,
				summarizedGroups: list.querySelectorAll(".repository-group-header:has(.group-status)").length,
				fetching: list.querySelectorAll(".repository-head .fetching-word").length,
			};
		})()`);
		const everywhere = async () => {
			let seen = { summarizedWithCleanUp: 0, summarizedGroups: 0, fetching: 0 };
			for (const { way, width, height } of LAYOUTS) {
				await phone!.turn(way);
				await phone!.resize(width, height);
				const { problems, ...found } = await measure();
				expect({ way, width, problems }).toEqual({ way, width, problems: [] });
				seen = found;
			}
			await phone!.turn("upright");
			await phone!.resize(390, 844);
			return seen;
		};
		await everywhere();
		for (const fold of await evaluate<string[]>(`[...document.querySelectorAll(".repository-fold")].map(each => each.dataset.fold)`)) {
			const button = `.repository-fold[data-fold=${JSON.stringify(fold)}]`;
			await evaluate(`document.querySelector(${JSON.stringify(button)}).click()`);
			await phone!.until(`document.querySelector(${JSON.stringify(button)}).getAttribute("aria-expanded") === "false"`, "the repository folded");
		}
		expect((await everywhere()).summarizedWithCleanUp).toBeGreaterThan(0);
		// The group last, as folding it takes its repository out of the list.
		await evaluate(`document.querySelector(".group-fold").click()`);
		await phone!.until(`document.querySelector(".group-fold").getAttribute("aria-expanded") === "false"`, "the group folded");
		expect((await everywhere()).summarizedGroups).toBe(1);
		await evaluate(`document.querySelector(".group-fetch:not([aria-disabled=true])").click()`);
		await phone!.until(`document.querySelector(".fetching-word")`, "a repository said fetching");
		expect((await everywhere()).fetching).toBe(1);
	});

	test("name a merged worktree in the color chosen on the desktop, at once, and keep upstream gone beside a long name", async () => {
		const { engine, listed } = await pairedDesktop();
		const colorOf = (branch: string) => evaluate<string>(`getComputedStyle(document.querySelector(${JSON.stringify(`${item(pathOf(listed, branch))} .row-name`)})).color`);
		const themed = (value: string) => evaluate<string>(`(() => {
			const probe = document.createElement("div");
			probe.style.color = ${JSON.stringify(value)};
			document.body.append(probe);
			const color = getComputedStyle(probe).color;
			probe.remove();
			return color;
		})()`);
		const plain = await colorOf("main");
		const purple = await themed("var(--merged)");
		expect(purple).not.toBe(plain);
		expect(await colorOf("chore/ci-cache")).toBe(purple);
		expect(await colorOf("feat/coupons")).toBe(purple);
		// Only the merged worktree whose remote branch is gone says so.
		const gone = (branch: string) => evaluate<boolean>(`document.querySelector(${JSON.stringify(item(pathOf(listed, branch)))}).textContent.includes("upstream gone")`);
		expect(await gone("feat/coupons")).toBe(true);
		expect(await gone("chore/ci-cache")).toBe(false);
		await phone!.resize(320);
		expect(await evaluate<boolean>(`(() => {
			const row = document.querySelector(${JSON.stringify(item(pathOf(listed, LONG)))});
			const name = row.querySelector(".row-name");
			const mark = row.querySelector(".worktree-row .sync-note");
			return name.scrollWidth > name.clientWidth && mark.textContent === "upstream gone" && mark.scrollWidth <= mark.clientWidth && mark.getBoundingClientRect().right <= 320;
		})()`)).toBe(true);

		for (const [mergedName, value] of [["blue", "var(--tag-1)"], ["plain", null], ["purple", "var(--merged)"]] as const) {
			await engine.savePreferences({ mergedName });
			const want = value === null ? plain : await themed(value);
			await phone!.until(`getComputedStyle(document.querySelector(${JSON.stringify(`${item(pathOf(listed, "chore/ci-cache"))} .row-name`)})).color === ${JSON.stringify(want)}`, `the merged name took ${mergedName}`);
			expect(await colorOf("main")).toBe(plain);
		}
	});
});
