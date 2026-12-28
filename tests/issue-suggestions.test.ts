import { describe, expect, test } from "bun:test";
import { SUGGEST_DEBOUNCE_MS, createIssueSuggestions, listedHere, pickableHere, pickedName, searchText, suggestionHint, suggestionTracker } from "../src/mainview/components/worktree-modes/issue-suggestions";
import { OPENING_READ_HINT, type Preload, type PreloadedList, preloadNote } from "../src/mainview/components/worktree-modes/issue-preload";
import type { IssueListResult } from "../src/shared/issue-lists";
import type { IssueSearchRequest, IssueSearchResult, SuggestedIssue } from "../src/shared/issue-search";
import type { IssueTracker } from "../src/shared/model";
import { manualClock } from "./support/clock";

const settle = () => Bun.sleep(0);

const issue = (key: string, worktree: SuggestedIssue["worktree"] = null): SuggestedIssue => ({
	tracker: "jira", key, url: `https://example.atlassian.net/browse/${key}`, title: `Title of ${key}`, status: { name: "To Do", category: "open" }, assignee: null, worktree, pullRequests: [], assignedToMe: false, blockedBy: [], blocked: false, labels: [], projectStatus: null, milestone: "none", generatedBranch: null,
});
const found = (...keys: string[]): IssueSearchResult => ({ ok: true, outcome: "found", issues: keys.map(key => issue(key)), truncated: false });

/** A search the test answers by hand, one request at a time. */
function handSearch() {
	const asked: { request: IssueSearchRequest; answer: (result: IssueSearchResult) => Promise<void> }[] = [];
	const search = (request: IssueSearchRequest) => new Promise<IssueSearchResult>(resolve => {
		asked.push({ request, answer: async result => (resolve(result), await settle()) });
	});
	return { search, asked, texts: () => asked.map(entry => entry.request.text) };
}

function setUp() {
	const clock = manualClock();
	const hand = handSearch();
	const suggestions = createIssueSuggestions({ search: hand.search, repository: "/work/timber", schedule: clock.schedule });
	return { clock, hand, suggestions, state: () => suggestions.getState() };
}

describe("which tracker and which text", () => {
	test("the picked tracker, else the default, else the only one set up", () => {
		expect(suggestionTracker({ ok: true, defaultTracker: "github", available: ["github", "jira"], githubRepository: "example/timber", githubProject: null }, "jira")).toBe("jira");
		expect(suggestionTracker({ ok: true, defaultTracker: "jira", available: ["github", "jira"], githubRepository: "example/timber", githubProject: null }, null)).toBe("jira");
		expect(suggestionTracker({ ok: true, defaultTracker: null, available: ["github"], githubRepository: "example/timber", githubProject: null }, null)).toBe("github");
		expect(suggestionTracker({ ok: true, defaultTracker: null, available: ["github", "jira"], githubRepository: "example/timber", githubProject: null }, null)).toBeNull();
		expect(suggestionTracker({ ok: false, message: "unreadable" }, null)).toBeNull();
		expect(suggestionTracker(undefined, null)).toBeNull();
	});

	test("a name already naming a tracker, an empty one, or a long one is not searched", () => {
		expect(searchText("  ENG-4 ")).toBe("ENG-4");
		expect(searchText("fix login")).toBe("fix login");
		expect(searchText("jira:ENG-4")).toBeNull();
		expect(searchText("GitHub:12")).toBeNull();
		expect(searchText("   ")).toBeNull();
		expect(searchText("a".repeat(201))).toBeNull();
	});

	test("a pick fills the issue with its tracker", () => {
		expect(pickedName({ tracker: "jira", key: "ENG-42" })).toBe("jira:ENG-42");
		expect(pickedName({ tracker: "github", key: "161" })).toBe("github:161");
	});
});

