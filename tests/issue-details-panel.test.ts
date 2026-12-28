import { describe, expect, test } from "bun:test";
import { FIELD_PARTS_NOT_ASKED, type IssueUpdateDetail, type IssueUpdateResult } from "../src/shared/bots";
import type { IssueDetails, IssueDetailsResult } from "../src/shared/issue-details";
import type { SuggestedIssue } from "../src/shared/issue-search";
import {
	commentCommand, describeCommentCommand, describeCommentOutcome, describeCommentTime, describeDetailsFailure, describeMoreComments, describeTitleAction, detailChips, withSettableChips, detailsHere, detailsAreOf, escapeCloses, ISSUE_COMMENTS_HEADING,
} from "../src/mainview/issue-details-format";
import { commentOutcome, openedPanel, showsIssue, showsListed, withDetails, withPosted, withPosting } from "../src/mainview/store/issue-details";

const listed: SuggestedIssue = {
	tracker: "jira", key: "TIM-90", url: "https://example.atlassian.net/browse/TIM-90", title: "Keep the filter text", status: { name: "Selected for Dev", category: "open" },
	assignee: "Sam Okafor", worktree: null, pullRequests: [], assignedToMe: false, blockedBy: [], blocked: false, labels: ["ui"], projectStatus: null, milestone: "none", generatedBranch: null,
};
const details: IssueDetails = {
	tracker: "jira", key: "TIM-90", url: listed.url, title: listed.title, status: { name: "In Progress", category: "in-progress" }, assignee: "Alex Doe",
	description: "Text", projectStatus: null, priority: "High", allowedStatuses: [], comments: [], moreComments: false,
};
const found: IssueDetailsResult = { ok: true, outcome: "found", details };
const target = { tracker: "jira" as const, key: "TIM-90", url: listed.url, title: listed.title };
const detail = (comment: IssueUpdateDetail["comment"]): IssueUpdateDetail => ({
	key: "TIM-90", tracker: "jira", status: { outcome: "not-asked", name: null }, labels: { added: [], removed: [] }, comment, fields: [], assignee: { outcome: "not-asked", id: null }, ...FIELD_PARTS_NOT_ASKED,
});
const updated = (comment: IssueUpdateDetail["comment"]): IssueUpdateResult => ({ outcome: "updated", ...detail(comment) });

describe("detailChips", () => {
	test("before the details answer: the board's status and assignee, and the sprint shown", () => {
		expect(detailChips(listed, null, "TIM Sprint 14")).toEqual([
			{ field: "Status", value: "Selected for Dev", category: "open" },
			{ field: "Assignee", value: "Sam Okafor" },
			{ field: "Sprint", value: "TIM Sprint 14" },
			{ field: "Milestone", value: "No milestone" },
		]);
	});

	test("once found: the tracker's status, assignee, and priority; no sprint when the board shows no sprint", () => {
		expect(detailChips(listed, details, null)).toEqual([
			{ field: "Status", value: "In Progress", category: "in-progress" },
			{ field: "Assignee", value: "Alex Doe" },
			{ field: "Priority", value: "High" },
			{ field: "Milestone", value: "No milestone" },
		]);
	});

	test("a listed issue's priority and milestone show before the details answer; No priority when it has none, nothing when Timber does not say (issue 634)", () => {
		const chips = (issue: SuggestedIssue) => detailChips(issue, null, null).filter(chip => chip.field === "Priority" || chip.field === "Milestone");
		expect(chips({ ...listed, priority: "Low", milestone: { id: "10042", name: "1.2" } })).toEqual([{ field: "Priority", value: "Low" }, { field: "Milestone", value: "1.2" }]);
		expect(chips({ ...listed, priority: null })).toEqual([{ field: "Priority", value: "No priority" }, { field: "Milestone", value: "No milestone" }]);
		expect(chips({ ...listed, milestone: null })).toEqual([]);
	});

	test("each field that can be set has a chip, in the mock's order, even when the board cannot show its value yet", () => {
		const shown = detailChips({ ...listed, milestone: null }, null, null);
		expect(withSettableChips(shown, ["Priority", "Sprint", "Milestone"]).map(chip => `${chip.field}: ${chip.value}`)).toEqual([
			"Status: Selected for Dev", "Assignee: Sam Okafor", "Priority: No priority", "Sprint: Unknown", "Milestone: No milestone",
		]);
		expect(withSettableChips(detailChips(listed, details, "TIM Sprint 14"), ["Priority"]).map(chip => chip.field)).toEqual(["Status", "Assignee", "Priority", "Sprint", "Milestone"]);
	});

	test("an unassigned issue says so, and one with no priority has no Priority chip", () => {
		expect(detailChips(null, { ...details, assignee: null, priority: null }, "Sprint")).toEqual([
			{ field: "Status", value: "In Progress", category: "in-progress" },
			{ field: "Assignee", value: "Unassigned" },
		]);
	});

	test("a GitHub issue on a Project shows its Status option, colored by the option's category", () => {
		const github = { ...details, tracker: "github" as const, key: "41", projectStatus: "In review", allowedStatuses: [{ name: "Todo", category: "open" as const }, { name: "In review", category: "in-progress" as const }, { name: "Done", category: "closed" as const }] };
		expect(detailChips(null, github, null)[0]).toEqual({ field: "Status", value: "In review", category: "in-progress" });
	});
});

