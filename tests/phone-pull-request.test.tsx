import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { describePullRequestTab } from "../src/mainview/pull-request-tab-format";
import { type PullRequestComments, commentText } from "../src/shared/pull-request-comments";
import type { PullRequestComment } from "../src/shared/pull-request-comments";
import type { IssueDetailsResult } from "../src/shared/issue-details";
import type { IssueLookup } from "../src/shared/issues";
import type { IssueLink, Worktree } from "../src/shared/model";
import type { PullRequest, PullRequestEntry, PullRequestList } from "../src/shared/pull-requests";
import { describePullComments, headingWithCount, noCommentsAnswer, plannedPullRead, toggledFold } from "../src/phone/pull-comments";
import { describeIssueView } from "../src/phone/pull-issue";
import { PullRequestPanel } from "../src/phone/screens/PullRequestPanel";
import type { PullSection } from "../src/phone/pull-comments";
import type { PullTab } from "../src/phone/use-pull-tab";
import type { Read } from "../src/phone/use-read";

/*
 * The Pull request tab of the Worktree screen (issue 819): what it draws for each state of the pull request and its
 * issue, and the pure parts it is made of. Every text from the host or a tracker must come out as plain text.
 */

const PATH = "/work/timber-worktrees/feat-x";
const BRANCH = "feat/x";

const pull = (fields: Partial<PullRequest> = {}): PullRequest => ({
	number: 42, url: "https://github.com/example/timber/pull/42", title: "Look up GitHub issues", state: "open", baseBranch: "main",
	checks: { summary: "failing", passing: 1, failing: 1, pending: 1, runs: [
		{ name: "lint", status: "passing", url: "https://github.com/example/timber/actions/runs/2" },
		{ name: "legacy", status: "pending", url: null },
		{ name: "test (macos)", status: "failing", url: "https://github.com/example/timber/actions/runs/1" },
		{ name: "docs", status: "skipped", url: "javascript:alert(1)" },
	] },
	review: "changes-requested",
	reviewers: [{ name: "example/maintainers", kind: "team", state: "requested", url: "https://github.com/orgs/example/teams/maintainers" }, { name: "bob", kind: "user", state: "changes-requested", url: null }],
	reviewersComplete: true, description: "Closes #41.", viewerIsAuthor: null, ...fields,
});
const found = (fields: Partial<PullRequest> = {}): PullRequestEntry => ({ path: PATH, branch: BRANCH, outcome: "found", pullRequest: pull(fields) });
const listOf = (entry: PullRequestEntry, host: "github" | "bitbucket" = "github"): PullRequestList => ({ ok: true, host, worktrees: [entry] });

const worktree = (issue: IssueLink | null = null, branch: string | null = BRANCH): Worktree => ({ path: PATH, branch, issue } as unknown as Worktree);
const settled = <T,>(result: T | null, problem: string | null = null, reading = false): Read<T> => ({ result, problem, reading });
const comment = (fields: Partial<PullRequestComment> & Pick<PullRequestComment, "id">): PullRequestComment => ({
	replyTo: null, author: "mona", createdAt: "2026-12-09T10:00:00Z", updatedAt: "2026-12-09T10:00:00Z", body: "text", deleted: false,
	path: null, newLine: null, oldLine: null, originalNewLine: null, originalOldLine: null, outdated: false, resolved: false, ...fields,
});
const answer = (comments: PullRequestComment[], number = 42, branch = BRANCH): PullRequestComments => ({
	ok: true, outcome: "found", branch, host: "github", pullRequest: { number, url: "https://github.com/example/timber/pull/42", state: "open", headCommit: null }, complete: true, comments,
});
const NO_ISSUE = settled<IssueLookup>(null);
const NO_DETAILS = settled<IssueDetailsResult>(null);

interface Shown { list: PullRequestList | undefined; issue?: IssueLink | null; comments?: Read<PullRequestComments>; lookup?: Read<IssueLookup>; details?: Read<IssueDetailsResult>; folded?: PullSection[]; branch?: string | null }
const render = (shown: Shown) => {
	const pullTab: PullTab = { comments: shown.comments ?? settled<PullRequestComments>(null, null, true), issue: shown.lookup ?? NO_ISSUE, details: shown.details ?? NO_DETAILS, folded: new Set(shown.folded ?? []), toggle: () => undefined, settled: true, spot: { get: () => null, set: () => undefined } };
	return renderToStaticMarkup(<PullRequestPanel worktree={worktree(shown.issue ?? null, shown.branch === undefined ? BRANCH : shown.branch)} list={shown.list} pull={pullTab} />);
};
const names = (markup: string) => [...markup.matchAll(/<span class="pull-name">([^<]*)/g)].map(each => each[1]!.trim());

