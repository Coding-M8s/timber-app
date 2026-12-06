import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { UNSUPPORTED_MILESTONES_MESSAGE, isMilestoneFilter, milestonesArguments, readMilestonesRecord } from "../src/shared/issue-milestones";
import { readIssueMilestone } from "../src/shared/issue-milestone";
import { readIssueListRecord } from "../src/shared/issue-lists";

/**
 * The open milestones (issue 636): `__app-issues milestones`, and the
 * milestone each listed issue carries. Recorded on Linux with standard
 * input closed, exactly as printed, except that local folders are written
 * `/work/...` and the GitHub login is replaced:
 *
 * - `milestones-github.json`: `milestones --tracker github` from Timber's main branch (7043748) in this repository (exit code 0).
 * - `milestones-jira-sign-in-needed.json`: `milestones --tracker jira` from 7043748 with no Jira login saved (exit code 1).
 * - `milestones-linear-not-configured.json`: `milestones --tracker linear` from 7043748 with no `[linear].team` (exit code 1).
 * - `milestones-unknown-query-0.4.0.json`: `milestones --tracker github` from the released Timber 0.4.0, which has no such query (exit code 1).
 * - `open-milestone.json`: `open --tracker github --limit 50 --milestone 16` from 7043748 (exit code 0).
 * - `open-milestone-none.json`: the same with `--milestone none`, which no open issue here matched (exit code 0).
 * - `open-milestone-not-found.json`: `open --tracker github --milestone 9999` from 7043748 (exit code 1).
 *
 * No Jira or Linear site with versions or projects was at hand, so those
 * found records are the GitHub one with the tracker and milestones changed,
 * in the shape the contract gives.
 */
const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "timber-app-issue-lists", name), "utf8");

const changed = (name: string, change: (record: Record<string, any>) => void) => {
	const record = JSON.parse(fixture(name)) as Record<string, any>;
	change(record);
	return JSON.stringify(record);
};

describe("milestonesArguments", () => {
	test("asks for the open milestones of one tracker", () => {
		expect(milestonesArguments("linear")).toEqual(["__app-issues", "milestones", "--tracker", "linear"]);
	});
});

describe("isMilestoneFilter", () => {
	test("takes none, or an ID in the shape Timber checks for the tracker", () => {
		expect(isMilestoneFilter("github", "none")).toBe(true);
		expect(isMilestoneFilter("github", "16")).toBe(true);
		expect(isMilestoneFilter("github", "016")).toBe(false);
		expect(isMilestoneFilter("github", "12345678901")).toBe(false);
		expect(isMilestoneFilter("jira", "10042")).toBe(true);
		expect(isMilestoneFilter("jira", "v1")).toBe(false);
		expect(isMilestoneFilter("linear", "0b6f3f0e-6c1e-4a8e-9f00-1d2e3f4a5b6c")).toBe(true);
		expect(isMilestoneFilter("linear", "0B6F3F0E-6C1E-4A8E-9F00-1D2E3F4A5B6C")).toBe(false);
		expect(isMilestoneFilter("linear", "16")).toBe(false);
		expect(isMilestoneFilter("github", 16)).toBe(false);
		expect(isMilestoneFilter("github", "")).toBe(false);
	});
});

describe("readIssueMilestone", () => {
	test("reads a milestone, none, and an older Timber's missing field as unknown", () => {
		expect(readIssueMilestone({ id: "16", name: "16 Notifications" })).toEqual({ id: "16", name: "16 Notifications" });
		expect(readIssueMilestone({ id: "16", name: "  " })).toEqual({ id: "16", name: "Milestone 16" });
		expect(readIssueMilestone(null)).toBe("none");
		expect(readIssueMilestone(undefined)).toBeNull();
		expect(readIssueMilestone({ id: 16, name: "x" })).toBeNull();
	});

	test("a listed issue carries its milestone; one Timber could not read leaves the list readable", () => {
		const found = readIssueListRecord(fixture("open-milestone.json"), "", 0, "open", "github");
		expect(found).toMatchObject({ ok: true, outcome: "found", issues: [{ key: "123", milestone: { id: "16", name: "16 Notifications" } }] });
		const odd = changed("open-milestone.json", record => { record.issues[0].milestone = { id: 16 }; });
		expect(readIssueListRecord(odd, "", 0, "open", "github")).toMatchObject({ ok: true, outcome: "found", issues: [{ key: "123", milestone: null }] });
	});

	test("a narrowed list with no issue is found and empty, not none", () => {
		expect(readIssueListRecord(fixture("open-milestone-none.json"), "", 0, "open", "github")).toEqual({ ok: true, outcome: "found", issues: [], truncated: false, sprint: null });
	});

	test("a milestone the tracker does not know is not-found", () => {
		expect(readIssueListRecord(fixture("open-milestone-not-found.json"), "", 1, "open", "github")).toMatchObject({ ok: true, outcome: "failed", reason: "not-found" });
	});
});

