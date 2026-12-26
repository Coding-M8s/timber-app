import { describe, expect, test } from "bun:test";
import type { AgentQuestion } from "../src/shared/agent-question";
import { ANSWER_TEXT, ANSWER_TRY_MILLISECONDS, type AnswerParts, answerQuestion, isOver, takesTap } from "../src/shared/answer-question";
import type { AnswerTerminalResult } from "../src/shared/terminal-answer";

const question = (id: string): AgentQuestion => ({ id, asked: "", choices: [{ key: "1", label: "Yes", detail: "" }] });

/** A screen whose steps come one for each wait, with a clock that only the waits move. */
function screen(results: AnswerTerminalResult[], steps: Partial<{ shown: AgentQuestion | null | undefined; seq: number | null; gone: boolean }>[] = []) {
	const state = { shown: question("q") as AgentQuestion | null | undefined, seq: 1 as number | null, gone: false, now: 0 };
	const sent: number[] = [];
	const parts: AnswerParts = {
		read: () => state.shown,
		seq: () => state.seq,
		send: async seq => (sent.push(seq), results.shift() ?? { outcome: "moved" }),
		drawn: async milliseconds => void Object.assign(state, { now: state.now + milliseconds }, steps.shift()),
		gone: () => state.gone,
		now: () => state.now,
	};
	return { parts, sent, state };
}

describe("one tap on an answer (issue 1163)", () => {
	test("is sent once, with the last part on the screen", async () => {
		const { parts, sent } = screen([{ outcome: "sent" }]);
		expect(await answerQuestion(parts, "q")).toBeNull();
		expect(sent).toEqual([1]);
	});

	test("waits for output that is still being drawn, and for the parts the desktop is ahead by", async () => {
		const { parts, sent, state } = screen([{ outcome: "moved" }, { outcome: "sent" }], [{ shown: question("q") }, {}, { seq: 2 }]);
		state.shown = undefined;
		expect(await answerQuestion(parts, "q")).toBeNull();
		// The same part is never asked twice.
		expect(sent).toEqual([1, 2]);
	});

	test("asks again with the same part once what was typed is over", async () => {
		const { parts, sent } = screen([{ outcome: "typed" }, { outcome: "typed" }, { outcome: "sent" }]);
		expect(await answerQuestion(parts, "q")).toBeNull();
		expect(sent).toEqual([1, 1, 1]);
	});

	test("sends nothing once another question, or none, is on the screen", async () => {
		for (const shown of [question("other"), null]) {
			const first = screen([]);
			first.state.shown = shown;
			expect(await answerQuestion(first.parts, "q")).toBe(ANSWER_TEXT.changed);
			expect(first.sent).toEqual([]);
			const later = screen([{ outcome: "moved" }], [{ shown, seq: 2 }]);
			expect(await answerQuestion(later.parts, "q")).toBe(ANSWER_TEXT.changed);
			expect(later.sent).toEqual([1]);
		}
	});

	test("says the desktop's reason, and gives up when the screen never settles or goes", async () => {
		const refused = screen([{ outcome: "refused", message: "No longer." }]);
		expect(await answerQuestion(refused.parts, "q")).toBe("No longer.");
		const never = screen([]);
		expect(await answerQuestion(never.parts, "q")).toBe(ANSWER_TEXT.busy);
		expect(never.state.now).toBe(ANSWER_TRY_MILLISECONDS);
		const empty = screen([]);
		empty.state.seq = null;
		await answerQuestion(empty.parts, "q");
		const left = screen([]);
		left.state.gone = true;
		await answerQuestion(left.parts, "q");
		expect([never.sent, empty.sent, left.sent]).toEqual([[1], [], []]);
	});

	test("an answer that got lost is never sent again", async () => {
		const { parts, sent } = screen([]);
		parts.send = async seq => {
			sent.push(seq);
			throw new Error("no answer");
		};
		await expect(answerQuestion(parts, "q")).rejects.toThrow("no answer");
		expect(sent).toEqual([1]);
	});
});

test("a question that just showed takes no tap", () => {
	const shown = { question: question("q"), since: 100 };
	expect([takesTap(shown, 599), takesTap(shown, 600), takesTap(null, 600)]).toEqual([false, true, false]);
});

test("a question is over once its answer was sent or may have arrived", () => {
	expect([null, ANSWER_TEXT.lost, ANSWER_TEXT.busy, ANSWER_TEXT.changed].map(isOver)).toEqual([true, true, false, false]);
});