describe("the pull request, as GitHub reports it", () => {
	const markup = render({ list: listOf(found()), comments: settled(answer([comment({ id: "g", body: "Thanks", resolved: null })])) });

	test("says its title, state, number, base, and a link that opens in the browser", () => {
		expect(markup).toContain('<h2 class="pull-title">Look up GitHub issues</h2>');
		expect(markup).toContain('<span class="pull-state">Open</span><span>#42</span><span>into main</span>');
		expect(markup).toContain('<a class="button-second" href="https://github.com/example/timber/pull/42" target="_blank" rel="noopener noreferrer" title="Open pull request #42 on GitHub in the browser">Open in browser</a>');
		expect(markup).toContain('role="tabpanel"');
	});

	test("lists the checks with the failing first, each with its result, and links only the ones the page can open", () => {
		expect(names(markup).slice(0, 4)).toEqual(["test (macos)", "legacy", "lint", "docs"]);
		expect(markup).toContain('<p class="pull-said failing">Checks fail: 1 failing, 1 pending, 1 passing, 1 skipped.</p>');
		expect(markup).toContain('<a class="row pull-row" href="https://github.com/example/timber/actions/runs/1" target="_blank" rel="noopener noreferrer" aria-label="Open test (macos) in the browser, failing" title="Open test (macos) in the browser">');
		expect(markup).toContain('<span class="row-detail failing">failing</span>');
		// A pending check with no address, and one whose address is not a web link, are rows with no link.
		expect(markup).toContain('<div class="row pull-row"><span class="row-text"><span class="pull-name">legacy</span></span><span class="row-detail">pending</span><span class="pull-no-link"></span></div>');
		expect(markup).not.toContain("javascript:");
		expect(markup).toContain('<div class="row pull-row"><span class="row-text"><span class="pull-name">docs</span></span><span class="row-detail">skipped</span><span class="pull-no-link"></span></div>');
	});

	test("says the review and its reviewers, with a word for a team", () => {
		expect(markup).toContain('<p class="pull-said failing"><b>Changes requested.</b> A reviewer asked for changes.</p>');
		expect(markup).toContain('<span class="pull-name">example/maintainers <span class="row-detail">team</span></span>');
		expect(markup).toContain('aria-label="Open example/maintainers on GitHub in the browser, requested"');
		expect(markup).toContain('<span class="row-detail failing">changes requested</span>');
	});

	test("folds under headings that are buttons with their counts, all open", () => {
		expect(markup).toContain('<h3 class="group-name"><button type="button" class="pull-fold" data-section="checks" aria-expanded="true" aria-controls="pull-checks">Checks · 4<svg');
		for (const section of ["Review · 2", "Comments · 1", "Description<"]) expect(markup).toContain(`>${section}`);
		expect(markup).toContain('<div id="pull-checks">');
	});

	test("shows a general comment, and the description", () => {
		expect(markup).toContain('<p class="pull-said" role="status">1 comment on #42.</p>');
		expect(markup).toContain('<section class="pull-thread" aria-label="Review comment from mona">');
		expect(markup).toContain('<b>mona</b>');
		expect(markup).toContain('<div class="pull-block pull-text">Closes #41.</div>');
	});
});

describe("folded sections", () => {
	test("are not drawn, and their buttons say so", () => {
		const markup = render({ list: listOf(found()), folded: ["checks", "description"] });
		expect(markup).toContain('data-section="checks" aria-expanded="false"');
		expect(markup).not.toContain('id="pull-checks"');
		expect(markup).not.toContain("test (macos)");
		expect(markup).not.toContain("Closes #41.");
		expect(markup).toContain('id="pull-review"');
	});
});

describe("Bitbucket", () => {
	test("says Bitbucket in its words, and the review as it works out from the reviewers", () => {
		const markup = render({ list: listOf(found({ review: "review-required", checks: { summary: "none", passing: 0, failing: 0, pending: 0, runs: [] } }), "bitbucket") });
		expect(markup).toContain('title="Open pull request #42 on Bitbucket in the browser"');
		expect(markup).toContain("It waits for its reviewers: none has approved it yet.");
		expect(markup).toContain("No checks were reported for the head commit.");
	});
});

