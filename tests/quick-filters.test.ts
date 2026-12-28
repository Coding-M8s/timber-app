import { describe, expect, test } from "bun:test";
import { UNSUPPORTED_LABEL_MESSAGE } from "../src/shared/issue-lists";
import type { SuggestedIssue } from "../src/shared/issue-search";
import { chooseQuickFilters, defaultLayout, forgetRepository, readLayout, sameLayout } from "../src/shared/layout";
import { type QuickFilters, filterIssues, hasQuickFilters, knowsBlocked, knowsLabels, labelChoices, noQuickFilters, personChoices, readQuickFilters, togglePerson } from "../src/shared/quick-filters";
import { describeLabelRead, describeShown, personTitle } from "../src/mainview/quick-filter-format";
import { type BoardView, type GoodRead, askedLabel, boardKey, boardView, emptyBoard, labelKey, labelRead, shownIssues, withRead, withReading } from "../src/mainview/store/issue-board";

const issue = (key: string, title: string, more: Partial<SuggestedIssue> = {}): SuggestedIssue => ({
	tracker: "github", key, url: `https://github.com/example/timber/issues/${key}`, title, status: { name: "Open", category: "open" }, assignee: null,
	worktree: null, pullRequests: [], assignedToMe: false, blockedBy: [], blocked: false, labels: [], projectStatus: null, milestone: "none", generatedBranch: null, ...more,
});

const ISSUES = [
	issue("41", "Look up GitHub issues by number", { assignee: "octo-sam", labels: ["bug", "Board"] }),
	issue("42", "Show the linked issue in the header", { labels: ["ui"], blocked: true, blockedBy: [{ key: "41", title: "Look up", url: "https://github.com/example/timber/issues/41" }] }),
	issue("44", "Explain why New arena is disabled", { assignee: "jo-park", labels: ["board", "blocked"], blocked: true }),
	issue("140", "Number the sessions", { assignee: "octo-sam" }),
];

const keys = (issues: readonly SuggestedIssue[]) => issues.map(one => one.key);
const filters = (change: Partial<QuickFilters>): QuickFilters => ({ ...noQuickFilters(), ...change });