describe("escapeCloses", () => {
	test("Escape closes the panel, unless something handled it or a comment is being written", () => {
		expect(escapeCloses("Escape", false, null)).toBe(true);
		expect(escapeCloses("Escape", false, "  ")).toBe(true);
		expect(escapeCloses("Escape", false, "a draft")).toBe(false);
		expect(escapeCloses("Escape", true, null)).toBe(false);
		expect(escapeCloses("Enter", false, null)).toBe(false);
	});
});

describe("detailsHere", () => {
	test("Jira and Linear always; GitHub only an issue of the selected remote's repository", () => {
		expect(detailsHere("jira", "https://example.atlassian.net/browse/TIM-90", null)).toBe(true);
		expect(detailsHere("linear", "https://linear.app/x/issue/ENG-7", null)).toBe(true);
		expect(detailsHere("github", "https://github.com/Example/Timber/issues/41", "example/timber")).toBe(true);
		expect(detailsHere("github", "https://github.com/other/timber/issues/41", "example/timber")).toBe(false);
		expect(detailsHere("github", "https://github.com/example/timber/pull/41", "example/timber")).toBe(false);
		expect(detailsHere("github", "https://github.com/example/timber/issues/41", null)).toBe(false);
		expect(describeTitleAction(false)).toContain("browser");
	});
});

describe("detailsAreOf (issue 819)", () => {
	const github = { kind: "linked" as const, tracker: "github" as const, key: "41", url: "https://github.com/example/timber/issues/41" };
	const jira = { kind: "linked" as const, tracker: "jira" as const, key: "TIM-90", url: "https://example.atlassian.net/browse/TIM-90" };

	test("the same tracker and key, and on GitHub the same repository in both addresses", () => {
		expect(detailsAreOf(github, { tracker: "github", key: "41", url: "https://github.com/Example/Timber/issues/41" })).toBe(true);
		expect(detailsAreOf(github, { tracker: "github", key: "41", url: "https://github.com/other/timber/issues/41" })).toBe(false);
		expect(detailsAreOf(github, { tracker: "github", key: "41", url: "https://example.com/41" })).toBe(false);
		expect(detailsAreOf({ ...github, url: "https://example.com/41" }, { tracker: "github", key: "41", url: github.url })).toBe(false);
		expect(detailsAreOf(github, { tracker: "github", key: "42", url: github.url })).toBe(false);
		expect(detailsAreOf(github, { tracker: "jira", key: "41", url: github.url })).toBe(false);
	});

	test("Jira and Linear by tracker and key alone, and never for a link that is not linked", () => {
		expect(detailsAreOf(jira, { tracker: "jira", key: "TIM-90", url: "https://elsewhere.atlassian.net/browse/TIM-90" })).toBe(true);
		expect(detailsAreOf(jira, { tracker: "jira", key: "TIM-91", url: jira.url })).toBe(false);
		expect(detailsAreOf(null, { tracker: "jira", key: "TIM-90", url: jira.url })).toBe(false);
		expect(detailsAreOf({ kind: "none" }, { tracker: "jira", key: "TIM-90", url: jira.url })).toBe(false);
		expect(detailsAreOf({ kind: "invalid", reason: "malformed" }, { tracker: "jira", key: "TIM-90", url: jira.url })).toBe(false);
		expect(ISSUE_COMMENTS_HEADING).toBe("Issue comments");
	});
});

describe("the comment's command", () => {
	test("names the tracker and the key after --, and leaves the comment out", () => {
		expect(commentCommand("jira", "TIM-90")).toBe("timber __app-issue-update --tracker=jira --comment=<comment> -- TIM-90");
		expect(describeCommentCommand("github", "41")).toBe("Comment runs timber __app-issue-update --tracker=github --comment=<comment> -- 41");
	});
});

describe("the panel's words", () => {
	test("a comment's time in a few words, or nothing when unknown", () => {
		const now = Date.parse("2026-12-04T12:00:00.000Z");
		expect(describeCommentTime("2026-12-04T10:00:00.000Z", now)?.text).toBe("2 hours ago");
		expect(describeCommentTime(null, now)).toBeNull();
	});

	test("why the details are missing: Timber's reason with its words, an older Timber, or a run that failed", () => {
		expect(describeDetailsFailure(undefined, "jira")).toBeNull();
		expect(describeDetailsFailure(found, "jira")).toBeNull();
		expect(describeDetailsFailure({ ok: true, outcome: "failed", reason: "not-found", diagnostic: "No TIM-90." }, "jira")).toEqual({ title: "Jira has no such issue, or hides it from this login.", detail: "No TIM-90." });
		expect(describeDetailsFailure({ ok: false, unsupported: true, message: "Needs main." }, "jira")).toEqual({ title: "Needs main.", detail: null });
		expect(describeDetailsFailure({ ok: false, unsupported: false, message: "Could not run." }, "linear")).toEqual({ title: "Timber could not read the issue's details.", detail: "Could not run." });
	});

	test("older comments point to the tracker", () => {
		expect(describeMoreComments("linear")).toBe("Older comments are not shown. Open the issue in Linear to read them.");
	});
});