describe("when there is no pull request to show", () => {
	const expectQuiet = (shown: Shown, entry: PullRequestEntry | null, branch: string | null = BRANCH) => {
		const view = describePullRequestTab(shown.list, entry, branch);
		if (view.kind === "found") throw new Error("not a quiet view");
		const markup = render(shown);
		expect(markup).toContain(`<div class="pull-block"><h2 class="pull-title">${view.title}</h2><p class="pull-line-text">${view.text.replace(/&/g, "&amp;")}</p></div>`);
		expect(markup).not.toContain("pull-fold");
	};

	test("none, waiting, a failed list, and a failed entry say what the desktop's tab says", () => {
		expectQuiet({ list: listOf({ path: PATH, branch: BRANCH, outcome: "none" }) }, { path: PATH, branch: BRANCH, outcome: "none" });
		expectQuiet({ list: undefined }, null);
		expectQuiet({ list: { ok: false, message: "Timber is not ready" } }, null);
		const failed: PullRequestEntry = { path: PATH, branch: BRANCH, outcome: "failed", reason: "sign-in-needed", diagnostic: "No usable GitHub login." };
		expectQuiet({ list: listOf(failed) }, failed);
	});

	test("a worktree with no pull request and no issue shows nothing else", () => {
		const markup = render({ list: listOf({ path: PATH, branch: BRANCH, outcome: "none" }) });
		expect(markup).toContain("No pull request yet");
		expect(markup).not.toContain('id="pull-issue"');
	});
});

describe("text from the host is plain text", () => {
	test("a link the page cannot open draws no link and no Open in browser, and markup is escaped", () => {
		const hostile = '<img src=x onerror="alert(1)">';
		const markup = render({
			list: listOf(found({ url: "javascript:alert(1)", title: hostile, description: `<script>alert(1)</script>${hostile}` })),
			comments: settled(answer([comment({ id: "1", body: commentText(hostile), author: "<b>mona</b>" })])),
		});
		expect(markup).not.toContain("javascript:");
		expect(markup).not.toContain("Open in browser");
		expect(markup).not.toContain("<img");
		expect(markup).not.toContain("<script");
		expect(markup).not.toContain("<b>mona</b>");
		expect(markup).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
		expect(markup).toContain("&lt;b&gt;mona&lt;/b&gt;");
	});
});

describe("the comments, by where they are", () => {
	const threads = [
		comment({ id: "1", path: "README.md", newLine: 3, body: "Why 5?" }),
		comment({ id: "2", replyTo: "1", author: "hubot", path: "README.md", newLine: 3, body: "A setting." }),
		comment({ id: "3", path: "src/a.ts", newLine: null, originalNewLine: 12, outdated: true, resolved: true, body: "Loops." }),
		comment({ id: "4", path: "src/b.ts", oldLine: 5, body: "Removed." }),
		comment({ id: "5", resolved: true, body: "General, resolved." }),
		comment({ id: "6", author: null, deleted: true, body: "", path: "src/c.ts", newLine: 1 }),
	];
	const markup = render({ list: listOf(found()), comments: settled(answer(threads)) });

	test("general comments come first, then each file's, with their place and flags joined by a dot only between parts", () => {
		expect(markup.indexOf("General, resolved.")).toBeLessThan(markup.indexOf("Why 5?"));
		expect(markup).toContain('<span class="commit-path">README.md, line 3</span></p>');
		expect(markup).toContain('<span class="commit-path">src/b.ts, removed line 5</span></p>');
		expect(markup).toContain('<span class="commit-path">src/a.ts</span><span class="row-detail">Written on line 12 · <span class="pull-outdated">outdated</span> · resolved</span>');
		expect(markup).toContain('<p class="pull-where"><span class="row-detail">resolved</span></p>');
	});

	test("replies sit under their thread, and a deleted comment says so", () => {
		expect(markup).toContain("<ul><li>");
		expect(markup.indexOf("A setting.")).toBeGreaterThan(markup.indexOf("Why 5?"));
		expect(markup).toContain("This comment was deleted.");
		expect(markup).toContain("A former user");
		expect(markup).toContain("5 comments on #42.");
	});
});

