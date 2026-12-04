import { describe, expect, spyOn, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine, sampleAgentsRepository, sampleMergedRepository, sampleRepositories, sampleStatesRepository } from "../src/mainview/engine/mock";
import { actOutPullRequest, BITBUCKET_REVIEWER_REFUSED } from "../src/mainview/engine/mock-pr";
import { sampleAnswer } from "../src/mainview/engine/mock-pull-requests";
import { sampleBitbucketMembers } from "../src/mainview/engine/mock-reviewers";
import {
	SHOWN_REVIEWERS, chosenReviewers, matchReviewers, reviewerChips, reviewerFieldOf, reviewerKeyAction, reviewerKeyStep, reviewerListNote, reviewerNamesOf, reviewerNotes, reviewerSuggestions, reviewersHostOf, reviewersWorthReadingAgain, withReviewerToggled, withoutReviewerAt,
} from "../src/mainview/pull-request-create-format";
import { createAppStore } from "../src/mainview/store/store";
import type { Repository, Worktree } from "../src/shared/model";
import type { PullRequestList } from "../src/shared/pull-requests";
import type { IncompleteReviewerList, ReviewerCandidate, ReviewersLookup } from "../src/shared/reviewers";

/**
 * Suggestions in the Pull request tab's Reviewers field from who Timber says
 * can review (`timber __app-reviewers`, issue 400): what is offered and how,
 * the quiet lines about it, the Bitbucket chips, the background read, and
 * the mock engine's samples.
 */

const settle = async () => {
	for (let round = 0; round < 8; round++) await Bun.sleep(0);
};

const TIMBER = "/work/timber";
const PORTABILITY = "/work/timber-worktrees/fix-macos-portability";

const user = (id: string, marks: Partial<ReviewerCandidate> = {}): ReviewerCandidate => ({ kind: "user", id, name: id, codeOwner: false, defaultReviewer: false, ...marks });
const found = (reviewers: ReviewerCandidate[], incomplete: IncompleteReviewerList[] = [], host: "github" | "bitbucket" = "github"): ReviewersLookup =>
	({ ok: true, outcome: "found", host, reviewers, incomplete });
const missing = (list: IncompleteReviewerList["list"], reason: IncompleteReviewerList["reason"] = "offline", diagnostic = "GitHub could not be reached."): IncompleteReviewerList => ({ list, reason, diagnostic });
const BITBUCKET = found([...sampleBitbucketMembers], [], "bitbucket");

/** The sample answer for timber, with no pull request for the portability fix, so its tab offers the form. */
function withoutPortability(): PullRequestList {
	const answer = sampleAnswer(sampleRepositories[0]!);
	if (!answer.ok) throw new Error("sample");
	return { ok: true, worktrees: answer.worktrees.map(entry => entry.path === PORTABILITY ? { path: entry.path, branch: entry.branch, outcome: "none" } : entry) };
}

