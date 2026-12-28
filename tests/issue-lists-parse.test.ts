import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SuggestedIssue } from "../src/shared/issue-search";
import { type IssueListResult, ISSUE_LISTS, canAskForLabel, intersectMySprint, isAssignedOptionUnknown, isLabelName, isLabelOptionUnknown, issueListArguments, listOf, readIssueListRecord, togglesOf } from "../src/shared/issue-lists";

/**
 * Recorded on Linux from `timber __app-issues <list> --tracker <tracker>` of
 * Timber's main branch (4c42ed0, `bun run build`, run with Bun), with
 * standard input closed, exactly as printed, except that local folders are
 * written `/work/...` and assignee logins `example-user`:
 *
 * - `assigned`: GitHub, in this repository's primary checkout (exit code 0). Issue 155 has a worktree.
 * - `open-truncated`: GitHub, `open --limit 3` (exit code 0).
 * - `assigned-empty-linear`: Linear, with a login and nothing assigned (exit code 0).
 * - `sprint-iteration`: GitHub, in a clone with `[github].project` naming a Projects board with an iteration field.
 *   It holds issues of another repository (exit code 0).
 * - `sprint-empty-milestone`: GitHub, `[github].milestone` naming an open milestone with no open issues (exit code 0).
 * - `sprint-not-found`: GitHub, `[github].milestone` naming no milestone (exit code 1).
 * - `sprint-not-configured`: GitHub with no sprint settings (exit code 1).
 * - `no-tracker`: `sprint` with no `--tracker` and no default tracker (exit code 1).
 * - `jira-sign-in-needed`: Jira with no Jira site set up (exit code 1).
 * - `linear-sprint-none`: Linear, `[linear].team` naming a real team with no active cycle (exit code 0).
 * - `offline`: GitHub `open` with HTTPS_PROXY pointing at a closed port (exit code 1).
 * - `unknown-command-0.1.3.stderr`: the standard error of Timber 0.1.3, which has no `__app-issues` (exit code 1, nothing on stdout).
 * - `unknown-option-0.1.4.stderr`: the standard error of Timber 0.1.4 for `sprint --assigned`, an option it does not have (exit code 1, nothing on stdout).
 * - `open-label`: GitHub, `open --limit 2 "--label=area: agents"` from the installed Timber 0.4.0, in this repository's primary checkout (exit code 0, cut off).
 * - `open-branch`: GitHub, `open --limit 2` from the installed Timber 0.5.9 (exit code 0, cut off). Its issues carry `branch`.
 * - `open-label-none`: GitHub, `open --label=zz-no-such-label` from the same Timber (exit code 0).
 * - `unknown-label-option-0.2.0.stderr`: the standard error of Timber 0.2.0 (v0.2.0 run from source with Bun) for `open --label=bug`, an option it does not have (exit code 1, nothing on stdout).
 */
const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "timber-app-issue-lists", name), "utf8");

const message = (result: IssueListResult): string => {
	if (result.ok) throw new Error(`Expected a failure, got ${result.outcome}`);
	return result.message;
};

function altered(change: (record: Record<string, any>) => void, name = "assigned.json"): string {
	const record = JSON.parse(fixture(name));
	change(record);
	return JSON.stringify(record);
}

describe("issueListArguments", () => {
	test("always names the tracker; assigned and open ask for 50, a sprint is listed whole", () => {
		expect(issueListArguments("sprint", "jira")).toEqual(["__app-issues", "sprint", "--tracker", "jira"]);
		expect(issueListArguments("assigned", "github")).toEqual(["__app-issues", "assigned", "--tracker", "github", "--limit", "50"]);
		expect(issueListArguments("open", "linear")).toEqual(["__app-issues", "open", "--tracker", "linear", "--limit", "50"]);
	});
});

describe("the branch Timber would generate (issue 1469)", () => {
	test("is read for a listed issue, and null from a Timber older than the field", () => {
		const read = readIssueListRecord(fixture("open-branch.json"), "", 0, "open", "github");
		if (!read.ok || read.outcome !== "found") throw new Error("not found");
		expect(read.issues.map(issue => issue.generatedBranch)).toEqual(["GH-1475-a-worktree-made-by-an-agent-no-longer-takes-over-the-view", "GH-1472-run-a-typed-command-from-the-desktop-s-menu"]);
		const older = readIssueListRecord(fixture("open-truncated.json"), "", 0, "open", "github");
		expect(older.ok && older.outcome === "found" && older.issues.every(issue => issue.generatedBranch === null)).toBe(true);
	});
});