describe("quick filters over the list read", () => {
	test("nothing set shows every issue", () => {
		expect(hasQuickFilters(noQuickFilters())).toBe(false);
		expect(hasQuickFilters(filters({ text: "   " }))).toBe(false);
		expect(keys(filterIssues(ISSUES, noQuickFilters()))).toEqual(["41", "42", "44", "140"]);
	});

	test("search matches any part of a key, with or without #, or every word of the title, case ignored", () => {
		expect(keys(filterIssues(ISSUES, filters({ text: "14" })))).toEqual(["140"]);
		expect(keys(filterIssues(ISSUES, filters({ text: "#4" })))).toEqual(["41", "42", "44", "140"]);
		expect(keys(filterIssues(ISSUES, filters({ text: "40" })))).toEqual(["140"]);
		expect(keys(filterIssues([issue("ABU-123", "Fix"), issue("ABU-9", "Fix 123 things")], filters({ text: "123" })))).toEqual(["ABU-123", "ABU-9"]);
		expect(keys(filterIssues([issue("ABU-123", "Fix")], filters({ text: "abu-12" })))).toEqual(["ABU-123"]);
		expect(keys(filterIssues(ISSUES, filters({ text: "HEADER show" })))).toEqual(["42"]);
		expect(keys(filterIssues(ISSUES, filters({ text: "number" })))).toEqual(["41", "140"]);
		expect(keys(filterIssues(ISSUES, filters({ text: "nothing like it" })))).toEqual([]);
	});

	test("a label matches without case, as the trackers match it; unknown labels never match", () => {
		expect(keys(filterIssues(ISSUES, filters({ label: "board" })))).toEqual(["41", "44"]);
		expect(keys(filterIssues([...ISSUES, issue("9", "Old", { labels: null })], filters({ label: "BOARD" })))).toEqual(["41", "44"]);
	});

	test("Blocked shows only the issues Timber says are blocked, by a blocker or the label", () => {
		expect(keys(filterIssues([...ISSUES, issue("9", "Unknown", { blocked: null })], filters({ blocked: true })))).toEqual(["42", "44"]);
	});

	test("people are or'd, with null for Unassigned, and every kind is and'ed", () => {
		expect(keys(filterIssues(ISSUES, filters({ people: ["octo-sam"] })))).toEqual(["41", "140"]);
		expect(keys(filterIssues(ISSUES, filters({ people: ["jo-park", null] })))).toEqual(["42", "44"]);
		expect(keys(filterIssues(ISSUES, filters({ people: ["octo-sam", null], label: "board" })))).toEqual(["41"]);
		expect(keys(filterIssues(ISSUES, filters({ people: ["jo-park", null], blocked: true, text: "explain" })))).toEqual(["44"]);
	});

	test("the label choices are each label once, spelled as it first shows, by name, and the chosen one when no issue has it", () => {
		expect(labelChoices(ISSUES, null)).toEqual(["blocked", "Board", "bug", "ui"]);
		expect(labelChoices(ISSUES, "gone")).toEqual(["blocked", "Board", "bug", "gone", "ui"]);
		// A remembered label spelled otherwise keeps its spelling, so the select shows it chosen.
		expect(labelChoices(ISSUES, "BUG")).toEqual(["blocked", "Board", "BUG", "ui"]);
		expect(labelChoices([], null)).toEqual([]);
	});

	test("the people are the assignees by name, and any chosen one no issue has now", () => {
		expect(personChoices(ISSUES, [])).toEqual(["jo-park", "octo-sam"]);
		expect(personChoices(ISSUES, ["ada", null])).toEqual(["ada", "jo-park", "octo-sam"]);
		expect(togglePerson(["ada", null], null)).toEqual(["ada"]);
		expect(togglePerson(["ada"], "bo")).toEqual(["ada", "bo"]);
	});

	test("labels and blocks are known unless every issue's is unknown, as from an older Timber", () => {
		expect(knowsLabels(ISSUES) && knowsBlocked(ISSUES)).toBe(true);
		const old = ISSUES.map(one => ({ ...one, labels: null, blocked: null }));
		expect(knowsLabels(old) || knowsBlocked(old)).toBe(false);
	});

	test("the words: a person's button, and how many show", () => {
		expect(personTitle("octo-sam")).toBe("Show issues assigned to octo-sam");
		expect(personTitle(null)).toBe("Show unassigned issues");
		expect(describeShown({ issues: ISSUES.slice(0, 2), total: 4, truncated: false })).toBe("Showing 2 of 4");
	});
});

describe("quick filters remembered per repository", () => {
	const set = filters({ text: "header", label: "ui", blocked: true, people: ["octo-sam", null] });

	test("are kept in the layout, read back, and forgotten with the repository", () => {
		const layout = chooseQuickFilters(defaultLayout(), "/work/timber", set);
		expect(layout.quickFilters).toEqual({ "/work/timber": set });
		expect(readLayout(JSON.parse(JSON.stringify(layout))).quickFilters).toEqual({ "/work/timber": set });
		expect(sameLayout(layout, readLayout(JSON.parse(JSON.stringify(layout))))).toBe(true);
		expect(sameLayout(layout, defaultLayout())).toBe(false);
		expect(chooseQuickFilters(layout, "/work/timber", set)).toBe(layout);
		expect(forgetRepository(layout, "/work/timber").quickFilters).toEqual({});
	});

	test("nothing set forgets the repository's entry", () => {
		const layout = chooseQuickFilters(defaultLayout(), "/work/timber", set);
		expect(chooseQuickFilters(layout, "/work/timber", noQuickFilters()).quickFilters).toEqual({});
		expect(chooseQuickFilters(defaultLayout(), "/work/timber", noQuickFilters())).toEqual(defaultLayout());
	});

	test("a part that cannot be read is left at its default, and nothing set is not remembered", () => {
		expect(readQuickFilters({ text: 7, label: "", blocked: "yes", people: ["ada", "ada", 3, null, null, " "] })).toEqual(filters({ people: ["ada", null] }));
		expect(readQuickFilters({ text: "x".repeat(201), label: "x".repeat(101) })).toBeNull();
		expect(readQuickFilters({})).toBeNull();
		expect(readQuickFilters([])).toBeNull();
		expect(readLayout({ quickFilters: { "": set, "/a": { blocked: true }, "/b": "all", "/c": {} } }).quickFilters).toEqual({ "/a": filters({ blocked: true }) });
	});
});

