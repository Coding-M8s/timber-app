import { describe, expect, test } from "bun:test";
import { OPENING_READ_HINT, SUGGEST_DEBOUNCE_MS, createIssueSuggestions, listedHere, openingNote, pickableHere, pickedName, searchText, suggestionHint, suggestionTracker } from "../src/mainview/components/worktree-modes/issue-suggestions";
import type { IssueListResult } from "../src/shared/issue-lists";
import type { IssueSearchRequest, IssueSearchResult, SuggestedIssue } from "../src/shared/issue-search";
import type { IssueTracker } from "../src/shared/model";
import { manualClock } from "./support/clock";

const settle = () => Bun.sleep(0);

const issue = (key: string, worktree: SuggestedIssue["worktree"] = null): SuggestedIssue => ({
	tracker: "jira", key, url: `https://example.atlassian.net/browse/${key}`, title: `Title of ${key}`, status: { name: "To Do", category: "open" }, assignee: null, worktree, pullRequests: [], assignedToMe: false, blockedBy: [], blocked: false,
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
		expect(suggestionTracker({ ok: true, defaultTracker: "github", available: ["github", "jira"], githubRepository: "example/timber" }, "jira")).toBe("jira");
		expect(suggestionTracker({ ok: true, defaultTracker: "jira", available: ["github", "jira"], githubRepository: "example/timber" }, null)).toBe("jira");
		expect(suggestionTracker({ ok: true, defaultTracker: null, available: ["github"], githubRepository: "example/timber" }, null)).toBe("github");
		expect(suggestionTracker({ ok: true, defaultTracker: null, available: ["github", "jira"], githubRepository: "example/timber" }, null)).toBeNull();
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

	test("while the next list is found, arrows and Enter are left alone", async () => {
		const { suggestions, state } = await withList();
		suggestions.key("ArrowDown");
		suggestions.type("ENG-", "jira");
		expect(state()).toMatchObject({ highlighted: -1, searching: true });
		expect(suggestions.key("ArrowDown")).toBe(false);
		expect(suggestions.key("Enter")).toBe(false);
	});
});

/** My issues in the sprint, read by a hand the test answers. */
function handOpening() {
	const asked: { tracker: IssueTracker; answer: (result: IssueListResult) => Promise<void> }[] = [];
	const opening = (tracker: IssueTracker) => new Promise<IssueListResult>(resolve => {
		asked.push({ tracker, answer: async result => (resolve(result), await settle()) });
	});
	return { opening, asked };
}

type FoundList = Extract<IssueListResult, { outcome: "found" }>;
const sprint = (...issues: SuggestedIssue[]): FoundList => ({ ok: true, outcome: "found", issues, truncated: false, sprint: { name: "TIM Sprint 14", source: "jira-board" } });
const done = (key: string): SuggestedIssue => ({ ...issue(key), status: { name: "Done", category: "closed" } });

function setUpOpening() {
	const clock = manualClock();
	const hand = handSearch();
	const list = handOpening();
	const suggestions = createIssueSuggestions({ search: hand.search, opening: list.opening, repository: "/work/timber", schedule: clock.schedule });
	return { clock, hand, list, suggestions, state: () => suggestions.getState() };
}