describe("the toggles and the lists", () => {
	test("each combination of Current sprint and Assigned to me is one list, and back", () => {
		expect(listOf({ sprint: false, assigned: false })).toBe("open");
		expect(listOf({ sprint: true, assigned: false })).toBe("sprint");
		expect(listOf({ sprint: false, assigned: true })).toBe("assigned");
		expect(listOf({ sprint: true, assigned: true })).toBe("my-sprint");
		for (const list of ISSUE_LISTS) expect(listOf(togglesOf(list))).toBe(list);
	});

	test("my issues in the sprint are the sprint with --assigned, listed whole", () => {
		expect(issueListArguments("my-sprint", "jira")).toEqual(["__app-issues", "sprint", "--tracker", "jira", "--assigned"]);
	});
});

/** The sprint fixture as `sprint --assigned` would print it: only my issues, each marked as mine. */
const mySprint = (mine: boolean | "missing" = true) => altered(record => {
	record.issues = record.issues.slice(0, 2);
	for (const issue of record.issues) if (mine !== "missing") issue.assignedToMe = mine;
}, "sprint-iteration.json");

describe("readIssueListRecord for my issues in the sprint", () => {
	test("reads a sprint record whose issues are all mine, with its sprint", () => {
		const result = readIssueListRecord(mySprint(), "", 0, "my-sprint", "github");
		expect(result).toMatchObject({ ok: true, outcome: "found", sprint: { name: "Iteration 1", source: "github-iteration" } });
		if (!result.ok || result.outcome !== "found") throw new Error("not found");
		expect(result.issues.map(issue => issue.key)).toEqual(["103", "147"]);
		expect(result.partial).toBeUndefined();
	});

	test("refuses a record with an issue not marked as mine, since nothing else shows the filter was applied", () => {
		expect(message(readIssueListRecord(mySprint(false), "", 0, "my-sprint", "github"))).toContain("an issue in it is not assigned to you");
		expect(message(readIssueListRecord(mySprint("missing"), "", 0, "my-sprint", "github"))).toContain("an issue in it is not assigned to you");
	});

	test("an empty sprint, no current sprint, and a sprint that is not set up read as for sprint", () => {
		expect(readIssueListRecord(fixture("sprint-empty-milestone.json"), "", 0, "my-sprint", "github")).toMatchObject({ ok: true, outcome: "found", issues: [] });
		expect(readIssueListRecord(fixture("linear-sprint-none.json"), "", 0, "my-sprint", "linear")).toEqual({ ok: true, outcome: "none" });
		expect(readIssueListRecord(fixture("sprint-not-configured.json"), "", 1, "my-sprint", "github")).toMatchObject({ ok: true, outcome: "failed", reason: "not-configured" });
	});

	test("a Timber without --assigned is told apart, and nothing else is taken for it", () => {
		expect(isAssignedOptionUnknown("", fixture("unknown-option-0.1.4.stderr"), 1)).toBe(true);
		expect(isAssignedOptionUnknown("", fixture("unknown-command-0.1.3.stderr"), 1)).toBe(false);
		expect(isAssignedOptionUnknown("", "Segmentation fault\n", 1)).toBe(false);
		expect(isAssignedOptionUnknown("", fixture("unknown-option-0.1.4.stderr"), 2)).toBe(false);
		expect(isAssignedOptionUnknown("{}", fixture("unknown-option-0.1.4.stderr"), 1)).toBe(false);
		// Timber without __app-issues stays unsupported, whichever list was asked for.
		expect(readIssueListRecord("", fixture("unknown-command-0.1.3.stderr"), 1, "my-sprint", "github")).toMatchObject({ ok: false, unsupported: true });
	});
});

