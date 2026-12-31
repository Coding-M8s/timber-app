import { describe, expect, test } from "bun:test";
import type { IssueLink } from "../src/shared/model";
import { sortRows } from "../src/shared/row-sort";

const linked = (tracker: "github" | "jira" | "linear", key: string): IssueLink => ({ kind: "linked", tracker, key, url: `https://example.com/${key}` });
const row = (branch: string | null, issue: IssueLink | null = null) => ({ path: `/r/${branch}`, branch, head: "0123456789abcdef", issue });
const branches = (rows: readonly { branch: string | null }[]) => rows.map(each => each.branch);

describe("sortRows", () => {
	test("My order keeps the rows as they were", () => {
		expect(branches(sortRows([row("b"), row("a")], "my-order"))).toEqual(["b", "a"]);
	});

	test("Name is A to Z, with numbers in number order", () => {
		expect(branches(sortRows([row("fix-10"), row("main"), row("Fix-2"), row("alpha")], "name"))).toEqual(["alpha", "Fix-2", "fix-10", "main"]);
	});

	test("Name uses what the row shows on a detached HEAD", () => {
		const detached = { path: "/r/x", branch: null, head: "0123456789abcdef", issue: null };
		expect(branches(sortRows([row("zebra"), detached, row("apple")], "name"))).toEqual(["apple", null, "zebra"]);
	});

	test("Issue puts the highest GitHub number first", () => {
		const rows = [row("two", linked("github", "2")), row("ten", linked("github", "10")), row("nine", linked("github", "9"))];
		expect(branches(sortRows(rows, "issue"))).toEqual(["ten", "nine", "two"]);
	});

	test("Issue sorts Jira and Linear keys by project, then number", () => {
		const rows = [row("web-2", linked("jira", "WEB-2")), row("api-1", linked("linear", "API-1")), row("web-10", linked("jira", "WEB-10")), row("gh", linked("github", "5"))];
		expect(branches(sortRows(rows, "issue"))).toEqual(["gh", "api-1", "web-10", "web-2"]);
	});

	test("Issue puts rows with no linked issue or an unreadable one after, A to Z by branch", () => {
		const rows = [row("zulu"), row("linked", linked("github", "1")), row("broken", { kind: "invalid", reason: "malformed" }), row("alpha", { kind: "none" })];
		expect(branches(sortRows(rows, "issue"))).toEqual(["linked", "alpha", "broken", "zulu"]);
	});

	test("Issue takes a key it cannot read as no linked issue", () => {
		const rows = [row("odd", linked("jira", "nonsense")), row("none"), row("ok", linked("jira", "WEB-1"))];
		expect(branches(sortRows(rows, "issue"))).toEqual(["ok", "none", "odd"]);
	});

	test("rows that read the same go by path", () => {
		const rows = [{ ...row(null), path: "/r/b" }, { ...row(null), path: "/r/a" }];
		expect(sortRows(rows, "name").map(each => each.path)).toEqual(["/r/a", "/r/b"]);
	});

	test("two rows of one issue go by name, and the list given is left alone", () => {
		const rows = [row("b", linked("github", "1")), row("a", linked("github", "1"))];
		expect(branches(sortRows(rows, "issue"))).toEqual(["a", "b"]);
		expect(branches(rows)).toEqual(["b", "a"]);
	});
});
