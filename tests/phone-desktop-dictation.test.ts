import { describe, expect, test } from "bun:test";
import type { SpeechStatus, TranscribeResult } from "../src/shared/speech";
import {
	type DesktopDictationState, LIMIT_REACHED, MICROPHONE_OPEN_MS, type RecordingListener, WORDS_LOST, createDesktopDictation,
} from "../src/phone/desktop-dictation";
import { type DictationSettings, NOTHING_HEARD, NOT_STARTED } from "../src/phone/dictation";
import { browserVoice, voiceOf } from "../src/phone/use-voice";

const RATE = 16_000;
const sound = (seconds: number, level: number) => Float32Array.from({ length: RATE * seconds }, (_, index) => (index % 2 === 0 ? level : -level));
const settled = async () => {
	for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
};

/** The Terminal screen's field, a microphone, and a desktop, all pretend. */
function scene(settings: DictationSettings = { quietSeconds: 1 }) {
	const states: DesktopDictationState[] = [];
	const sent: string[] = [];
	const clips: { size: number; signal: AbortSignal; answer(result: TranscribeResult): void; fail(error: Error): void }[] = [];
	const microphones: { listener: RecordingListener; opened: number; stopped: number }[] = [];
	const timers = new Map<() => void, number>();
	const notes: string[] = [];
	const desktop = { status: { kind: "ready" } as SpeechStatus | Error, throws: false };
	const field = { text: "" };
	const dictation = createDesktopDictation({
		record(listener) {
			if (desktop.throws) throw new Error("refused");
			const microphone = { listener, opened: 0, stopped: 0 };
			microphones.push(microphone);
			return { open: () => void (microphone.opened += 1), stop: () => void (microphone.stopped += 1) };
		},
		engine: () => ({
			speechStatus: async () => {
				if (desktop.status instanceof Error) throw desktop.status;
				return desktop.status;
			},
			dictateClip: (clip, signal) => new Promise((answer, fail) => clips.push({ size: clip.length, signal, answer, fail })),
		}),
		settings: () => settings,
		text: () => field.text,
		put: text => void (field.text = text),
		submit: () => {
			sent.push(field.text);
			field.text = "";
		},
		started: () => undefined,
		note: (what, code) => void notes.push(code === undefined ? what : `${what} ${code}`),
		changed: state => void states.push(state),
		after: (milliseconds, run) => {
			timers.set(run, milliseconds);
			return () => timers.delete(run);
		},
	});
	const mic = () => microphones.at(-1)!;
	return {
		dictation, states, sent, clips, microphones, desktop, field, mic, notes,
		/** How long each timer still waiting was set for. */
		waits: () => [...timers.values()],
		now: () => states.at(-1),
		hear: (seconds: number, level: number) => mic().listener.block(sound(seconds, level), RATE),
		/** What waits on time runs out. */
		runOut: () => { for (const run of [...timers.keys()]) run(); },
		async listen() {
			dictation.toggle();
			await settled();
			mic().listener.opened();
			mic().listener.block(sound(0.5, 0.001), RATE);
			mic().listener.block(sound(1, 0.1), RATE);
		},
		async words(text: string) {
			clips.at(-1)!.answer({ outcome: "words", text });
			await settled();
		},
	};
}

