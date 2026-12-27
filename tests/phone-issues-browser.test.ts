import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { type PhoneBridge, type PhoneHandlers, startPhoneBridge } from "../src/bun/phone-bridge";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { RUN_GUARD_MS } from "../src/phone/run-guard";
import type { NewWorktreeRequest } from "../src/shared/model";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { otherReads } from "./support/phone";

/*
 * The issues board on the phone (issue 919), in headless Chrome: the phone page as it ships over the real bridge,
 * with the mock engine's sample issues behind it. Every screen of it sideways, in the demo, is in
 * ./phone-sideways-browser.test.ts.
 */

setDefaultTimeout(90_000);

const projectRoot = resolve(import.meta.dirname, "..");
const timber = sampleRepositories[0]!;
let root: string;
let pageFolder: string;
let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;
let created: NewWorktreeRequest[] = [];

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-issues-")));
	pageFolder = join(root, "page");
	await build({ configFile: join(projectRoot, "vite.phone.config.ts"), logLevel: "silent", build: { outDir: pageFolder, emptyOutDir: true } });
	mkdirSync(join(root, "store"));
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

afterEach(async () => {
	await phone?.close();
	phone = null;
	bridge?.stop();
	bridge = null;
});

const screen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);
const tap = (selector: string) => phone!.tap(selector);
const texts = (selector: string) => phone!.evaluate<string[]>(`[...document.querySelectorAll(${JSON.stringify(selector)})].map(each => each.textContent.trim())`);
const keys = () => phone!.evaluate<string[]>(`[...document.querySelectorAll("[data-screen=issues] [data-issue]")].map(each => each.dataset.issue)`);

/** Controls of the screen on top, or the sheet over it, that a finger would miss: less than 44px high or wide. */
const SMALL = `(() => {
	const top = document.querySelector("[data-sheet]") ?? document.querySelector("[data-screen=issue]") ?? document.querySelector("[data-screen]");
	return [...top.querySelectorAll("button:not(.settings-gear):not(.limits-open), select, input:not([type=checkbox]), a[href], .switch-row")]
		.filter(each => each.checkVisibility())
		.map(each => ({ name: each.className + " " + each.textContent.trim().slice(0, 20), box: each.getBoundingClientRect() }))
		.filter(({ box }) => box.height < 43.5 || box.width < 43.5)
		.map(({ name, box }) => name + " " + Math.round(box.width) + " by " + Math.round(box.height));
})()`;
const PAGE_MOVES = `(() => { const page = document.scrollingElement; return page.scrollHeight > innerHeight || page.scrollWidth > innerWidth; })()`;
async function fits(): Promise<void> {
	expect(await phone!.evaluate<string[]>(SMALL)).toEqual([]);
	expect(await phone!.evaluate<boolean>(PAGE_MOVES)).toBe(false);
}

/** The page, paired, on Workspace. */
async function openWorkspace(engine: ReturnType<typeof createMockEngine>): Promise<void> {
	created = [];
	const handlers: PhoneHandlers = {
		listTerminals: async () => [], ...otherReads,
		listRepositories: async () => structuredClone(sampleRepositories),
		readIssueTrackers: path => engine.readIssueTrackers(path),
		listIssues: request => engine.listIssues(request),
		readIssueDetails: request => engine.readIssueDetails(request),
		readIssueStatuses: request => engine.readIssueStatuses(request),
		readMoveSupport: ({ repository, tracker }) => engine.readMoveSupport(repository, tracker),
		updateIssue: ({ repository, key, update }) => engine.updateIssue(repository, key, update),
		newWorktree: async request => {
			created.push(request);
			return { outcome: "cancelled" };
		},
	};
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: 0, pageFolder, handlers, log: () => {},
		pairing: createPhonePairing({ file: join(root, "store", "phone.json"), desktopName: "Test desktop" }),
	});
	phone = await openPhonePage(bridge.newOffer().link);
	await screen("confirm");
	await tap(".button-main");
	await screen("workspace");
	await phone.until(`document.querySelector("[data-issues]")`, "the repository's Issues row showed");
}

/** The page, paired, on the issues of timber. */
async function openIssues(engine = createMockEngine()): Promise<ReturnType<typeof createMockEngine>> {
	await openWorkspace(engine);
	await tap(`[data-issues=${JSON.stringify(timber.path)}]`);
	await screen("issues");
	await phone!.until(`document.querySelector("[data-issue]")`, "the issues showed");
	return engine;
}

