import { describe, expect, test } from "bun:test";
import { type EngineFactory, onScene, REVIEW } from "../engines";

/**
 * A branch's review (issues 662 and 1520): one published, fetched, and read,
 * and a decision no round offers. A decision that saves is not asked
 * here: Timber names it by a GitHub or Bitbucket login, which it reads from
 * the host, so the scene's remote cannot give one. What a saved decision is
 * passed and answers is tests/review-artifacts.test.ts's.
 */
export function reviewsSuite(engineName: string, factory: EngineFactory): void {
	describe(`${engineName}: reviews`, () => {
		const { scene, engine, publishReview, readOnly, reviewChanges } = onScene(factory);
		const linked = () => ({ repository: scene().primary, worktree: scene().linked });
		const record = async (answer: ReturnType<ReturnType<typeof engine>["readReview"]>) => {
			const got = await answer;
			if (!got.ok) throw new Error(got.message);
			return got.record;
		};

		test("a published round is fetched by a sync, then read, round and all, with no change to the files", async () => {
			publishReview();
			expect(await record(engine().syncReview(linked()))).toMatchObject({ outcome: "synced", round: 1, shared: true });
			// The sync is told to the window and the phones; no decision has named a login yet.
			expect(reviewChanges()).toEqual([{ ...linked(), login: null }]);
			const read = await record(readOnly(() => engine().readReview(linked())));
			expect(read).toMatchObject({ outcome: "found", round: 1, rounds: [1], problem: null, decisions: [], review: { verdict: REVIEW.verdict, ranBy: REVIEW.ranBy } });
			expect(read.review!.findings.map(finding => [finding.slug, finding.path, finding.line])).toEqual([["a", "tracked.txt", 1]]);
			const round = await readOnly(() => engine().readReviewRound({ ...linked(), commit: read.commit!, round: 1 }));
			expect(round).toMatchObject({ ok: true, shots: [], review: { score: { value: REVIEW.score.value } } });
			expect((await readOnly(() => engine().readReviewShot({ ...linked(), commit: read.commit!, round: 1, name: "none.png" }))).ok).toBe(false);
		});

		test("a decision on a finding the round does not have saves nothing", async () => {
			const answer = await engine().decideReview({ ...linked(), decision: { kind: "finding", slug: "no-such-finding", pick: "fix", note: null } });
			expect(answer.ok).toBe(false);
			expect((await record(engine().readReview(linked()))).decisions).toEqual([]);
		});
	});
}