describe("what is offered", () => {
	test("who Timber lists first, in its order, then the pull requests' reviewers by name, each once by id whatever its case, and no bots", () => {
		const lookup = found([user("alice", { codeOwner: true }), { ...user("example/core"), kind: "team", codeOwner: true }, user("Bob"), user("zed")]);
		const suggestions = reviewerSuggestions(sampleAnswer(sampleRepositories[0]!), lookup);
		expect(suggestions).toEqual([
			{ id: "alice", name: "alice", chip: "alice", kind: "user", label: "code owner" },
			{ id: "example/core", name: "example/core", chip: "example/core", kind: "team", label: "team, code owner" },
			{ id: "Bob", name: "Bob", chip: "Bob", kind: "user", label: null },
			{ id: "zed", name: "zed", chip: "zed", kind: "user", label: null },
			// From the pull requests, without the ones Timber listed and without the bot.
			{ id: "carol", name: "carol", chip: "carol", kind: "user", label: null },
			{ id: "example/maintainers", name: "example/maintainers", chip: "example/maintainers", kind: "team", label: "team" },
		]);
	});

	test("until Timber answers, or when it could not, the pull requests' reviewers are offered as before", () => {
		const before = reviewerSuggestions(sampleAnswer(sampleRepositories[0]!));
		expect(before.map(suggestion => suggestion.id)).toEqual(["alice", "bob", "carol", "example/maintainers"]);
		expect(reviewerSuggestions(sampleAnswer(sampleRepositories[0]!), { ok: false, message: "unknown command" })).toEqual(before);
		expect(reviewerSuggestions(sampleAnswer(sampleRepositories[0]!), { ok: true, outcome: "failed", reason: "failed", diagnostic: "x" })).toEqual(before);
	});

	test("on Bitbucket only who Timber lists, by display name with the account ID to pass, marked default reviewers, and two people of one name told apart", () => {
		const list: PullRequestList = { ...sampleAnswer(sampleStatesRepository), host: "bitbucket" } as PullRequestList;
		const suggestions = reviewerSuggestions(list, BITBUCKET);
		expect(suggestions.map(suggestion => suggestion.id)).toEqual(sampleBitbucketMembers.map(member => member.id));
		expect(suggestions[0]).toEqual({ id: sampleBitbucketMembers[0]!.id, name: "Priya Natarajan", chip: "Priya Natarajan", kind: "user", label: "default reviewer" });
		const alexes = suggestions.filter(suggestion => suggestion.name === "Alex Doe");
		expect(alexes.map(suggestion => suggestion.label)).toEqual(["ID ...555555", "ID ...0a1b2c"]);
		expect(alexes.map(suggestion => suggestion.chip)).toEqual(["Alex Doe (ID ...555555)", "Alex Doe (ID ...0a1b2c)"]);
		// The pull requests' Bitbucket reviewers are display names without an ID, so they are not offered.
		expect(reviewerSuggestions(list, null)).toEqual([]);
	});

	test("the field's suggestions, host, and notes come together, the same for the tab and the one-click dialog", () => {
		const list = sampleAnswer(sampleRepositories[0]!);
		const lookup = found([user("alice", { codeOwner: true })]);
		expect(reviewerFieldOf(list, lookup)).toEqual({ suggestions: reviewerSuggestions(list, lookup), host: reviewersHostOf(list, lookup), notes: reviewerNotes(lookup, reviewersHostOf(list, lookup)), reading: false });
		// Reading until Timber first answers, whatever it answers.
		expect(reviewerFieldOf(list, null).reading).toBe(true);
		expect(reviewerFieldOf(list, { ok: false, message: "x" }).reading).toBe(false);
		expect(reviewerFieldOf(list, BITBUCKET).host).toBe("bitbucket");
		// A failed read leaves the pull requests' reviewers to offer, with a quiet line saying why.
		const failed = reviewerFieldOf(list, { ok: false, message: "unknown command" });
		expect(failed.suggestions).toEqual(reviewerSuggestions(list));
		expect(failed.notes).toEqual(["Timber could not say who can review, so only reviewers of this repository's pull requests are offered. unknown command"]);
		// While Timber reads, no line.
		expect(reviewerFieldOf(list, null).notes).toEqual([]);
	});

	test("the host Timber says the pull request opens on decides, once read", () => {
		const list: PullRequestList = { ok: true, host: "github", worktrees: [] };
		expect(reviewersHostOf(list, null)).toBe("github");
		expect(reviewersHostOf(list, BITBUCKET)).toBe("bitbucket");
		expect(reviewersHostOf(undefined, null)).toBeUndefined();
		expect(reviewersHostOf({ ok: false, message: "x" }, { ok: false, message: "y" })).toBeUndefined();
	});

	test("Bitbucket default reviewers come first, Timber's order kept within each part; GitHub's order is Timber's", () => {
		const members = [user("a1", { defaultReviewer: false }), user("a2", { defaultReviewer: true }), user("a3"), user("a4", { defaultReviewer: true })];
		expect(reviewerSuggestions(undefined, found(members, [], "bitbucket")).map(suggestion => suggestion.id)).toEqual(["a2", "a4", "a1", "a3"]);
		const owners = [user("b1"), user("b2", { codeOwner: true })];
		expect(reviewerSuggestions(undefined, found(owners)).map(suggestion => suggestion.id)).toEqual(["b1", "b2"]);
	});
});