describe("searching while typing", () => {
	test("no search starts for each key press: only once typing pauses, for the latest text", async () => {
		const { clock, hand, suggestions, state } = setUp();
		for (const name of ["E", "EN", "ENG", "ENG-", "ENG-4"]) {
			suggestions.type(name, "jira");
			clock.advance(SUGGEST_DEBOUNCE_MS - 50);
		}
		expect(hand.texts()).toEqual([]);
		expect(state().searching).toBe(true);
		clock.advance(50);
		expect(hand.asked.map(entry => entry.request)).toEqual([{ repository: "/work/timber", tracker: "jira", text: "ENG-4" }]);
		await hand.asked[0]!.answer(found("ENG-4", "ENG-40"));
		expect(state()).toMatchObject({ open: true, highlighted: -1, searching: false, hint: null });
		expect(state().issues.map(entry => entry.key)).toEqual(["ENG-4", "ENG-40"]);
	});

	test("one search runs at a time, only the latest text waits, and an older answer never replaces a newer one", async () => {
		const { clock, hand, suggestions, state } = setUp();
		suggestions.type("ENG", "jira");
		clock.advance(SUGGEST_DEBOUNCE_MS);
		for (const name of ["ENG-1", "ENG-12"]) {
			suggestions.type(name, "jira");
			clock.advance(SUGGEST_DEBOUNCE_MS);
		}
		// "ENG" is still running, so "ENG-1" and "ENG-12" did not start, and only "ENG-12" waits.
		expect(hand.texts()).toEqual(["ENG"]);
		await hand.asked[0]!.answer(found("ENG-1", "ENG-2"));
		expect(state().issues).toEqual([]);
		expect(hand.texts()).toEqual(["ENG", "ENG-12"]);
		await hand.asked[1]!.answer(found("ENG-12"));
		expect(state().issues.map(entry => entry.key)).toEqual(["ENG-12"]);
	});

	test("the same text again, such as with a space after it, keeps its waiting search", () => {
		const { clock, hand, suggestions } = setUp();
		suggestions.type("log", "jira");
		suggestions.type("log ", "jira");
		clock.advance(SUGGEST_DEBOUNCE_MS);
		expect(hand.texts()).toEqual(["log"]);
	});

	test("typing back to an earlier text shows its kept list at once, with no search", async () => {
		const { clock, hand, suggestions, state } = setUp();
		suggestions.type("ENG", "jira");
		clock.advance(SUGGEST_DEBOUNCE_MS);
		await hand.asked[0]!.answer(found("ENG-1"));
		suggestions.type("ENG-9", "jira");
		clock.advance(SUGGEST_DEBOUNCE_MS);
		await hand.asked[1]!.answer(found());
		expect(state().open).toBe(false);
		suggestions.type("ENG", "jira");
		expect(state().issues.map(entry => entry.key)).toEqual(["ENG-1"]);
		expect(state().open).toBe(true);
		clock.advance(SUGGEST_DEBOUNCE_MS * 4);
		expect(hand.asked).toHaveLength(2);
	});

	test("a cleared name, or no tracker, shows nothing and searches nothing", () => {
		const { clock, hand, suggestions, state } = setUp();
		suggestions.type("ENG", "jira");
		suggestions.type("", "jira");
		clock.advance(SUGGEST_DEBOUNCE_MS * 2);
		suggestions.type("ENG", null);
		clock.advance(SUGGEST_DEBOUNCE_MS * 2);
		expect(hand.asked).toHaveLength(0);
		expect(state()).toMatchObject({ open: false, searching: false, issues: [] });
	});

	test("while paused, nothing starts and an answer changes nothing; typing again starts over", async () => {
		const { clock, hand, suggestions, state } = setUp();
		suggestions.type("ENG", "jira");
		clock.advance(SUGGEST_DEBOUNCE_MS);
		suggestions.type("ENG-1", "jira");
		suggestions.pause();
		clock.advance(SUGGEST_DEBOUNCE_MS);
		await hand.asked[0]!.answer(found("ENG-1"));
		expect(hand.asked).toHaveLength(1);
		expect(state().issues).toEqual([]);
		suggestions.type("ENG", "jira");
		expect(state().issues.map(entry => entry.key)).toEqual(["ENG-1"]);
	});
});

describe("when there is nothing to suggest", () => {
	test("offline is a quiet hint, and the next text asks again", async () => {
		const { clock, hand, suggestions, state } = setUp();
		suggestions.type("ENG", "jira");
		clock.advance(SUGGEST_DEBOUNCE_MS);
		await hand.asked[0]!.answer({ ok: true, outcome: "failed", reason: "offline", diagnostic: "Jira could not be reached." });
		expect(state()).toMatchObject({ open: false, issues: [], hint: "No suggestions: Jira could not be reached." });
		suggestions.type("ENG-4", "jira");
		clock.advance(SUGGEST_DEBOUNCE_MS);
		expect(hand.asked).toHaveLength(2);
	});

	test("sign-in needed stops asking that tracker while the dialog is open", async () => {
		const { clock, hand, suggestions, state } = setUp();
		suggestions.type("ENG", "jira");
		clock.advance(SUGGEST_DEBOUNCE_MS);
		await hand.asked[0]!.answer({ ok: true, outcome: "failed", reason: "sign-in-needed", diagnostic: "No login." });
		suggestions.type("ENG-4", "jira");
		clock.advance(SUGGEST_DEBOUNCE_MS);
		expect(hand.asked).toHaveLength(1);
		expect(state().hint).toBe("No suggestions: Jira needs a sign-in. Set it up in Settings, Repository, Issue tracking.");
		suggestions.type("ENG-4", "github");
		clock.advance(SUGGEST_DEBOUNCE_MS);
		expect(hand.asked).toHaveLength(2);
	});

	test("a sign-in needed for an earlier text shows at once for the text in the field, waiting or queued", async () => {
		const signIn: IssueSearchResult = { ok: true, outcome: "failed", reason: "sign-in-needed", diagnostic: "No login." };
		const hint = "No suggestions: Jira needs a sign-in. Set it up in Settings, Repository, Issue tracking.";
		const queued = setUp();
		queued.suggestions.type("a", "jira");
		queued.clock.advance(SUGGEST_DEBOUNCE_MS);
		queued.suggestions.type("ab", "jira");
		queued.clock.advance(SUGGEST_DEBOUNCE_MS);
		await queued.hand.asked[0]!.answer(signIn);
		expect(queued.state()).toMatchObject({ searching: false, hint });
		expect(queued.hand.asked).toHaveLength(1);

		const waiting = setUp();
		waiting.suggestions.type("a", "jira");
		waiting.clock.advance(SUGGEST_DEBOUNCE_MS);
		waiting.suggestions.type("ab", "jira");
		await waiting.hand.asked[0]!.answer(signIn);
		expect(waiting.state()).toMatchObject({ searching: false, hint });
		waiting.clock.advance(SUGGEST_DEBOUNCE_MS);
		expect(waiting.hand.asked).toHaveLength(1);
	});

	test("a Timber without search stops asking any tracker", async () => {
		const { clock, hand, suggestions, state } = setUp();
		suggestions.type("login", "github");
		clock.advance(SUGGEST_DEBOUNCE_MS);
		await hand.asked[0]!.answer({ ok: false, unsupported: true, message: "no command" });
		suggestions.type("login", "jira");
		clock.advance(SUGGEST_DEBOUNCE_MS);
		expect(hand.asked).toHaveLength(1);
		expect(state().hint).toBe("Issue suggestions need a Timber built from its main branch.");
	});

	test("a search that throws is a hint, not a crash", async () => {
		const clock = manualClock();
		const suggestions = createIssueSuggestions({ search: async () => { throw new Error("bridge gone"); }, repository: "/work/timber", schedule: clock.schedule });
		suggestions.type("login", "github");
		clock.advance(SUGGEST_DEBOUNCE_MS);
		await settle();
		expect(suggestions.getState().hint).toBe("No suggestions: could not search GitHub.");
	});

	test("each reason has its own quiet words", () => {
		const failedWith = (reason: "not-configured" | "forbidden" | "failed" | "sign-in-needed"): IssueSearchResult => ({ ok: true, outcome: "failed", reason, diagnostic: "x" });
		expect(suggestionHint("linear", failedWith("not-configured"))).toBe("No suggestions: Linear is not set up for searching.");
		expect(suggestionHint("github", failedWith("forbidden"))).toBe("No suggestions: this GitHub login cannot search these issues.");
		expect(suggestionHint("jira", failedWith("failed"))).toBe("No suggestions: Jira did not answer the search.");
		expect(suggestionHint("jira", found("ENG-1"))).toBeNull();
		// A sign-in names Settings first where Settings can do it, and gh auth login for GitHub, where it cannot.
		expect(suggestionHint("linear", failedWith("sign-in-needed"))).toBe("No suggestions: Linear needs a sign-in. Set it up in Settings, Repository, Issue tracking.");
		expect(suggestionHint("github", failedWith("sign-in-needed"))).toBe("No suggestions: GitHub needs a sign-in. Run gh auth login.");
	});
});