describe("the opening list of an empty Name", () => {
	test("is read at once, with no pause, says so while read, and lists my issues still to do under a caption", async () => {
		const { hand, list, suggestions, state } = setUpOpening();
		suggestions.type("", "jira");
		expect(list.asked.map(entry => entry.tracker)).toEqual(["jira"]);
		expect(state()).toMatchObject({ open: false, searching: true, hint: OPENING_READ_HINT, caption: null });
		await list.asked[0]!.answer(sprint(issue("TIM-8"), done("TIM-70"), issue("TIM-80")));
		expect(state()).toMatchObject({ open: true, highlighted: -1, searching: false, hint: null, caption: "TIM Sprint 14, Jira board, assigned to you, 2 issues" });
		expect(state().issues.map(entry => entry.key)).toEqual(["TIM-8", "TIM-80"]);
		expect(hand.asked).toHaveLength(0);
	});

	test("typing replaces it with search results; clearing brings it back without a second read", async () => {
		const { clock, hand, list, suggestions, state } = setUpOpening();
		suggestions.type("", "jira");
		await list.asked[0]!.answer(sprint(issue("TIM-8")));
		suggestions.type("login", "jira");
		// Sprint rows are not matches, so they leave while the search waits.
		expect(state()).toMatchObject({ issues: [], open: false, searching: true, caption: null });
		clock.advance(SUGGEST_DEBOUNCE_MS);
		await hand.asked[0]!.answer(found("ENG-1"));
		expect(state()).toMatchObject({ open: true, caption: null });
		expect(state().issues.map(entry => entry.key)).toEqual(["ENG-1"]);
		suggestions.type("  ", "jira");
		expect(state()).toMatchObject({ open: true, caption: "TIM Sprint 14, Jira board, assigned to you, 1 issue" });
		expect(state().issues.map(entry => entry.key)).toEqual(["TIM-8"]);
		expect(list.asked).toHaveLength(1);
	});

	test("an answer that comes after typing is kept but not shown, and shows on clearing", async () => {
		const { clock, hand, list, suggestions, state } = setUpOpening();
		suggestions.type("", "jira");
		suggestions.type("login", "jira");
		await list.asked[0]!.answer(sprint(issue("TIM-8")));
		expect(state()).toMatchObject({ issues: [], searching: true, caption: null });
		clock.advance(SUGGEST_DEBOUNCE_MS);
		expect(hand.texts()).toEqual(["login"]);
		suggestions.type("", "jira");
		expect(state().issues.map(entry => entry.key)).toEqual(["TIM-8"]);
		expect(list.asked).toHaveLength(1);
	});

	test("another tracker reads its own list once; going back shows the first without a read", async () => {
		const { list, suggestions, state } = setUpOpening();
		suggestions.type("", "jira");
		await list.asked[0]!.answer(sprint(issue("TIM-8")));
		suggestions.type("", "github");
		expect(state()).toMatchObject({ issues: [], searching: true, hint: OPENING_READ_HINT });
		suggestions.type("", "jira");
		expect(state().issues.map(entry => entry.key)).toEqual(["TIM-8"]);
		await list.asked[1]!.answer({ ok: true, outcome: "none" });
		// GitHub's answer came while Jira was wanted, so Jira's list stays.
		expect(state().issues.map(entry => entry.key)).toEqual(["TIM-8"]);
		suggestions.type("", "github");
		expect(state()).toMatchObject({ issues: [], hint: "No current sprint in GitHub." });
		expect(list.asked.map(entry => entry.tracker)).toEqual(["jira", "github"]);
	});

	test("no tracker, or no opening read, lists nothing and reads nothing", () => {
		const { list, suggestions, state } = setUpOpening();
		suggestions.type("", null);
		expect(list.asked).toHaveLength(0);
		expect(state()).toMatchObject({ issues: [], open: false, searching: false, hint: null });
		const { suggestions: plain } = setUp();
		plain.type("", "jira");
		expect(plain.getState()).toMatchObject({ issues: [], open: false, searching: false, hint: null });
	});

	test("the same Name again keeps the list as it is, closed or not", async () => {
		const { list, suggestions, state } = setUpOpening();
		suggestions.type("", "jira");
		await list.asked[0]!.answer(sprint(issue("TIM-8")));
		suggestions.blur();
		suggestions.type("", "jira");
		expect(state().open).toBe(false);
		expect(list.asked).toHaveLength(1);
	});

	test("paused while read, typed again: the note is back, and the one read fills the list", async () => {
		const { list, suggestions, state } = setUpOpening();
		suggestions.type("", "jira");
		suggestions.pause();
		suggestions.type("", "jira");
		expect(state()).toMatchObject({ searching: true, hint: OPENING_READ_HINT });
		await list.asked[0]!.answer(sprint(issue("TIM-8")));
		expect(state().issues.map(entry => entry.key)).toEqual(["TIM-8"]);
		expect(list.asked).toHaveLength(1);
	});

	test("a failure is a quiet note, kept for the dialog's life, and typing still searches", async () => {
		const { clock, hand, list, suggestions, state } = setUpOpening();
		suggestions.type("", "jira");
		await list.asked[0]!.answer({ ok: true, outcome: "failed", reason: "offline", diagnostic: "x" });
		expect(state()).toMatchObject({ issues: [], open: false, searching: false, hint: "No suggestions: Jira could not be reached." });
		suggestions.type("login", "jira");
		clock.advance(SUGGEST_DEBOUNCE_MS);
		expect(hand.texts()).toEqual(["login"]);
		suggestions.type("", "jira");
		expect(state().hint).toBe("No suggestions: Jira could not be reached.");
		expect(list.asked).toHaveLength(1);
	});

	test("a Timber without the command stops searches too, and a search that found that out reads no list", async () => {
		const { clock, hand, list, suggestions, state } = setUpOpening();
		suggestions.type("", "jira");
		await list.asked[0]!.answer({ ok: false, unsupported: true, message: "no command" });
		expect(state().hint).toBe("Issue suggestions need a Timber built from its main branch.");
		suggestions.type("login", "jira");
		clock.advance(SUGGEST_DEBOUNCE_MS);
		expect(hand.asked).toHaveLength(0);

		const other = setUpOpening();
		other.suggestions.type("login", "jira");
		other.clock.advance(SUGGEST_DEBOUNCE_MS);
		await other.hand.asked[0]!.answer({ ok: false, unsupported: true, message: "no command" });
		other.suggestions.type("", "jira");
		expect(other.list.asked).toHaveLength(0);
		expect(other.state().hint).toBe("Issue suggestions need a Timber built from its main branch.");
	});

	test("a read that throws is a note, not a crash", async () => {
		const suggestions = createIssueSuggestions({ search: async () => found(), opening: async () => { throw new Error("bridge gone"); }, repository: "/work/timber", schedule: manualClock().schedule });
		suggestions.type("", "github");
		await settle();
		expect(suggestions.getState().hint).toBe("No suggestions: could not list your GitHub issues.");
	});

	test("each answer with nothing to list has its own note, and a joined list says it may be incomplete", () => {
		expect(openingNote("jira", { ok: true, outcome: "none" })).toEqual({ hint: "No current sprint in Jira." });
		expect(openingNote("github", { ok: true, outcome: "failed", reason: "not-configured", diagnostic: "x" })).toEqual({ hint: "No sprint is set up for GitHub." });
		expect(openingNote("github", { ok: true, outcome: "failed", reason: "sign-in-needed", diagnostic: "x" })).toEqual({ hint: "No suggestions: GitHub needs a sign-in. Run gh auth login." });
		expect(openingNote("jira", sprint(done("TIM-70")))).toEqual({ hint: "No issue of yours in the current sprint is left to do in this repository." });
		expect(openingNote("jira", { ok: false, unsupported: false, message: "x" })).toEqual({ hint: "No suggestions: could not list your Jira issues." });
		expect(openingNote("jira", { ...sprint(issue("TIM-8")), partial: true } as IssueListResult)).toEqual({ caption: "TIM Sprint 14, Jira board, assigned to you, 1 issue, may be incomplete" });
	});
});

