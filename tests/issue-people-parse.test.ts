import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { UNSUPPORTED_PEOPLE_MESSAGE, issuePeopleArguments, readIssuePeopleRecord } from "../src/shared/issue-people";

/**
 * The people an issue can be assigned to (issue 633): `__app-issues
 * people`. Recorded on Linux with standard input closed, exactly as printed,
 * except that local folders are written `/work/...` and the GitHub logins
 * are replaced:
 *
 * - `people-github.json`: `people --tracker github` from Timber's main branch (d0a4b64) in this repository (exit code 0).
 * - `people-jira-sign-in-needed.json`: `people --tracker jira` from d0a4b64 with no Jira login saved (exit code 1).
 * - `people-linear-not-configured.json`: `people --tracker linear` from d0a4b64 with no `[linear].team` (exit code 1).
 * - `people-unknown-query-0.4.0.json`: `people --tracker github` from the released Timber 0.4.0, which has no such query (exit code 1).
 *
 * No Jira or Linear site with people was at hand, so those found records
 * are the GitHub one with the tracker and people changed, in the shape the
 * contract gives.
 */
const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "timber-app-issue-lists", name), "utf8");

const changed = (name: string, change: (record: Record<string, any>) => void) => {
	const record = JSON.parse(fixture(name)) as Record<string, any>;
	change(record);
	return JSON.stringify(record);
};

describe("issuePeopleArguments", () => {
	test("asks for the people of one tracker", () => {
		expect(issuePeopleArguments("jira")).toEqual(["__app-issues", "people", "--tracker", "jira"]);
	});
});

describe("readIssuePeopleRecord", () => {
	test("reads a found GitHub list in Timber's order, with the signed-in account marked", () => {
		expect(readIssuePeopleRecord(fixture("people-github.json"), "", 0, "github")).toEqual({
			ok: true, outcome: "found", truncated: false,
			people: [
				{ id: "bo-sebring", name: "bo-sebring", me: false },
				{ id: "rafal-p", name: "rafal-p", me: true },
				{ id: "will-friend", name: "will-friend", me: false },
			],
		});
	});

	test("reads Jira's display names, an account Timber could not read, a cut-off list, and an empty one", () => {
		const jira = changed("people-github.json", record => {
			record.tracker = "jira";
			record.truncated = true;
			record.people = [{ id: "5b10ac8d82e05b22cc7d4ef5", name: "Jo Park", me: null }, { id: "712020:aa", name: "  ", me: null }];
		});
		expect(readIssuePeopleRecord(jira, "", 0, "jira")).toEqual({
			ok: true, outcome: "found", truncated: true,
			people: [{ id: "5b10ac8d82e05b22cc7d4ef5", name: "Jo Park", me: null }, { id: "712020:aa", name: "712020:aa", me: null }],
		});
		const empty = changed("people-github.json", record => { record.people = []; });
		expect(readIssuePeopleRecord(empty, "", 0, "github")).toEqual({ ok: true, outcome: "found", truncated: false, people: [] });
	});

	test("keeps a person listed twice once, where they first show", () => {
		const twice = changed("people-github.json", record => { record.people.push({ id: "bo-sebring", name: "again", me: false }); });
		const answer = readIssuePeopleRecord(twice, "", 0, "github");
		expect(answer.ok && answer.outcome === "found" ? answer.people.map(person => person.name) : []).toEqual(["bo-sebring", "rafal-p", "will-friend"]);
	});

	test("reads why a tracker could not list them", () => {
		expect(readIssuePeopleRecord(fixture("people-jira-sign-in-needed.json"), "", 1, "jira")).toMatchObject({ ok: true, outcome: "failed", reason: "sign-in-needed", diagnostic: expect.stringContaining("timber setup") });
		expect(readIssuePeopleRecord(fixture("people-linear-not-configured.json"), "", 1, "linear")).toMatchObject({ ok: true, outcome: "failed", reason: "not-configured" });
	});

	test("a Timber without the query, such as 0.4.0, is unsupported and says what it needs", () => {
		expect(readIssuePeopleRecord(fixture("people-unknown-query-0.4.0.json"), "", 1, "github")).toEqual({ ok: false, unsupported: true, message: UNSUPPORTED_PEOPLE_MESSAGE });
		expect(UNSUPPORTED_PEOPLE_MESSAGE).toContain("main branch");
		expect(readIssuePeopleRecord("", "error: unknown command '__app-issues'\n", 1, "github")).toMatchObject({ ok: false, unsupported: true });
	});

	test("refuses an answer about another list or tracker, or one whose parts disagree", () => {
		const cases: [string, number, string][] = [
			[changed("people-github.json", record => { record.query = "open"; }), 0, "another list"],
			[fixture("people-github.json"), 0, "another tracker"],
			[fixture("people-github.json"), 1, "does not match its outcome"],
			[changed("people-github.json", record => { record.people[0].me = "yes"; }), 0, "a person in it cannot be read"],
			[changed("people-github.json", record => { record.people[0].id = ""; }), 0, "a person in it cannot be read"],
			[changed("people-github.json", record => { record.issues = [{}]; }), 0, "its fields do not match its outcome"],
			[changed("people-jira-sign-in-needed.json", record => { record.reason = "busy"; }), 1, "its fields do not match its outcome"],
		];
		for (const [stdout, exitCode, detail] of cases) {
			const tracker = detail === "another tracker" ? "jira" : JSON.parse(stdout).tracker;
			const answer = readIssuePeopleRecord(stdout, "", exitCode, tracker);
			expect(answer).toMatchObject({ ok: false, unsupported: false });
			expect(answer.ok ? "" : answer.message).toContain(detail);
		}
	});

	test("a name is shown as text, cut to a length", () => {
		const long = changed("people-github.json", record => { record.people = [{ id: "x", name: `\u001b[31m${"a".repeat(300)}`, me: false }]; });
		const answer = readIssuePeopleRecord(long, "", 0, "github");
		const name = answer.ok && answer.outcome === "found" ? answer.people[0]!.name : "";
		expect(name).not.toContain("\u001b");
		expect(name.length).toBeLessThanOrEqual(100);
	});
});
