import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	type ReportDecision, UNSUPPORTED_REVIEW_MESSAGE, blockText, decisionProblem, describeReviewCommand, readReviewDocument, readReviewRecord, reviewArguments,
} from "../src/shared/review-artifact";

/**
 * Reading `timber __app-review` records (issue 662). The fixtures are
 * Timber's own (docs/review in the Timber repository, main branch 6e10044),
 * plus records printed by that Timber in a temporary repository with paths
 * replaced: a read with no review, and a sync whose remote is gone.
 */

const FIXTURES = join(import.meta.dir, "fixtures", "timber-app-review");
const fixture = (name: string) => readFileSync(join(FIXTURES, name), "utf8");
const json = (name: string) => JSON.parse(fixture(name)) as Record<string, unknown>;
const WORKTREE = "/home/me/code/machine a";
const PATH = "/home/me/code/machine b";

describe("reading a review record", () => {
	test("a read finds the latest round, its shots, and everyone's decisions", () => {
		const answer = readReviewRecord(fixture("app-review-read.json"), "", 0, WORKTREE, "read");
		if (!answer.ok) throw new Error(answer.message);
		const { record } = answer;
		expect(record.outcome).toBe("found");
		expect(record.round).toBe(1);
		expect(record.rounds).toEqual([1]);
		expect(record.ref).toBe("refs/timber/reviews/feature/login");
		expect(record.shared).toBe(true);
		expect(record.shots).toEqual(["sync-output.png"]);
		expect(record.me).toBeNull();
		expect(record.decisions.map(entry => entry.login)).toEqual(["alice", "bob"]);
		expect(record.decisions[1]!.picks).toEqual({ "push-moves-ref": "retry" });
		const review = record.review!;
		expect(review.verdict).toEqual({ state: "changes", text: "Two issues to fix before merging; the rest are optional." });
		expect(review.score?.value).toBe(78);
		expect(review.target.pullRequest).toEqual({ number: 42, url: "https://github.com/acme/app/pull/42" });
		expect(review.reviewers).toEqual([{ agent: "claude", model: "claude-opus-5-5" }, { agent: "codex", model: null }]);
		expect(review.findings.map(finding => [finding.slug, finding.severity, finding.line, finding.fix !== null])).toEqual([
			["push-moves-ref", "blocking", 88, true], ["missing-push-test", "issue", null, true], ["long-name", "nit", 12, false],
		]);
		expect(review.findings[0]!.alternatives).toEqual([{ key: "retry", label: "Keep the order and retry the push three times" }]);
		expect(review.questions).toEqual([{ slug: "offline-mode", path: "src/sync.ts", line: 40, text: "Should an offline sync keep the local copy, or fail?" }]);
		expect(review.verification[1]).toEqual({ step: "Push to a real Bitbucket remote", command: null, result: "Not run: no Bitbucket access", state: "skipped" });
		expect(review.evidence).toEqual([{ image: "sync-output.png", caption: "Output of a sync after a rejected push" }]);
	});

	test("a decision answers saved with the signed-in account", () => {
		const answer = readReviewRecord(fixture("app-review-decide.json"), "", 0, PATH, "decide");
		if (!answer.ok) throw new Error(answer.message);
		expect(answer.record.outcome).toBe("saved");
		expect(answer.record.me).toEqual({ login: "bob", name: null });
	});

	test("a sync answers synced", () => {
		const answer = readReviewRecord(fixture("app-review-sync.json"), "", 0, WORKTREE, "sync");
		expect(answer.ok && answer.record.outcome).toBe("synced");
	});

	test("a branch with no review is none", () => {
		const answer = readReviewRecord(fixture("app-review-none.json"), "", 0, WORKTREE, "read");
		if (!answer.ok) throw new Error(answer.message);
		expect(answer.record).toMatchObject({ outcome: "none", round: null, rounds: [], review: null, commit: null, ref: "refs/timber/reviews/main" });
	});

	test("a failure says Timber's reason and diagnostic", () => {
		expect(readReviewRecord(fixture("app-review-sync-offline.json"), "", 1, WORKTREE, "sync")).toEqual({
			ok: false, reason: "offline", message: "Could not read the remote \"origin\": and the repository exists.",
		});
		const nothing = readReviewRecord(fixture("app-review-failed.json"), "", 1, WORKTREE, "read");
		expect(nothing.ok === false && nothing.reason).toBe("refused");
	});

	test("a Timber without __app-review is unsupported", () => {
		expect(readReviewRecord("", fixture("unknown-command-0.4.0.stderr"), 1, WORKTREE, "read")).toEqual({ ok: false, reason: null, message: UNSUPPORTED_REVIEW_MESSAGE, unsupported: true });
	});

	test("an answer that does not agree with itself is never taken", () => {
		const read = json("app-review-read.json");
		const text = (value: unknown) => JSON.stringify(value);
		const unreadable = (answer: ReturnType<typeof readReviewRecord>) => !answer.ok && answer.reason === null && answer.unsupported === false;
		expect(unreadable(readReviewRecord(text(read), "", 0, "/elsewhere", "read"))).toBe(true);
		expect(unreadable(readReviewRecord(text(read), "", 0, WORKTREE, "sync"))).toBe(true);
		expect(unreadable(readReviewRecord(text(read), "", 1, WORKTREE, "read"))).toBe(true);
		expect(unreadable(readReviewRecord(text({ ...read, schemaVersion: 2 }), "", 0, WORKTREE, "read"))).toBe(true);
		expect(unreadable(readReviewRecord(text({ ...read, round: 2 }), "", 0, WORKTREE, "read"))).toBe(true);
		expect(unreadable(readReviewRecord(text({ ...read, commit: "not a commit" }), "", 0, WORKTREE, "read"))).toBe(true);
		expect(unreadable(readReviewRecord(text({ ...read, shots: ["../escape.png"] }), "", 0, WORKTREE, "read"))).toBe(true);
	});
});

