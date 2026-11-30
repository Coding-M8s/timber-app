import { describe, expect, test } from "bun:test";
import type { IssueLookup } from "../src/shared/issues";
import type { IssueLink, Repository } from "../src/shared/model";
import { checkedLookup, linkedIssues, sameLink } from "../src/mainview/store/issue-reads";

const linked = (key: string): IssueLink => ({ kind: "linked", tracker: "github", key, url: `https://example.com/issues/${key}` });

function repository(available: boolean, issues: Record<string, IssueLink | null>): Repository {
	return { path: "/repo", available, worktrees: Object.entries(issues).map(([id, issue]) => ({ id, issue })) } as unknown as Repository;
}

describe("linkedIssues", () => {
	test("maps each linked worktree of an available repository to its link", () => {
		const links = linkedIssues([repository(true, { a: linked("1"), b: { kind: "none" }, c: null })]);
		expect([...links.keys()]).toEqual(["a"]);
		expect(links.get("a")?.key).toBe("1");
	});

	test("leaves out the worktrees of a repository that is not available", () => {
		expect(linkedIssues([repository(false, { a: linked("1") })]).size).toBe(0);
	});
});

describe("sameLink", () => {
	test("is true for a link to the same tracker and key", () => {
		expect(sameLink(linked("1"), { tracker: "github", key: "1" })).toBe(true);
	});

	test("is false for another key, another tracker, no link, or one that is not linked", () => {
		expect(sameLink(linked("2"), { tracker: "github", key: "1" })).toBe(false);
		expect(sameLink(linked("1"), { tracker: "jira", key: "1" })).toBe(false);
		expect(sameLink(undefined, { tracker: "github", key: "1" })).toBe(false);
		expect(sameLink(null, { tracker: "github", key: "1" })).toBe(false);
		expect(sameLink({ kind: "none" }, { tracker: "github", key: "1" })).toBe(false);
	});
});

describe("checkedLookup", () => {
	const found = (key: string) => ({ ok: true, outcome: "found", issue: { tracker: "github", key } }) as unknown as IssueLookup;

	test("keeps a lookup that found the issue asked about", () => {
		const lookup = found("1");
		expect(checkedLookup(lookup, "github", "1")).toBe(lookup);
	});

	test("turns a lookup about another issue into a failure", () => {
		expect(checkedLookup(found("2"), "github", "1")).toEqual({ ok: false, message: "timber __app-issue answered about github 2, not the saved github 1." });
	});

	test("keeps a lookup that found nothing, or failed", () => {
		const none: IssueLookup = { ok: true, outcome: "none" };
		const failed: IssueLookup = { ok: false, message: "no" };
		expect(checkedLookup(none, "github", "1")).toBe(none);
		expect(checkedLookup(failed, "github", "1")).toBe(failed);
	});
});
