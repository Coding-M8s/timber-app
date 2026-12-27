/**
 * Answering an agent's question with one key, from what showed its choices: a phone's buttons (issue 1163, see
 * docs/phone.md), a tap on the choice in its terminal (issue 1209), or a card's buttons on the Orchestration board
 * (issue 1228). Pure, so the main process and the mock engine keep one rule and it is tested without a session.
 *
 * The one who asks saw the question on a screen; the main process never reads one. It compares: the key goes to the
 * session only while nothing was printed after what was seen, so the question that was seen is the one on the screen.
 */
export interface AnswerTerminalRequest {
	/** The session's id. */
	id: string;
	/** The last part of its output that was drawn when the question was read. */
	seq: number;
	/** Which question it was, as text that is the same for the same question however it is wrapped. Kept only to refuse a second answer to it. */
	question: string;
	/** The one key, of `ANSWER_KEYS`: a choice's digit, or what moves the agent's mark, goes on, or sends. */
	key: string;
	/** The key does not answer: it ticks a box, moves the mark, opens a field, or goes to the next question. */
	step?: true;
	/** What the sender's last `step` answered as `input`. While nothing was typed since, this key does not wait. */
	after?: number;
}

/** The keys a question takes (issue 1209): a digit, Enter, Tab, `z` (Grok Build's typed answer), and the arrows Up and Down. */
export const ANSWER_KEYS: readonly string[] = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "\r", "\t", "z", "\x1b[A", "\x1b[B"];

export type AnswerTerminalResult =
	/** `input` comes with a step: which input this was, to give as `after` with the next key. */
	| { outcome: "sent"; input?: number }
	/** The session printed something since. Nothing was sent: look again, and ask again if the question is the same. */
	| { outcome: "moved" }
	/** Something else was typed a moment ago, and what comes of it may still be on its way. Nothing was sent. */
	| { outcome: "typed" }
	/** Its agent does not wait for this answer. Nothing was sent. */
	| { outcome: "refused"; message: string }
	/** The session is not there, or its program ended. */
	| { outcome: "gone"; message: string };

export const ANSWER_GONE = "The session has ended.";
export const NOT_ASKING = "The agent no longer waits for an answer. Nothing was sent.";
export const ANSWERED_ALREADY = "This question was answered already. Nothing was sent.";

/** How long after something was typed no answer goes in: an agent that got a key may take a moment to draw what it did. */
export const ANSWER_AFTER_TYPED_MILLISECONDS = 1000;
/** The same while nothing was printed since. Then it does nothing, as a click beside the choices: a question that stands still prints no more, and would take no answer ever again. */
export const ANSWER_AFTER_UNHEARD_MILLISECONDS = 3000;

/** What the rule needs of a session. */
export interface AnswerState {
	running: boolean;
	/** Its program's own report is that it waits for the person. */
	blocked: boolean;
	/** The app itself still has a command to type into it. A prompt that waits is no reason: it goes in only once the agent is idle. */
	expectsText: boolean;
	/** The last part of its output. */
	seq: number;
	typed: TypedState;
	/** How many times something was typed into it. */
	inputs: number;
	/** The question answered last, until the agent says it goes on. */
	answered: string | null;
	now: number;
}

/** What was typed into a session last: when, and whether it printed anything after it. */
export interface TypedState {
	at: number;
	heard: boolean;
}

export const NOTHING_TYPED: TypedState = { at: Number.NEGATIVE_INFINITY, heard: true };

/** Why an answer does not go in, or null when it may. */
export function whyNoAnswer(state: AnswerState, request: Pick<AnswerTerminalRequest, "seq" | "question" | "after">): Exclude<AnswerTerminalResult, { outcome: "sent" }> | null {
	if (!state.running) return { outcome: "gone", message: ANSWER_GONE };
	if (!state.blocked || state.expectsText) return { outcome: "refused", message: NOT_ASKING };
	if (state.answered === request.question) return { outcome: "refused", message: ANSWERED_ALREADY };
	// The sender's own step was the last thing typed, and it sends again only once its screen shows what that step did.
	if (request.after !== state.inputs && state.now - state.typed.at < (state.typed.heard ? ANSWER_AFTER_TYPED_MILLISECONDS : ANSWER_AFTER_UNHEARD_MILLISECONDS)) return { outcome: "typed" };
	return state.seq === request.seq ? null : { outcome: "moved" };
}

/** Focus gained or lost, the mouse moving or its wheel turning, as a swipe on the phone does, in both forms a mouse is reported in, and what a terminal answers about itself. */
const REPORTS = /^(?:\x1b\[[IO]|\x1b\[<(?:3[2-9]|[4-8]\d|9[0-5]);\d+;\d+[Mm]|\x1b\[M[@-\x7f][^]{2}|\x1b\[[?>][\d;]*c)+$/;

/** Whether bytes the window's terminal sent are only its own reports, which answer nothing, so they do not count as typed. */
export const onlyReports = (bytes: string): boolean => REPORTS.test(bytes);