describe("readMilestonesRecord", () => {
	test("reads a found GitHub list in Timber's order with each open count", () => {
		const result = readMilestonesRecord(fixture("milestones-github.json"), "", 0, "github");
		if (!result.ok || result.outcome !== "found") throw new Error("expected found");
		expect(result.truncated).toBe(false);
		expect(result.milestones).toHaveLength(24);
		expect(result.milestones[0]).toEqual({ id: "1", name: "01 Foundation", dueOn: null, openIssues: 0 });
		expect(result.milestones.find(one => one.id === "16")).toEqual({ id: "16", name: "16 Notifications", dueOn: null, openIssues: 1 });
	});

	test("reads Jira versions with due dates, an unknown count, a blank name, a repeat, and a cut-off list", () => {
		const jira = changed("milestones-github.json", record => {
			record.tracker = "jira";
			record.truncated = true;
			record.milestones = [
				{ id: "10042", name: "1.2", dueOn: "2026-12-20", openIssues: 4 },
				{ id: "10043", name: " ", dueOn: null, openIssues: null },
				{ id: "10042", name: "1.2 again", dueOn: "2026-12-20", openIssues: 4 },
			];
		});
		expect(readMilestonesRecord(jira, "", 0, "jira")).toEqual({
			ok: true, outcome: "found", truncated: true,
			milestones: [{ id: "10042", name: "1.2", dueOn: "2026-12-20", openIssues: 4 }, { id: "10043", name: "Milestone 10043", dueOn: null, openIssues: null }],
		});
	});

	test("refuses a milestone it cannot read, rather than guess", () => {
		const bad = changed("milestones-github.json", record => { record.milestones[0].dueOn = "soon"; });
		expect(readMilestonesRecord(bad, "", 0, "github")).toMatchObject({ ok: false, unsupported: false });
		const negative = changed("milestones-github.json", record => { record.milestones[0].openIssues = -1; });
		expect(readMilestonesRecord(negative, "", 0, "github")).toMatchObject({ ok: false, unsupported: false });
	});

	test("reads Timber's failures with their reasons", () => {
		expect(readMilestonesRecord(fixture("milestones-jira-sign-in-needed.json"), "", 1, "jira")).toMatchObject({ ok: true, outcome: "failed", reason: "sign-in-needed" });
		expect(readMilestonesRecord(fixture("milestones-linear-not-configured.json"), "", 1, "linear")).toEqual({
			ok: true, outcome: "failed", reason: "not-configured", diagnostic: "No Linear team is configured. Set [linear].team to a team key.",
		});
	});

	test("a Timber without the query says what the filter needs", () => {
		expect(readMilestonesRecord(fixture("milestones-unknown-query-0.4.0.json"), "", 1, "github")).toEqual({ ok: false, unsupported: true, message: UNSUPPORTED_MILESTONES_MESSAGE });
	});

	test("refuses an answer about another tracker or list, or whose exit code does not match", () => {
		expect(readMilestonesRecord(fixture("milestones-github.json"), "", 0, "jira")).toMatchObject({ ok: false, unsupported: false });
		expect(readMilestonesRecord(fixture("people-github.json"), "", 0, "github")).toMatchObject({ ok: false, unsupported: false });
		expect(readMilestonesRecord(fixture("milestones-github.json"), "", 1, "github")).toMatchObject({ ok: false, unsupported: false });
	});
});
