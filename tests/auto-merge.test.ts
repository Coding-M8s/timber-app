import { describe, expect, test } from "bun:test";
import { MERGE_QUERY, inTurnOrder, judgeMerge, mergeArguments, mergeReadArguments, readMergeFacts } from "../src/shared/auto-merge";
import { mergeView, readSavedMerges } from "../src/shared/crew-merge";
import { noCrewPlan, readCrewPlanSaved } from "../src/shared/crew-plan";

/* What a read of a pull request on GitHub says, and what is run to merge it (issue 1554). */

const HEAD = "a".repeat(40);
const URL = "https://github.com/example/app/pull/7";

/** GitHub's answer in the shape `gh api graphql` prints it. */
function reply(pull: object = {}, repository: object = {}) {
	return {
		data: {
			resource: {
				number: 7, url: URL, state: "OPEN", isDraft: false, headRefOid: HEAD, baseRefName: "main", isCrossRepository: false,
				mergeStateStatus: "CLEAN", isMergeQueueEnabled: false, mergeCommit: null,
				latestOpinionatedReviews: { nodes: [], pageInfo: { hasNextPage: false } },
				reviewThreads: { nodes: [{ isResolved: true }], pageInfo: { hasNextPage: false } },
				commits: { nodes: [{ commit: { oid: HEAD, statusCheckRollup: { state: "SUCCESS", contexts: { pageInfo: { hasNextPage: false }, nodes: [
					{ __typename: "CheckRun", name: "test", conclusion: "SUCCESS" },
					{ __typename: "CheckRun", name: "docs", conclusion: "SKIPPED" },
					{ __typename: "CheckRun", name: "slow", conclusion: null },
					{ __typename: "StatusContext", context: "deploy", state: "SUCCESS" },
				] } } } }] },
				repository: { viewerDefaultMergeMethod: "REBASE", defaultBranchRef: { name: "main", target: { oid: "c".repeat(40) }, compare: { behindBy: 0 } }, ...repository },
				...pull,
			},
		},
	};
}

const expected = { url: URL, number: 7, head: HEAD };

describe("GitHub's answer", () => {
	test("is read whole", () => {
		expect(readMergeFacts(reply())).toEqual({
			url: URL, number: 7, state: "open", draft: false, head: HEAD, baseBranch: "main", crossRepository: false, defaultBranch: "main",
			defaultTip: "c".repeat(40), behindBy: 0, missesLast: false, method: "rebase", mergeCommit: null, changesRequested: false,
			unresolvedThreads: 0, moreThreads: false, mergeState: "CLEAN", mergeQueue: false, rollup: "SUCCESS", passed: ["test", "docs", "deploy"], moreChecks: false,
		});
	});

	test("with no checks, a change request, an open thread and more pages", () => {
		const facts = readMergeFacts(reply({
			commits: { nodes: [{ commit: { oid: HEAD, statusCheckRollup: null } }] },
			latestOpinionatedReviews: { nodes: [{ state: "CHANGES_REQUESTED" }], pageInfo: { hasNextPage: false } },
			reviewThreads: { nodes: [{ isResolved: false }], pageInfo: { hasNextPage: true } },
		}))!;
		expect(facts).toMatchObject({ rollup: null, passed: [], changesRequested: true, unresolvedThreads: 1, moreThreads: true });
	});

	test("says whether the default branch shows the last merge", () => {
		const base = { name: "main", target: { oid: "c".repeat(40) }, compare: { behindBy: 0 } };
		expect(readMergeFacts(reply({}, { defaultBranchRef: { ...base, last: { aheadBy: 0 } } }))!.missesLast).toBe(false);
		expect(readMergeFacts(reply({}, { defaultBranchRef: { ...base, last: { aheadBy: 1 } } }))!.missesLast).toBe(true);
		expect(readMergeFacts(reply({}, { defaultBranchRef: { ...base, last: null } }))!.missesLast).toBe(true);
	});

	test("with anything the rules go by missing is no answer", () => {
		for (const broken of [
			{}, { data: { resource: null } }, reply({ isDraft: undefined }), reply({ state: "?" }), reply({ headRefOid: "" }),
			reply({ commits: { nodes: [] } }), reply({ commits: { nodes: [{ commit: { oid: "b".repeat(40), statusCheckRollup: null } }] } }),
			reply({}, { viewerDefaultMergeMethod: null }), reply({}, { defaultBranchRef: null }),
		]) expect(readMergeFacts(broken)).toBeNull();
	});
});