describe("intersectMySprint, for a Timber without --assigned", () => {
	const issue = (key: string, assignedToMe: boolean | null, category: "open" | "closed" = "open", repository = "timber"): SuggestedIssue => ({
		tracker: "github", key, url: `https://github.com/example/${repository}/issues/${key}`, title: `Issue ${key}`,
		status: { name: category === "open" ? "Open" : "Closed", category }, assignee: null, worktree: null, pullRequests: [], assignedToMe, blockedBy: [], blocked: false, labels: [], projectStatus: null, milestone: "none", generatedBranch: null,
	});
	const sprint = (issues: SuggestedIssue[], truncated = false): IssueListResult => ({ ok: true, outcome: "found", issues, truncated, sprint: { name: "v0.3", source: "github-milestone" } });
	const assigned = (issues: SuggestedIssue[]): IssueListResult => ({ ok: true, outcome: "found", issues, truncated: false, sprint: null });

	test("when every issue says whose it is, keeps mine exactly, in the sprint's order, in every status, without the assigned list", () => {
		const result = intersectMySprint(sprint([issue("3", true, "closed"), issue("2", false), issue("1", true)]), null);
		expect(result).toEqual(sprint([issue("3", true, "closed"), issue("1", true)]));
	});

	test("otherwise keeps the sprint's issues the assigned list has, by address, and says the list may be incomplete", () => {
		const result = intersectMySprint(
			sprint([issue("12", null), issue("12", null, "open", "other"), issue("7", null, "closed"), issue("9", null)], true),
			assigned([issue("9", true), issue("12", true), issue("40", true)]),
		);
		expect(result).toMatchObject({ ok: true, outcome: "found", truncated: true, partial: true, sprint: { name: "v0.3" } });
		if (!result.ok || result.outcome !== "found") throw new Error("not found");
		// Issue 12 of another repository in the project is not mine, and done issue 7 is not in the assigned list.
		expect(result.issues.map(one => one.url)).toEqual(["https://github.com/example/timber/issues/12", "https://github.com/example/timber/issues/9"]);
		expect(result.issues.every(one => one.assignedToMe === true)).toBe(true);
	});

	test("nothing assigned is an empty, partial list", () => {
		expect(intersectMySprint(sprint([issue("1", null)]), { ok: true, outcome: "none" })).toMatchObject({ outcome: "found", issues: [], partial: true });
	});

	test("a sprint that is not found is the answer as it is", () => {
		const notSetUp: IssueListResult = { ok: true, outcome: "failed", reason: "not-configured", diagnostic: "No sprint." };
		expect(intersectMySprint(notSetUp, null)).toBe(notSetUp);
		expect(intersectMySprint({ ok: true, outcome: "none" }, null)).toEqual({ ok: true, outcome: "none" });
	});

	test("an assigned list that was needed and not read is the failure, and its not-configured never hides the sprint", () => {
		const offline: IssueListResult = { ok: true, outcome: "failed", reason: "offline", diagnostic: "No network." };
		expect(intersectMySprint(sprint([issue("1", null)]), offline)).toBe(offline);
		expect(intersectMySprint(sprint([issue("1", null)]), { ok: true, outcome: "failed", reason: "not-configured", diagnostic: "x" })).toMatchObject({ outcome: "failed", reason: "failed" });
		expect(intersectMySprint(sprint([issue("1", null)]), { ok: false, unsupported: false, message: "crashed" })).toEqual({ ok: false, unsupported: false, message: "crashed" });
	});
});

