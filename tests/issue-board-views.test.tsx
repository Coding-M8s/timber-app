import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";
import { chooseIssueView, defaultLayout, forgetRepository, readLayout, sameLayout } from "../src/shared/layout";
import { parseSettings, serializeSettings } from "../src/shared/settings";
import type { SuggestedIssue } from "../src/shared/issue-search";
import type { AllowedStatus } from "../src/shared/issue-statuses";
import type { IssueTrackers } from "../src/shared/issue-trackers";
import { CARD_LABEL_LIMIT, ROW_LABEL_LIMIT, describeSprintProgress, initialsOf, labelColor, moreLabelsName, projectColumns, projectIssueKey, shownIssueView, shownLabels, sprintProgress, issueStatusShown } from "../src/mainview/issue-view-format";
import { LabelChips } from "../src/mainview/components/IssueParts";

describe("the remembered Board or List in the layout", () => {
	test("is read, kept per repository, compared, and forgotten with the repository", () => {
		expect(readLayout({ issueViews: { "/a": "list", "/b": "table", "": "list", "/c": 7, "/d": "board" } }).issueViews).toEqual({ "/a": "list", "/d": "board" });
		expect(defaultLayout().issueViews).toEqual({});
		const chosen = chooseIssueView(defaultLayout(), "/a", "list");
		expect(chosen.issueViews).toEqual({ "/a": "list" });
		expect(chooseIssueView(chosen, "/a", "list")).toBe(chosen);
		expect(sameLayout(chosen, defaultLayout())).toBe(false);
		expect(sameLayout(chosen, chooseIssueView(defaultLayout(), "/a", "list"))).toBe(true);
		expect(forgetRepository(chosen, "/a").issueViews).toEqual({});
	});

	test("survives the settings file, and is left out of it until one is chosen", () => {
		const layout = chooseIssueView(defaultLayout(), "/work/timber", "board");
		expect(parseSettings(serializeSettings({ repositories: [], layout }))?.layout?.issueViews).toEqual({ "/work/timber": "board" });
		expect(serializeSettings({ repositories: [], layout: defaultLayout() })).not.toContain("issueViews");
	});
});

const issue = (key: string, change: Partial<SuggestedIssue> = {}): SuggestedIssue => ({
	tracker: "github", key, url: `https://github.com/example/timber/issues/${key}`, title: `Issue ${key}`, status: { name: "Open", category: "open" }, assignee: null,
	worktree: null, pullRequests: [], assignedToMe: false, blockedBy: [], blocked: false, labels: [], projectStatus: null, milestone: "none", generatedBranch: null, ...change,
});
const trackers = (githubProject: string | null): IssueTrackers => ({ ok: true, defaultTracker: "github", available: ["github", "jira"], githubRepository: "example/timber", githubProject });

describe("shownIssueView", () => {
	test("GitHub without a Project opens as a List, with one or on Jira and Linear as a Board, and a choice made wins", () => {
		expect(shownIssueView(undefined, "github", trackers(null))).toBe("list");
		expect(shownIssueView(undefined, "github", trackers("example/5"))).toBe("board");
		expect(shownIssueView(undefined, "jira", trackers(null))).toBe("board");
		expect(shownIssueView(undefined, "linear", trackers(null))).toBe("board");
		expect(shownIssueView(undefined, "github", undefined)).toBe("board");
		expect(shownIssueView("board", "github", trackers(null))).toBe("board");
		expect(shownIssueView("list", "jira", trackers(null))).toBe("list");
	});
});

