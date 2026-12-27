import { describe, expect, test } from "bun:test";
import { ANSWERED_ALREADY, ANSWER_AFTER_TYPED_MILLISECONDS, ANSWER_AFTER_UNHEARD_MILLISECONDS, type AnswerState, NOTHING_TYPED, NOT_ASKING, onlyReports, whyNoAnswer } from "../src/shared/terminal-answer";

const NOW = 10_000;
const asking: AnswerState = { running: true, blocked: true, expectsText: false, seq: 7, typed: NOTHING_TYPED, inputs: 0, answered: null, now: NOW };
const why = (change: Partial<AnswerState> = {}) => whyNoAnswer({ ...asking, ...change }, { seq: 7, question: "q" });

describe("whether an answer goes in (issue 1163)", () => {
	test("it does while the session is as it was seen", () => {
		expect(why()).toBeNull();
		expect(why({ answered: "another" })).toBeNull();
		expect(why({ typed: { at: NOW - ANSWER_AFTER_TYPED_MILLISECONDS, heard: true } })).toBeNull();
		// A click that did nothing prints nothing: the buttons work again after a while.
		expect(why({ typed: { at: NOW - ANSWER_AFTER_UNHEARD_MILLISECONDS, heard: false } })).toBeNull();
	});

	test("it does not in any other state, and the reason says which", () => {
		expect(why({ running: false })?.outcome).toBe("gone");
		expect(why({ blocked: false })).toEqual({ outcome: "refused", message: NOT_ASKING });
		expect(why({ expectsText: true })).toEqual({ outcome: "refused", message: NOT_ASKING });
		expect(why({ answered: "q" })).toEqual({ outcome: "refused", message: ANSWERED_ALREADY });
		expect(why({ typed: { at: NOW - 1, heard: true } })).toEqual({ outcome: "typed" });
		expect(why({ typed: { at: NOW - ANSWER_AFTER_UNHEARD_MILLISECONDS + 1, heard: false } })).toEqual({ outcome: "typed" });
		expect(why({ seq: 8 })).toEqual({ outcome: "moved" });
		expect(why({ seq: 6 })).toEqual({ outcome: "moved" });
	});

	test("the key after a step of its own does not wait, one after anything else typed does (issue 1209)", () => {
		const state = { ...asking, typed: { at: NOW - 1, heard: true }, inputs: 4 };
		const after = (input: number) => whyNoAnswer(state, { seq: 7, question: "q", after: input });
		expect(after(4)).toBeNull();
		expect([after(3), after(5)]).toEqual([{ outcome: "typed" }, { outcome: "typed" }]);
		// The rest of the rule still holds for it.
		expect(whyNoAnswer({ ...state, blocked: false }, { seq: 7, question: "q", after: 4 })).toEqual({ outcome: "refused", message: NOT_ASKING });
		expect(whyNoAnswer(state, { seq: 8, question: "q", after: 4 })).toEqual({ outcome: "moved" });
	});
});

test("a terminal's own reports are not typing; keys and clicks are", () => {
	for (const report of ["\x1b[I", "\x1b[O", "\x1b[O\x1b[I", "\x1b[<35;10;4M", "\x1b[<32;1;1m", "\x1b[<64;10;4M", "\x1b[<65;10;4M\x1b[<65;10;4M", "\x1b[M`!!", "\x1b[MC\"#", "\x1b[?1;2c", "\x1b[>0;276;0c"]) expect(onlyReports(report)).toBe(true);
	for (const typed of ["1", "\r", "\x1b", "\x1b[A", "\x1b[I1", "\x1b[<0;10;4M", "\x1b[M !!", "\x1b[M`!!1", ""]) expect(onlyReports(typed)).toBe(false);
});