describe("the opening list and the keyboard in Name", () => {
	test("an answer that comes once Name lost the keyboard stays closed until Name has it again", async () => {
		const { list, suggestions, state } = setUpOpening();
		suggestions.type("", "jira");
		suggestions.blur();
		await list.asked[0]!.answer(sprint(issue("TIM-8")));
		expect(state()).toMatchObject({ open: false, caption: "TIM Sprint 14, Jira board, assigned to you, 1 issue" });
		expect(state().issues).toHaveLength(1);
		suggestions.focus();
		expect(state()).toMatchObject({ open: true, highlighted: -1 });
	});

	test("another tracker picked below Name lists its issues closed", async () => {
		const { list, suggestions, state } = setUpOpening();
		suggestions.type("", "jira");
		await list.asked[0]!.answer(sprint(issue("TIM-8")));
		suggestions.blur();
		suggestions.type("", "github");
		await list.asked[1]!.answer({ ...sprint(issue("41")), sprint: { name: "v0.3", source: "github-milestone" } });
		expect(state()).toMatchObject({ open: false });
		expect(state().issues.map(entry => entry.key)).toEqual(["41"]);
	});

	test("focus with typed text leaves a search list as Escape or blur left it", async () => {
		const { clock, hand, suggestions, state } = setUpOpening();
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

describe("keys on the opening list", () => {
	async function withOpening() {
		const setup = setUpOpening();
		setup.suggestions.type("", "jira");
		await setup.list.asked[0]!.answer(sprint(issue("TIM-8"), issue("TIM-80")));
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
