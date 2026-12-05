import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type IssueStatusesResult, isIssueKeyOf, issueDetailsArguments, readIssueStatusesRecord } from "../src/shared/issue-statuses";

/**
 * Recorded on Linux from `timber __app-issue <key> --details --tracker
 * github` of Timber's main branch (47c3ba2, `bun run build`, run with Bun),
 * with standard input closed, exactly as printed:
 *
 * - `github-project`: issue 267 of a clone of Coding-M8s/timber whose `.timber.toml` sets
 *   `[github].project` to the "Timber CLI" Project, with six Status options (exit code 0).
 * - `github-no-project`: issue 629 of this repository, with no Project (exit code 0).
 * - `github-not-found`: issue 99999 of this repository (exit code 1).
 * - `unknown-option-0.4.0.stderr`: the standard error of Timber 0.4.0, which has no `--details` (exit code 1, nothing on stdout).
 */
const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "timber-app-issue-details", name), "utf8");
const altered = (name: string, change: (record: Record<string, any>) => void) => {
	const record = JSON.parse(fixture(name));
	change(record);
	return JSON.stringify(record);
};
const message = (result: IssueStatusesResult) => result.ok ? `not a failure: ${result.outcome}` : result.message;

describe("issueDetailsArguments", () => {
	test("names the issue, --details, and the tracker", () => {
		expect(issueDetailsArguments("github", "267")).toEqual(["__app-issue", "267", "--details", "--tracker", "github"]);
	});

	test("only a key with the whole shape of the tracker's issue is asked about, so none reads as an option", () => {
		expect(isIssueKeyOf("github", "267")).toBe(true);
		expect(isIssueKeyOf("jira", "TIM-9")).toBe(true);
		for (const key of ["--help", "-1", "#12", "12 3", "", "TIM-9"]) expect(isIssueKeyOf("github", key)).toBe(false);
		expect(isIssueKeyOf("linear", "--x")).toBe(false);
	});
});

describe("readIssueStatusesRecord, on what Timber printed", () => {
	test("a Project's Status options, in board order, first open, last closed", () => {
		expect(readIssueStatusesRecord(fixture("github-project.json"), "", 0, "github", "267")).toEqual({
			ok: true, outcome: "found", statuses: [
				{ name: "Backlog", category: "open" },
				{ name: "Ready", category: "in-progress" },
				{ name: "In Progress", category: "in-progress" },
				{ name: "In Review", category: "in-progress" },
				{ name: "Blocked", category: "in-progress" },
				{ name: "Done", category: "closed" },
			],
		});
	});

	test("without a Project, Open and Closed", () => {
		expect(readIssueStatusesRecord(fixture("github-no-project.json"), "", 0, "github", "629")).toEqual({ ok: true, outcome: "found", statuses: [{ name: "Open", category: "open" }, { name: "Closed", category: "closed" }] });
	});

	test("a failure keeps Timber's reason and words", () => {
		expect(readIssueStatusesRecord(fixture("github-not-found.json"), "", 1, "github", "99999")).toMatchObject({ ok: true, outcome: "failed", reason: "not-found", diagnostic: expect.stringContaining("no issue with this number") });
	});

	test("a Timber without --details is unsupported and says what it needs", () => {
		const result = readIssueStatusesRecord("", fixture("unknown-option-0.4.0.stderr"), 1, "github", "629");
		expect(result).toMatchObject({ ok: false, unsupported: true });
		expect(message(result)).toContain("built from its main branch");
	});

	test("a Jira key is matched in upper case, as Timber checks it", () => {
		const jira = altered("github-no-project.json", record => { record.key = "TIM-9"; record.tracker = "jira"; });
		expect(readIssueStatusesRecord(jira, "", 0, "jira", "tim-9")).toMatchObject({ ok: true, outcome: "found" });
	});

	test("status names are tracker text, made safe to show", () => {
		const odd = altered("github-project.json", record => { record.issue.allowedStatuses[0].name = "To\ndo"; });
		const result = readIssueStatusesRecord(odd, "", 0, "github", "267");
		expect(result.ok && result.outcome === "found" && result.statuses[0]!.name).toBe("To�do");
	});
});

describe("readIssueStatusesRecord refuses a record that does not add up", () => {
	const refused: [string, string, number, string][] = [
		[altered("github-project.json", record => { record.key = "268"; }), "github", 0, "about another issue"],
		[altered("github-project.json", record => { record.tracker = "jira"; }), "github", 0, "about another tracker"],
		[altered("github-project.json", record => { record.outcome = "none"; }), "github", 0, "outcome is not one this app knows"],
		[fixture("github-project.json"), "github", 1, "does not match its outcome"],
		[altered("github-project.json", record => { record.issue.allowedStatuses = null; }), "github", 0, "statuses cannot be read"],
		[altered("github-project.json", record => { record.issue.allowedStatuses[2].category = "doing"; }), "github", 0, "a status in it cannot be read"],
		[altered("github-project.json", record => { record.issue.allowedStatuses[2].name = " "; }), "github", 0, "a status in it cannot be read"],
		[altered("github-project.json", record => { record.diagnostic = "x"; }), "github", 0, "fields do not match"],
		[altered("github-not-found.json", record => { record.reason = "gone"; }), "github", 1, "fields do not match"],
	];
	test("each with what was wrong, never a guess", () => {
		for (const [stdout, tracker, exit, words] of refused) {
			const key = JSON.parse(fixture(stdout.includes("99999") ? "github-not-found.json" : "github-project.json")).key;
			expect(message(readIssueStatusesRecord(stdout, "", exit, tracker as "github", key))).toContain(words);
		}
	});

	test("a version this app does not read, or no record at all, is a failure", () => {
		expect(message(readIssueStatusesRecord(altered("github-project.json", record => { record.schemaVersion = 2; }), "", 0, "github", "267"))).toContain("version");
		expect(readIssueStatusesRecord("", "boom", 2, "github", "267")).toMatchObject({ ok: false, unsupported: false });
	});
});
