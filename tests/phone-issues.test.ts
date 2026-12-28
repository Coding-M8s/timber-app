import { describe, expect, test } from "bun:test";
import { createListedIssues } from "../src/bun/phone-issues";
import type { IssueListResult } from "../src/shared/issue-lists";
import type { SuggestedIssue } from "../src/shared/issue-search";
import type { IssueTrackers } from "../src/shared/issue-trackers";
import type { IssueTracker } from "../src/shared/model";

/** Which issues a phone may read the details of, read the statuses of, or move (issue 919): only those a list answered to a phone held. */
const R = "/work/timber";
const trackers: IssueTrackers = { ok: true, defaultTracker: "github", available: ["github", "jira"], githubRepository: "Example/Timber", githubProject: null };
const issue = (tracker: IssueTracker, key: string, url = `https://example.atlassian.net/browse/${key}`): SuggestedIssue => ({
	tracker, key, url, title: key, status: { name: "Open", category: "open" }, assignee: null, worktree: null, pullRequests: null, assignedToMe: null, blockedBy: null, blocked: null, labels: null, projectStatus: null, milestone: null, generatedBranch: null,
});
const found = (...issues: SuggestedIssue[]): IssueListResult => ({ ok: true, outcome: "found", issues, truncated: false, sprint: null });
const github = (repository: string, key = "12", end = "") => issue("github", key, `https://github.com/${repository}/issues/${key}${end}`);

describe("the issues a phone has listed", () => {
	test("a Jira key is taken in any case, for its own repository and tracker only", async () => {
		const listed = createListedIssues(async () => trackers);
		listed.add(R, found(issue("jira", "ENG-7")));
		expect(await listed.allows({ repository: R, tracker: "jira", key: "eng-7" })).toBe(true);
		expect(await listed.allows({ repository: R, tracker: "linear", key: "ENG-7" })).toBe(false);
		expect(await listed.allows({ repository: "/work/other", tracker: "jira", key: "ENG-7" })).toBe(false);
		expect(await listed.allows({ repository: R, tracker: "jira", key: "ENG-8" })).toBe(false);
	});

	test("a GitHub number is this repository's only: the same number of another repository on the Project does not stand for it, and both listed do", async () => {
		const listed = createListedIssues(async () => trackers);
		const asked = { repository: R, tracker: "github" as const, key: "12" };
		listed.add(R, found(github("other/place")));
		expect(await listed.allows(asked)).toBe(false);
		listed.add(R, found(github("example/timber")));
		expect(await listed.allows(asked)).toBe(true);
	});

	test("an address with a slash at its end is the same address, as the window takes it", async () => {
		const listed = createListedIssues(async () => trackers);
		listed.add(R, found(github("example/timber", "12", "/")));
		expect(await listed.allows({ repository: R, tracker: "github", key: "12" })).toBe(true);
	});

	test("with the trackers unread, or no GitHub repository, no GitHub issue is allowed", async () => {
		for (const answer of [{ ok: false, message: "no" } as const, { ...trackers, githubRepository: null } as IssueTrackers]) {
			const listed = createListedIssues(async () => answer);
			listed.add(R, found(github("example/timber")));
			expect(await listed.allows({ repository: R, tracker: "github", key: "12" })).toBe(false);
		}
	});

	test("a list that failed or found none adds nothing, and past the limit the issues listed longest ago go first", async () => {
		const listed = createListedIssues(async () => trackers, 2);
		listed.add(R, { ok: false, unsupported: false, message: "no" });
		listed.add(R, { ok: true, outcome: "none" });
		listed.add(R, found(issue("jira", "A-1"), issue("jira", "A-2")));
		// Listed again, so A-2 is the oldest.
		listed.add(R, found(issue("jira", "A-1")));
		listed.add(R, found(issue("jira", "A-3")));
		const allowed = async (key: string) => listed.allows({ repository: R, tracker: "jira", key });
		expect([await allowed("A-1"), await allowed("A-2"), await allowed("A-3")]).toEqual([true, false, true]);
	});
});