describe("projectColumns", () => {
	const statuses: AllowedStatus[] = [{ name: "Todo", category: "open" }, { name: "In progress", category: "in-progress" }, { name: "In review", category: "in-progress" }, { name: "Done", category: "closed" }];

	test("one column per Status option in board order, empty ones too, each issue by its Project Status without case", () => {
		const columns = projectColumns([issue("1", { projectStatus: "Done" }), issue("2", { projectStatus: "in progress" }), issue("3", { projectStatus: "Todo" })], statuses);
		expect(columns.map(column => [column.label, column.issues.map(one => one.key)])).toEqual([["Todo", ["3"]], ["In progress", ["2"]], ["In review", []], ["Done", ["1"]]]);
	});

	test("issues with no Status, or one the Project no longer has, come first under No status, so none is left out", () => {
		const columns = projectColumns([issue("1", { projectStatus: null }), issue("2", { projectStatus: "Gone" }), issue("3", { projectStatus: "Done" })], statuses);
		expect(columns[0]).toMatchObject({ label: "No status" });
		expect(columns[0]!.issues.map(one => one.key)).toEqual(["1", "2"]);
		expect(columns.flatMap(column => column.issues)).toHaveLength(3);
		expect(projectColumns([issue("3", { projectStatus: "Done" })], statuses).map(column => column.label)).toEqual(["Todo", "In progress", "In review", "Done"]);
	});
});

describe("projectIssueKey", () => {
	test("an issue of this repository on the Project, since Timber looks a number up in the selected remote's repository", () => {
		const other = issue("9", { projectStatus: "Done", url: "https://github.com/other/tools/issues/9" });
		expect(projectIssueKey([issue("1"), other, issue("4", { projectStatus: "Todo" })], "example/timber")).toBe("4");
		expect(projectIssueKey([issue("4", { projectStatus: "Todo" })], "Example/Timber")).toBe("4");
		expect(projectIssueKey([issue("1"), other], "example/timber")).toBeNull();
		expect(projectIssueKey([issue("4", { projectStatus: "Todo" })], null)).toBeNull();
	});
});

describe("the parts of a card", () => {
	test("a label always has the same one of the theme's five tag colors, whatever its case", () => {
		for (const name of ["bug", "enhancement", "area: issues", "ui", "x"]) {
			expect(labelColor(name)).toBe(labelColor(name.toUpperCase()));
			expect([1, 2, 3, 4, 5]).toContain(labelColor(name));
		}
		expect(new Set(["bug", "enhancement", "area: issues", "ui", "docs", "blocked", "security", "proxy"].map(labelColor)).size).toBeGreaterThan(2);
	});

	test("initials: of two words their first letters, of one word its first two, in capitals", () => {
		expect(initialsOf("Alex Doe")).toBe("AD");
		expect(initialsOf("octo-sam")).toBe("OS");
		expect(initialsOf("bsebring")).toBe("BS");
		expect(initialsOf("Łukasz Żak")).toBe("ŁŻ");
		expect(initialsOf("j")).toBe("J");
		expect(initialsOf("  ")).toBe("?");
	});

	test("a card shows its first three labels and says how many more", () => {
		expect(shownLabels(["a", "b"])).toEqual({ shown: ["a", "b"], more: 0 });
		expect(shownLabels(["a", "b", "c", "d", "e"])).toEqual({ shown: ["a", "b", "c"], more: 2 });
		expect(shownLabels(null)).toEqual({ shown: [], more: 0 });
	});

	test("of ten labels a List row shows four and a card three, and at the cap or under there are no more (issue 765)", () => {
		const ten = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];
		expect(shownLabels(ten, ROW_LABEL_LIMIT)).toEqual({ shown: ["a", "b", "c", "d"], more: 6 });
		expect(shownLabels(ten, CARD_LABEL_LIMIT)).toEqual({ shown: ["a", "b", "c"], more: 7 });
		expect(shownLabels(ten.slice(0, 4), ROW_LABEL_LIMIT)).toEqual({ shown: ["a", "b", "c", "d"], more: 0 });
		expect(shownLabels(ten.slice(0, 3), CARD_LABEL_LIMIT)).toEqual({ shown: ["a", "b", "c"], more: 0 });
		expect(moreLabelsName(6)).toBe("Show 6 more labels");
		expect(moreLabelsName(1)).toBe("Show 1 more label");
	});

	test("labels past the cap are behind a \"+N more\" button named by its count, and the chips still name every label", () => {
		const ten = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];
		const markup = renderToStaticMarkup(<LabelChips labels={ten} limit={ROW_LABEL_LIMIT} />);
		expect(markup).toContain('<span class="label-chips" aria-label="Labels: a, b, c, d, e, f, g, h, i, j">');
		expect(markup.match(/class="label-chip"/g)?.length).toBe(4);
		expect(markup).toContain('<button type="button" class="label-chip label-chip-more" aria-expanded="false" aria-label="Show 6 more labels" title="e, f, g, h, i, j">+6 more</button>');
		// At the cap, or with no cap as in the details panel, every label shows and no button.
		expect(renderToStaticMarkup(<LabelChips labels={ten.slice(0, 4)} limit={ROW_LABEL_LIMIT} />)).not.toContain("<button");
		expect(renderToStaticMarkup(<LabelChips labels={ten} />)).not.toContain("<button");
	});

	test("the status shown is the Project's when the issue has one, colored by its option's category, else the tracker's", () => {
		const options = [{ name: "Todo", category: "open" as const }, { name: "In review", category: "in-progress" as const }, { name: "Done", category: "closed" as const }];
		expect(issueStatusShown(issue("1", { projectStatus: "in REVIEW" }), options)).toEqual({ name: "in REVIEW", category: "in-progress" });
		expect(issueStatusShown(issue("1", { projectStatus: "Done" }), options)).toEqual({ name: "Done", category: "closed" });
		// Options not read, or a Status the Project no longer has: the issue's own category.
		expect(issueStatusShown(issue("1", { projectStatus: "In review" }), null)).toEqual({ name: "In review", category: "open" });
		expect(issueStatusShown(issue("1", { projectStatus: "Gone" }), options)).toEqual({ name: "Gone", category: "open" });
		expect(issueStatusShown(issue("1"), options)).toEqual({ name: "Open", category: "open" });
	});
});