describe("the list", () => {
	const suggestion = (id: string, kind: "user" | "team" = "user") => ({ id, name: id, chip: id, kind, label: null });
	const github = [suggestion("alice"), suggestion("alina"), suggestion("example/core", "team")];
	const names = (matches: { shown: { name: string }[] }) => matches.shown.map(shown => shown.name);

	test("with nothing typed, every one; typing narrows by login, team, or display name, whatever the case, chosen ones kept", () => {
		expect(names(matchReviewers(github, ""))).toEqual(["alice", "alina", "example/core"]);
		expect(names(matchReviewers(github, "  "))).toEqual(["alice", "alina", "example/core"]);
		expect(names(matchReviewers(github, "AL"))).toEqual(["alice", "alina"]);
		expect(names(matchReviewers(github, "core"))).toEqual(["example/core"]);
		expect(matchReviewers(github, "nobody")).toEqual({ shown: [], more: 0, count: 0 });
		const bitbucket = reviewerSuggestions(undefined, BITBUCKET);
		expect(names(matchReviewers(bitbucket, "Priya Nat"))).toEqual(["Priya Natarajan"]);
		expect(matchReviewers(bitbucket, "alex").count).toBe(2);
		// The opaque account ID is not matched: "5" is in every ID and in no name.
		expect(matchReviewers(bitbucket, "5").count).toBe(0);
	});

	test("at most SHOWN_REVIEWERS show at once, and the rest are counted", () => {
		const many = reviewerSuggestions(undefined, found(Array.from({ length: 300 }, (_, index) => user(`person${index}`))));
		const all = matchReviewers(many, "");
		expect(all.shown.length).toBe(SHOWN_REVIEWERS);
		expect(all.more).toBe(300 - SHOWN_REVIEWERS);
		expect(matchReviewers(many, "person29").count).toBe(11);
	});

	test("a line beside the list while Timber reads, or when nobody is offered or matches", () => {
		expect(reviewerListNote(true, 0, 0)).toBe("Reading who can review.");
		expect(reviewerListNote(true, 4, 4)).toBe("Reading who can review. More may show.");
		expect(reviewerListNote(false, 0, 0)).toBe("Nobody to offer.");
		expect(reviewerListNote(false, 4, 0)).toBe("Nobody listed matches that.");
		expect(reviewerListNote(false, 4, 2)).toBeNull();
	});
});

describe("choosing", () => {
	const [priya, alex, alex2] = sampleBitbucketMembers;
	const suggestions = reviewerSuggestions(undefined, BITBUCKET);

	test("checking adds at the end, checking again takes it out, each once whatever its case", () => {
		expect(withReviewerToggled("", "alice")).toBe("alice");
		expect(withReviewerToggled("alice", "example/core")).toBe("alice, example/core");
		expect(withReviewerToggled("alice, example/core", "ALICE")).toBe("example/core");
		expect(withReviewerToggled("alice, Alice bob", "carol")).toBe("alice, bob, carol");
		expect(chosenReviewers("alice, Alice bob,")).toEqual(["alice", "bob"]);
		expect(withoutReviewerAt("alice, bob, carol", 1)).toBe("alice, carol");
		expect(withoutReviewerAt("alice", 0)).toBe("");
	});

	test("chips name each chosen one, in order: two people of one name told apart, one no longer offered by its id or the end of it", () => {
		expect(reviewerChips(`${priya!.id}, ${alex!.id}, ${alex2!.id}, 5b10a2844c20165700ede21g`, suggestions, true)).toEqual([
			{ id: priya!.id, name: "Priya Natarajan" },
			{ id: alex!.id, name: "Alex Doe (ID ...555555)" },
			{ id: alex2!.id, name: "Alex Doe (ID ...0a1b2c)" },
			{ id: "5b10a2844c20165700ede21g", name: "ID ...ede21g" },
		]);
		expect(reviewerChips("alice, zed", [{ id: "alice", name: "alice", chip: "alice", kind: "user", label: null }], false)).toEqual([{ id: "alice", name: "alice" }, { id: "zed", name: "zed" }]);
		expect(reviewerChips("", suggestions, true)).toEqual([]);
	});
});