describe("keys in the Name field", () => {
	async function withList() {
		const setup = setUp();
		setup.suggestions.type("ENG", "jira");
		setup.clock.advance(SUGGEST_DEBOUNCE_MS);
		await setup.hand.asked[0]!.answer(found("ENG-1", "ENG-2", "ENG-3"));
		return setup;
	}

	test("Enter with nothing highlighted is left to the form, so typed text still creates", async () => {
		const { suggestions } = await withList();
		expect(suggestions.key("Enter")).toBe(false);
	});

	test("arrow keys move the highlight and wrap, and Enter picks the highlighted issue", async () => {
		const { suggestions, state } = await withList();
		expect(suggestions.key("ArrowDown")).toBe(true);
		expect(state().highlighted).toBe(0);
		suggestions.key("ArrowDown");
		suggestions.key("ArrowDown");
		suggestions.key("ArrowDown");
		expect(state().highlighted).toBe(0);
		suggestions.key("ArrowUp");
		expect(state().highlighted).toBe(2);
		const picked = suggestions.key("Enter");
		expect(picked).toMatchObject({ key: "ENG-3" });
		expect(suggestions.pick(picked as SuggestedIssue)).toBe("jira:ENG-3");
		expect(state()).toMatchObject({ open: false, issues: [] });
	});

	test("Escape closes the list and is used; with no list it is left to the dialog", async () => {
		const { suggestions, state } = await withList();
		expect(suggestions.key("Escape")).toBe(true);
		expect(state().open).toBe(false);
		expect(suggestions.key("Escape")).toBe(false);
		// An arrow opens it again.
		expect(suggestions.key("ArrowDown")).toBe(true);
		expect(state()).toMatchObject({ open: true, highlighted: 0 });
	});

	test("leaving Name closes the list, and an arrow key opens it again", async () => {
		const { suggestions, state } = await withList();
		suggestions.blur();
		expect(state()).toMatchObject({ open: false, highlighted: -1 });
		expect(state().issues).toHaveLength(3);
		expect(suggestions.key("Enter")).toBe(false);
		expect(suggestions.key("ArrowDown")).toBe(true);
		expect(state()).toMatchObject({ open: true, highlighted: 0 });
	});

	test("another tracker drops the list at once, before its own search answers", async () => {
		const { suggestions, state } = await withList();
		suggestions.type("ENG", "github");
		expect(state()).toMatchObject({ open: false, issues: [], searching: true });
	});

	test("a picked name names its tracker, so filling it searches nothing", async () => {
		const { clock, hand, suggestions } = await withList();
		suggestions.type(suggestions.pick(issue("ENG-2")), "jira");
		clock.advance(SUGGEST_DEBOUNCE_MS * 2);
		expect(hand.asked).toHaveLength(1);
	});

	test("a pick can fill another name, such as a bare ticket key, and that name lists and searches nothing until it is edited", async () => {
		const clock = manualClock();
		const hand = handSearch();
		const suggestions = createIssueSuggestions({ search: hand.search, repository: "/work/timber", schedule: clock.schedule, pickedName: picked => picked.key });
		suggestions.type("ENG", "jira");
		clock.advance(SUGGEST_DEBOUNCE_MS);
		await hand.asked[0]!.answer(found("ENG-1", "ENG-2"));
		const name = suggestions.pick(issue("ENG-2"));
		expect(name).toBe("ENG-2");
		suggestions.type(name, "jira");
		clock.advance(SUGGEST_DEBOUNCE_MS * 2);
		expect(hand.asked).toHaveLength(1);
		expect(suggestions.getState()).toMatchObject({ open: false, issues: [], searching: false, hint: null });
		// An edit is typed text again.
		suggestions.type("ENG-2 ", "jira");
		suggestions.type("ENG-", "jira");
		clock.advance(SUGGEST_DEBOUNCE_MS);
		expect(hand.texts()).toEqual(["ENG", "ENG-"]);
	});

	test("while the next list is found, arrows and Enter are left alone", async () => {
		const { suggestions, state } = await withList();
		suggestions.key("ArrowDown");
		suggestions.type("ENG-", "jira");
		expect(state()).toMatchObject({ highlighted: -1, searching: true });
		expect(suggestions.key("ArrowDown")).toBe(false);
		expect(suggestions.key("Enter")).toBe(false);
	});
});

