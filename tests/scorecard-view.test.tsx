import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ScorecardView, type ScorecardViewProps } from "../src/mainview/components/Scorecard";
import { mockPullRequestHistory, sampleScorecard } from "../src/mainview/engine/mock-scorecard";
import { describeDuration, scorecardTable } from "../src/mainview/scorecard-format";
import type { PullRequestList } from "../src/shared/pull-requests";
import type { ScorecardEntry } from "../src/shared/scorecard";

const NOW = Date.UTC(2026, 11, 20, 12);
const HOUR = 60 * 60_000;
const ago = (hours: number) => new Date(NOW - hours * HOUR).toISOString();

const entry = (number: number, change: Partial<ScorecardEntry> = {}): ScorecardEntry => ({
	url: `https://github.com/acme/app/pull/${number}`, number, branch: `GH-${number}`, worktree: `/trees/${number}`, task: { tracker: "github", key: String(number) },
	agent: "Codex", workflow: null, picked: "[]", state: "merged", opened: ago(10), merged: ago(8), firstChecks: "passing", rounds: 1, final: true, ...change,
});

describe("counting the scorecard", () => {
	test("one row for each agent, model, and effort level, with each number over those that say it", () => {
		const { rows } = scorecardTable([
			entry(1, { model: "gpt-6", rounds: 2 }),
			entry(2, { model: "gpt-6", rounds: 3, firstChecks: "failing", merged: ago(4) }),
			entry(3, { model: "gpt-6", firstChecks: "none", merged: ago(2) }),
			entry(4, { model: "gpt-6", effort: "high" }),
		], "all", NOW);
		expect(rows.map(({ agent, model, effort, issues }) => [agent, model, effort, issues])).toEqual([["Codex", "gpt-6", "Agent's default", 3], ["Codex", "gpt-6", "high", 1]]);
		expect(rows[0]).toMatchObject({
			few: true,
			rounds: { text: "2 (over 3)", few: true },
			// No checks is not a result.
			checks: { text: "50% (1 of 2)", few: true },
			merge: { text: "6 h (over 3)", few: true },
		});
	});

	test("says nothing rather than zero where no pull request says", () => {
		const unknown: ScorecardEntry = entry(1);
		const { rounds: _rounds, opened: _opened, merged: _merged, firstChecks: _checks, ...bare } = unknown;
		const [row] = scorecardTable([bare], "all", NOW).rows;
		expect([row!.rounds.text, row!.checks.text, row!.merge.text]).toEqual(["Not known", "Not known", "Not known"]);
		expect(row!.pulls[0]).toMatchObject({ rounds: "Not known", checks: "Not known", merge: "Not known" });
	});

	test("five issues are enough to compare, and a task with two pull requests is one issue", () => {
		const five = [1, 2, 3, 4, 5].map(number => entry(number));
		expect(scorecardTable(five, "all", NOW).rows[0]).toMatchObject({ issues: 5, few: false, rounds: { few: false } });
		const twice = scorecardTable([entry(1), entry(2, { task: { tracker: "github", key: "1" }, several: "switched" })], "all", NOW).rows[0]!;
		expect([twice.issues, twice.several, twice.pulls.length]).toEqual([1, 1, 2]);
	});

	test("a period counts by when each merged, or was seen to, and says how many it cannot place", () => {
		const { merged: _merged, ...undated } = entry(3);
		const entries = [entry(1, { merged: ago(24) }), entry(2, { merged: ago(24 * 40) }), undated, { ...undated, url: "x", number: 4, seen: ago(48) }];
		expect(scorecardTable(entries, "week", NOW)).toMatchObject({ rows: [{ pulls: [{ label: "#1" }, { label: "#4" }] }], undated: 1 });
		// The last two are the same task: four pull requests, three issues.
		expect(scorecardTable(entries, "all", NOW)).toMatchObject({ rows: [{ issues: 3 }], undated: 0 });
	});

	test("names a workflow's own agent by its workflow", () => {
		expect(scorecardTable([entry(1, { agent: null, workflow: "implement" })], "all", NOW).rows[0]!.agent).toBe("The implement workflow's agent");
	});

	test("says how long in minutes, hours, or days", () => {
		expect([describeDuration(20_000), describeDuration(45 * 60_000), describeDuration(5 * HOUR + 30 * 60_000), describeDuration(60 * HOUR)]).toEqual(["1 min", "45 min", "5.5 h", "2.5 days"]);
	});
});

describe("the mock's history of a branch", () => {
	const list = (state: "open" | "merged") => ({ ok: true, worktrees: [{ path: "/trees/1", branch: "GH-1", outcome: "found", pullRequest: { number: 7, state } }] }) as unknown as PullRequestList;

	test("is made from the listing, merged only for a merged one", () => {
		expect(mockPullRequestHistory(list("merged"), "GH-1", NOW)).toMatchObject({ ok: true, pullRequest: { number: 7, mergedAt: ago(24), firstChecks: "passing" } });
		expect(mockPullRequestHistory(list("open"), "GH-1", NOW)).toMatchObject({ ok: true, pullRequest: { mergedAt: null } });
		expect(mockPullRequestHistory(list("open"), "GH-2", NOW)).toEqual({ ok: true, pullRequest: null });
		expect(mockPullRequestHistory({ ok: false, message: "No." } as PullRequestList, "GH-1", NOW)).toEqual({ ok: false, message: "No." });
	});
});

const view = (change: Partial<ScorecardViewProps> = {}) => renderToStaticMarkup(
	<ScorecardView name="timber" read={{ state: "read", record: { repository: "/repo", entries: sampleScorecard(NOW), unread: 0 } }} period="month" now={NOW} onPeriod={() => {}} onBack={() => {}} onClear={() => {}} onOpenPullRequest={() => {}} {...change} />,
);

describe("the scorecard view", () => {
	test("shows the rows, how they are counted, the command, and that nothing is sent", () => {
		const markup = view();
		expect(markup).toContain("Claude Code");
		expect(markup).toContain("Too few issues to compare");
		expect(markup).toContain("timber __app-pr history --branch &lt;branch&gt; --json");
		expect(markup).toContain("Not sent anywhere or used to train a model.");
		expect(markup).toContain("Clear record");
		expect(markup).toContain("closed without merging");
		expect(markup).not.toContain("\u2014");
	});

	test("says what is missing and why", () => {
		const markup = view({ read: { state: "read", record: { repository: "/repo", entries: [], unread: 2, problem: "Dates and first checks need Timber 0.5.8 or newer." } } });
		expect(markup).toContain("Dates or first checks are still missing for 2 pull requests. Dates and first checks need Timber 0.5.8 or newer.");
		expect(markup).toContain("No merged pull request of a dispatched worker in this period.");
	});

	test("says that it is being read, could not be, or was not cleared", () => {
		expect(view({ read: { state: "loading" } })).toContain("Reading the scorecard");
		expect(view({ read: { state: "read", record: null } })).toContain("The scorecard could not be read.");
		expect(view({ refused: "Another copy has it." })).toContain("Another copy has it.");
	});
});
