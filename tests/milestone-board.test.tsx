import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine } from "../src/mainview/engine/mock";
import { describeListCommand } from "../src/mainview/issue-board-format";
import { MILESTONE_TEXT, describeGoneMilestone, describeIssueMilestone, describeMilestoneChoice, describeMilestonesNotRead, emptyInMilestone } from "../src/mainview/milestone-format";
import { boardKey, boardView, emptyBoard, isMilestoneGone, listsToRead, milestoneMenu, milestonesKey, shownMilestone, withMilestones, withReading } from "../src/mainview/store/issue-board";
import { createAppStore } from "../src/mainview/store/store";
import { type MilestonesResult, UNSUPPORTED_MILESTONES_MESSAGE } from "../src/shared/issue-milestones";
import type { PickedMilestone } from "../src/shared/layout";

/**
 * The issues board's Milestone filter (issue 636): the board's model, the
 * words, and the board on the mock engine, whose GitHub samples have v0.3
 * (41, 42, 44, and the closed 7), v0.4 (46), and 45 in none.
 */

const TIMBER = "/work/timber";

const settle = async () => {
	for (let round = 0; round < 8; round++) await Bun.sleep(0);
};

async function githubBoard(engine = createMockEngine()) {
	const store = createAppStore(engine);
	store.start();
	await settle();
	store.openBoard(TIMBER);
	await settle();
	await store.pickBoardTracker(TIMBER, "github");
	await store.pickBoardList(TIMBER, "open");
	await settle();
	return { store, engine };
}