describe("sprint progress", () => {
	test("counts the done issues of those listed, and says so in words", () => {
		const issues = [issue("1", { status: { name: "Closed", category: "closed" } }), issue("2"), issue("3", { status: { name: "Doing", category: "in-progress" } })];
		expect(sprintProgress(issues, null)).toEqual({ done: 1, total: 3 });
		expect(describeSprintProgress({ done: 1, total: 3 }, false)).toBe("1 of 3 done");
		expect(describeSprintProgress({ done: 0, total: 50 }, true)).toBe("0 of 50+ done");
	});

	test("laid out by a Project, an issue is done when its Status is the last option, as its column says, even while GitHub has it open", () => {
		const options = [{ name: "Todo", category: "open" as const }, { name: "Done", category: "closed" as const }];
		const issues = [issue("1", { projectStatus: "Done" }), issue("2", { projectStatus: "Todo", status: { name: "Closed", category: "closed" } }), issue("3")];
		expect(sprintProgress(issues, options)).toEqual({ done: 1, total: 3 });
	});
});

const TIMBER = "/work/timber";
const settle = async () => {
	for (let round = 0; round < 8; round++) await Bun.sleep(0);
};
async function startedStore(engine = createMockEngine()) {
	const store = createAppStore(engine);
	store.start();
	await settle();
	return { store, engine };
}
const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);
/** The text of each of the Board's columns as drawn, by its accessible name. */
const columnsIn = (markup: string) => [...markup.matchAll(/<section class="board-column" aria-label="([^"]*)"/g)].map(match => match[1]);
/** Each column's status dot, by its accessible name: the category it stands for. */
const dotsIn = (markup: string) => [...markup.matchAll(/<section class="board-column" aria-label="([^"]*)"[^>]*><header class="board-column-head"><span class="board-column-dot ([a-z-]+)" aria-hidden="true"><\/span>/g)].map(match => `${match[1]}: ${match[2]}`);
const pressed = (markup: string) => /<button type="button" class="board-view-choice" aria-pressed="true">([^<]*)<\/button>/.exec(markup)?.[1] ?? null;