describe("readIssueListRecord, on what Timber printed", () => {
	test("assigned: each issue, and the worktree linked to it", () => {
		const result = readIssueListRecord(fixture("assigned.json"), "", 0, "assigned", "github");
		if (!result.ok || result.outcome !== "found") throw new Error("not found");
		expect(result.sprint).toBeNull();
		expect(result.truncated).toBe(false);
		expect(result.issues.map(issue => issue.key)).toEqual(["155", "29", "123"]);
		expect(result.issues[0]).toMatchObject({
			tracker: "github",
			url: "https://github.com/Coding-M8s/timber-app/issues/155",
			status: { category: "open" },
			assignee: "example-user",
			worktree: { path: "/work/timber-app-worktrees/GH-155-issues-board-sprint-assigned-to-me-and-open-issues", branch: "GH-155-issues-board-sprint-assigned-to-me-and-open-issues" },
		});
		expect(result.issues[1]!.worktree).toBeNull();
	});

	test("blocks: open blockers, the blocked label, and unknown, without failing the list", () => {
		const result = readIssueListRecord(fixture("open-blocked.json"), "", 0, "open", "github");
		if (!result.ok || result.outcome !== "found") throw new Error("not found");
		const byKey = (key: string) => result.issues.find(issue => issue.key === key)!;
		expect(byKey("46")).toMatchObject({
			blocked: true,
			blockedBy: [
				{ key: "42", title: "Show the linked issue in the header", url: "https://github.com/example/timber/issues/42" },
				{ key: "3", title: "Read issue links", url: "https://github.com/example/lib/issues/3" },
			],
		});
		// The label, with the links read or not.
		expect(byKey("45")).toMatchObject({ blocked: true, blockedBy: [] });
		expect(byKey("44")).toMatchObject({ blocked: true, blockedBy: null, pullRequests: null });
		expect(byKey("42")).toMatchObject({ blocked: false, blockedBy: [] });
		expect(byKey("41")).toMatchObject({ blocked: null, blockedBy: [] });
		// A record from a Timber older than the fields reads them as unknown.
		const older = readIssueListRecord(fixture("assigned.json"), "", 0, "assigned", "github");
		expect(older.ok && older.outcome === "found" && older.issues.every(issue => issue.blocked === null && issue.blockedBy === null)).toBe(true);
	});

	test("labels and the Project status are read as Timber listed them, and unknown from an older Timber", () => {
		const result = readIssueListRecord(fixture("open-labels.json"), "", 0, "open", "github");
		if (!result.ok || result.outcome !== "found") throw new Error("not found");
		expect(result.issues.map(issue => issue.labels)).toEqual([["enhancement", "area: sessions", "area: agents"], ["enhancement", "blocked", "area: issues"], ["enhancement", "blocked", "area: issues"]]);
		expect(result.issues.every(issue => issue.projectStatus === null)).toBe(true);
		const older = readIssueListRecord(fixture("assigned.json"), "", 0, "assigned", "github");
		expect(older.ok && older.outcome === "found" && older.issues.every(issue => issue.labels === null && issue.projectStatus === null)).toBe(true);
	});

	test("a Project status on a sprint read from an iteration is kept as the project spells it", () => {
		const record = altered(change => { change.issues[0].projectStatus = "In review"; change.issues[1].projectStatus = null; }, "sprint-iteration.json");
		const result = readIssueListRecord(record, "", 0, "sprint", "github");
		if (!result.ok || result.outcome !== "found") throw new Error("not found");
		expect(result.issues.slice(0, 2).map(issue => issue.projectStatus)).toEqual(["In review", null]);
	});

	test("labels or a Project status that cannot be read are unknown for that issue only, never a failed list", () => {
		for (const labels of ["bug", [7], ["bug", null], {}]) {
			const result = readIssueListRecord(altered(record => { record.issues[0].labels = labels; }, "open-labels.json"), "", 0, "open", "github");
			if (!result.ok || result.outcome !== "found") throw new Error("not found");
			expect(result.issues[0]!.labels).toBeNull();
			expect(result.issues[1]!.labels).toEqual(["enhancement", "blocked", "area: issues"]);
		}
		for (const projectStatus of [7, {}, ["Done"]]) {
			const result = readIssueListRecord(altered(record => { record.issues[0].projectStatus = projectStatus; }, "open-labels.json"), "", 0, "open", "github");
			expect(result.ok && result.outcome === "found" && result.issues[0]!.projectStatus).toBeNull();
		}
	});

	test("label and status names are tracker text, made safe to show", () => {
		const record = altered(change => { change.issues[0].labels = ["a\u001b[31mred", "x".repeat(150)]; change.issues[0].projectStatus = "In\nreview"; }, "open-labels.json");
		const result = readIssueListRecord(record, "", 0, "open", "github");
		if (!result.ok || result.outcome !== "found") throw new Error("not found");
		expect(result.issues[0]!.labels).toEqual(["a�[31mred", `${"x".repeat(99)}…`]);
		expect(result.issues[0]!.projectStatus).toBe("In�review");
	});

	test("truncated is passed on", () => {
		expect(readIssueListRecord(fixture("open-truncated.json"), "", 0, "open", "github")).toMatchObject({ ok: true, outcome: "found", truncated: true });
	});

	test("an empty list is found with no issues", () => {
		expect(readIssueListRecord(fixture("assigned-empty-linear.json"), "", 0, "assigned", "linear")).toEqual({ ok: true, outcome: "found", issues: [], truncated: false, sprint: null });
	});

	test("a sprint says what it is and where it came from, and keeps issues of other repositories", () => {
		const result = readIssueListRecord(fixture("sprint-iteration.json"), "", 0, "sprint", "github");
		if (!result.ok || result.outcome !== "found") throw new Error("not found");
		expect(result.sprint).toEqual({ name: "Iteration 1", source: "github-iteration" });
		expect(result.issues.map(issue => issue.url)).toEqual([
			"https://github.com/Coding-M8s/timber/issues/103",
			"https://github.com/Coding-M8s/timber/issues/147",
			"https://github.com/Coding-M8s/timber/issues/146",
		]);
		expect(result.issues.map(issue => issue.status.category)).toEqual(["open", "closed", "closed"]);
	});

	test("each issue's priority is kept exactly as Timber named it, null when it has none, and left out by a Timber older than the field (issue 634)", () => {
		const record = altered(each => {
			const [first, second, third] = each.issues;
			Object.assign(first, { priority: { name: "No priority" } });
			Object.assign(second, { priority: null });
			Object.assign(third, { priority: { name: "Bad\u0007name" } });
		});
		const result = readIssueListRecord(record, "", 0, "assigned", "github");
		if (!result.ok || result.outcome !== "found") throw new Error("expected a found list");
		expect(result.issues[0]!.priority).toBe("No priority");
		expect(result.issues[1]!.priority).toBeNull();
		expect(result.issues[2]!.priority).toBeNull();
		const older = readIssueListRecord(fixture("assigned.json"), "", 0, "assigned", "github");
		expect(older.ok && older.outcome === "found" && "priority" in older.issues[0]!).toBe(false);
	});

	test("an empty milestone is a found sprint with no issues", () => {
		expect(readIssueListRecord(fixture("sprint-empty-milestone.json"), "", 0, "sprint", "github"))
			.toEqual({ ok: true, outcome: "found", issues: [], truncated: false, sprint: { name: "01 Foundation", source: "github-milestone" } });
	});

	test("a Linear team with no active cycle is none", () => {
		expect(readIssueListRecord(fixture("linear-sprint-none.json"), "", 0, "sprint", "linear")).toEqual({ ok: true, outcome: "none" });
	});

	test("no current sprint is none", () => {
		const none = altered(record => Object.assign(record, { outcome: "none", sprint: null, issues: [] }), "sprint-empty-milestone.json");
		expect(readIssueListRecord(none, "", 0, "sprint", "github")).toEqual({ ok: true, outcome: "none" });
	});

	test("a saved Jira query has no sprint name", () => {
		const jql = altered(record => Object.assign(record, { tracker: "jira", sprint: { name: null, source: "jira-jql" } }), "sprint-empty-milestone.json");
		expect(readIssueListRecord(jql, "", 0, "sprint", "jira")).toMatchObject({ ok: true, outcome: "found", sprint: { name: null, source: "jira-jql" } });
	});

	test("each failure keeps Timber's reason and its words", () => {
		expect(readIssueListRecord(fixture("sprint-not-configured.json"), "", 1, "sprint", "github")).toEqual({
			ok: true, outcome: "failed", reason: "not-configured",
			diagnostic: "No GitHub sprint is configured. Set [github].project to a Projects board with an iteration field, or [github].milestone.",
		});
		expect(readIssueListRecord(fixture("sprint-not-found.json"), "", 1, "sprint", "github")).toMatchObject({ ok: true, outcome: "failed", reason: "not-found" });
		expect(readIssueListRecord(fixture("jira-sign-in-needed.json"), "", 1, "sprint", "jira")).toMatchObject({ ok: true, outcome: "failed", reason: "sign-in-needed" });
		expect(readIssueListRecord(fixture("offline.json"), "", 1, "open", "github")).toEqual({
			ok: true, outcome: "failed", reason: "offline", diagnostic: "GitHub could not be reached; check connectivity and try again.",
		});
	});

	test("a Timber without the command is unsupported, never a crash", () => {
		expect(readIssueListRecord("", fixture("unknown-command-0.1.3.stderr"), 1, "sprint", "github")).toMatchObject({ ok: false, unsupported: true });
	});
});

