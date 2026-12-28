import { describe, expect, test } from "bun:test";
import { NOTHING_HEARD, NOT_STARTED } from "../src/phone/dictation";
import { createDictationLog } from "../src/phone/dictation-log";
import { type RecognizerDictationState, RECOGNIZER_START_MS, createRecognizerDictation } from "../src/phone/recognizer-dictation";
import { END_LIMIT_MS, type PageRecognizer, createRecognizerTurns } from "../src/phone/recognizer-turns";

/*
 * The microphone button with the phone's own recognizer (issue 1358), over a stand-in recognizer that answers only
 * when told to, so it may end late, answer "aborted", or never end, and over a clock of its own.
 */

const STOPPED = "Dictation stopped. Try again.";

class StandIn implements PageRecognizer {
	continuous = false;
	interimResults = false;
	lang = "";
	onaudiostart: (() => void) | null = null;
	onresult: PageRecognizer["onresult"] = null;
	onend: (() => void) | null = null;
	onerror: PageRecognizer["onerror"] = null;
	calls: string[] = [];
	constructor(private readonly refuses: () => boolean, private readonly abortThrows: () => boolean) {}
	start() {
		this.calls.push("start");
		if (this.refuses()) throw Object.assign(new Error("no"), { name: "InvalidStateError" });
	}
	abort() {
		this.calls.push("abort");
		if (this.abortThrows()) throw new Error("abort failed");
	}
	sound() {
		this.onaudiostart?.();
	}
	say(...transcripts: string[]) {
		this.onresult?.({ results: transcripts.map(transcript => [{ transcript }]) });
	}
	end() {
		this.onend?.();
	}
	error(code: string) {
		this.onerror?.({ error: code });
	}
}

/** The Terminal screen's field, the recognizer, and the clock, all pretend. */
function scene() {
	let now = 0;
	const timers = new Set<{ at: number; run: () => void }>();
	const after = (milliseconds: number, run: () => void) => {
		const timer = { at: now + milliseconds, run };
		timers.add(timer);
		return () => void timers.delete(timer);
	};
	const made: StandIn[] = [];
	const browser = { refuses: false, abortThrows: false };
	const log = createDictationLog(() => now);
	const turns = createRecognizerTurns({
		create() {
			const recognizer = new StandIn(() => browser.refuses, () => browser.abortThrows);
			made.push(recognizer);
			return recognizer;
		},
		language: () => "en-US",
		after,
		now: () => now,
		note: log.note,
	});
	const field = { text: "", disabled: false };
	/** The Terminal screen, opened: the recognizer's turns are the page's, and outlive it. */
	const open = () => {
		const states: RecognizerDictationState[] = [];
		const dictation = createRecognizerDictation({
			dictation: () => ({ start: turns.start, settings: { get: () => JSON.stringify({ quietSeconds: 1 }), set: () => undefined }, log }),
			disabled: () => field.disabled,
			text: () => field.text,
			put: text => void (field.text = text),
			started: () => undefined,
			changed: state => void states.push(state),
			after,
			now: () => now,
		});
		return { ...dictation, state: () => states.at(-1) ?? { step: "idle" as const, problem: null }, states };
	};
	return {
		open, made, browser, field, log,
		rec: () => made.at(-1)!,
		/** Time goes by, and what waited on it runs. */
		pass(milliseconds: number) {
			const until = now + milliseconds;
			for (;;) {
				const next = [...timers].filter(timer => timer.at <= until).sort((a, b) => a.at - b.at)[0];
				if (next === undefined) break;
				timers.delete(next);
				now = next.at;
				next.run();
			}
			now = until;
		},
		/** Time goes by with the page put away: no timer runs. */
		sleep: (milliseconds: number) => void (now += milliseconds),
	};
}

const step = (dictation: { state(): RecognizerDictationState }) => dictation.state().step;
const idle = (problem: string | null) => ({ step: "idle" as const, problem });