describe("commentOutcome", () => {
	test("posted only when Timber says the comment was added", () => {
		expect(commentOutcome(updated("added"))).toEqual({ outcome: "posted" });
		expect(commentOutcome(updated("not-asked"))).toEqual({ outcome: "failed", message: "Timber did not add the comment.", unknown: false });
	});

	test("a run stopped or cut off may have posted it, and says to check before posting again; one refused before its turn did not", () => {
		const stopped = commentOutcome({ outcome: "failed", reason: "stopped", message: "Timber was stopped.", detail: null });
		expect(stopped).toEqual({ outcome: "failed", message: "Timber was stopped.", unknown: true });
		expect(describeCommentOutcome(stopped)).toBe("Timber was stopped. It may have been posted: check the comments before posting it again.");
		const refused = commentOutcome({ outcome: "failed", reason: "sign-in-needed", message: "Log in.", detail: detail("not-attempted") });
		expect(refused).toEqual({ outcome: "failed", message: "Log in.", unknown: false });
		expect(describeCommentOutcome(refused)).toBe("Log in.");
		expect(commentOutcome({ outcome: "failed", reason: "failed", message: "x", detail: detail("added") })).toEqual({ outcome: "posted" });
	});
});

describe("the panel in the store", () => {
	test("opening reads, the answer to the newest read lands, and an older one, or one after another issue opened, lands nowhere", () => {
		const opened = openedPanel(null, target);
		expect(opened).toMatchObject({ reading: true, latest: undefined, found: null, read: 1 });
		expect(withDetails(opened, 1, found)).toMatchObject({ reading: false, found: details });
		const again = openedPanel(opened, target);
		expect(again.read).toBe(2);
		expect(withDetails(again, 1, found)).toBe(again);
		const other = openedPanel(again, { ...target, key: "TIM-91" });
		expect(withDetails(other, 2, found)).toBe(other);
		expect(withDetails(null, 1, found)).toBeNull();
	});

	test("a failed read keeps the details found before; opening the same issue again keeps them, another issue starts afresh", () => {
		const shown = withDetails(openedPanel(null, target), 1, found)!;
		const failed = withDetails(openedPanel(shown, target), 2, { ok: false, unsupported: false, message: "x" })!;
		expect(failed.found).toBe(details);
		expect(openedPanel(failed, target).found).toBe(details);
		expect(openedPanel(failed, { ...target, key: "TIM-91" }).found).toBeNull();
	});

	test("GitHub keys are compared as they are, Jira and Linear keys without case", () => {
		const github = openedPanel(null, { tracker: "github", key: "41", url: "https://github.com/a/b/issues/41", title: "t" });
		expect(showsIssue(github, "github", "41")).toBe(true);
		expect(showsIssue(github, "jira", "41")).toBe(false);
		expect(showsIssue(openedPanel(null, target), "jira", "tim-90")).toBe(true);
	});

	test("a GitHub card of another repository with the same number is not the one shown", () => {
		const github = openedPanel(null, { tracker: "github", key: "41", url: "https://github.com/a/b/issues/41", title: "t" });
		expect(showsListed(github, { tracker: "github", key: "41", url: "https://github.com/A/B/issues/41" })).toBe(true);
		expect(showsListed(github, { tracker: "github", key: "41", url: "https://github.com/other/b/issues/41" })).toBe(false);
		expect(showsListed(openedPanel(null, target), { tracker: "jira", key: "tim-90", url: "https://elsewhere/TIM-90" })).toBe(true);
	});

	test("an answer about a GitHub issue of another repository is refused, and nothing of it is shown", () => {
		const github = openedPanel(null, { tracker: "github", key: "41", url: "https://github.com/a/b/issues/41", title: "t" });
		const elsewhere: IssueDetailsResult = { ok: true, outcome: "found", details: { ...details, tracker: "github", key: "41", url: "https://github.com/other/b/issues/41" } };
		const answered = withDetails(github, 1, elsewhere)!;
		expect(answered.found).toBeNull();
		expect(answered.latest).toEqual({ ok: false, unsupported: false, message: "Timber read #41 of another repository than this issue's, so nothing of it is shown." });
		const same: IssueDetailsResult = { ok: true, outcome: "found", details: { ...details, tracker: "github", key: "41", url: "https://github.com/a/b/issues/41" } };
		expect(withDetails(github, 1, same)!.found).not.toBeNull();
	});

	test("posting, then how it went, only on the issue shown", () => {
		const posting = withPosting(openedPanel(null, target), "jira", "TIM-90")!;
		expect(posting).toMatchObject({ posting: true, comment: null });
		expect(withPosted(posting, "jira", "TIM-90", { outcome: "posted" })).toMatchObject({ posting: false, comment: { outcome: "posted" } });
		expect(withPosted(posting, "jira", "TIM-91", { outcome: "posted" })).toBe(posting);
	});
});