describe("readIssueListRecord refuses what it cannot trust", () => {
	test("a record of another list or tracker, including one that named no tracker", () => {
		expect(message(readIssueListRecord(fixture("assigned.json"), "", 0, "open", "github"))).toContain("another list");
		expect(message(readIssueListRecord(fixture("assigned.json"), "", 0, "assigned", "jira"))).toContain("another tracker");
		expect(message(readIssueListRecord(fixture("no-tracker.json"), "", 1, "sprint", "github"))).toContain("another tracker");
	});

	test("an exit code that does not match the outcome", () => {
		expect(message(readIssueListRecord(fixture("assigned.json"), "", 1, "assigned", "github"))).toContain("does not match");
		expect(message(readIssueListRecord(fixture("offline.json"), "", 0, "open", "github"))).toContain("does not match");
	});

	test("a found sprint without its sprint, or another list with one", () => {
		const bare = altered(record => { record.sprint = null; }, "sprint-iteration.json");
		expect(message(readIssueListRecord(bare, "", 0, "sprint", "github"))).toContain("sprint cannot be read");
		const odd = altered(record => { record.sprint = { name: "x", source: "jira-board" }; });
		expect(message(readIssueListRecord(odd, "", 0, "assigned", "github"))).toContain("do not match");
		const source = altered(record => { record.sprint.source = "trello"; }, "sprint-iteration.json");
		expect(message(readIssueListRecord(source, "", 0, "sprint", "github"))).toContain("sprint cannot be read");
	});

	test("an unreadable issue, an unknown reason, or another version", () => {
		const issue = altered(record => { record.issues[0].url = "http://example.com/1"; });
		expect(message(readIssueListRecord(issue, "", 0, "assigned", "github"))).toContain("an issue in it");
		const reason = altered(record => { record.reason = "busy"; }, "offline.json");
		expect(message(readIssueListRecord(reason, "", 1, "open", "github"))).toContain("do not match");
		const version = altered(record => { record.schemaVersion = 2; });
		expect(readIssueListRecord(version, "", 0, "assigned", "github")).toMatchObject({ ok: false, unsupported: false });
	});

	test("a crash or a stopped run says what happened", () => {
		expect(message(readIssueListRecord("", "Segmentation fault\n", 139, "open", "github"))).toContain("Segmentation fault");
		expect(readIssueListRecord("", "", null, "open", "github")).toMatchObject({ ok: false, unsupported: false });
	});

	test("an older Timber's record without pull requests is still read, with links unread", () => {
		const older = altered(record => { for (const issue of record.issues) delete issue.pullRequests; });
		const result = readIssueListRecord(older, "", 0, "assigned", "github");
		if (!result.ok || result.outcome !== "found") throw new Error("not found");
		expect(result.issues.map(issue => issue.pullRequests)).toEqual([null, null, null]);
	});
});

