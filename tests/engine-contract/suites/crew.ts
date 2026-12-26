import { describe, expect, test } from "bun:test";
import { type EngineFactory, onScene } from "../engines";

/**
 * The questions agents ask (`readCrewQuestions`, `answerCrewQuestion`) and the
 * orchestrator's plan. An asked question is tests/crew.test.ts's, and a
 * proposed plan tests/crew-plan-runner.test.ts's.
 */
export function crewSuite(engineName: string, factory: EngineFactory): void {
	describe(`${engineName}: questions agents ask`, () => {
		const { scene, engine, readOnly } = onScene(factory);

		test("readCrewQuestions with nothing asked is empty", async () => {
			expect(await readOnly(() => engine().readCrewQuestions())).toEqual([]);
		});

		test("answerCrewQuestion for a session that does not run is refused, and says why", async () => {
			const answered = await readOnly(() => engine().answerCrewQuestion({ session: "nobody", id: "0".repeat(32), text: "8080" }));
			expect(answered).toEqual({ outcome: "refused", message: "The session has ended, so nobody waits for this answer." });
		});

		test("a repository has no plan at first, one not in the list has no answer, and Pause is kept", async () => {
			const repository = scene().primary;
			const empty = { repository, paused: false, deciding: false, proposed: null, approved: null, asks: [] };
			expect(await readOnly(() => engine().readCrewPlan(repository))).toEqual(empty);
			expect(await engine().readCrewPlan("/not/listed")).toBeNull();
			expect(await engine().pauseCrew({ repository, paused: true })).toEqual({ outcome: "done" });
			expect(await engine().readCrewPlan(repository)).toEqual({ ...empty, paused: true });
			expect(await engine().pauseCrew({ repository, paused: false })).toEqual({ outcome: "done" });
		});

		test("a decision on a plan or a task that is not there is refused, and says why", async () => {
			const repository = scene().primary;
			expect(await readOnly(() => engine().decideCrewPlan({ repository, planId: "gone", decision: "send-back", revision: 0, comment: "" })))
				.toEqual({ outcome: "refused", message: "The plan changed. Look at it again before you decide." });
			expect(await readOnly(() => engine().decideCrewTask({ repository, id: "gone", approve: true }))).toEqual({ outcome: "refused", message: "This request is gone." });
			expect(await readOnly(() => engine().pauseCrew({ repository: "/not/listed", paused: true }))).toEqual({ outcome: "refused", message: "That repository is not in this app's list." });
		});
	});
}