describe("dictation through the desktop (issue 829)", () => {
	test("records, and after the quiet time adds the words to those there and sends nothing", async () => {
		const at = scene();
		at.field.text = "please";
		await at.listen();
		expect(at.now()).toEqual({ step: "listening", settings: { quietSeconds: 1 } });
		at.hear(1.1, 0.001);
		expect(at.now()).toEqual({ step: "working" });
		expect(at.mic().stopped).toBe(1);
		expect(at.clips[0]!.size).toBe(2.6 * RATE * 2);
		// What the microphone still says is dropped.
		at.hear(1, 0.1);
		await at.words("run the tests");
		expect([at.field.text, at.sent]).toEqual(["please run the tests", []]);
		expect(at.now()).toEqual({ step: "idle", problem: null });
		expect(at.clips).toHaveLength(1);
	});

	test("a second tap stops recording and sends nothing, with the words in the field; a third, while the desktop works, gives them up", async () => {
		const at = scene();
		await at.listen();
		at.dictation.toggle();
		expect(at.now()).toEqual({ step: "working" });
		await at.words("only shown");
		expect([at.field.text, at.sent]).toEqual(["only shown", []]);

		await at.listen();
		at.dictation.toggle();
		at.dictation.toggle();
		expect(at.now()).toEqual({ step: "idle", problem: null });
		expect(at.clips[1]!.signal.aborted).toBe(true);
		await at.words("late");
		expect([at.field.text, at.sent]).toEqual(["only shown", []]);
	});

	test("Enter waits for the words and then sends them once", async () => {
		const at = scene();
		expect(at.dictation.enter()).toBe(false);
		await at.listen();
		expect(at.dictation.enter()).toBe(true);
		expect(at.dictation.enter()).toBe(true);
		await at.words("go");
		expect(at.sent).toEqual(["go"]);

		// Nobody spoke: what is there is sent as it is.
		at.field.text = "yes";
		await at.listen();
		at.dictation.enter();
		await at.words("");
		expect(at.sent).toEqual(["go", "yes"]);
	});

	test("typing, a key, or Stop keeps the words that come and sends nothing, also after an Enter or a pause", async () => {
		for (const before of ["recording", "enter", "pause"] as const) {
			const at = scene();
			await at.listen();
			if (before === "enter") at.dictation.enter();
			if (before === "pause") at.hear(1.1, 0.001);
			at.dictation.stop();
			at.field.text = "typed";
			await at.words("said");
			expect({ before, text: at.field.text, sent: at.sent }).toEqual({ before, text: "typed said", sent: [] });
		}
	});

	test("an Enter while the desktop works after a pause still sends the words", async () => {
		const at = scene();
		await at.listen();
		at.hear(1.1, 0.001);
		at.dictation.enter();
		at.runOut();
		await at.words("yes");
		expect([at.sent, at.now()]).toEqual([["yes"], { step: "idle", problem: null }]);
	});

	test("silence sends nothing, not even text typed before, and says so", async () => {
		const at = scene();
		at.field.text = "rm -rf build";
		at.dictation.toggle();
		await settled();
		at.hear(8.1, 0.001);
		// The desktop still listens to it, in case the voice was low; such words are only shown.
		expect(at.clips).toHaveLength(1);
		await at.words(" ");
		expect([at.field.text, at.sent, at.now()]).toEqual(["rm -rf build", [], { step: "idle", problem: NOTHING_HEARD }]);
		at.dictation.toggle();
		await settled();
		at.hear(8.1, 0.001);
		await at.words("whispered");
		expect([at.field.text, at.sent]).toEqual(["rm -rf build whispered", []]);
	});

	test("at the longest recording the words stay in the field, and it says why", async () => {
		const at = scene();
		await at.listen();
		for (let second = 0; second < 59; second += 1) {
			at.hear(0.5, 0.001);
			at.hear(0.5, 0.1);
		}
		await at.words("a long story");
		expect([at.field.text, at.sent, at.now()]).toEqual(["a long story", [], { step: "idle", problem: LIMIT_REACHED }]);
	});

	test("a desktop that cannot is told of at the tap, with the microphone never opened, and is asked again at the next", async () => {
		const at = scene();
		at.desktop.status = { kind: "off", model: false };
		at.dictation.check();
		await settled();
		expect(at.states).toEqual([]);
		at.dictation.toggle();
		await settled();
		expect(at.now()).toEqual({ step: "idle", problem: "Speech to text is off on the desktop. Turn it on there in Settings, Speech." });
		expect([at.mic().opened, at.mic().stopped]).toEqual([0, 1]);
		at.desktop.status = new Error("lost");
		at.dictation.toggle();
		await settled();
		expect(at.now()).toEqual({ step: "idle", problem: "The desktop did not answer. Try again." });
		at.desktop.status = { kind: "ready" };
		at.dictation.toggle();
		await settled();
		expect([at.now(), at.mic().opened]).toEqual([{ step: "starting" }, 1]);
	});

	test("a desktop that could is not waited for, and one turned off since still ends it", async () => {
		const at = scene();
		at.dictation.check();
		await settled();
		at.dictation.toggle();
		expect(at.mic().opened).toBe(1);
		at.dictation.toggle();
		at.desktop.status = { kind: "model-missing" };
		at.dictation.toggle();
		await settled();
		expect([at.mic().opened, at.mic().stopped, at.now()]).toEqual([1, 1, { step: "idle", problem: "The desktop has no speech model yet. Download it there in Settings, Speech." }]);
	});

	test("a failure, or no answer, says why and that the words are gone, and sends nothing", async () => {
		const at = scene();
		await at.listen();
		at.dictation.enter();
		at.clips[0]!.answer({ outcome: "failed", message: "Another clip is being turned into words." });
		await settled();
		expect(at.now()).toEqual({ step: "idle", problem: "Another clip is being turned into words. What you said was not kept." });
		await at.listen();
		at.dictation.enter();
		at.clips[1]!.fail(new Error("Timber did not answer in time."));
		await settled();
		expect(at.now()).toEqual({ step: "idle", problem: "Timber did not answer in time. What you said was not kept." });
		await at.listen();
		at.dictation.enter();
		at.clips[2]!.answer({ outcome: "cancelled" });
		await settled();
		expect(at.now()).toEqual({ step: "idle", problem: null });
		expect(at.sent).toEqual([]);
	});

	test("a microphone that does not open says why; one that ends or goes silent keeps what was said, unsent", async () => {
		const at = scene();
		at.dictation.toggle();
		await settled();
		at.mic().listener.failed("not-allowed");
		expect(at.now()).toEqual({ step: "idle", problem: "The microphone is blocked for Timber in this phone's settings." });
		at.mic().listener.failed("not-allowed");
		at.mic().listener.opened();

		at.dictation.toggle();
		await settled();
		at.mic().listener.opened();
		at.runOut();
		expect(at.now()).toEqual({ step: "idle", problem: "Dictation stopped. Try again." });

		for (const end of [() => at.mic().listener.failed(""), at.runOut]) {
			await at.listen();
			end();
			await at.words("until here");
			expect([at.field.text, at.sent]).toEqual(["until here", []]);
			at.field.text = "";
		}
		at.desktop.throws = true;
		at.dictation.toggle();
		expect(at.now()).toEqual({ step: "idle", problem: "Dictation stopped. Try again." });
	});

	test("before a sound came, a tap, a key, or Enter just ends it, and Enter sends as always", async () => {
		const at = scene();
		for (const end of [() => at.dictation.toggle(), () => at.dictation.stop(), () => expect(at.dictation.enter()).toBe(false), () => at.dictation.cut()]) {
			at.dictation.toggle();
			end();
			await settled();
			expect([at.now(), at.mic().opened <= 1, at.mic().stopped]).toEqual([{ step: "idle", problem: null }, true, 1]);
		}
		expect(at.clips).toEqual([]);
	});

	test("Clear and a lost connection forget the recording; the second says so", async () => {
		const at = scene();
		await at.listen();
		at.dictation.discard();
		expect(at.now()).toEqual({ step: "idle", problem: null });
		await at.listen();
		at.dictation.cut();
		expect(at.now()).toEqual({ step: "idle", problem: WORDS_LOST });
		await at.listen();
		at.dictation.stop();
		at.dictation.cut();
		expect([at.now(), at.clips[0]!.signal.aborted]).toEqual([{ step: "idle", problem: WORDS_LOST }, true]);
		const states = at.states.length;
		at.dictation.cut();
		at.dictation.stop();
		at.dictation.discard();
		expect(at.states).toHaveLength(states);
	});
});

