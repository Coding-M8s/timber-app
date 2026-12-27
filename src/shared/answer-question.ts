import type { AgentQuestion } from "./agent-question";
import type { TerminalSession } from "./terminal";
import type { AnswerTerminalResult } from "./terminal-answer";

/**
 * Answering an agent's question with a tap or a click (issue 1163, see docs/phone.md), on a phone or on a card of the
 * Orchestration board (issue 1228). Pure, so it is tested without a page: one press, from the button to the main
 * process's answer.
 */

export const ANSWER_TEXT = {
	changed: "The question changed. Nothing was sent.",
	busy: "The terminal was busy. Nothing was sent. Try again.",
	lost: "The phone did not hear whether the answer arrived. Look at the terminal.",
} as const;

/** How long one tap keeps trying, longer than the desktop waits after a key that did nothing (`ANSWER_AFTER_UNHEARD_MILLISECONDS`), and how long it waits for the screen between two tries. */
export const ANSWER_TRY_MILLISECONDS = 4000;
export const ANSWER_WAIT_MILLISECONDS = 250;
/** A question that just showed takes no tap for this long, so the second tap of two never answers the next question. */
export const ANSWER_NEW_MILLISECONDS = 500;

export interface AnswerParts {
	/** The question on the screen now, null for none, or undefined while output is still being drawn. */
	read(): Pick<AgentQuestion, "id"> | null | undefined;
	/** The last part of the output that is on the screen, or null before there is one. */
	seq(): number | null;
	send(seq: number): Promise<AnswerTerminalResult>;
	/** Waits until more was drawn, or this long. */
	drawn(milliseconds: number): Promise<void>;
	/** Whether the screen went, or can no longer send. */
	gone(): boolean;
	now(): number;
}

/**
 * Sends the answer to `question`, once, and answers null, or why it was not sent. An agent that waits still prints: a
 * blinking dot, or the window's title. So when the desktop says that its output is ahead of this phone, the
 * screen is read again, and the answer is sent again only while it still shows the same question.
 */
export async function answerQuestion(parts: AnswerParts, question: string): Promise<string | null> {
	const until = parts.now() + ANSWER_TRY_MILLISECONDS;
	let tried: number | null = null;
	while (!parts.gone() && parts.now() < until) {
		const seq = partShowing(parts, question);
		if (seq === "changed") return ANSWER_TEXT.changed;
		const result = seq === null || seq === tried ? null : await parts.send(seq);
		if (result?.outcome === "sent") return null;
		if (result !== null && "message" in result) return result.message;
		// Only what was typed a moment ago is in the way of a "typed" one: the same part may do once that is over.
		if (result?.outcome === "moved") tried = seq;
		await parts.drawn(ANSWER_WAIT_MILLISECONDS);
	}
	return ANSWER_TEXT.busy;
}

/** The part that shows the question, null while it is being drawn, or that another question or none is there. */
function partShowing(parts: AnswerParts, question: string): number | null | "changed" {
	const shown = parts.read();
	if (shown === undefined) return null;
	return shown?.id === question ? parts.seq() : "changed";
}

/**
 * Whether the session takes an answer from a card: it runs, and the app has no prompt of its own still to type into it.
 * The main process takes one then too (`whyNoAnswer` in ./terminal-answer.ts), for the questions an agent asks as it
 * starts, which a tap on the terminal answers. A card reads none of those, so it keeps waiting.
 */
export const takesAnswers = (session: Pick<TerminalSession, "state" | "prompt">) => session.state.kind === "running" && session.prompt?.state !== "pending";

/** A question, and since when it shows. */
export interface ShownQuestion<Question = AgentQuestion> {
	question: Question;
	since: number;
}

/** Whether there is a question that takes a tap now. */
export const takesTap = <Question>(shown: ShownQuestion<Question> | null, now: number): shown is ShownQuestion<Question> => shown !== null && now - shown.since >= ANSWER_NEW_MILLISECONDS;

/** Whether the question is over for this phone after a tap: its answer was sent, or may have arrived, so it is never offered again. */
export const isOver = (problem: string | null): boolean => problem === null || problem === ANSWER_TEXT.lost;
