import { describe, expect, test } from "bun:test";
import { type EngineFactory, onScene } from "../engines";

/** The questions agents ask: `readCrewQuestions` and `answerCrewQuestion`. An asked one is tests/crew.test.ts's. */
export function crewSuite(engineName: string, factory: EngineFactory): void {
	describe(`${engineName}: questions agents ask`, () => {
		const { engine, readOnly } = onScene(factory);

		test("readCrewQuestions with nothing asked is empty", async () => {
			expect(await readOnly(() => engine().readCrewQuestions())).toEqual([]);
		});

		test("answerCrewQuestion for a session that does not run is refused, and says why", async () => {
			const answered = await readOnly(() => engine().answerCrewQuestion({ session: "nobody", id: "0".repeat(32), text: "8080" }));
			expect(answered).toEqual({ outcome: "refused", message: "The session has ended, so nobody waits for this answer." });
		});
	});
}