describe("the board's two views in the window", () => {
	test("GitHub without a Project opens as a List of rows with labels, initials, and each issue's actions; a choice is remembered", async () => {
		const { store } = await startedStore();
		store.openBoard(TIMBER);
		await settle();
		await store.pickBoardList(TIMBER, "open");
		await settle();
		let markup = render(store);
		expect(pressed(markup)).toBe("List");
		expect(markup).toContain('<table class="issue-table">');
		expect(markup).not.toContain('class="board-columns"');
		const row = [...markup.matchAll(/<tr class="issue-row">(?:(?!<\/tr>).)*<\/tr>/g)].map(match => match[0]).find(one => one.includes(">#41<"))!;
		expect(row).toContain("Look up GitHub issues by number");
		expect(row).toContain('<span class="label-chip-name">enhancement</span>');
		expect(row).toContain('<span class="label-chip-name">area: issues</span>');
		expect(row).toContain(`<span class="person-initials" title="octo-sam" style="--initials-tag:var(--tag-${labelColor("octo-sam")})" aria-hidden="true">OS</span>`);
		expect(row).toContain('<span class="issue-assignee-name">octo-sam</span>');
		expect(row).toContain("issue-card-worktree");
		// A row without a worktree has Start work, as a card does; a blocked one says why.
		const blocked = [...markup.matchAll(/<tr class="issue-row">(?:(?!<\/tr>).)*<\/tr>/g)].map(match => match[0]).find(one => one.includes(">#46<"))!;
		expect(blocked).toContain('class="issue-card-blocked" title="Blocked by #42">Blocked</span>');
		expect(blocked).toContain('class="issue-card-start issue-card-start-work" disabled=""');
		expect(blocked).toContain('<span class="issue-assignee unassigned">Unassigned</span>');

		store.pickBoardView(TIMBER, "board");
		expect(store.getState().layout.issueViews[TIMBER]).toBe("board");
		markup = render(store);
		expect(pressed(markup)).toBe("Board");
		expect(columnsIn(markup)).toEqual(["Open, 5"]);
		expect(markup).toContain('<span class="label-chip-name">ui</span>');
	});

	test("Jira opens as a Board, whose cards show their labels and their assignee's initials", async () => {
		const { store } = await startedStore();
		store.openBoard(TIMBER);
		await settle();
		await store.pickBoardTracker(TIMBER, "jira");
		await settle();
		const markup = render(store);
		expect(pressed(markup)).toBe("Board");
		// One column per status, by category, each with the dot of its category, so a card dropped on one moves there.
		expect(dotsIn(markup)).toEqual(["To Do, 2: open", "Selected for Dev, 1: open", "In Progress, 1: in-progress", "In Review, 1: in-progress", "Done, 1: closed", "Won&#x27;t Do, 1: closed"]);
		expect(markup).toContain('<span class="label-chips" aria-label="Labels: proxy, bug">');
		expect(markup).toContain(`<span class="person-initials" title="Alex Doe" style="--initials-tag:var(--tag-${labelColor("Alex Doe")})" aria-hidden="true">AD</span>`);
	});

	test("a sprint shows how much of it is done, as a bar and in words", async () => {
		const { store } = await startedStore();
		store.openBoard(TIMBER);
		await settle();
		await store.pickBoardTracker(TIMBER, "jira");
		await settle();
		const markup = render(store);
		expect(markup).toContain('role="progressbar" aria-label="Sprint progress" aria-valuemin="0" aria-valuemax="7" aria-valuenow="2" aria-valuetext="2 of 7 done"');
		expect(markup).toContain('<span class="board-progress-words">2 of 7 done</span>');
		await store.pickBoardList(TIMBER, "open");
		await settle();
		expect(render(store)).not.toContain("Sprint progress");
	});

	test("with a GitHub Project, the sprint opens as a Board whose columns are the Project's Status options, read once", async () => {
		const engine = createMockEngine();
		engine.setTimberConfig(TIMBER, { default_tracker: "github", github: { project: "example/5" } });
		const { store } = await startedStore(engine);
		store.openBoard(TIMBER);
		await settle();
		await store.pickBoardList(TIMBER, "sprint");
		await settle();
		const markup = render(store);
		expect(pressed(markup)).toBe("Board");
		expect(markup).toContain("Iteration 3, GitHub project iteration");
		// 42 has no Status on the Project.
		expect(columnsIn(markup)).toEqual(["No status, 1", "Todo, 0", "In progress, 1", "In review, 1", "Done, 1"]);
		// Each column's dot follows its option's category; No status has none.
		expect(dotsIn(markup)).toEqual(["No status, 1: none", "Todo, 0: open", "In progress, 1: in-progress", "In review, 1: in-progress", "Done, 1: closed"]);
		expect(engine.issueStatusReads()).toEqual([{ repository: TIMBER, tracker: "github", key: "41" }]);
		// The List shows each issue's Project Status.
		store.pickBoardView(TIMBER, "list");
		const list = render(store);
		expect(list).toContain('<span class="issue-card-status in-progress">In review</span>');
		// Read again only on Refresh.
		await store.pickBoardList(TIMBER, "my-sprint");
		await settle();
		expect(engine.issueStatusReads()).toHaveLength(1);
		await store.refreshBoard(TIMBER);
		await settle();
		expect(engine.issueStatusReads()).toHaveLength(2);
	});

	test("a Timber without __app-issue --details keeps Open and Done columns and says what it needs; the open list never asks", async () => {
		const engine = createMockEngine();
		engine.setTimberConfig(TIMBER, { default_tracker: "github", github: { project: "example/5" } });
		engine.setDetailsOption(false);
		const { store } = await startedStore(engine);
		store.openBoard(TIMBER);
		await settle();
		await store.pickBoardList(TIMBER, "sprint");
		await settle();
		const markup = render(store);
		expect(columnsIn(markup)).toEqual(["Open, 3", "Done, 1"]);
		expect(markup).toContain("Columns by the Project&#x27;s Status need a Timber built from its main branch, with timber __app-issue --details. The board shows Open and Done.");
		const reads = engine.issueStatusReads().length;
		await store.pickBoardList(TIMBER, "open");
		await settle();
		expect(engine.issueStatusReads()).toHaveLength(reads);
	});

	test("Project Status options that cannot be read keep Open and Done columns, with Timber's reason", async () => {
		const engine = createMockEngine();
		engine.setTimberConfig(TIMBER, { default_tracker: "github", github: { project: "example/5" } });
		engine.setIssueStatuses({ ok: true, outcome: "failed", reason: "forbidden", diagnostic: "The GitHub login needs the read:project scope." });
		const { store } = await startedStore(engine);
		store.openBoard(TIMBER);
		await settle();
		await store.pickBoardList(TIMBER, "sprint");
		await settle();
		const markup = render(store);
		expect(columnsIn(markup)).toEqual(["Open, 3", "Done, 1"]);
		expect(markup).toContain("Timber could not read the Project&#x27;s Status options, so the board shows Open and Done. The GitHub login needs the read:project scope.");
	});

	test("an older Timber's list, with no labels, shows no chips and still lists every issue", async () => {
		const engine = createMockEngine();
		engine.setAssignedOption(false);
		const { store } = await startedStore(engine);
		store.openBoard(TIMBER);
		await settle();
		await store.pickBoardList(TIMBER, "open");
		await settle();
		const markup = render(store);
		expect(markup).not.toContain("label-chip");
		expect(markup.match(/<tr class="issue-row">/g)?.length).toBe(5);
	});
});