describe("the comments' read", () => {
	test("says it is reading before the first answer, and no count", () => {
		const view = describePullComments(settled<PullRequestComments>(null, null, true), BRANCH, 42);
		expect(view).toEqual({ state: { text: "Reading review comments", detail: null, problem: false }, threads: [], count: null });
	});

	test("lists the threads and counts the comments not deleted", () => {
		const view = describePullComments(settled(answer([comment({ id: "1" }), comment({ id: "2", deleted: true }), comment({ id: "3", path: "a.ts", newLine: 2 })])), BRANCH, 42);
		expect(view.state?.text).toBe("2 comments on #42.");
		expect(view.count).toBe(2);
		expect(view.threads.map(thread => thread.root.id)).toEqual(["1", "2", "3"]);
	});

	test("a rejected read is a failure with its reason, no count, and with earlier threads they stay listed", () => {
		const without = describePullComments(settled<PullRequestComments>(null, "Timber did not answer in time."), BRANCH, 42);
		expect(without).toEqual({ state: { text: "Could not read the review comments.", detail: "Timber did not answer in time.", problem: true }, threads: [], count: null });
		const kept = describePullComments(settled(answer([comment({ id: "1", body: "Kept" })]), "Timber did not answer in time."), BRANCH, 42);
		expect(kept.state).toEqual(without.state);
		expect(kept.count).toBeNull();
		expect(kept.threads.map(thread => thread.root.id)).toEqual(["1"]);
	});

	test("the last answer stays while a newer read runs", () => {
		const view = describePullComments(settled(answer([comment({ id: "1" })]), null, true), BRANCH, 42);
		expect(view.state?.text).toBe("1 comment on #42.");
		expect(view.count).toBe(1);
	});

	test("another pull request's or another branch's comments never show", () => {
		expect(describePullComments(settled(answer([comment({ id: "1" })], 41)), BRANCH, 42).threads).toEqual([]);
		expect(describePullComments(settled(answer([comment({ id: "1" })], 42, "other")), BRANCH, 42).threads).toEqual([]);
		expect(describePullComments(settled(answer([comment({ id: "1" })], 42, "other")), BRANCH, 42).state).toBeNull();
	});

	test("what Timber says when there is none, or why it cannot be read, is its line, with its words as detail", () => {
		expect(describePullComments(settled(noCommentsAnswer(BRANCH)), BRANCH, 42).state?.text).toBe("No open pull request, so no review comments.");
		const failed: PullRequestComments = { ok: true, outcome: "failed", branch: BRANCH, reason: "sign-in-needed", diagnostic: "No usable GitHub login." };
		const view = describePullComments(settled(failed), BRANCH, 42);
		expect(view.state).toMatchObject({ detail: "No usable GitHub login.", problem: true });
		expect(view.count).toBeNull();
		const refused = describePullComments(settled<PullRequestComments>({ ok: false, message: "timber exited with code 2" }), BRANCH, 42);
		expect(refused.state).toMatchObject({ detail: "timber exited with code 2", problem: true });
	});

	test("the panel writes a failure's detail as its own line, since a touch screen has no tooltip", () => {
		const markup = render({ list: listOf(found()), comments: settled<PullRequestComments>(null, "Timber did not answer in time.") });
		expect(markup).toContain('<p class="pull-said failing" role="status">Could not read the review comments.</p><p class="pull-said">Timber did not answer in time.</p>');
		expect(markup).toContain(">Comments<");
	});
});

describe("what is read for a worktree", () => {
	const entry = (state: PullRequest["state"]) => listOf(found({ state }));

	test("an open or draft pull request is asked about, a merged or closed one is answered at once, and no pull request found asks nothing", () => {
		expect(plannedPullRead(entry("open"), worktree())).toBe("ask");
		expect(plannedPullRead(entry("draft"), worktree())).toBe("ask");
		expect(plannedPullRead(entry("merged"), worktree())).toBe("none");
		expect(plannedPullRead(entry("closed"), worktree())).toBe("none");
		expect(plannedPullRead(entry("open"), worktree(null, null))).toBe("none");
		expect(plannedPullRead(undefined, worktree())).toBe("skip");
		expect(plannedPullRead(listOf({ path: PATH, branch: BRANCH, outcome: "none" }), worktree())).toBe("skip");
		expect(plannedPullRead({ ok: false, message: "no" }, worktree())).toBe("skip");
		expect(noCommentsAnswer(BRANCH)).toEqual({ ok: true, outcome: "none", branch: BRANCH });
	});

	test("folding toggles a section and leaves the set it was given alone", () => {
		const open = new Set<PullSection>();
		const folded = toggledFold(open, "checks");
		expect([...folded]).toEqual(["checks"]);
		expect([...open]).toEqual([]);
		expect([...toggledFold(folded, "checks")]).toEqual([]);
		expect([...toggledFold(folded, "review")]).toEqual(["checks", "review"]);
		expect(headingWithCount("Checks", 4)).toBe("Checks · 4");
		expect(headingWithCount("Description", null)).toBe("Description");
	});
});