/** The lists read when a tracker is first wanted, answered by a hand the test moves, each by tracker and list. */
function handPreload() {
	const asked: { tracker: IssueTracker; list: PreloadedList; answer: (result: IssueListResult) => Promise<void> }[] = [];
	const preload = (tracker: IssueTracker, list: PreloadedList) => new Promise<IssueListResult>(resolve => {
		asked.push({ tracker, list, answer: async result => (resolve(result), await settle()) });
	});
	const answer = (tracker: IssueTracker, list: PreloadedList, result: IssueListResult) => asked.find(entry => entry.tracker === tracker && entry.list === list)!.answer(result);
	/** Answer every list of a tracker: `open` with these, and the others with nothing. */
	const answerAll = async (tracker: IssueTracker, open: IssueListResult) => {
		await answer(tracker, "open", open);
		await answer(tracker, "assigned", listOf());
		await answer(tracker, "my-sprint", { ok: true, outcome: "none" });
	};
	return { preload, asked, answer, answerAll, reads: () => asked.map(entry => `${entry.tracker} ${entry.list}`) };
}

type FoundList = Extract<IssueListResult, { outcome: "found" }>;
const listOf = (...issues: SuggestedIssue[]): FoundList => ({ ok: true, outcome: "found", issues, truncated: false, sprint: null });
const capped = (...issues: SuggestedIssue[]): FoundList => ({ ...listOf(...issues), truncated: true });
const sprint = (...issues: SuggestedIssue[]): FoundList => ({ ...listOf(...issues), sprint: { name: "TIM Sprint 14", source: "jira-board" } });
const titled = (key: string, title: string, change: Partial<SuggestedIssue> = {}): SuggestedIssue => ({ ...issue(key), title, ...change });
const mine = (key: string, title = `Title of ${key}`) => titled(key, title, { assignee: "Alex Doe", assignedToMe: true });
const others = (key: string, title = `Title of ${key}`) => titled(key, title, { assignee: "Jo Park", assignedToMe: false });
const unknown = (key: string, title = `Title of ${key}`) => titled(key, title, { assignee: "Sam Okafor", assignedToMe: null });
const done = (key: string): SuggestedIssue => ({ ...mine(key), status: { name: "Done", category: "closed" } });
const keys = (issues: readonly SuggestedIssue[]) => issues.map(entry => entry.key);
const offline: IssueListResult = { ok: true, outcome: "failed", reason: "offline", diagnostic: "x" };

function setUpPreload() {
	const clock = manualClock();
	const hand = handSearch();
	const lists = handPreload();
	const suggestions = createIssueSuggestions({ search: hand.search, preload: lists.preload, repository: "/work/timber", schedule: clock.schedule });
	return { clock, hand, lists, suggestions, state: () => suggestions.getState() };
}