const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);
const unescape = (text: string) => text.replaceAll("&quot;", "\"").replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
const keysIn = (markup: string) => [...markup.matchAll(/<span class="issue-card-key">([^<]*)<\/span>/g)].map(match => match[1]);
const selectIn = (markup: string) => /<label class="quick-milestone"[^>]*>.*?<\/label>/s.exec(markup)?.[0] ?? null;
const optionsIn = (select: string) => [...select.matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map(match => unescape(match[1]!));
const V03: PickedMilestone = { tracker: "github", id: "3", name: "v0.3" };

const found = (milestones: { id: string; name: string; openIssues?: number | null }[], truncated = false): MilestonesResult => ({
	ok: true, outcome: "found", truncated, milestones: milestones.map(one => ({ dueOn: null, openIssues: null, ...one })),
});
const github = () => ({ ...emptyBoard(), trackers: { ok: true as const, available: ["github" as const, "jira" as const], defaultTracker: "github" as const, githubRepository: "example/timber", githubProject: null } });

describe("the board's model with a milestone", () => {
	test("the milestone is part of a list's key, and the label's read under it", () => {
		expect(boardKey("github", "open", { board: [], saved: [], milestone: "3" })).toBe("github open milestone:3");
		expect(boardKey("github", "open", { board: [], saved: [], milestone: "none" })).not.toBe(boardKey("github", "open"));
	});

	test("a pick applies only on its tracker, once that tracker's milestones were read, and not when they are not offered", () => {
		const board = github();
		expect(shownMilestone(board, "github", V03)).toBeNull();
		const read = withMilestones(board, "github", found([{ id: "3", name: "v0.3 renamed" }]));
		expect(shownMilestone(read, "github", V03)).toEqual({ id: "3", name: "v0.3 renamed" });
		expect(shownMilestone(read, "jira", V03)).toBeNull();
		expect(shownMilestone(withMilestones(board, "github", { ok: true, outcome: "failed", reason: "offline", diagnostic: "No network." }), "github", V03)).toEqual({ id: "3", name: "v0.3" });
		expect(shownMilestone(withMilestones(board, "github", { ok: false, unsupported: true, message: UNSUPPORTED_MILESTONES_MESSAGE }), "github", V03)).toBeNull();
		expect(shownMilestone(withMilestones(board, "github", { ok: true, outcome: "failed", reason: "not-configured", diagnostic: "No team." }), "github", V03)).toBeNull();
		expect(boardView(read, "open", [], [], V03).milestone).toEqual({ id: "3", name: "v0.3 renamed" });
		expect(listsToRead(read, "open", [], [], V03)).toEqual([{ list: "open", filters: { board: [], saved: [], milestone: "3" } }]);
	});

	test("a pick is gone only when a whole list of its tracker leaves it out; none is never gone", () => {
		const board = github();
		const without = withMilestones(board, "github", found([{ id: "4", name: "v0.4" }]));
		expect(isMilestoneGone(without, V03)).toBe(true);
		expect(isMilestoneGone(without, { tracker: "github", id: "none", name: "No milestone" })).toBe(false);
		expect(isMilestoneGone(withMilestones(board, "github", found([{ id: "4", name: "v0.4" }], true)), V03)).toBe(false);
		expect(isMilestoneGone(withMilestones(board, "github", { ok: true, outcome: "failed", reason: "offline", diagnostic: "" }), V03)).toBe(false);
		expect(isMilestoneGone(without, undefined)).toBe(false);
	});

	test("the select offers what was found, keeps the pick while reading or after a failure, and says when it cannot offer any", () => {
		const board = github();
		expect(milestoneMenu(withReading(board, milestonesKey("github")), "github", V03)).toEqual({ kind: "choices", choices: [{ id: "3", name: "v0.3", openIssues: null }], state: "reading", reason: "" });
		const read = withMilestones(board, "github", found([{ id: "3", name: "v0.3", openIssues: 3 }]));
		expect(milestoneMenu(read, "github", undefined)).toEqual({ kind: "choices", choices: [{ id: "3", name: "v0.3", openIssues: 3 }], state: "found", reason: "" });
		const failedLater = withMilestones(read, "github", { ok: true, outcome: "failed", reason: "offline", diagnostic: "No network." });
		expect(milestoneMenu(failedLater, "github", undefined)).toMatchObject({ kind: "choices", state: "found", choices: [{ id: "3" }] });
		expect(milestoneMenu(withMilestones(board, "github", { ok: true, outcome: "failed", reason: "offline", diagnostic: "No network." }), "github", undefined)).toEqual({ kind: "choices", choices: [], state: "failed", reason: "No network." });
		expect(milestoneMenu(withMilestones(board, "github", { ok: false, unsupported: true, message: UNSUPPORTED_MILESTONES_MESSAGE }), "github", V03)).toEqual({ kind: "unsupported", message: UNSUPPORTED_MILESTONES_MESSAGE });
		expect(milestoneMenu(withMilestones(board, "linear", { ok: true, outcome: "failed", reason: "not-configured", diagnostic: "No Linear team is configured." }), "linear", undefined)).toEqual({ kind: "not-set-up", reason: "No Linear team is configured." });
	});

	test("the select leaves out milestones with no open issue, unless picked, and keeps those the tracker did not count", () => {
		const read = withMilestones(github(), "github", found([{ id: "3", name: "v0.3", openIssues: 2 }, { id: "5", name: "v0.5", openIssues: 0 }, { id: "6", name: "v0.6", openIssues: null }]));
		expect(milestoneMenu(read, "github", undefined)).toMatchObject({ choices: [{ id: "3" }, { id: "6" }] });
		expect(milestoneMenu(read, "github", { tracker: "github", id: "5", name: "v0.5" })).toMatchObject({ choices: [{ id: "3" }, { id: "5", openIssues: 0 }, { id: "6" }] });
		// Left out of the select is not gone: the pick stays, and the board shows its empty list.
		expect(isMilestoneGone(read, { tracker: "github", id: "5", name: "v0.5" })).toBe(false);
	});
});

describe("the words of the Milestone filter", () => {
	test("a choice with its open count, the gone hint, the failed read, an empty list, and an issue's milestone", () => {
		expect(describeMilestoneChoice({ id: "3", name: "v0.3", openIssues: 3 })).toBe("v0.3 (3 open)");
		expect(describeMilestoneChoice({ id: "3", name: "v0.3", openIssues: null })).toBe("v0.3");
		expect(describeGoneMilestone("v0.3")).toBe("“v0.3” is no longer an open milestone, so the board shows all milestones.");
		expect(describeMilestonesNotRead("No network.")).toBe("Timber could not read the milestones. No network.");
		expect(emptyInMilestone({ id: "3", name: "v0.3" }).title).toBe("No issues in v0.3");
		expect(emptyInMilestone({ id: "none", name: "No milestone" }).title).toBe("No issues without a milestone");
		expect(describeIssueMilestone({ id: "3", name: "v0.3" })).toBe("v0.3");
		expect(describeIssueMilestone("none")).toBe("No milestone");
		expect(describeIssueMilestone(null)).toBe("");
	});

	test("the list command shows --milestone", () => {
		expect(describeListCommand("open", "github", [], [], "3")).toBe("timber __app-issues open --tracker github --limit 50 --milestone 3");
	});
});

describe("the board on the mock engine", () => {
	test("the select comes after Label, with All milestones, each open milestone and its count, and No milestone", async () => {
		const { store, engine } = await githubBoard();
		const markup = render(store);
		const select = selectIn(markup)!;
		expect(optionsIn(select)).toEqual([MILESTONE_TEXT.all, "v0.3 (3 open)", "v0.4 (1 open)", MILESTONE_TEXT.none]);
		expect(markup.indexOf("quick-milestone")).toBeGreaterThan(markup.indexOf("quick-label"));
		expect(engine.milestoneReads()).toContain("github");
	});

	test("a pick reads the list with --milestone, is remembered for the repository, and Clear filters clears it", async () => {
		const { store, engine } = await githubBoard();
		await store.pickBoardMilestone(TIMBER, V03);
		await settle();
		expect(engine.issueListReads().at(-1)).toEqual({ repository: TIMBER, list: "open", tracker: "github", milestone: "3" });
		expect(store.getState().layout.issueMilestones[TIMBER]).toEqual(V03);
		let markup = render(store);
		expect(keysIn(markup)).toEqual(["#41", "#42", "#44"]);
		expect(markup).toContain("quick-clear");
		await store.pickBoardMilestone(TIMBER, { tracker: "github", id: "none", name: "No milestone" });
		await settle();
		expect(keysIn(render(store))).toEqual(["#45"]);
		await store.pickBoardMilestone(TIMBER, null);
		await settle();
		markup = render(store);
		expect(store.getState().layout.issueMilestones[TIMBER]).toBeUndefined();
		expect(engine.issueListReads().at(-1)).toEqual({ repository: TIMBER, list: "open", tracker: "github" });
		expect(markup).not.toContain("quick-clear");
	});

	test("the select stays while the narrowed list is read, and when that read failed, so the pick can be changed or cleared", async () => {
		const { store, engine } = await githubBoard();
		engine.setIssueListDelay(30);
		const picking = store.pickBoardMilestone(TIMBER, V03);
		await Bun.sleep(5);
		expect(selectIn(render(store))).not.toBeNull();
		await picking;
		engine.setIssueListDelay(0);
		engine.setIssueList({ ok: true, outcome: "failed", reason: "offline", diagnostic: "GitHub could not be reached." }, "open");
		const fresh = createAppStore(engine);
		fresh.start();
		await settle();
		fresh.openBoard(TIMBER);
		await settle();
		const markup = render(fresh);
		expect(markup).toContain("GitHub could not be reached.");
		const select = selectIn(markup)!;
		expect(select).toContain('<option value="3" selected="">v0.3 (3 open)</option>');
		expect(markup).toContain("quick-clear");
	});

	test("a pick narrows every list, and an empty one says so", async () => {
		const { store } = await githubBoard();
		await store.pickBoardMilestone(TIMBER, { tracker: "github", id: "4", name: "v0.4" });
		await store.pickBoardList(TIMBER, "sprint");
		await settle();
		expect(unescape(render(store))).toContain("No issues in v0.4");
	});

	test("a remembered pick is applied after the milestones are read when the board opens, and the list is read once, with it", async () => {
		const { store, engine } = await githubBoard();
		await store.pickBoardMilestone(TIMBER, V03);
		const again = createAppStore(engine);
		again.start();
		await settle();
		const reads = engine.issueListReads().length;
		again.openBoard(TIMBER);
		await settle();
		const after = engine.issueListReads().slice(reads).filter(read => read.list === "open");
		expect(after).toEqual([{ repository: TIMBER, list: "open", tracker: "github", milestone: "3" }]);
	});

	test("a milestone no longer open drops out with a hint naming it, until another is picked", async () => {
		const { store, engine } = await githubBoard();
		await store.pickBoardMilestone(TIMBER, V03);
		engine.setMilestones(found([{ id: "4", name: "v0.4", openIssues: 1 }]));
		await store.refreshBoard(TIMBER);
		await settle();
		const markup = unescape(render(store));
		expect(store.getState().layout.issueMilestones[TIMBER]).toBeUndefined();
		expect(markup).toContain(`<p class="board-hint">${describeGoneMilestone("v0.3")}</p>`);
		expect(engine.issueListReads().at(-1)).toEqual({ repository: TIMBER, list: "open", tracker: "github" });
		await store.pickBoardMilestone(TIMBER, { tracker: "github", id: "4", name: "v0.4" });
		await settle();
		expect(unescape(render(store))).not.toContain(describeGoneMilestone("v0.3"));
	});

	test("a pick on one tracker does not narrow another", async () => {
		const { store, engine } = await githubBoard();
		await store.pickBoardMilestone(TIMBER, V03);
		await store.pickBoardTracker(TIMBER, "jira");
		await settle();
		const jiraReads = engine.issueListReads().filter(read => read.tracker === "jira");
		expect(jiraReads.length).toBeGreaterThan(0);
		expect(jiraReads.every(read => read.milestone === undefined)).toBe(true);
		expect(optionsIn(selectIn(render(store))!)).toEqual([MILESTONE_TEXT.all, "1.2 (4 open)", "1.3 (1 open)", MILESTONE_TEXT.none]);
	});

	test("a Timber without milestones is never sent --milestone, and the select says what it needs", async () => {
		const engine = createMockEngine();
		engine.setMilestoneOption(false);
		const { store } = await githubBoard(engine);
		await store.pickBoardMilestone(TIMBER, V03);
		await settle();
		expect(engine.issueListReads().every(read => read.milestone === undefined)).toBe(true);
		const select = selectIn(render(store))!;
		expect(select).toContain("disabled");
		expect(optionsIn(select)).toEqual([MILESTONE_TEXT.unsupported]);
		expect(unescape(select)).toContain(`title="${UNSUPPORTED_MILESTONES_MESSAGE}"`);
		// Kept, so it applies once a Timber with milestones is found.
		expect(store.getState().layout.issueMilestones[TIMBER]).toEqual(V03);
	});

	test("a tracker with no milestones set up, as Linear without a team, says so with Timber's reason", async () => {
		const engine = createMockEngine();
		engine.setMilestones({ ok: true, outcome: "failed", reason: "not-configured", diagnostic: "No Linear team is configured. Set [linear].team to a team key." });
		const { store } = await githubBoard(engine);
		const select = selectIn(render(store))!;
		expect(select).toContain("disabled");
		expect(optionsIn(select)).toEqual([MILESTONE_TEXT.notSetUp]);
		expect(select).toContain('title="No Linear team is configured. Set [linear].team to a team key."');
	});

	test("milestones that could not be read keep the pick, which still applies; a first read that failed says why", async () => {
		const { store, engine } = await githubBoard();
		await store.pickBoardMilestone(TIMBER, V03);
		engine.setMilestones({ ok: true, outcome: "failed", reason: "offline", diagnostic: "GitHub could not be reached." });
		await store.refreshBoard(TIMBER);
		await settle();
		// The milestones found before stay on offer.
		expect(optionsIn(selectIn(render(store))!)).toContain("v0.3 (3 open)");
		expect(engine.issueListReads().at(-1)).toMatchObject({ list: "open", milestone: "3" });
		const fresh = createAppStore(engine);
		fresh.start();
		await settle();
		fresh.openBoard(TIMBER);
		await settle();
		const markup = unescape(render(fresh));
		expect(markup).toContain(`<p class="board-hint">${describeMilestonesNotRead("GitHub could not be reached.")}</p>`);
		expect(optionsIn(selectIn(markup)!)).toEqual([MILESTONE_TEXT.all, "v0.3", MILESTONE_TEXT.none]);
		expect(engine.issueListReads().at(-1)).toMatchObject({ list: "open", milestone: "3" });
	});

	test("cards show an issue's milestone, and the List has Priority and Milestone columns before Labels", async () => {
		const { store } = await githubBoard();
		store.pickBoardView(TIMBER, "board");
		let markup = render(store);
		expect(markup).toContain('<span class="issue-milestone-name">v0.3</span>');
		// A card in none says nothing about it.
		expect(markup).not.toContain('class="issue-milestone none"');
		store.pickBoardView(TIMBER, "list");
		markup = render(store);
		const headings = [...markup.matchAll(/<th scope="col">([^<]*)<\/th>/g)].map(match => match[1]);
		expect(headings).toEqual(["Issue", "Title", "Status", "Assignee", "Priority", "Milestone", "Labels"]);
		expect(markup).toContain('class="issue-milestone none"');
	});
});
