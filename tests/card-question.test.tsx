import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CardQuestion, type CardQuestionProps } from "../src/mainview/components/card-addons/AgentQuestion";
import { takesAnswers } from "../src/shared/answer-question";
import { heldStill, spotted } from "../src/mainview/components/card-addons/still";
import { askedOf } from "../src/shared/agent-question";
import { ANSWER_NEW_MILLISECONDS } from "../src/shared/answer-question";
import type { TerminalSession } from "../src/shared/terminal";

/*
 * The question on a worker's card of the Orchestration board (issue 1228), in Bun. A real browser answers it in
 * orchestration-question-browser.test.ts.
 */

const ignore = () => {};
const question = { id: "q", asked: "Bash command\n\nrm -r build", choices: [{ key: "1", label: "Yes", detail: "" }, { key: "3", label: "No", detail: "Say what instead" }] };
const card = (change: Partial<CardQuestionProps> = {}) => renderToStaticMarkup(<CardQuestion question={question} disabled={false} note={null} answer={ignore} {...change} />);
const session = (change: Partial<TerminalSession> = {}) => ({
	id: "s1", kind: "agent", program: "claude", state: { kind: "running" }, status: { state: "blocked", kind: "permission" }, children: [], ...change,
}) as TerminalSession;

describe("what the card shows", () => {
	test("the question's words, and a button for each choice", () => {
		expect(card()).toContain("rm -r build");
		expect([...card().matchAll(/data-answer="(\d)"/g)].map(match => match[1])).toEqual(["1", "3"]);
		expect(card()).toContain("Say what instead");
		expect(card({ disabled: true }).match(/disabled=""/g)).toHaveLength(2);
	});

	test("nothing without a question, and why a press sent nothing", () => {
		expect(card({ question: null })).toBe("");
		expect(card({ question: null, note: "Nothing was sent." })).toContain('role="status"');
	});
});

describe("when a question is read", () => {
	test("an agent that waits, in a session that takes an answer", () => {
		expect(askedOf(session(), takesAnswers(session()))).toEqual({ agent: "claude", kind: "permission" });
	});

	test("not one still waiting for its prompt, whose answer the app would refuse, nor one that ended", () => {
		for (const each of [session({ prompt: { state: "pending" } }), session({ state: { kind: "exited", exitCode: 0, signal: null } })]) {
			expect(askedOf(each, takesAnswers(each))).toBeNull();
		}
		expect(takesAnswers(session({ prompt: { state: "sent" } }))).toBe(true);
	});

	test("not a subagent's: the card says it needs you, and Open answers it", () => {
		const child = session({ status: { state: "working" } as TerminalSession["status"], children: [{ id: "review", state: "blocked", kind: "permission" }] as TerminalSession["children"] });
		expect(askedOf(child, true)).toBeNull();
	});

	test("not one of an agent whose questions are not read", () => {
		expect(askedOf(session({ program: "opencode" }), true)).toBeNull();
	});
});

describe("a card that moved takes no press for a while", () => {
	const box = { x: 10, y: 200, width: 300, height: 90 };

	test("once it has been in one place long enough", () => {
		const first = spotted(null, box, 1000);
		expect(heldStill(first, 1000 + ANSWER_NEW_MILLISECONDS - 1)).toBe(false);
		expect(heldStill(spotted(first, { ...box, y: 200.2 }, 1400), 1000 + ANSWER_NEW_MILLISECONDS)).toBe(true);
	});

	test("starting over when it moves or changes its size", () => {
		const first = spotted(null, box, 1000);
		for (const change of [{ y: 40 }, { x: 330 }, { height: 120 }, { width: 280 }]) {
			const moved = spotted(first, { ...box, ...change }, 5000);
			expect(heldStill(moved, 5001)).toBe(false);
		}
		expect(heldStill(null, 5000)).toBe(false);
	});
});