describe("the issues read when the dialog opens", () => {
	test("open, assigned, and my-sprint are read at once, with no pause, once per tracker, and the note says so while they are read", () => {
		const { lists, suggestions, state } = setUpPreload();
		suggestions.type("", "jira");
		expect(lists.reads()).toEqual(["jira open", "jira assigned", "jira my-sprint"]);
		expect(state()).toMatchObject({ open: false, searching: true, hint: OPENING_READ_HINT, caption: null });
		suggestions.type("login", "jira");
		suggestions.type("", "jira");
		expect(lists.asked).toHaveLength(3);
	});

	test("an empty Name lists open issues that are mine or unassigned: my sprint's first, then mine, then the rest, once each", async () => {
		const { hand, lists, suggestions, state } = setUpPreload();
		suggestions.type("", "jira");
		await lists.answer("jira", "open", listOf(issue("TIM-1"), others("TIM-2"), mine("TIM-3"), unknown("TIM-4"), mine("TIM-5")));
		await lists.answer("jira", "assigned", listOf(mine("TIM-3"), mine("TIM-5"), mine("TIM-6")));
		await lists.answer("jira", "my-sprint", sprint(mine("TIM-5"), done("TIM-7")));
		expect(keys(state().issues)).toEqual(["TIM-5", "TIM-3", "TIM-6", "TIM-1", "TIM-4"]);
		expect(state()).toMatchObject({ open: true, highlighted: -1, searching: false, hint: null, caption: "Open issues in Jira, yours or unassigned, 5 issues" });
		expect(hand.asked).toHaveLength(0);
	});

	test("the list shows when the first list answers and fills in as the others do, keeping the highlighted issue", async () => {
		const { lists, suggestions, state } = setUpPreload();
		suggestions.type("", "jira");
		await lists.answer("jira", "open", listOf(issue("TIM-1"), mine("TIM-3")));
		expect(keys(state().issues)).toEqual(["TIM-3", "TIM-1"]);
		suggestions.key("ArrowDown");
		suggestions.key("ArrowDown");
		expect(state().issues[state().highlighted]?.key).toBe("TIM-1");
		await lists.answer("jira", "my-sprint", sprint(mine("TIM-9")));
		expect(keys(state().issues)).toEqual(["TIM-9", "TIM-3", "TIM-1"]);
		expect(state()).toMatchObject({ open: true, caption: "Open issues in Jira, yours or unassigned, 3 issues" });
		expect(state().issues[state().highlighted]?.key).toBe("TIM-1");
		// A list closed with Escape stays closed as the last list answers.
		expect(suggestions.key("Escape")).toBe(true);
		await lists.answer("jira", "assigned", listOf(mine("TIM-8")));
		expect(state()).toMatchObject({ open: false });
		expect(state().issues).toHaveLength(4);
	});

	test("with nothing to list yet, the note waits for open and assigned, not for the sprint, before it says there is nothing", async () => {
		const { lists, suggestions, state } = setUpPreload();
		suggestions.type("", "jira");
		await lists.answer("jira", "open", listOf(others("TIM-2")));
		await lists.answer("jira", "my-sprint", { ok: true, outcome: "none" });
		expect(state()).toMatchObject({ issues: [], searching: true, hint: OPENING_READ_HINT });
		await lists.answer("jira", "assigned", listOf());
		expect(state()).toMatchObject({ issues: [], searching: false, hint: "No open issue in Jira is yours or unassigned." });
	});

	test("a sprint read that never answers holds no note back", async () => {
		const { lists, suggestions, state } = setUpPreload();
		suggestions.type("", "jira");
		await lists.answer("jira", "open", offline);
		await lists.answer("jira", "assigned", offline);
		expect(state()).toMatchObject({ searching: false, hint: "No suggestions: Jira could not be reached." });
		await lists.answer("jira", "my-sprint", sprint(mine("TIM-5")));
		expect(keys(state().issues)).toEqual(["TIM-5"]);
		expect(state().caption).toBe("Open issues in Jira, yours or unassigned, 1 issue, may be incomplete");
	});

	test("lists that failed: the note names open's failure, and typing still searches", async () => {
		const { clock, hand, lists, suggestions, state } = setUpPreload();
		suggestions.type("", "jira");
		await lists.answer("jira", "open", offline);
		await lists.answer("jira", "assigned", { ok: false, unsupported: false, message: "x" });
		await lists.answer("jira", "my-sprint", { ok: true, outcome: "failed", reason: "not-configured", diagnostic: "x" });
		expect(state()).toMatchObject({ issues: [], hint: "No suggestions: Jira could not be reached." });
		suggestions.type("login", "jira");
		clock.advance(SUGGEST_DEBOUNCE_MS);
		expect(hand.texts()).toEqual(["login"]);
		suggestions.type("", "jira");
		expect(state().hint).toBe("No suggestions: Jira could not be reached.");
		expect(lists.asked).toHaveLength(3);
	});

	test("lists that never answer leave typing as it was: a search after the pause", async () => {
		const { clock, hand, suggestions, state } = setUpPreload();
		suggestions.type("", "jira");
		suggestions.type("login", "jira");
		expect(state()).toMatchObject({ issues: [], searching: true });
		clock.advance(SUGGEST_DEBOUNCE_MS);
		await hand.asked[0]!.answer(found("TIM-1"));
		expect(keys(state().issues)).toEqual(["TIM-1"]);
	});

	test("lists read before, ahead of the dialog, show at once, and the reads bring them up to date without moving the highlight", async () => {
		const clock = manualClock();
		const lists = handPreload();
		const before = listOf(issue("TIM-1"), mine("TIM-3"));
		const suggestions = createIssueSuggestions({ search: handSearch().search, preload: lists.preload, kept: (tracker, list) => tracker === "jira" && list === "open" ? before : undefined, repository: "/work/timber", schedule: clock.schedule });
		suggestions.type("", "jira");
		expect(keys(suggestions.getState().issues)).toEqual(["TIM-3", "TIM-1"]);
		expect(suggestions.getState()).toMatchObject({ open: true, searching: false, caption: "Open issues in Jira, yours or unassigned, 2 issues" });
		expect(lists.reads()).toEqual(["jira open", "jira assigned", "jira my-sprint"]);
		suggestions.key("ArrowDown");
		suggestions.key("ArrowDown");
		await lists.answer("jira", "open", listOf(issue("TIM-0"), issue("TIM-1"), mine("TIM-3")));
		expect(keys(suggestions.getState().issues)).toEqual(["TIM-3", "TIM-0", "TIM-1"]);
		expect(suggestions.getState().issues[suggestions.getState().highlighted]?.key).toBe("TIM-1");
	});

	test("a read that takes away a kept match, or cuts the list off, leaves typed text to the search", async () => {
		const clock = manualClock();
		const hand = handSearch();
		const lists = handPreload();
		const before = listOf(titled("TIM-8", "Support Windows paths"));
		const suggestions = createIssueSuggestions({ search: hand.search, preload: lists.preload, kept: (_, list) => list === "open" ? before : undefined, repository: "/work/timber", schedule: clock.schedule });
		suggestions.type("", "jira");
		suggestions.type("win", "jira");
		suggestions.key("ArrowDown");
		expect(suggestions.getState()).toMatchObject({ open: true, highlighted: 0, searching: false });
		// TIM-8 was taken by someone else since.
		await lists.answer("jira", "open", listOf(others("TIM-8", "Support Windows paths")));
		expect(suggestions.getState()).toMatchObject({ issues: [], open: false, highlighted: -1, searching: true });
		expect(suggestions.key("Enter")).toBe(false);
		clock.advance(SUGGEST_DEBOUNCE_MS);
		expect(hand.texts()).toEqual(["win"]);

		const capped2 = setUpPreload();
		const kept = createIssueSuggestions({ search: capped2.hand.search, preload: capped2.lists.preload, kept: (_, list) => list === "open" ? before : undefined, repository: "/work/timber", schedule: capped2.clock.schedule });
		kept.type("", "jira");
		kept.type("win", "jira");
		await capped2.lists.answer("jira", "open", capped(titled("TIM-8", "Support Windows paths")));
		expect(kept.getState()).toMatchObject({ open: true, searching: true });
		expect(keys(kept.getState().issues)).toEqual(["TIM-8"]);
		capped2.clock.advance(SUGGEST_DEBOUNCE_MS);
		expect(capped2.hand.texts()).toEqual(["win"]);
	});

	test("the caption says when open was capped, or could not be read", () => {
		const reading: Preload = { "open": "reading", "assigned": "reading", "my-sprint": "reading" };
		expect(preloadNote("github", { ...reading, open: capped(issue("41")) })).toMatchObject({ kind: "list", caption: "Open issues in GitHub, yours or unassigned, 1+ issues" });
		expect(preloadNote("jira", { ...reading, open: offline, assigned: listOf(mine("TIM-3")) })).toMatchObject({ kind: "list", caption: "Open issues in Jira, yours or unassigned, 1 issue, may be incomplete" });
		expect(preloadNote("jira", { "open": { ok: false, unsupported: false, message: "x" }, "assigned": offline, "my-sprint": offline })).toEqual({ kind: "hint", hint: "No suggestions: could not list Jira issues." });
	});
});