describe("what is run", () => {
	test("the merge names the exact commit, and never passes branch protection", () => {
		const args = mergeArguments({ url: URL, method: "squash", head: HEAD });
		expect(args).toEqual(["pr", "merge", URL, "--squash", "--match-head-commit", HEAD]);
		expect(args).not.toContain("--admin");
		expect(args).not.toContain("--auto");
	});

	test("the read passes every value as a variable, never into the query", () => {
		const args = mergeReadArguments({ url: URL, head: HEAD, last: null });
		expect(args).toContain(`url=${URL}`);
		expect(args).toContain("withLast=false");
		expect(args.at(-1)).toBe(`query=${MERGE_QUERY}`);
		expect(MERGE_QUERY).not.toContain("example");
		expect(mergeReadArguments({ url: URL, head: HEAD, last: "d".repeat(40) })).toContain("withLast=true");
	});
});

describe("the judgment", () => {
	const facts = (change: object = {}) => ({ ...readMergeFacts(reply())!, ...change });

	test("merges a current one, rebases one behind, and sends conflicts to the worker", () => {
		expect(judgeMerge(facts(), expected)).toEqual({ kind: "merge" });
		expect(judgeMerge(facts({ mergeState: "HAS_HOOKS" }), expected)).toEqual({ kind: "merge" });
		expect(judgeMerge(facts({ behindBy: 2 }), expected)).toEqual({ kind: "rebase" });
		expect(judgeMerge(facts({ behindBy: 2, mergeState: "BEHIND" }), expected)).toEqual({ kind: "rebase" });
		// GitHub runs no checks on one with conflicts.
		expect(judgeMerge(facts({ mergeState: "DIRTY", rollup: "PENDING" }), expected)).toEqual({ kind: "conflict" });
	});

	test("says merged and closed whatever else holds", () => {
		expect(judgeMerge(facts({ state: "merged", draft: true }), expected)).toEqual({ kind: "merged" });
		expect(judgeMerge(facts({ state: "closed" }), expected)).toEqual({ kind: "closed" });
	});

	test("one pull request of a repository at a time, the longest ready first, the one holding the turn alone", () => {
		const first = { since: 1, holds: false };
		const second = { since: 2, holds: false };
		expect(inTurnOrder([second, first])).toEqual([first, second]);
		const holder = { since: 3, holds: true };
		expect(inTurnOrder([first, holder])).toEqual([holder]);
	});
});

describe("what is saved", () => {
	test("a plan saved by an older version loads with the tick off", () => {
		const approved = { id: "plan", goal: "Goal", rows: [{ id: 1, title: "T", brief: "B", issue: { kind: "none", branch: "fix" }, agent: "Codex" }] };
		const read = readCrewPlanSaved({ ...noCrewPlan(), approved })!;
		expect(read.approved).not.toHaveProperty("merge");
		expect(mergeView({ workers: [], queue: [], limit: 3, crewPlan: read }, () => undefined)).toEqual({ on: false, cards: [] });
		expect(readCrewPlanSaved({ ...noCrewPlan(), approved: { ...approved, merge: "yes" } })!.approved).not.toHaveProperty("merge");
		// A proposed plan never says to merge.
		const proposed = { ...approved, session: "s", revision: 0, merge: true };
		expect(readCrewPlanSaved({ ...noCrewPlan(), proposed })!.proposed).not.toHaveProperty("merge");
	});

	test("merge records are read back, and one that cannot be read is dropped on its own", () => {
		const record = {
			worktree: "/w", worker: "GH-1", pull: 1, url: URL, since: 5, conflicts: 2, reviewed: HEAD, merged: true, next: true,
			rebase: { from: HEAD, to: "b".repeat(40), checks: ["test"], at: 6 }, conflict: { head: HEAD, message: "m", sent: true },
			refused: { seen: "s", why: "w" }, waits: { why: "w", person: true }, step: "merging", command: "gh pr merge",
		};
		expect(readSavedMerges({ pulls: [record, { worktree: 1 }], last: HEAD })).toEqual({ pulls: [record] as never, last: HEAD });
		expect(readSavedMerges({ pulls: [] })).toBeNull();
		expect(readSavedMerges("no")).toBeNull();
	});
});