describe("the open pull requests the tracker links to each issue", () => {
	const issuesOf = (stdout: string, name = "assigned") => {
		const result = readIssueListRecord(stdout, "", 0, name === "sprint" ? "sprint" : "assigned", "github");
		if (!result.ok || result.outcome !== "found") throw new Error("not found");
		return result.issues;
	};
	const withLinks = (links: unknown) => altered(record => { record.issues[0].pullRequests = links; });
	const good = { number: 7, url: "https://github.com/Coding-M8s/timber-app/pull/7", branch: "feat/x", fromFork: false, draft: null };

	test("are read as Timber listed them: none, or each with its number, address, head branch, and flags", () => {
		expect(issuesOf(fixture("assigned.json")).map(issue => issue.pullRequests)).toEqual([[], [], []]);
		const sprint = readIssueListRecord(fixture("sprint-iteration.json"), "", 0, "sprint", "github");
		if (!sprint.ok || sprint.outcome !== "found") throw new Error("not found");
		expect(sprint.issues.flatMap(issue => issue.pullRequests ?? [])).toEqual([
			{ number: 139, url: "https://github.com/Coding-M8s/timber/pull/139", branch: "GH-103-multiple-linear-and-jira-credentials", fromFork: false, draft: true },
		]);
	});

	test("links that could not be read are null for that issue, and the list is still read", () => {
		expect(issuesOf(withLinks(null))[0]!.pullRequests).toBeNull();
		expect(issuesOf(withLinks([good]))[0]!.pullRequests).toEqual([good]);
	});

	test("a field that cannot be read is null for that issue only, never a partial list or a failed one", () => {
		const bad: unknown[] = [
			"none", {}, [good, null],
			[{ ...good, number: 0 }], [{ ...good, number: 1.5 }], [{ ...good, number: "7" }],
			[{ ...good, url: "http://github.com/a/b/pull/7" }], [{ ...good, url: "javascript:alert(1)" }],
			[{ ...good, branch: "" }], [{ ...good, branch: "  " }], [{ ...good, branch: "a\nb" }], [{ ...good, branch: "x".repeat(256) }], [{ ...good, branch: 7 }],
			[{ ...good, fromFork: "no" }], [{ ...good, draft: 0 }], [{ number: 7, url: good.url, branch: "feat/x" }],
		];
		for (const links of bad) {
			const issues = issuesOf(withLinks(links));
			expect(issues[0]!.pullRequests).toBeNull();
			expect(issues[1]!.pullRequests).toEqual([]);
		}
	});

	test("a head branch is kept exactly, even one that looks like an option", () => {
		const odd = { ...good, branch: "--force" };
		expect(issuesOf(withLinks([odd]))[0]!.pullRequests).toEqual([odd]);
	});
});