describe("typed text over the issues read", () => {
	test("text that matches a preloaded issue on key or title words shows it at once, with no search", async () => {
		const { clock, hand, lists, suggestions, state } = setUpPreload();
		suggestions.type("", "jira");
		await lists.answerAll("jira", listOf(titled("TIM-8", "Support Windows paths"), titled("TIM-80", "Read the base")));
		suggestions.type("windows PATH", "jira");
		expect(keys(state().issues)).toEqual(["TIM-8"]);
		expect(state()).toMatchObject({ open: true, highlighted: -1, searching: false, caption: null });
		suggestions.type("tim-8", "jira");
		expect(keys(state().issues)).toEqual(["TIM-8", "TIM-80"]);
		clock.advance(SUGGEST_DEBOUNCE_MS * 4);
		expect(hand.asked).toHaveLength(0);
	});

	test("someone else's issue never shows, from the lists or the search; unassigned and unknown do", async () => {
		const { clock, hand, lists, suggestions, state } = setUpPreload();
		suggestions.type("", "jira");
		await lists.answerAll("jira", listOf(others("TIM-2", "Login fails"), unknown("TIM-4", "Login retries")));
		suggestions.type("login", "jira");
		expect(keys(state().issues)).toEqual(["TIM-4"]);
		expect(hand.asked).toHaveLength(0);
		suggestions.type("proxy", "jira");
		clock.advance(SUGGEST_DEBOUNCE_MS);
		await hand.asked[0]!.answer({ ok: true, outcome: "found", issues: [others("TIM-5"), issue("TIM-6"), unknown("TIM-7")], truncated: false });
		expect(keys(state().issues)).toEqual(["TIM-6", "TIM-7"]);
	});

	test("text with no preloaded match searches after the pause, as before", async () => {
		const { clock, hand, lists, suggestions, state } = setUpPreload();
		suggestions.type("", "jira");
		await lists.answerAll("jira", listOf(titled("TIM-8", "Support Windows paths")));
		suggestions.type("proxy", "jira");
		expect(state()).toMatchObject({ issues: [], searching: true });
		expect(suggestions.key("ArrowDown")).toBe(false);
		clock.advance(SUGGEST_DEBOUNCE_MS);
		expect(hand.texts()).toEqual(["proxy"]);
	});

	test("a capped open list still searches, and the search's issues go under the local matches without moving them", async () => {
		const { clock, hand, lists, suggestions, state } = setUpPreload();
		suggestions.type("", "jira");
		await lists.answerAll("jira", capped(titled("TIM-8", "Support Windows paths")));
		suggestions.type("windows", "jira");
		expect(keys(state().issues)).toEqual(["TIM-8"]);
		expect(state()).toMatchObject({ open: true, searching: true });
		// The local matches can be picked while the search runs.
		expect(suggestions.key("ArrowDown")).toBe(true);
		clock.advance(SUGGEST_DEBOUNCE_MS);
		await hand.asked[0]!.answer({ ok: true, outcome: "found", issues: [titled("TIM-9", "Windows paths again"), titled("TIM-8", "Support Windows paths")], truncated: false });
		expect(keys(state().issues)).toEqual(["TIM-8", "TIM-9"]);
		expect(state()).toMatchObject({ open: true, highlighted: 0, searching: false });
	});

	test("a search that fails keeps the local matches, with its quiet line", async () => {
		const { clock, hand, lists, suggestions, state } = setUpPreload();
		suggestions.type("", "jira");
		await lists.answerAll("jira", capped(titled("TIM-8", "Support Windows paths")));
		suggestions.type("windows", "jira");
		clock.advance(SUGGEST_DEBOUNCE_MS);
		await hand.asked[0]!.answer({ ok: true, outcome: "failed", reason: "offline", diagnostic: "x" });
		expect(keys(state().issues)).toEqual(["TIM-8"]);
		expect(state()).toMatchObject({ open: true, searching: false, hint: "No suggestions: Jira could not be reached." });
	});

	test("a list that answers while a search waits shows its matches and drops the search it settles", async () => {
		const { clock, hand, lists, suggestions, state } = setUpPreload();
		suggestions.type("", "jira");
		suggestions.type("windows", "jira");
		expect(state()).toMatchObject({ issues: [], searching: true });
		await lists.answer("jira", "open", listOf(titled("TIM-8", "Support Windows paths")));
		expect(keys(state().issues)).toEqual(["TIM-8"]);
		expect(state()).toMatchObject({ open: true, searching: false });
		clock.advance(SUGGEST_DEBOUNCE_MS * 2);
		expect(hand.asked).toHaveLength(0);
	});

	test("matches that come once Name lost the keyboard stay closed, and an arrow opens them", async () => {
		const { lists, suggestions, state } = setUpPreload();
		suggestions.type("", "jira");
		suggestions.type("windows", "jira");
		suggestions.blur();
		await lists.answer("jira", "open", listOf(titled("TIM-8", "Support Windows paths")));
		expect(state()).toMatchObject({ open: false, searching: false });
		expect(suggestions.key("ArrowDown")).toBe(true);
		expect(state()).toMatchObject({ open: true, highlighted: 0 });
	});

	test("a list that answers for text no longer in the field changes nothing on screen", async () => {
		const { lists, suggestions, state } = setUpPreload();
		suggestions.type("", "jira");
		suggestions.type("windows", "jira");
		suggestions.type("proxy", "jira");
		await lists.answer("jira", "open", listOf(titled("TIM-8", "Support Windows paths")));
		expect(state()).toMatchObject({ issues: [], searching: true });
	});

	test("another tracker never shows the first tracker's issues: its own lists are read", async () => {
		const { lists, suggestions, state } = setUpPreload();
		suggestions.type("", "jira");
		await lists.answerAll("jira", listOf(titled("TIM-8", "Support Windows paths")));
		suggestions.type("windows", "github");
		expect(lists.reads().slice(3)).toEqual(["github open", "github assigned", "github my-sprint"]);
		expect(state()).toMatchObject({ issues: [], open: false, searching: true });
		suggestions.type("", "github");
		expect(state()).toMatchObject({ issues: [], hint: OPENING_READ_HINT });
		await lists.answer("jira", "assigned", listOf(mine("TIM-3")));
		expect(state().issues).toEqual([]);
	});
});

