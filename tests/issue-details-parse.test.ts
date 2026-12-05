import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DETAILS_TEXT_LIMIT, type IssueDetailsResult, UNSUPPORTED_DETAILS_MESSAGE, detailsText, readIssueDetailsRecord } from "../src/shared/issue-details";

/**
 * The fixtures are those of tests/issue-statuses-parse.test.ts, and:
 *
 * - `github-comments.json`: issue 526 of this repository, with one comment, recorded on Linux from
 *   `timber __app-issue 526 --details --tracker github` of Timber's main branch (d0a4b64, run with
 *   Bun from source), with standard input closed (exit code 0), the login and name replaced.
 * - `jira.json` and `linear.json`: made up, in the shape Timber main (d0a4b64) printed for a real
 *   Jira and a real Linear issue, whose text is not for this repository. The Jira one has an
 *   escaped `[` as Timber's ADF conversion writes it, and a comment whose author is gone.
 */
const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "timber-app-issue-details", name), "utf8");
const altered = (name: string, change: (record: Record<string, any>) => void) => {
	const record = JSON.parse(fixture(name));
	change(record);
	return JSON.stringify(record);
};
const message = (result: IssueDetailsResult) => result.ok ? `not a failure: ${result.outcome}` : result.message;

describe("readIssueDetailsRecord, on what Timber printed", () => {
	test("a GitHub issue: its title, status, assignee, Markdown description, and a comment with its author and time", () => {
		const result = readIssueDetailsRecord(fixture("github-comments.json"), "", 0, "github", "526");
		if (!result.ok || result.outcome !== "found") throw new Error(message(result));
		const { details } = result;
		expect(details).toMatchObject({
			tracker: "github", key: "526", url: "https://github.com/Coding-M8s/timber-app/issues/526",
			title: "Know whether a worktree's setup already ran, and drop Rerun setup",
			status: { name: "Closed", category: "closed" }, priority: null, projectStatus: null, moreComments: false,
		});
		expect(details.description).toStartWith("## ");
		expect(details.description).toContain("\n");
		expect(details.comments).toEqual([{
			id: "IC_kwDOVu5kf88AAAABtlCOGA",
			author: "Sam Example",
			createdAt: "2026-12-02T17:50:40.000Z",
			body: "Done in #542, merged into main as 4653036. The automatic close did not fire on merge, so this closes it by hand.",
		}]);
	});

	test("a Jira issue: priority, line breaks kept in comments, and a comment by nobody known", () => {
		const result = readIssueDetailsRecord(fixture("jira.json"), "", 0, "jira", "tim-12");
		if (!result.ok || result.outcome !== "found") throw new Error(message(result));
		expect(result.details.priority).toBe("Medium");
		expect(result.details.assignee).toBe("Ada Lovelace");
		expect(result.details.description).toContain("\\[draft\\]");
		expect(result.details.comments.map(comment => [comment.author, comment.body])).toEqual([
			["Ada Lovelace", "First pass is up.\nThe date column still needs a test."],
			[null, "Looks right. `iso` is the format to use."],
		]);
	});

	test("a Linear issue with no description, no priority, no assignee, and no comments", () => {
		expect(readIssueDetailsRecord(fixture("linear.json"), "", 0, "linear", "ENG-7")).toMatchObject({
			ok: true, outcome: "found", details: { key: "ENG-7", description: null, priority: null, assignee: null, comments: [], moreComments: false },
		});
	});

	test("a GitHub issue on a Project, whose Status option is kept", () => {
		const text = altered("github-project.json", record => { record.issue.projectStatus = "In Review"; });
		expect(readIssueDetailsRecord(text, "", 0, "github", "267")).toMatchObject({ ok: true, outcome: "found", details: { projectStatus: "In Review" } });
	});

	test("older comments than those listed are said", () => {
		const text = altered("jira.json", record => { record.issue.moreComments = true; });
		expect(readIssueDetailsRecord(text, "", 0, "jira", "TIM-12")).toMatchObject({ ok: true, outcome: "found", details: { moreComments: true } });
	});

	test("not found is Timber's reason, with its diagnostic", () => {
		expect(readIssueDetailsRecord(fixture("github-not-found.json"), "", 1, "github", "99999")).toMatchObject({ ok: true, outcome: "failed", reason: "not-found" });
	});

	test("a Timber without --details says what the panel needs", () => {
		expect(readIssueDetailsRecord("", fixture("unknown-option-0.4.0.stderr"), 1, "github", "629")).toEqual({ ok: false, unsupported: true, message: UNSUPPORTED_DETAILS_MESSAGE });
		expect(UNSUPPORTED_DETAILS_MESSAGE).toContain("main branch");
	});

	test("a record about another issue, or with a comment that cannot be read, is a failure and never a guess", () => {
		expect(readIssueDetailsRecord(fixture("jira.json"), "", 0, "jira", "TIM-13")).toMatchObject({ ok: false, unsupported: false });
		for (const change of [
			(record: Record<string, any>) => { record.issue.comments[0].body = 5; },
			(record: Record<string, any>) => { record.issue.comments = "none"; },
			(record: Record<string, any>) => { record.issue.description = 3; },
			(record: Record<string, any>) => { record.issue.priority = { name: 7 }; },
			(record: Record<string, any>) => { record.issue.moreComments = "no"; },
			(record: Record<string, any>) => { record.issue.title = null; },
			(record: Record<string, any>) => { record.issue.comments[0].author = { name: "" }; },
		]) {
			const result = readIssueDetailsRecord(altered("jira.json", change), "", 0, "jira", "TIM-12");
			expect(result).toMatchObject({ ok: false, unsupported: false });
			expect(message(result)).toContain("did not answer with a record this app can read");
		}
	});

	test("an unreadable time is null, as Timber prints null for one", () => {
		const text = altered("jira.json", record => { record.issue.comments[0].createdAt = "yesterday"; });
		const result = readIssueDetailsRecord(text, "", 0, "jira", "TIM-12");
		expect(result.ok && result.outcome === "found" && result.details.comments[0]!.createdAt).toBeNull();
	});
});

describe("detailsText", () => {
	test("keeps line breaks and tabs, turns other control characters into a mark, and ends a very long text", () => {
		expect(detailsText("a\r\nb\tc\u0007d\u2028")).toBe("a\nb\tc\uFFFDd\uFFFD");
		const long = detailsText("x".repeat(DETAILS_TEXT_LIMIT + 10));
		expect(Array.from(long)).toHaveLength(DETAILS_TEXT_LIMIT);
		expect(long.endsWith("\u2026")).toBe(true);
	});
});