describe("the keys in the Reviewers box", () => {
	const at = (key: string, change: Partial<{ open: boolean; count: number; active: number; box: string }> = {}) =>
		reviewerKeyAction(key, { open: true, count: 3, active: -1, box: "", ...change });

	test("the arrows open the list, then move", () => {
		expect(at("ArrowDown", { open: false })).toEqual({ kind: "open" });
		expect(at("ArrowUp", { open: false })).toEqual({ kind: "open" });
		expect(at("ArrowDown")).toEqual({ kind: "step", step: 1 });
		expect(at("ArrowUp")).toEqual({ kind: "step", step: -1 });
		expect(at("ArrowDown", { count: 0 })).toBeNull();
	});

	test("Space and Enter toggle the marked one; a space is typed with none marked", () => {
		expect(at(" ", { active: 1 })).toEqual({ kind: "toggle" });
		expect(at("Enter", { active: 1 })).toEqual({ kind: "toggle" });
		expect(at(" ", { box: "Alex" })).toBeNull();
		expect(at(" ", { open: false, active: 1 })).toBeNull();
	});

	test("Enter with the list open or text typed, and none marked, marks the first match and never submits; only closed and empty it submits", () => {
		expect(at("Enter", { box: "ali" })).toEqual({ kind: "mark-first" });
		expect(at("Enter", { box: "ali", open: false })).toEqual({ kind: "mark-first" });
		expect(at("Enter")).toEqual({ kind: "mark-first" });
		expect(at("Enter", { open: false })).toBeNull();
	});

	test("Escape closes the list, then is the dialog's; Backspace in the empty box takes out the last chip", () => {
		expect(at("Escape")).toEqual({ kind: "close" });
		expect(at("Escape", { open: false })).toBeNull();
		expect(at("Backspace")).toEqual({ kind: "remove-last" });
		expect(at("Backspace", { box: "a" })).toBeNull();
		expect(at("Delete")).toBeNull();
		expect(at("a")).toBeNull();
	});
});

describe("what a key in the Reviewers box does", () => {
	const shown = ["alice", "bob", "carol"];
	const box = (change: Partial<Parameters<typeof reviewerKeyStep>[1]> = {}) =>
		({ open: true, count: 3, active: -1, box: "", marked: null, shown, matched: shown, value: "dana, erin", repeat: false, disabled: false, ...change });
	const step = (key: string, change: Partial<Parameters<typeof reviewerKeyStep>[1]> = {}) => reviewerKeyStep(key, { ...box(change), active: (change.shown ?? shown).indexOf(change.marked ?? "") });
	const kept = { open: true, marked: null, value: "dana, erin" };

	test("the arrows open the closed list, then move the mark and wrap", () => {
		expect(step("ArrowDown", { open: false })).toEqual({ ...kept, open: true });
		expect(step("ArrowDown")).toEqual({ ...kept, marked: "alice" });
		expect(step("ArrowUp")).toEqual({ ...kept, marked: "carol" });
		expect(step("ArrowDown", { marked: "carol" })).toEqual({ ...kept, marked: "alice" });
		expect(step("ArrowUp", { marked: "alice" })).toEqual({ ...kept, marked: "carol" });
		expect(step("ArrowDown", { marked: "bob" })).toEqual({ ...kept, marked: "carol" });
		// A mark no longer listed starts again from the end it moves from.
		expect(step("ArrowDown", { marked: "zed" })).toEqual({ ...kept, marked: "alice" });
		expect(step("ArrowDown", { shown: [], count: 0 })).toBeNull();
	});

	test("Space and Enter toggle the marked id; Enter with none marked marks the first match", () => {
		expect(step(" ", { marked: "bob" })).toEqual({ ...kept, marked: "bob", value: "dana, erin, bob" });
		expect(step("Enter", { marked: "bob", value: "dana, bob" })).toEqual({ ...kept, marked: "bob", value: "dana" });
		expect(step("Enter", { open: false, box: "car", matched: ["carol"] })).toEqual({ ...kept, marked: "carol" });
		expect(step("Enter", { matched: [] })).toEqual(kept);
		expect(step("Enter", { open: false })).toBeNull();
	});

	test("Escape closes and unmarks; Backspace in the empty box takes the last chip, unless held", () => {
		expect(step("Escape", { marked: "bob" })).toEqual({ ...kept, open: false });
		expect(step("Backspace")).toEqual({ ...kept, value: "dana" });
		expect(step("Backspace", { value: "" })).toEqual({ ...kept, value: "" });
		expect(step("Backspace", { repeat: true })).toBeNull();
		expect(step("Backspace", { box: "a" })).toBeNull();
	});

	test("no key is the field's while Timber runs", () => {
		expect(step("ArrowDown", { disabled: true })).toBeNull();
		expect(step("Enter", { disabled: true, marked: "bob" })).toBeNull();
	});
});