describe("the list of an empty Name", () => {
	test("typing replaces it with matches; clearing brings it back without a second read", async () => {
		const { clock, hand, lists, suggestions, state } = setUpPreload();
		suggestions.type("", "jira");
		await lists.answerAll("jira", listOf(issue("TIM-8")));
		suggestions.type("login", "jira");
		// Its rows are not matches, so they leave while the search waits.
		expect(state()).toMatchObject({ issues: [], open: false, searching: true, caption: null });
		clock.advance(SUGGEST_DEBOUNCE_MS);
		await hand.asked[0]!.answer(found("ENG-1"));
		expect(state()).toMatchObject({ open: true, caption: null });
		expect(keys(state().issues)).toEqual(["ENG-1"]);
		suggestions.type("  ", "jira");
		expect(state()).toMatchObject({ open: true, caption: "Open issues in Jira, yours or unassigned, 1 issue" });
		expect(keys(state().issues)).toEqual(["TIM-8"]);
		expect(lists.asked).toHaveLength(3);
	});

	test("an answer that comes after typing is kept but not shown, and shows on clearing", async () => {
		const { clock, hand, lists, suggestions, state } = setUpPreload();
		suggestions.type("", "jira");
		suggestions.type("login", "jira");
		await lists.answerAll("jira", listOf(issue("TIM-8")));
		expect(state()).toMatchObject({ issues: [], searching: true, caption: null });
		clock.advance(SUGGEST_DEBOUNCE_MS);
		expect(hand.texts()).toEqual(["login"]);
		suggestions.type("", "jira");
		expect(keys(state().issues)).toEqual(["TIM-8"]);
	});

	test("another tracker reads its own lists once; going back shows the first without a read", async () => {
		const { lists, suggestions, state } = setUpPreload();
		suggestions.type("", "jira");
		await lists.answerAll("jira", listOf(issue("TIM-8")));
		suggestions.type("", "github");
		expect(state()).toMatchObject({ issues: [], searching: true, hint: OPENING_READ_HINT });
		suggestions.type("", "jira");
		expect(keys(state().issues)).toEqual(["TIM-8"]);
		await lists.answerAll("github", { ok: true, outcome: "none" });
		// GitHub's answers came while Jira was wanted, so Jira's list stays.
		expect(keys(state().issues)).toEqual(["TIM-8"]);
		suggestions.type("", "github");
		expect(state()).toMatchObject({ issues: [], hint: "No open issue in GitHub is yours or unassigned." });
		expect(lists.asked).toHaveLength(6);
	});

	test("no tracker, or no preload, lists nothing and reads nothing", () => {
		const { lists, suggestions, state } = setUpPreload();
		suggestions.type("", null);
		expect(lists.asked).toHaveLength(0);
		expect(state()).toMatchObject({ issues: [], open: false, searching: false, hint: null });
		const { suggestions: plain } = setUp();
		plain.type("", "jira");
		expect(plain.getState()).toMatchObject({ issues: [], open: false, searching: false, hint: null });
	});

	test("the same Name again keeps the list as it is, closed or not", async () => {
		const { lists, suggestions, state } = setUpPreload();
		suggestions.type("", "jira");
		await lists.answerAll("jira", listOf(issue("TIM-8")));
		suggestions.blur();
		suggestions.type("", "jira");
		expect(state().open).toBe(false);
		expect(lists.asked).toHaveLength(3);
	});

	test("paused while read, typed again: the note is back, and the one read fills the list", async () => {
		const { lists, suggestions, state } = setUpPreload();
		suggestions.type("", "jira");
		suggestions.pause();
		suggestions.type("", "jira");
		expect(state()).toMatchObject({ searching: true, hint: OPENING_READ_HINT });
		await lists.answerAll("jira", listOf(issue("TIM-8")));
		expect(keys(state().issues)).toEqual(["TIM-8"]);
		expect(lists.asked).toHaveLength(3);
	});

	test("a Timber without the command stops searches too, and a search that found that out reads no other tracker's lists", async () => {
		const { clock, hand, lists, suggestions, state } = setUpPreload();
		suggestions.type("", "jira");
		await lists.answer("jira", "open", { ok: false, unsupported: true, message: "no command" });
		expect(state().hint).toBe("Issue suggestions need a Timber built from its main branch.");
		suggestions.type("login", "jira");
		clock.advance(SUGGEST_DEBOUNCE_MS);
		expect(hand.asked).toHaveLength(0);

		const other = setUpPreload();
		other.suggestions.type("login", "jira");
		other.clock.advance(SUGGEST_DEBOUNCE_MS);
		await other.hand.asked[0]!.answer({ ok: false, unsupported: true, message: "no command" });
		other.suggestions.type("", "github");
		expect(other.lists.reads()).toEqual(["jira open", "jira assigned", "jira my-sprint"]);
		expect(other.state().hint).toBe("Issue suggestions need a Timber built from its main branch.");
	});

	test("reads that throw are a note, not a crash", async () => {
		const suggestions = createIssueSuggestions({ search: async () => found(), preload: async () => { throw new Error("bridge gone"); }, repository: "/work/timber", schedule: manualClock().schedule });
		suggestions.type("", "github");
		await settle();
		expect(suggestions.getState().hint).toBe("No suggestions: could not list GitHub issues.");
	});
});

