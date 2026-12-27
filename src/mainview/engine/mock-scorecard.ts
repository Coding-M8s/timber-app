import type { PullRequestHistoryAnswer } from "../../shared/pull-request-history";
import type { PullRequestList } from "../../shared/pull-requests";
import type { ScorecardEntry } from "../../shared/scorecard";

/**
 * The scorecard's sample (issue 1248) for `bun run dev:web`, and the answers
 * the mock gives in place of `timber __app-pr history`.
 */
const DAY = 24 * 60 * 60_000;

/** Merged pull requests of past workers: enough of one agent to compare, and too few of another. */
export function sampleScorecard(now: number): ScorecardEntry[] {
	const entry = (number: number, agent: string, model: string, days: number, hours: number, checks: ScorecardEntry["firstChecks"], rounds?: number): ScorecardEntry => ({
		url: `https://github.com/example/timber/pull/${number}`,
		number,
		branch: `GH-${number}-sample`,
		worktree: `/sample/scorecard/${number}`,
		task: { tracker: "github", key: String(number) },
		agent,
		workflow: null,
		model,
		picked: JSON.stringify([agent, model, null]),
		...(rounds === undefined ? {} : { rounds }),
		state: "merged",
		opened: new Date(now - days * DAY - hours * 60 * 60_000).toISOString(),
		merged: new Date(now - days * DAY).toISOString(),
		...(checks === undefined ? {} : { firstChecks: checks }),
		final: true,
	});
	return [
		entry(11, "Claude Code", "sonnet", 2, 3, "passing", 1),
		entry(12, "Claude Code", "sonnet", 4, 6, "failing", 2),
		entry(13, "Claude Code", "sonnet", 9, 2, "passing", 1),
		entry(14, "Claude Code", "sonnet", 20, 30, "passing"),
		entry(15, "Claude Code", "sonnet", 45, 5, "none"),
		entry(16, "Codex", "gpt-5", 3, 4, "passing", 3),
		entry(17, "Codex", "gpt-5", 60, 12, undefined),
	];
}

/** A branch's history, made from the sample's list: opened two days ago, a merged one a day ago. */
export function mockPullRequestHistory(list: PullRequestList, branch: string, now: number): PullRequestHistoryAnswer {
	if (!list.ok) return { ok: false, message: list.message };
	const found = list.worktrees.find(entry => entry.outcome === "found" && entry.branch === branch);
	if (found === undefined || found.outcome !== "found") return { ok: true, pullRequest: null };
	const { number, state } = found.pullRequest;
	return {
		ok: true,
		pullRequest: {
			number, state,
			createdAt: new Date(now - 2 * DAY).toISOString(),
			mergedAt: state === "merged" ? new Date(now - DAY).toISOString() : null,
			firstChecks: "passing",
		},
	};
}