describe("dictation through the desktop, again and again (issue 1358)", () => {
	test("works ten times in a row, however it ended", async () => {
		const at = scene();
		for (let turn = 0; turn < 10; turn += 1) {
			const by = (["pause", "tap", "enter"] as const)[turn % 3]!;
			await at.listen();
			if (by === "pause") at.hear(1.1, 0.001);
			if (by === "tap") at.dictation.toggle();
			if (by === "enter") at.dictation.enter();
			await at.words(`take ${turn}`);
			expect([at.now(), at.mic().stopped]).toEqual([{ step: "idle", problem: null }, 1]);
			if (by === "enter") at.sent.pop();
			else expect(at.field.text.endsWith(`take ${turn}`)).toBe(true);
			at.field.text = "";
		}
		expect([at.microphones.length, at.clips.length]).toEqual([10, 10]);
	});

	test("works after the page was put away and after the Terminal screen was left", async () => {
		const at = scene();
		await at.listen();
		at.dictation.stop();
		await at.words("before the lock");
		await at.listen();
		at.dictation.discard();
		await at.listen();
		at.hear(1.1, 0.001);
		await at.words("after");
		expect(at.field.text).toBe("before the lock after");
	});

	test("a microphone that never opens is told of after a long wait, and the next tap works", async () => {
		const at = scene();
		at.dictation.toggle();
		await settled();
		expect(at.waits()).toEqual([MICROPHONE_OPEN_MS]);
		at.runOut();
		expect([at.now(), at.mic().stopped]).toEqual([{ step: "idle", problem: NOT_STARTED }, 1]);
		// Allowed only now: nothing comes of it.
		at.mic().listener.opened();
		expect(at.now()).toEqual({ step: "idle", problem: NOT_STARTED });
		await at.listen();
		expect(at.now()).toEqual({ step: "listening", settings: { quietSeconds: 1 } });
	});

	test("the wait for the microphone starts when it is asked for, not while the desktop is", async () => {
		const at = scene();
		at.dictation.toggle();
		expect([at.mic().opened, at.waits()]).toEqual([0, []]);
		await settled();
		expect([at.mic().opened, at.waits()]).toEqual([1, [MICROPHONE_OPEN_MS]]);
	});

	test("tells the report when it started and ended and the error codes, never the words", async () => {
		const at = scene();
		await at.listen();
		at.dictation.toggle();
		await at.words("secret words");
		at.dictation.toggle();
		await settled();
		at.mic().listener.failed("not-allowed");
		expect(at.notes).toEqual(["desktop: start", "desktop: opened", "desktop: recording", "desktop: stopped", "desktop: answer words", "desktop: start", "desktop: error not-allowed", "desktop: dropped"]);
	});

	test("tells the report of a microphone that opened and gave no samples", async () => {
		const at = scene();
		at.dictation.toggle();
		await settled();
		at.mic().listener.opened();
		at.runOut();
		expect(at.notes).toEqual(["desktop: start", "desktop: opened", "desktop: no samples", "desktop: dropped"]);
	});
});

test("the button and its line say what happens, red only while the microphone is on", () => {
	const settings: DictationSettings = { quietSeconds: 2 };
	const listening = { label: "Recording. Tap to stop", recording: true, busy: true, line: { text: "Listening. Stops after 2 seconds of quiet, or tap the microphone.", problem: false } };
	expect(browserVoice(settings, null)).toEqual(listening);
	expect(browserVoice(null, null)).toEqual({ label: "Dictate", recording: false, busy: false, line: null });
	expect(voiceOf({ step: "listening", settings })).toEqual(listening);
	expect(voiceOf({ step: "idle", problem: "Why." })).toEqual({ label: "Dictate", recording: false, busy: false, line: { text: "Why.", problem: true } });
	expect(voiceOf({ step: "starting" })).toEqual({ label: "Starting the microphone. Tap to stop", recording: true, busy: true, line: { text: "Starting the microphone.", problem: false } });
	expect(voiceOf({ step: "working" })).toMatchObject({ label: "Turning speech into words. Tap to cancel", recording: false, busy: true });
});