describe("the quiet lines under the field", () => {
	test("none while Timber reads, or when every list was read whole without code owners", () => {
		expect(reviewerNotes(null, "github")).toEqual([]);
		expect(reviewerNotes(found([user("bob")]), "github")).toEqual([]);
	});

	test("the code owners GitHub asks anyway, not added, and honest when that list is incomplete", () => {
		const owners = [user("alice", { codeOwner: true }), { ...user("example/core"), kind: "team" as const, codeOwner: true }, user("bob")];
		expect(reviewerNotes(found(owners), "github")).toEqual(["GitHub asks the code owners for a review anyway: alice and example/core. They are not added here."]);
		expect(reviewerNotes(found(owners, [missing("code-owners", "failed", "Too many changed files.")]), "github")).toEqual([
			"GitHub asks the code owners for a review anyway, and maybe others Timber could not read: alice and example/core. They are not added here.",
			"Some who can review may be missing: Timber could not read all the code owners. Too many changed files.",
		]);
	});

	test("at most ten code owners are named, the rest counted", () => {
		const owners = Array.from({ length: 12 }, (_, index) => user(`owner${index}`, { codeOwner: true }));
		expect(reviewerNotes(found(owners), "github")).toEqual(["GitHub asks the code owners for a review anyway: owner0, owner1, owner2, owner3, owner4, owner5, owner6, owner7, owner8, owner9 and 2 more. They are not added here."]);
	});

	test("lists Timber could not read whole, each diagnostic once, and the account it could not tell", () => {
		const lookup = found([], [missing("collaborators"), missing("teams"), missing("account")]);
		expect(reviewerNotes(lookup, "github")).toEqual([
			"Some who can review may be missing: Timber could not read all the collaborators and teams. GitHub could not be reached.",
			"Timber could not tell which account is yours, so you may be offered too. GitHub could not be reached.",
		]);
		expect(reviewerNotes(found([], [missing("members", "forbidden", "No scope."), missing("default-reviewers", "sign-in-needed", "No login.")], "bitbucket"), "bitbucket"))
			.toEqual(["Some who can review may be missing: Timber could not read all the workspace members and default reviewers. No scope. No login."]);
	});

	test("why nobody could be read, and what is offered instead", () => {
		expect(reviewerNotes({ ok: false, message: "timber __app-reviewers exited with code 1: unknown command." }, "github"))
			.toEqual(["Timber could not say who can review, so only reviewers of this repository's pull requests are offered. timber __app-reviewers exited with code 1: unknown command."]);
		expect(reviewerNotes({ ok: true, outcome: "failed", reason: "not-supported", diagnostic: "Not on GitHub." }, "bitbucket"))
			.toEqual(["Timber could not say who can review, so nobody is offered. Not on GitHub."]);
	});

	test("what is read again later, and the display names of Bitbucket account IDs", () => {
		// A login fixed meanwhile reads better; a missing saved base waits for a new commit.
		expect([null, found([]), found([], [missing("teams", "forbidden")]), found([], [missing("teams")]), found([], [missing("code-owners", "failed")]), found([], [missing("code-owners", "no-base")])].map(reviewersWorthReadingAgain))
			.toEqual([false, false, true, true, true, false]);
		expect(reviewersWorthReadingAgain({ ok: false, message: "x" })).toBe(true);
		expect(reviewersWorthReadingAgain({ ok: true, outcome: "failed", reason: "not-supported", diagnostic: "x" })).toBe(false);
		expect(reviewersWorthReadingAgain({ ok: true, outcome: "failed", reason: "failed", diagnostic: "x" })).toBe(true);
		expect(reviewerNamesOf(BITBUCKET).get(sampleBitbucketMembers[0]!.id)).toBe("Priya Natarajan");
		expect(reviewerNamesOf(found([user("alice")])).size).toBe(0);
	});
});