describe("the label asked of the tracker", () => {
	const open = (truncated: boolean, tracker: "github" | "jira" = "github"): { view: BoardView; board: ReturnType<typeof emptyBoard> } => {
		const trackers = { ok: true as const, available: [tracker], defaultTracker: tracker, githubRepository: "example/timber", githubProject: null };
		const board = withRead({ ...emptyBoard(), trackers }, boardKey(tracker, "open"), { result: { ok: true, outcome: "found", issues: ISSUES, truncated, sprint: null }, at: 1 });
		return { board, view: boardView(board, "open") };
	};

	test("is asked only on Open issues that were cut off, for a name Timber takes", () => {
		expect(askedLabel(open(true).view, filters({ label: "bug" }))).toBe("bug");
		expect(askedLabel(open(false).view, filters({ label: "bug" }))).toBeNull();
		expect(askedLabel(open(true).view, noQuickFilters())).toBeNull();
		expect(askedLabel(open(true).view, filters({ label: "a,b" }))).toBeNull();
		expect(askedLabel(open(true, "jira").view, filters({ label: "a,b" }))).toBe("a,b");
		const sprint = { ...open(true).view, list: "sprint" as const };
		expect(askedLabel(sprint, filters({ label: "bug" }))).toBeNull();
	});

	test("its read has a key of its own, apart from the list's, with the custom filters in it", () => {
		expect(labelKey("jira", { board: ["78", "77"], saved: [], milestone: null }, "bug")).toBe("jira open filters:77,78 label:bug");
		expect(labelKey("github", { board: [], saved: [], milestone: null }, "area: agents")).toBe("github open label:area: agents");
		const { board, view } = open(true);
		expect(labelRead(board, view, filters({ label: "bug" }))).toEqual({ label: "bug", key: "github open label:bug", latest: null, good: null, reading: false });
	});

	test("until it answers, and when it cannot, the label is matched among the issues read", () => {
		const { board, view } = open(true);
		const quick = filters({ label: "board" });
		const good = view.good as GoodRead;
		const waiting = labelRead(withReading(board, "github open label:board"), view, quick);
		expect(keys(shownIssues(good, waiting, quick).issues)).toEqual(["41", "44"]);
		expect(describeLabelRead(waiting, "github", 4)).toBe("Asking GitHub for every open issue labeled board. Until it answers, the label is matched among the 4 issues read.");
		const refused = labelRead(withRead(board, "github open label:board", { result: { ok: false, unsupported: true, message: UNSUPPORTED_LABEL_MESSAGE }, at: 2 }), view, quick);
		expect(keys(shownIssues(good, refused, quick).issues)).toEqual(["41", "44"]);
		expect(describeLabelRead(refused, "github", 4)).toBe(`${UNSUPPORTED_LABEL_MESSAGE} Until then, the label is matched among the 4 issues read.`);
		const failed = labelRead(withRead(board, "github open label:board", { result: { ok: true, outcome: "failed", reason: "offline", diagnostic: "No network." }, at: 2 }), view, quick);
		expect(describeLabelRead(failed, "github", 4)).toBe("GitHub did not list the issues labeled board, so the label is matched among the 4 issues read: No network.");
	});

	test("once it answers, its issues stand in for the list's, still under the other filters", () => {
		const { board, view } = open(true);
		const quick = filters({ label: "board", people: ["jo-park"] });
		const more = [...ISSUES, issue("300", "Past the cut", { labels: ["board"], assignee: "jo-park" })].filter(one => one.labels?.some(label => label.toLowerCase() === "board"));
		const answered = labelRead(withRead(board, "github open label:board", { result: { ok: true, outcome: "found", issues: more, truncated: false, sprint: null }, at: 2 }), view, quick);
		expect(shownIssues(view.good as GoodRead, answered, quick)).toMatchObject({ total: 4, truncated: false });
		expect(keys(shownIssues(view.good as GoodRead, answered, quick).issues)).toEqual(["44", "300"]);
		expect(describeLabelRead(answered, "github", 4)).toBeNull();
		const none = labelRead(withRead(board, "github open label:board", { result: { ok: true, outcome: "none" }, at: 2 }), view, quick);
		expect(shownIssues(view.good as GoodRead, none, quick).issues).toEqual([]);
	});
});