describe("reading a review document", () => {
	const document = () => structuredClone(json("app-review-read.json").review) as Record<string, unknown>;

	test("text keeps its line breaks and loses other control characters", () => {
		expect(blockText("one\r\ntwo\u0007\u202ethree")).toBe("one\ntwo\uFFFD\uFFFDthree");
		const changed = document();
		(changed.verdict as Record<string, unknown>).text = "Fine\u0000.";
		expect(readReviewDocument(changed)?.verdict.text).toBe("Fine\uFFFD.");
	});

	test("a document that is not version 1 is not a review", () => {
		expect(readReviewDocument({ ...document(), version: 2 })).toBeNull();
		expect(readReviewDocument({ ...document(), findings: undefined })).toBeNull();
		expect(readReviewDocument({ ...document(), reviewers: [] })).toBeNull();
		const badSlug = document();
		(badSlug.findings as Record<string, unknown>[])[0]!.slug = "Not A Slug";
		expect(readReviewDocument(badSlug)).toBeNull();
		const reserved = document();
		((reserved.findings as Record<string, unknown>[])[0]!.alternatives as Record<string, unknown>[])[0]!.key = "fix";
		expect(readReviewDocument(reserved)).toBeNull();
	});

	test("optional lists are empty when absent", () => {
		const { questions: _q, requirements: _r, verification: _v, dismissed: _d, followUps: _f, evidence: _e, score: _s, ...bare } = document();
		const review = readReviewDocument(bare);
		expect(review).toMatchObject({ score: null, questions: [], requirements: [], verification: [], dismissed: [], followUps: [], evidence: [] });
	});
	test("a slug used twice, or a pull request link that is not https, is refused, as Timber refuses them", () => {
		const sample = document() as { findings: { slug: string }[]; questions: { slug: string }[]; target: Record<string, unknown> };
		expect(readReviewDocument({ ...sample, findings: [sample.findings[0], sample.findings[0]] })).toBeNull();
		expect(readReviewDocument({ ...sample, questions: [{ ...sample.questions[0], slug: sample.findings[0]!.slug }] })).toBeNull();
		expect(readReviewDocument({ ...sample, target: { ...sample.target, pullRequest: { number: 42, url: "http://github.com/acme/app/pull/42" } } })).toBeNull();
	});

	test("a deduction names its finding, or none, and only a finding of the same review (issue 1176)", () => {
		expect(readReviewDocument(document())?.score?.deductions.map(deduction => [deduction.points, deduction.finding])).toEqual([[15, "push-moves-ref"], [7, "missing-push-test"]]);
		const naming = (...findings: unknown[]) => readReviewDocument({ ...document(), score: { value: 90, deductions: findings.map(finding => ({ points: 5, reason: "Why.", finding })) } });
		expect(naming("long-name", "long-name", undefined)?.score?.deductions.map(deduction => deduction.finding)).toEqual(["long-name", "long-name", null]);
		// A question's slug, one of no finding, and one that is not a slug: Timber refuses to publish them.
		for (const finding of ["offline-mode", "gone", "Not A Slug", 3]) expect(naming(finding)).toBeNull();
	});
});

describe("deciding", () => {
	const review = () => readReviewDocument(json("app-review-read.json").review)!;

	test("the arguments carry each value in --option=value and the path after --", () => {
		const decision: ReportDecision = { kind: "finding", slug: "push-moves-ref", pick: "other", note: " -rf, but later " };
		expect(reviewArguments("decide", WORKTREE, decision)).toEqual(["__app-review", "decide", "--finding=push-moves-ref", "--pick=other", "--note=-rf, but later", "--", WORKTREE]);
		expect(reviewArguments("decide", WORKTREE, { kind: "question", slug: "offline-mode", answer: "Keep it." })).toEqual(["__app-review", "decide", "--question=offline-mode", "--answer=Keep it.", "--", WORKTREE]);
		expect(reviewArguments("sync", WORKTREE)).toEqual(["__app-review", "sync", "--", WORKTREE]);
		expect(describeReviewCommand("decide", WORKTREE, { kind: "finding", slug: "long-name", pick: "leave", note: null })).toBe("timber __app-review decide --finding=long-name --pick=leave -- '/home/me/code/machine a'");
	});

	test("a decision Timber would refuse is caught first", () => {
		expect(decisionProblem({ kind: "finding", slug: "push-moves-ref", pick: "retry", note: null }, review())).toBeNull();
		expect(decisionProblem({ kind: "finding", slug: "push-moves-ref", pick: "rewrite", note: null }, review())).toBe("That is not one of the finding's choices.");
		expect(decisionProblem({ kind: "finding", slug: "push-moves-ref", pick: "other", note: "  " }, review())).toBe("Say what to do instead.");
		expect(decisionProblem({ kind: "finding", slug: "gone", pick: "fix", note: null }, review())).toBe("The latest round has no such finding.");
		expect(decisionProblem({ kind: "question", slug: "offline-mode", answer: "" }, review())).toBe("Write an answer first.");
		expect(decisionProblem({ kind: "finding", slug: "long-name", pick: "fix", note: null }, null)).toBe("There is no review to decide on.");
	});
});