async function started(repositories: Repository[] = sampleRepositories) {
	const engine = createMockEngine(repositories, undefined, { commandMilliseconds: 0 });
	engine.setPullRequests(TIMBER, withoutPortability());
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	const worktreeAt = (path: string): Worktree => store.getState().repositories.flatMap(repository => repository.worktrees).find(candidate => candidate.path === path)!;
	const open = (path: string) => {
		const worktree = worktreeAt(path);
		store.select(worktree.id);
		store.showTab("pull-request");
		store.startPullRequestForm(TIMBER, worktree);
		return worktree.id;
	};
	const panel = () => {
		const markup = renderToStaticMarkup(<App store={store} />);
		return markup.slice(markup.indexOf('id="workspace-panel"'));
	};
	return { engine, store, open, panel, worktreeAt };
}

describe("the form reads who can review in the background", () => {
	test("the form opens before Timber answers, offers what it did before until then, and is never filled in", async () => {
		const { engine, store, open, panel } = await started();
		engine.holdReviewers();
		const id = open(PORTABILITY);
		await settle();
		expect(engine.reviewerReads(PORTABILITY)).toBe(1);
		expect(panel()).toContain('name="reviewers"');
		const form = () => store.getState().pullRequestForms[id]!;
		expect(form().suggested.lookup).toBeNull();
		expect(form().suggested.reading).not.toBeNull();
		expect(panel()).not.toContain("GitHub asks the code owners");
		engine.releaseReviewers();
		await settle();
		expect(form().suggested.reading).toBeNull();
		expect(form().suggested.lookup).toMatchObject({ ok: true, outcome: "found", host: "github" });
		expect(form().reviewers).toBe("");
		expect(panel()).toContain("GitHub asks the code owners for a review anyway: alice and example/core. They are not added here.");
		// The code owners are not passed.
		expect(panel()).not.toContain("--reviewer");
	});

	test("showing the tab again does not read again, a new commit does, and only the latest read's answer is kept", async () => {
		const { engine, store, open, worktreeAt } = await started();
		const id = open(PORTABILITY);
		await settle();
		store.startPullRequestForm(TIMBER, worktreeAt(PORTABILITY));
		await settle();
		expect(engine.reviewerReads(PORTABILITY)).toBe(1);
		engine.holdReviewers();
		const moved = { ...worktreeAt(PORTABILITY), head: "f".repeat(40) };
		engine.setReviewers(PORTABILITY, found([user("newcomer")]));
		store.startPullRequestForm(TIMBER, moved);
		// While that read runs, showing the tab again starts no other.
		store.startPullRequestForm(TIMBER, moved);
		expect(engine.reviewerReads(PORTABILITY)).toBe(2);
		// The last answer stays while the new read runs.
		expect(store.getState().pullRequestForms[id]?.suggested.lookup).toMatchObject({ outcome: "found" });
		engine.releaseReviewers();
		await settle();
		expect(store.getState().pullRequestForms[id]?.suggested.lookup).toEqual(found([user("newcomer")]));
		expect(store.getState().pullRequestForms[id]?.suggested.head).toBe("f".repeat(40));
	});

	test("an answer that may read better later is read again when the tab shows a minute after it came, and one that will not is not", async () => {
		const { engine, store, open, worktreeAt } = await started();
		engine.setReviewers(PORTABILITY, found([], [missing("collaborators", "sign-in-needed", "No GitHub login.")]));
		const id = open(PORTABILITY);
		await settle();
		const answeredAt = store.getState().pullRequestForms[id]!.suggested.answeredAt;
		expect(engine.reviewerReads(PORTABILITY)).toBe(1);
		const now = spyOn(Date, "now");
		try {
			now.mockReturnValue(answeredAt + 59_000);
			store.startPullRequestForm(TIMBER, worktreeAt(PORTABILITY));
			expect(engine.reviewerReads(PORTABILITY)).toBe(1);
			now.mockReturnValue(answeredAt + 60_000);
			engine.setReviewers(PORTABILITY, found([user("bob")]));
			store.startPullRequestForm(TIMBER, worktreeAt(PORTABILITY));
			expect(engine.reviewerReads(PORTABILITY)).toBe(2);
			await settle();
			expect(store.getState().pullRequestForms[id]?.suggested.lookup).toEqual(found([user("bob")]));
			// Whole now: no more reads, however long after.
			now.mockReturnValue(answeredAt + 3_600_000);
			store.startPullRequestForm(TIMBER, worktreeAt(PORTABILITY));
			expect(engine.reviewerReads(PORTABILITY)).toBe(2);
		} finally {
			now.mockRestore();
		}
	});

	test("the incomplete and offline samples show their quiet lines in the tab", async () => {
		const { engine, open, panel } = await started();
		const [, apiServer] = sampleRepositories;
		const answer = await engine.readReviewers({ repository: apiServer!.path, worktree: apiServer!.worktrees[0]!.path });
		engine.setReviewers(PORTABILITY, answer);
		open(PORTABILITY);
		await settle();
		expect(panel()).toContain("Some who can review may be missing: Timber could not read all the teams.");
	});

	test("an engine that does not answer leaves the field as before, with a quiet line", async () => {
		const { engine, open, panel } = await started();
		engine.readReviewers = async () => {
			throw new Error("bridge closed");
		};
		open(PORTABILITY);
		await settle();
		expect(panel()).toContain("Timber could not say who can review, so only reviewers of this repository&#x27;s pull requests are offered. The app did not hear who can review: bridge closed");
	});
});