describe("the list of an empty Name and the keyboard in Name", () => {
	test("an answer that comes once Name lost the keyboard stays closed until Name has it again", async () => {
		const { lists, suggestions, state } = setUpPreload();
		suggestions.type("", "jira");
		suggestions.blur();
		await lists.answerAll("jira", listOf(issue("TIM-8")));
		expect(state()).toMatchObject({ open: false, caption: "Open issues in Jira, yours or unassigned, 1 issue" });
		expect(state().issues).toHaveLength(1);
		suggestions.focus();
		expect(state()).toMatchObject({ open: true, highlighted: -1 });
	});

	test("another tracker picked below Name lists its issues closed", async () => {
		const { lists, suggestions, state } = setUpPreload();
		suggestions.type("", "jira");
		await lists.answerAll("jira", listOf(issue("TIM-8")));
		suggestions.blur();
		suggestions.type("", "github");
		await lists.answerAll("github", listOf({ ...issue("41"), tracker: "github" }));
		expect(state()).toMatchObject({ open: false });
		expect(keys(state().issues)).toEqual(["41"]);
	});

	test("focus with typed text leaves a search list as Escape or blur left it", async () => {
		const { clock, hand, suggestions, state } = setUpPreload();
		suggestions.type("login", "jira");
		clock.advance(SUGGEST_DEBOUNCE_MS);
		await hand.asked[0]!.answer(found("ENG-1"));
		suggestions.blur();
		suggestions.focus();
		expect(state().open).toBe(false);
	});
});

describe("issues a pick can name here", () => {
	const gh = (key: string, url: string): SuggestedIssue => ({ ...issue(key), tracker: "github", url });

	test("a GitHub issue of another repository, a pull request, or a key Timber cannot take is left out", () => {
		expect(pickableHere(gh("42", "https://github.com/example/timber/issues/42"), "Example/Timber")).toBe(true);
		expect(pickableHere(gh("42", "https://github.com/other/tools/issues/42"), "example/timber")).toBe(false);
		expect(pickableHere(gh("42", "https://github.com/example/timber/pull/42"), "example/timber")).toBe(false);
		expect(pickableHere(gh("42", "https://github.com/example/timber/issues/42"), null)).toBe(false);
		expect(pickableHere(issue("ENG-42"), null)).toBe(true);
		expect(pickableHere(issue("not a key"), null)).toBe(false);
	});

	test("the list keeps only those, and other answers pass as they are", () => {
		const mixed: FoundList = { ...sprint(gh("41", "https://github.com/example/timber/issues/41"), gh("9", "https://github.com/other/tools/issues/9")), partial: true };
		expect(listedHere(mixed, "example/timber")).toMatchObject({ partial: true, issues: [{ key: "41" }] });
		expect(listedHere({ ok: true, outcome: "none" }, null)).toEqual({ ok: true, outcome: "none" });
	});
});


describe("keys on the list of an empty Name", () => {
	async function withOpening() {
		const setup = setUpPreload();
		setup.suggestions.type("", "jira");
		await setup.lists.answerAll("jira", listOf(issue("TIM-8"), issue("TIM-80")));
		return setup;
	}

	test("arrows highlight, Enter picks and fills the issue, as for typed suggestions", async () => {
		const { suggestions, state } = await withOpening();
		expect(suggestions.key("Enter")).toBe(false);
		suggestions.key("ArrowDown");
		suggestions.key("ArrowDown");
		const picked = suggestions.key("Enter");
		expect(picked).toMatchObject({ key: "TIM-80" });
		expect(suggestions.pick(picked as SuggestedIssue)).toBe("jira:TIM-80");
		expect(state()).toMatchObject({ open: false, issues: [], caption: null });
	});

	test("Escape with nothing highlighted is left to the dialog; with a highlight it closes only the list", async () => {
		const { suggestions, state } = await withOpening();
		expect(suggestions.key("Escape")).toBe(false);
		suggestions.key("ArrowDown");
		expect(suggestions.key("Escape")).toBe(true);
		expect(state()).toMatchObject({ open: false, highlighted: -1 });
		expect(suggestions.key("Escape")).toBe(false);
	});

	test("leaving Name closes it, and an arrow opens it again", async () => {
		const { suggestions, state } = await withOpening();
		suggestions.blur();
		expect(state().open).toBe(false);
		expect(suggestions.key("ArrowDown")).toBe(true);
		expect(state()).toMatchObject({ open: true, highlighted: 0 });
	});
});

describe("a pick that fills what was typed", () => {
	test("settles at once: the waiting search never starts, and nothing opens the list again", async () => {
		const clock = manualClock();
		const hand = handSearch();
		const lists = handPreload();
		const suggestions = createIssueSuggestions({ search: hand.search, preload: lists.preload, pickedName: picked => picked.key, repository: "/work/timber", schedule: clock.schedule });
		suggestions.type("", "jira");
		// `open` was cut off, so typed text is searched as well as matched.
		await lists.answerAll("jira", capped(issue("ENG-2")));
		suggestions.type("ENG-2", "jira");
		suggestions.key("ArrowDown");
		const picked = suggestions.key("Enter") as SuggestedIssue;
		// The name stays "ENG-2", so the field does not tell the suggestions again.
		expect(suggestions.pick(picked)).toBe("ENG-2");
		clock.advance(SUGGEST_DEBOUNCE_MS * 2);
		await settle();
		expect(hand.asked).toHaveLength(0);
		expect(suggestions.getState()).toMatchObject({ open: false, issues: [], searching: false });
	});
});