describe("open issues with a label", () => {
	test("only Open issues take a label, as one argument with the option, before any custom filter", () => {
		expect(issueListArguments("open", "github", [], "bug")).toEqual(["__app-issues", "open", "--tracker", "github", "--limit", "50", "--label=bug"]);
		expect(issueListArguments("open", "jira", ["77"], "-x y")).toEqual(["__app-issues", "open", "--tracker", "jira", "--limit", "50", "--label=-x y", "--board-filter", "77"]);
		for (const list of ["sprint", "my-sprint", "assigned"] as const) expect(issueListArguments(list, "github", [], "bug").some(argument => argument.startsWith("--label"))).toBe(false);
		expect(issueListArguments("open", "github")).toEqual(["__app-issues", "open", "--tracker", "github", "--limit", "50"]);
	});

	test("a label name follows Timber's rules: 1 to 100 code points, not only spaces, no control characters or line breaks, never trimmed", () => {
		for (const name of ["bug", " area: agents ", "x".repeat(100), "😀".repeat(100), "priority:high", "\"quoted\" OR 1=1"]) expect(isLabelName(name)).toBe(true);
		for (const name of ["", "   ", "x".repeat(101), "a\nb", "a\tb", "a\u0000", "a\u2028b", "a\u2029b", "a\u007fb", 7, null, undefined]) expect(isLabelName(name)).toBe(false);
	});

	test("GitHub is not asked for a label with a comma, which it reads as several labels", () => {
		expect(canAskForLabel("github", "a,b")).toBe(false);
		expect(canAskForLabel("jira", "a,b")).toBe(true);
		expect(canAskForLabel("linear", "a,b")).toBe(true);
		expect(canAskForLabel("github", "")).toBe(false);
	});

	test("reads a labelled list as an open list, cut off or empty", () => {
		const found = readIssueListRecord(fixture("open-label.json"), "", 0, "open", "github");
		expect(found).toMatchObject({ ok: true, outcome: "found", truncated: true });
		expect(found.ok && found.outcome === "found" && found.issues.every(issue => issue.labels?.includes("area: agents"))).toBe(true);
		expect(readIssueListRecord(fixture("open-label-none.json"), "", 0, "open", "github")).toEqual({ ok: true, outcome: "none" });
	});

	test("tells a Timber without --label by its error, and nothing else", () => {
		const stderr = fixture("unknown-label-option-0.2.0.stderr");
		expect(isLabelOptionUnknown("", stderr, 1)).toBe(true);
		expect(isLabelOptionUnknown("", "error: unknown option '--label'", 1)).toBe(true);
		expect(isLabelOptionUnknown("{}", stderr, 1)).toBe(false);
		expect(isLabelOptionUnknown("", stderr, 2)).toBe(false);
		expect(isLabelOptionUnknown("", fixture("unknown-option-0.1.4.stderr"), 1)).toBe(false);
		expect(isLabelOptionUnknown("", "error: unknown option '--labels'", 1)).toBe(false);
	});
});