describe("the worktree's issue", () => {
	const github: IssueLink = { kind: "linked", tracker: "github", key: "41", url: "https://github.com/example/timber/issues/41" };
	const jira: IssueLink = { kind: "linked", tracker: "jira", key: "TIM-88", url: "https://example.atlassian.net/browse/TIM-88" };
	const linear: IssueLink = { kind: "linked", tracker: "linear", key: "API-17", url: "https://linear.app/example/issue/API-17/rate" };
	const lookupFor = (link: IssueLink & { kind: "linked" }, title = "The issue"): IssueLookup => ({ ok: true, outcome: "found", issue: { tracker: link.tracker, key: link.key, url: link.url, title, status: { name: "In Review", category: "in-progress" }, assignee: null } });
	const detailsFor = (link: IssueLink & { kind: "linked" }, over: { description?: string | null; url?: string; more?: boolean } = {}): IssueDetailsResult => ({
		ok: true, outcome: "found",
		details: {
			...{ tracker: link.tracker, key: link.key, title: "The issue", status: { name: "In Review", category: "in-progress" as const }, assignee: null }, url: over.url ?? link.url, description: over.description === undefined ? "It must work." : over.description, projectStatus: null, priority: null, allowedStatuses: [],
			comments: [{ id: "1", author: "jo-park", createdAt: "2026-12-01T08:05:00.000Z", body: "A <b>comment</b>." }, { id: "2", author: null, createdAt: null, body: "Another." }], moreComments: over.more ?? false,
		},
	});
	const withIssue = (link: IssueLink, lookup: Read<IssueLookup>, details: Read<IssueDetailsResult>, list = listOf(found())) => render({ list, issue: link, lookup, details });

	for (const link of [github, jira, linear] as const) {
		test(`${link.tracker}: its title, status, assignee, link, description, and comments, after the pull request`, () => {
			const markup = withIssue(link, settled(lookupFor(link, "Look up issues")), settled(detailsFor(link)));
			expect(markup.indexOf('id="pull-description"')).toBeLessThan(markup.indexOf('data-section="issue"'));
			expect(markup).toContain('<p class="pull-title pull-issue-title">Look up issues</p>');
			expect(markup).toContain(`<span>${link.tracker === "github" ? "GitHub" : link.tracker === "jira" ? "Jira" : "Linear"} ${link.tracker === "github" ? "#41" : link.key} · In Review</span><span>Unassigned</span>`);
			expect(markup).toContain(`href="${link.url}"`);
			expect(markup).toContain('<div class="pull-text pull-issue-text">It must work.</div>');
			expect(markup).toContain(">Issue comments · 2<");
			expect(markup).toContain("A &lt;b&gt;comment&lt;/b&gt;.");
			expect(markup).toContain("<b>Someone</b>");
			expect(markup).not.toContain("<b>comment</b>");
		});

		test(`${link.tracker}: a failed read says why, with the tracker's words, and has no comments`, () => {
			const failed: IssueLookup = { ok: true, outcome: "failed", reason: "sign-in-needed", diagnostic: "No usable login." };
			const refused: IssueDetailsResult = { ok: true, outcome: "failed", reason: "sign-in-needed", diagnostic: "No usable login." };
			const markup = withIssue(link, settled(failed), settled(refused));
			expect(markup).toContain(", sign-in needed");
			expect(markup).toContain("No usable login.");
			expect(markup).toContain("login to read the issue.");
			expect(markup).not.toContain("Issue comments");
		});
	}

	test("an issue with no pull request shows after the quiet note", () => {
		const markup = withIssue(jira, settled(lookupFor(jira)), settled(detailsFor(jira)), listOf({ path: PATH, branch: BRANCH, outcome: "none" }));
		expect(markup.indexOf("No pull request yet")).toBeLessThan(markup.indexOf('data-section="issue"'));
		expect(markup).toContain("The issue");
	});

	test("an invalid link is said as a warning, with no link, and nothing is read for it", () => {
		const view = describeIssueView({ kind: "invalid", reason: "malformed" }, NO_ISSUE, NO_DETAILS);
		expect(view?.body).toEqual({ kind: "unlinked" });
		const markup = render({ list: listOf(found()), issue: { kind: "invalid", reason: "malformed" } });
		expect(markup).toContain("Issue unknown");
		expect(markup).toContain("pull-line-text failing");
		expect(markup.split("Open in browser").length - 1).toBe(1);
		expect(markup).not.toContain("Issue comments");
	});

	test("no link, or none saved, shows no issue", () => {
		expect(describeIssueView(null, NO_ISSUE, NO_DETAILS)).toBeNull();
		expect(describeIssueView({ kind: "none" }, NO_ISSUE, NO_DETAILS)).toBeNull();
		expect(render({ list: listOf(found()), issue: { kind: "none" } })).not.toContain('data-section="issue"');
	});

	test("an unsupported Timber says so, and a refused read says why", () => {
		const unsupported: IssueDetailsResult = { ok: false, unsupported: true, message: "This Timber has no timber __app-issue --details." };
		expect(withIssue(github, settled(lookupFor(github)), settled(unsupported))).toContain("This Timber has no timber __app-issue --details.");
		const refused = withIssue(github, settled(lookupFor(github)), settled<IssueDetailsResult>(null, "Timber did not answer in time."));
		expect(refused).toContain("Timber could not read the issue&#x27;s details.");
		expect(refused).toContain("Timber did not answer in time.");
		expect(withIssue(github, settled<IssueLookup>(null, "Timber did not answer in time."), NO_DETAILS)).toContain("issue not read");
	});

	test("details of a GitHub number in another repository are not shown as this issue's", () => {
		const markup = withIssue(github, settled(lookupFor(github)), settled(detailsFor(github, { url: "https://github.com/other/timber/issues/41" })));
		expect(markup).toContain("Open the issue in the browser: its details are read for this repository&#x27;s issues only");
		expect(markup).not.toContain("It must work.");
		expect(markup).not.toContain("Issue comments");
	});

	test("an answer for another issue than the saved one is not used, and a waiting read says so", () => {
		const other = detailsFor(jira);
		expect(describeIssueView(github, settled(lookupFor(github)), settled(other))?.body).toEqual({ kind: "waiting" });
		expect(withIssue(github, settled(lookupFor(github)), NO_DETAILS)).toContain("Reading");
	});

	test("an issue read under another link never shows its title for the one saved now", () => {
		const moved = { ...github, key: "99" };
		const view = describeIssueView(moved, settled(lookupFor(github)), NO_DETAILS);
		expect(view?.issue.issue).toBeNull();
		expect(view?.issue.text).toBe("#99");
	});

	test("no description, no comments, and older comments each say so", () => {
		const bare = detailsFor(github, { description: null, more: true });
		const markup = withIssue(github, settled(lookupFor(github)), settled(bare));
		expect(markup).toContain("No description.");
		expect(markup).toContain("Older comments are not shown. Open the issue in GitHub to read them.");
		if (!bare.ok || bare.outcome !== "found") throw new Error("found");
		const none: IssueDetailsResult = { ...bare, details: { ...bare.details, comments: [], moreComments: false } };
		expect(withIssue(github, settled(lookupFor(github)), settled(none))).toContain("No comments yet.");
	});

	test("an issue's description is plain text with its line breaks kept, and its sections fold", () => {
		const markup = render({ list: listOf(found()), issue: github, lookup: settled(lookupFor(github)), details: settled(detailsFor(github, { description: "- a\n<script>x</script>" })), folded: ["issue", "issue-comments"] });
		expect(markup).toContain('data-section="issue" aria-expanded="false"');
		expect(markup).toContain('data-section="issue-comments" aria-expanded="false"');
		expect(markup).not.toContain('id="pull-issue"');
		const open = render({ list: listOf(found()), issue: github, lookup: settled(lookupFor(github)), details: settled(detailsFor(github, { description: "- a\n<script>x</script>" })) });
		expect(open).toContain("- a\n&lt;script&gt;x&lt;/script&gt;");
	});
});