describe("dictation with the phone's recognizer (issue 1358)", () => {
	test("works ten times in a row, ended by a pause, a tap, or Enter, with each word typed once", () => {
		const at = scene();
		const screen = at.open();
		for (let turn = 0; turn < 10; turn += 1) {
			const by = (["pause", "tap", "enter"] as const)[turn % 3]!;
			screen.toggle();
			at.rec().sound();
			expect(step(screen)).toBe("listening");
			at.rec().say(`take ${turn}`);
			if (by === "pause") at.pass(1000);
			if (by === "tap") screen.toggle();
			if (by === "enter") screen.stop();
			expect([screen.state(), at.field.text]).toEqual([idle(null), `take ${turn}`]);
			// What the stopped one still says is dropped.
			at.rec().say("late");
			at.rec().end();
			expect(at.field.text).toBe(`take ${turn}`);
			at.field.text = "";
		}
		expect(at.made.map(each => each.calls)).toEqual(Array.from({ length: 10 }, () => ["start", "abort"]));
	});

	test("says it listens only once the microphone is heard", () => {
		const at = scene();
		const screen = at.open();
		screen.toggle();
		expect(step(screen)).toBe("starting");
		at.rec().sound();
		expect(step(screen)).toBe("listening");
	});

	test("a last recognition that ends late holds the next start until it has", () => {
		const at = scene();
		const screen = at.open();
		screen.toggle();
		at.rec().sound();
		screen.toggle();
		screen.toggle();
		expect([at.made.length, step(screen)]).toEqual([1, "starting"]);
		at.pass(END_LIMIT_MS - 1);
		expect(at.made.length).toBe(1);
		at.made[0]!.end();
		expect(at.made.length).toBe(2);
		at.rec().sound();
		expect(step(screen)).toBe("listening");
	});

	test("one that never ends holds it only for the limit, again and again, and its late end frees nothing", () => {
		const at = scene();
		const screen = at.open();
		screen.toggle();
		at.rec().sound();
		for (let turn = 2; turn <= 4; turn += 1) {
			screen.toggle();
			screen.toggle();
			expect(at.made.length).toBe(turn - 1);
			at.pass(END_LIMIT_MS);
			expect(at.made.length).toBe(turn);
			at.rec().sound();
			expect(step(screen)).toBe("listening");
		}
		screen.toggle();
		// The first one's end comes only now: the fourth has still not ended.
		at.made[0]!.end();
		screen.toggle();
		expect(at.made.length).toBe(4);
		expect(at.log.lines().map(line => line.what)).toContain("no end from the last recognition");
		expect(at.log.lines().map(line => line.what)).toContain("start waits for the last end");
	});

	test("after the limit passed with the page put away, the next starts inside the tap", () => {
		const at = scene();
		const screen = at.open();
		screen.toggle();
		at.rec().sound();
		screen.stop();
		at.sleep(60_000);
		screen.toggle();
		expect(at.made.length).toBe(2);
	});

	test("a start given up while it waits never happens", () => {
		const at = scene();
		const screen = at.open();
		screen.toggle();
		screen.toggle();
		screen.toggle();
		screen.stop();
		at.made[0]!.end();
		at.pass(END_LIMIT_MS);
		expect([at.made.length, screen.state()]).toEqual([1, idle(null)]);
	});

	test("leaving and reopening the Terminal screen still waits for the last one", () => {
		const at = scene();
		const first = at.open();
		first.toggle();
		at.rec().sound();
		first.stop();
		const second = at.open();
		second.toggle();
		expect(at.made.length).toBe(1);
		at.made[0]!.end();
		at.rec().sound();
		expect(step(second)).toBe("listening");
	});

	test("a start refused is told, and the next tap works", () => {
		const at = scene();
		const screen = at.open();
		at.browser.refuses = true;
		screen.toggle();
		expect(screen.state()).toEqual(idle(STOPPED));
		at.browser.refuses = false;
		screen.toggle();
		expect(at.made.length).toBe(2);
		expect(at.log.lines().map(line => line.what)).toContain("start refused InvalidStateError");
	});

	test("a start that waited and is then refused is told, and the next tap works", () => {
		const at = scene();
		const screen = at.open();
		screen.toggle();
		screen.toggle();
		screen.toggle();
		at.browser.refuses = true;
		at.made[0]!.end();
		expect(screen.state()).toEqual(idle(STOPPED));
		at.browser.refuses = false;
		screen.toggle();
		expect(at.made.length).toBe(3);
	});

	test("an abort that throws leaves the button idle, and the next starts after the limit", () => {
		const at = scene();
		const screen = at.open();
		at.browser.abortThrows = true;
		screen.toggle();
		at.rec().say("keep me");
		screen.toggle();
		expect([screen.state(), at.field.text]).toEqual([idle(null), "keep me"]);
		screen.toggle();
		at.pass(END_LIMIT_MS);
		expect(at.made.length).toBe(2);
	});

	test("one that is never heard is told of, and the next tap works", () => {
		const at = scene();
		const screen = at.open();
		screen.toggle();
		at.pass(RECOGNIZER_START_MS - 1);
		expect(step(screen)).toBe("starting");
		at.pass(1);
		expect(screen.state()).toEqual(idle(NOT_STARTED));
		at.rec().end();
		screen.toggle();
		at.rec().sound();
		expect(step(screen)).toBe("listening");
	});

	test("one answered \"aborted\" and ended at once is told of, not shown as listening", () => {
		const at = scene();
		const screen = at.open();
		screen.toggle();
		at.rec().error("aborted");
		expect(step(screen)).toBe("starting");
		at.rec().end();
		expect(screen.state()).toEqual(idle(NOT_STARTED));
		expect(screen.states.map(state => state.step)).not.toContain("listening");
	});

	test("one answered \"aborted\" that never ends stops saying it listens at once, and another is begun after the limit", () => {
		const at = scene();
		const screen = at.open();
		screen.toggle();
		at.rec().sound();
		at.rec().error("aborted");
		expect(step(screen)).toBe("starting");
		at.pass(END_LIMIT_MS);
		expect([step(screen), at.made.map(each => each.calls)]).toEqual(["starting", [["start", "abort"], ["start"]]]);
		at.rec().sound();
		expect(step(screen)).toBe("listening");
	});

	test("heard only a moment with no word, it is not begun again, and that is told", () => {
		const at = scene();
		const screen = at.open();
		screen.toggle();
		at.rec().sound();
		at.rec().end();
		expect([at.made.length, screen.state()]).toEqual([1, idle(STOPPED)]);
	});

	test("one that ends by itself is begun again after the words, which are typed once", () => {
		const at = scene();
		const screen = at.open();
		screen.toggle();
		at.rec().sound();
		at.rec().say("one");
		at.rec().end();
		expect([at.made.length, step(screen)]).toEqual([2, "starting"]);
		at.rec().sound();
		at.rec().say("two");
		at.pass(1000);
		expect([screen.state(), at.field.text]).toEqual([idle(null), "one two"]);
	});

	test("one begun again that is refused is told, with the words kept, and the next tap works", () => {
		const at = scene();
		const screen = at.open();
		screen.toggle();
		at.rec().sound();
		at.rec().say("kept");
		at.browser.refuses = true;
		at.rec().end();
		expect([screen.state(), at.field.text]).toEqual([idle(STOPPED), "kept"]);
		at.browser.refuses = false;
		screen.toggle();
		at.rec().sound();
		expect(step(screen)).toBe("listening");
	});

	test("one that keeps ending with no word comes to a stop when the wait for a word runs out", () => {
		const at = scene();
		const screen = at.open();
		screen.toggle();
		for (let turn = 0; turn < 20 && step(screen) !== "idle"; turn += 1) {
			at.rec().sound();
			at.pass(1000);
			at.rec().end();
		}
		expect([screen.state(), at.made.length]).toEqual([idle(NOTHING_HEARD), 8]);
	});

	test("one begun again that is never heard does not go on saying it listens", () => {
		const at = scene();
		const screen = at.open();
		screen.toggle();
		at.rec().sound();
		at.rec().say("kept");
		at.rec().end();
		expect(step(screen)).toBe("starting");
		at.pass(RECOGNIZER_START_MS);
		expect([screen.state(), at.field.text]).toEqual([idle(null), "kept"]);
	});

	test("an error is told, also one of a recognition begun again, and the words stay", () => {
		const at = scene();
		const screen = at.open();
		screen.toggle();
		at.rec().sound();
		at.rec().say("kept");
		at.pass(400);
		at.rec().end();
		at.rec().error("network");
		expect([screen.state(), at.field.text]).toEqual([idle("Dictation needs the internet on this phone."), "kept"]);
		expect(at.log.lines().map(line => line.what)).toEqual(["start", "listening", "end", "start", "error network", "abort"]);
	});

	test("a result with nothing in it is not a word", () => {
		const at = scene();
		const screen = at.open();
		screen.toggle();
		at.rec().sound();
		at.rec().say("", " ");
		at.pass(1000);
		expect(step(screen)).toBe("listening");
		at.pass(7000);
		expect(screen.state()).toEqual(idle(NOTHING_HEARD));
	});

	test("does not start while the keys are off", () => {
		const at = scene();
		const screen = at.open();
		at.field.disabled = true;
		screen.toggle();
		expect(at.made).toEqual([]);
	});
});