describe.skipIf(browserPath === null)("the issues of a repository on the phone", () => {
	test("one column shows at a time, the filters narrow it, and every control is big enough for a finger", async () => {
		const engine = createMockEngine();
		engine.setTimberConfig(timber.path, { default_tracker: "jira" });
		await openIssues(engine);
		expect(await keys()).toEqual(["TIM-91", "TIM-8"]);
		await fits();
		const column = await phone!.evaluate<string>(`[...document.querySelectorAll("[data-column]")].find(each => each.textContent.startsWith("In Review")).dataset.column`);
		await tap(`[data-column=${JSON.stringify(column)}]`);
		await phone!.until(`document.querySelector("[data-issue='TIM-88']")`, "the other column showed");
		expect(await keys()).toEqual(["TIM-88"]);
		expect(await phone!.evaluate<number>(`document.querySelectorAll("[role=tabpanel]").length`)).toBe(1);
		await tap("[data-action=filters]");
		await phone!.until(`document.querySelector("[data-sheet=issue-filters]")`, "the Filters sheet opened");
		await fits();
		await tap("[data-sheet] .chip[aria-label*='Sam Okafor']");
		await tap("[data-action=done]");
		await phone!.until(`!document.querySelector("[data-sheet]")`, "the Filters sheet closed");
		expect(await texts("[data-action=filters]")).toEqual(["Filters (1)"]);
		// The columns stay, with the counts of what matches.
		expect((await texts("[data-column]")).filter(each => !each.endsWith(" 0"))).toEqual(["Selected for Dev 1"]);
	});

	test("Start work opens New worktree with the issue named, Back returns to it, and Create asks for exactly that worktree", async () => {
		await openIssues();
		await tap("[data-issue='44']");
		await screen("issue");
		await phone!.until(`document.querySelector("[aria-label=Description]")`, "the issue was read");
		await fits();
		await tap("[data-action=start-work]");
		await screen("new-worktree");
		const NAME = "[data-field=name] input";
		expect(await phone!.evaluate<string>(`document.querySelector("${NAME}").value`)).toBe("github:44");
		expect(await phone!.evaluate<boolean>(`document.querySelector("[data-problem=name]") === null`)).toBe(true);
		expect(await phone!.evaluate<string>(`document.querySelector("[data-screen=new-worktree]").textContent`)).toContain("timber new");
		await tap("button[aria-label=Back]");
		await screen("issue");
		await tap("[data-action=start-work]");
		await screen("new-worktree");
		await tap("[data-action=create]");
		await phone!.until(`document.querySelector("[data-screen=new-worktree]").textContent.includes("cancelled")`, "the desktop answered");
		expect(created).toEqual([{ repository: timber.path, name: "github:44", base: null }]);
		// Left by a worktree instead of Back, the next visit starts at the list.
		await tap("button[aria-label=Back]");
		await screen("issue");
		await tap("[data-screen=issue] button[aria-label=Back]");
		await phone!.until(`!document.querySelector("[data-screen=issue]")`, "the issue closed");
		await tap("[data-issue='41']");
		await screen("issue");
		await tap("[data-action=open-worktree]");
		await screen("worktree");
		await tap("button[aria-label='Back to Workspace']");
		await screen("workspace");
		await tap(`[data-issues=${JSON.stringify(timber.path)}]`);
		await screen("issues");
		expect(await phone!.evaluate<boolean>(`document.querySelector("[data-screen=issue]") === null`)).toBe(true);
	});

	test("an issue moves by its sheet, back closes what is on top, and the list is where it was", async () => {
		const engine = createMockEngine();
		engine.setTimberConfig(timber.path, { default_tracker: "jira" });
		await openIssues(engine);
		await tap("[data-issue='TIM-91']");
		await screen("issue");
		// A Jira issue's Start work names it with its tracker, which New worktree takes.
		await tap("[data-action=start-work]");
		await screen("new-worktree");
		expect(await phone!.evaluate(`[document.querySelector("[data-field=name] input").value, document.querySelector("[data-problem=name]"), document.querySelector("[data-action=create]").disabled]`)).toEqual(["jira:TIM-91", null, false]);
		await tap("button[aria-label=Back]");
		await screen("issue");
		await tap("[data-action=move]");
		await phone!.until(`document.querySelector("[data-action-row='In Progress']:not(:disabled)")`, "the statuses were read");
		await fits();
		await phone!.evaluate("history.back()");
		await phone!.until(`!document.querySelector("[data-sheet]")`, "back closed the sheet");
		expect(await phone!.evaluate<boolean>(`document.querySelector("[data-screen=issue]") !== null`)).toBe(true);
		await tap("[data-action=move]");
		await phone!.until(`document.querySelector("[data-action-row='In Progress']:not(:disabled)")`, "the statuses were read again");
		await tap("[data-action-row='In Progress']");
		await phone!.until(`document.querySelector("[data-sheet=issue-move]")`, "the command showed");
		expect((await texts("[data-commands=sheet]"))[0]).toContain("TIM-91");
		// Run takes no tap in its first moments (run-guard.ts).
		await Bun.sleep(RUN_GUARD_MS + 100);
		await tap("[data-action=run]");
		await phone!.until(`document.querySelector(".issue-note")?.textContent === "Moved TIM-91 to In Progress."`, "the move was said");
		expect(engine.issueMoves()).toEqual([{ repository: timber.path, key: "TIM-91", update: { tracker: "jira", status: "In Progress", anyDirection: true } }]);
		await phone!.until(`!document.querySelector("[data-sheet]")`, "the sheet closed");
		await tap("[data-screen=issue] button[aria-label=Back]");
		await phone!.until(`!document.querySelector("[data-screen=issue]")`, "the issue closed");
		expect(await keys()).toEqual(["TIM-8"]);
	});

	test("an open repository has an Issues row before its worktrees, upright and narrow, a folded one has none, and the header is main's own", async () => {
		await openWorkspace(createMockEngine());
		const fold = `section[data-repository="${timber.path}"] .repository-fold`;
		const inTimber = JSON.stringify(`section[data-repository="${timber.path}"]`).slice(1, -1);
		const row = () => phone!.evaluate<{ first: boolean; name: string; label: string; width: number; height: number; inHeader: boolean } | null>(`(() => {
			const row = document.querySelector("${inTimber} [data-repository-row=issues]");
			if (row === null) return null;
			const box = row.getBoundingClientRect();
			return {
				// Under the header and its notes, and just before the first worktree.
				first: document.querySelector("${inTimber} [data-worktree-path]").previousElementSibling === row,
				name: row.querySelector(".row-name").textContent,
				label: row.getAttribute("aria-label"),
				width: box.width,
				height: box.height,
				inHeader: document.querySelector("${inTimber} .repository-head [data-issues]") !== null,
			};
		})()`);
		for (const pixels of [320, 390]) {
			await phone!.resize(pixels);
			await phone!.until(`window.innerWidth === ${pixels}`, `the page was ${pixels}px wide`);
			const shown = await row();
			expect(shown).toMatchObject({ first: true, name: "Issues", label: "Issues of timber", width: pixels, inHeader: false });
			expect(shown!.height).toBeGreaterThanOrEqual(44);
			expect(await phone!.evaluate<boolean>(PAGE_MOVES)).toBe(false);
		}
		await tap(fold);
		await phone!.until(`document.querySelector(${JSON.stringify(fold)}).getAttribute("aria-expanded") === "false"`, "the repository folded");
		expect(await row()).toBeNull();
		await tap(fold);
		await phone!.until(`document.querySelector(${JSON.stringify(fold)}).getAttribute("aria-expanded") === "true"`, "the repository opened");
		await tap(`[data-issues=${JSON.stringify(timber.path)}]`);
		await screen("issues");
		await phone!.until(`document.querySelector("[data-issue]")`, "the issues showed");
	});

	test("of 500 issues in one column, the rows off screen are not laid out, and the list keeps its place under an open issue", async () => {
		const engine = createMockEngine();
		const big = engine.sampleBigSprint(500);
		if (!big.ok || big.outcome !== "found") throw new Error("no big sprint");
		engine.setTimberConfig(timber.path, { default_tracker: "jira" });
		engine.setIssueList({ ...big, issues: big.issues.map(issue => ({ ...issue, status: { name: "To Do", category: "open" } })) });
		await openIssues(engine);
		expect(await keys()).toHaveLength(500);
		expect(await phone!.evaluate<string[]>(`[...new Set([...document.querySelectorAll("[data-issue]")].map(each => getComputedStyle(each).contentVisibility))]`)).toEqual(["auto"]);
		const drawn = () => phone!.evaluate<number>(`[...document.querySelectorAll("[data-issue] .issue-row-title")].filter(each => each.checkVisibility({ contentVisibilityAuto: true })).length`);
		expect(await drawn()).toBeLessThan(100);
		await phone!.evaluate(`document.querySelector("[data-issue='TIM-700']").scrollIntoView({ block: "center" })`);
		await phone!.until(`document.querySelector("[data-issue='TIM-700'] .issue-row-title").checkVisibility({ contentVisibilityAuto: true })`, "the row was drawn");
		await tap("[data-issue='TIM-700']");
		await screen("issue");
		await tap("[data-screen=issue] button[aria-label=Back]");
		await phone!.until(`!document.querySelector("[data-screen=issue]")`, "the issue closed");
		expect(await phone!.evaluate<boolean>(`(() => { const box = document.querySelector("[data-issue='TIM-700']").getBoundingClientRect(); return box.top >= 0 && box.bottom <= innerHeight; })()`)).toBe(true);
		expect(await phone!.evaluate<boolean>(PAGE_MOVES)).toBe(false);
	});
});
