import { describe, expect, spyOn, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine, sampleAgentsRepository, sampleMergedRepository, sampleRepositories, sampleStatesRepository } from "../src/mainview/engine/mock";
import { actOutPullRequest, BITBUCKET_REVIEWER_REFUSED } from "../src/mainview/engine/mock-pr";
import { sampleAnswer } from "../src/mainview/engine/mock-pull-requests";
import { sampleBitbucketMembers } from "../src/mainview/engine/mock-reviewers";
import {
	SHOWN_REVIEWERS, matchReviewers, removesLastChip, reviewerChips, reviewerFieldOf, reviewerNamesOf, reviewerNotes, reviewerSuggestions, reviewersHostOf, reviewersWorthReadingAgain, withReviewerPicked, withoutReviewer,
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
			{ id: "alice", name: "alice", kind: "user", label: "code owner" },
			{ id: "example/core", name: "example/core", kind: "team", label: "team, code owner" },
			{ id: "Bob", name: "Bob", kind: "user", label: null },
			{ id: "zed", name: "zed", kind: "user", label: null },
			// From the pull requests, without the ones Timber listed and without the bot.
			{ id: "carol", name: "carol", kind: "user", label: null },
			{ id: "example/maintainers", name: "example/maintainers", kind: "team", label: "team" },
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
		expect(suggestions[0]).toEqual({ id: sampleBitbucketMembers[0]!.id, name: "Priya Natarajan", kind: "user", label: "default reviewer" });
		expect(suggestions.filter(suggestion => suggestion.name === "Alex Doe").map(suggestion => suggestion.label)).toEqual(["ID ...555555", "ID ...0a1b2c"]);
		// The pull requests' Bitbucket reviewers are display names without an ID, so they are not offered.
		expect(reviewerSuggestions(list, null)).toEqual([]);
	});

	test("the field's suggestions, host, and notes come together, the same for the tab and the one-click dialog", () => {
		const list = sampleAnswer(sampleRepositories[0]!);
		const lookup = found([user("alice", { codeOwner: true })]);
		expect(reviewerFieldOf(list, lookup)).toEqual({ suggestions: reviewerSuggestions(list, lookup), host: reviewersHostOf(list, lookup), notes: reviewerNotes(lookup, reviewersHostOf(list, lookup)) });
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

	test("a Bitbucket name is matched by the display name, and a pick puts the account ID in the text", () => {
		const suggestions = reviewerSuggestions(undefined, BITBUCKET);
		expect(matchReviewers(suggestions, "natar", true).map(suggestion => suggestion.name)).toEqual(["Priya Natarajan"]);
		expect(matchReviewers(suggestions, "alex", true).length).toBe(2);
		// A display name holds spaces: only a comma ends the name being typed.
		expect(matchReviewers(suggestions, "Priya Nat", true).map(suggestion => suggestion.name)).toEqual(["Priya Natarajan"]);
		expect(reviewerChips("Priya Nat", suggestions)).toEqual([]);
		// The opaque account ID is not matched: "5" is in every ID and in no name.
		expect(matchReviewers(suggestions, "5", true)).toEqual([]);
		expect(matchReviewers(suggestions, "e", true).map(suggestion => suggestion.name)).toEqual(["Priya Natarajan", "Alex Doe", "Alex Doe", "Erin Example", "Sam Lee"].filter(name => name.toLowerCase().includes("e")));
		const picked = withReviewerPicked("Priya Nat", sampleBitbucketMembers[0]!.id, true);
		expect(picked).toBe(`${sampleBitbucketMembers[0]!.id},`);
		// Already picked: not offered again, and the next name may hold spaces too.
		expect(matchReviewers(suggestions, `${picked}priya`, true)).toEqual([]);
		expect(matchReviewers(suggestions, `${picked}Sam L`, true).map(suggestion => suggestion.name)).toEqual(["Sam Lee"]);
	});

	test("at most SHOWN_REVIEWERS show at once", () => {
		const many = reviewerSuggestions(undefined, found(Array.from({ length: 300 }, (_, index) => user(`person${index}`))));
		expect(matchReviewers(many, "p").length).toBe(SHOWN_REVIEWERS);
	});
});

describe("the Bitbucket chips", () => {
	const [priya, alex] = sampleBitbucketMembers;
	const suggestions = reviewerSuggestions(undefined, BITBUCKET);

	test("each reviewer before the name being typed, named when Timber listed it, else by the id typed", () => {
		expect(reviewerChips(`${priya!.id}, 5b10a2844c20165700ede21g ${alex!.id}, sa`, suggestions)).toEqual([
			{ id: priya!.id, name: "Priya Natarajan" },
			{ id: "5b10a2844c20165700ede21g", name: "5b10a2844c20165700ede21g" },
			{ id: alex!.id, name: "Alex Doe" },
		]);
		expect(reviewerChips("sa", suggestions)).toEqual([]);
	});

	test("Backspace in the empty box on Bitbucket puts away the last chip, and nothing else does", () => {
		expect(removesLastChip("Backspace", "", true)).toBe(true);
		expect(removesLastChip("Backspace", "Sa", true)).toBe(false);
		expect(removesLastChip("Backspace", "", false)).toBe(false);
		expect(removesLastChip("Delete", "", true)).toBe(false);
	});

	test("removing one keeps the others in order and the name being typed", () => {
		const text = `${priya!.id}, a1 a2,Sam L`;
		expect(withoutReviewer(text, 0)).toBe("a1,a2,Sam L");
		expect(withoutReviewer(text, 2)).toBe(`${priya!.id},a1,Sam L`);
		expect(withoutReviewer("a1,", 0)).toBe("");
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