describe("the mock engine acts out timber __app-reviewers", () => {
	const engine = createMockEngine([...sampleRepositories, sampleStatesRepository, sampleMergedRepository, sampleAgentsRepository], undefined, { commandMilliseconds: 0 });
	const read = (repository: Repository) => engine.readReviewers({ repository: repository.path, worktree: repository.worktrees[0]!.path });

	test("GitHub with code owners, an incomplete GitHub list, Bitbucket, GitHub offline, and a remote on neither host", async () => {
		const [timber, apiServer] = sampleRepositories;
		const github = await read(timber!);
		expect(github).toMatchObject({ ok: true, outcome: "found", host: "github", incomplete: [] });
		expect(github.ok && github.outcome === "found" && github.reviewers.filter(candidate => candidate.codeOwner).map(candidate => candidate.id)).toEqual(["alice", "example/core"]);
		expect(await read(apiServer!)).toMatchObject({ outcome: "found", incomplete: [{ list: "teams", reason: "forbidden" }] });
		expect(await read(sampleStatesRepository)).toEqual(BITBUCKET);
		const offline = await read(sampleMergedRepository);
		expect(offline).toMatchObject({ outcome: "found", host: "github", reviewers: [{ id: "example/payments", codeOwner: true }] });
		expect(offline.ok && offline.outcome === "found" && offline.incomplete.map(list => `${list.list} ${list.reason}`)).toEqual(["collaborators offline", "teams offline", "account offline"]);
		expect(await read(sampleAgentsRepository)).toMatchObject({ ok: true, outcome: "failed", reason: "not-supported" });
	});

	test("as the main process: a repository in the list, a full path, and a registered worktree", async () => {
		expect(await engine.readReviewers({ repository: "/elsewhere", worktree: "/elsewhere/w" })).toEqual({ ok: false, message: "/elsewhere is not a repository in the app's list." });
		expect(await engine.readReviewers({ repository: TIMBER, worktree: "relative" })).toEqual({ ok: false, message: "The request for reviewers names no full worktree path." });
		expect(await engine.readReviewers({ repository: TIMBER, worktree: "/work/nowhere" })).toMatchObject({ ok: true, outcome: "failed", reason: "failed" });
	});

	test("timber pr on Bitbucket takes account IDs, refuses display names, and lists the requested ones by name", () => {
		const repository = sampleStatesRepository;
		const worktree = repository.worktrees.find(candidate => candidate.branch !== null)!;
		const ask = (reviewers: string[]) => ({ repository: repository.path, worktree: worktree.path, title: "Invoices", body: "", base: null, draft: false, reviewers });
		const [priya, alex] = sampleBitbucketMembers;
		const created = actOutPullRequest(repository, worktree, ask([priya!.id, alex!.id]), "created-reviewer-failed");
		expect(created.result).toMatchObject({ outcome: "created", reviewers: [
			{ name: priya!.id, kind: "user", result: "failed", diagnostic: BITBUCKET_REVIEWER_REFUSED },
			{ name: alex!.id, kind: "user", result: "requested" },
		] });
		expect(created.opened?.reviewers.map(reviewer => reviewer.name)).toEqual(["Alex Doe"]);
		const refused = actOutPullRequest(repository, worktree, ask(["Priya Natarajan"]), "created");
		expect(refused.result).toMatchObject({ outcome: "refused", failure: { diagnostic: "Each --reviewer on bitbucket.org must be an Atlassian account ID, not a display name." } });
	});
});
