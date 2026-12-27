import { messageOf } from "../shared/error-message";
import { type PhoneClips, whyNoDesktopSpeech } from "../shared/phone/clips";
import { MAX_CLIP_SECONDS, type SpeechStatus, type TranscribeResult } from "../shared/speech";
import type { After } from "../shared/speech-service";
import { toClip } from "./clip";
import { type DictationSettings, FIRST_WORD_SECONDS, NOTHING_HEARD, NOT_STARTED, dictatedText, dictationProblem } from "./dictation";
import { type ListeningEnd, createPauseListener } from "./quiet";

/**
 * The microphone button when the desktop turns speech into text (issue 829,
 * see docs/phone.md): records, hears the pause, sends the clip, and keeps the
 * words that come. Plain, so every rule is tested without a page; the
 * browser's microphone is in ./recorder.ts and React in ./use-voice.ts.
 */

/** What the microphone tells while it records. */
export interface RecordingListener {
	/** The microphone is open, and samples follow. */
	opened(): void;
	/** The next samples, from -1 to 1, at `rate` a second. */
	block(samples: Float32Array, rate: number): void;
	/** The microphone did not open, by the code `dictationProblem` reads, or it ended by itself. */
	failed(code: string): void;
}

export interface Recording {
	/** Open the microphone. Nothing is asked of the person before this. */
	open(): void;
	/** Let the microphone go, also one that opens only later. */
	stop(): void;
}

export interface DesktopDictationParts {
	/** Get ready to record. Called inside the tap, since a phone starts sound only there. */
	record(listener: RecordingListener): Recording;
	engine(): PhoneClips & { speechStatus(): Promise<SpeechStatus> };
	settings(): DictationSettings;
	/** The words now. */
	text(): string;
	put(text: string): void;
	/** Type the words and send them, for an Enter that waited for them. */
	submit(): void;
	/** Recording began: let Ctrl go. */
	started(): void;
	/** A line for a problem report: what happened and an error's code, never words. */
	note(what: string, code?: string): void;
	changed(state: DesktopDictationState): void;
	after: After;
}

export type DesktopDictationState =
	/** `problem` is what went wrong, or null. */
	| { step: "idle"; problem: string | null }
	/** The microphone is being opened. The phone may be asking for it. */
	| { step: "starting" }
	| { step: "listening"; settings: DictationSettings }
	/** The desktop turns the clip into words. */
	| { step: "working" };

export interface DesktopDictation {
	/** Ask the desktop whether it can, so that a tap need not wait for the answer. */
	check(): void;
	/** The microphone button: start; stop, with the words kept and nothing sent; or cancel while the desktop works. */
	toggle(): void;
	/** End recording and keep the words. Nothing of it is sent any more, not even by an Enter that waited for the words. */
	stop(): void;
	/** Enter: whether it waits for the words, and is then sent once with them. */
	enter(): boolean;
	/** Forget the recording. */
	discard(problem?: string | null): void;
	/** The keys turned off: forget the recording, and say so when something was recorded. */
	cut(): void;
}

/** What follows the words: an Enter's send, or nothing. */
type Then = "enter" | "keep";

interface Take {
	recording: Recording;
	settings: DictationSettings;
	blocks: Float32Array[];
	rate: number;
	heard: ((block: Float32Array) => ListeningEnd | null) | null;
	/** Null while it records. */
	then: Then | null;
	stop: AbortController;
	callOff: () => void;
	/** What to say once the words are in. */
	note: string | null;
}

/** A microphone that opened and gives no samples for this long has stopped. */
export const SILENT_MICROPHONE_MS = 5000;

/** How long the microphone may take to open: the phone may be asking for it, and the person reading the question. */
export const MICROPHONE_OPEN_MS = 30_000;

export const LIMIT_REACHED = `Recording stops after ${MAX_CLIP_SECONDS} seconds. The words wait for Return.`;
export const WORDS_LOST = "Dictation stopped, and what you said was not kept. Say it again.";
const NO_ANSWER = "The desktop did not answer. Try again.";

export function createDesktopDictation(parts: DesktopDictationParts): DesktopDictation {
	let take: Take | null = null;
	/** Whether the desktop could, when last asked. */
	let ready = false;

	const idle = (problem: string | null) => parts.changed({ step: "idle", problem });

	/** Why the desktop cannot, or null. */
	async function whyNot(): Promise<string | null> {
		const why = await parts.engine().speechStatus().then(whyNoDesktopSpeech, () => NO_ANSWER);
		ready = why === null;
		return why;
	}

	function discard(problem: string | null = null): void {
		const mine = take;
		if (mine === null) return;
		take = null;
		mine.callOff();
		mine.stop.abort();
		mine.recording.stop();
		parts.note("desktop: dropped");
		idle(problem);
	}

	/** Ends by itself when no samples come: the page was put away, or a call took the microphone. */
	function watch(mine: Take): void {
		mine.callOff();
		mine.callOff = parts.after(SILENT_MICROPHONE_MS, () => {
			// Told apart from a tap or a pause: a phone's sound that does not run gives nothing.
			parts.note("desktop: no samples");
			finish(mine, "keep");
		});
	}

	function block(mine: Take, samples: Float32Array, rate: number): void {
		if (mine !== take || mine.then !== null) return;
		if (mine.heard === null) {
			parts.note("desktop: recording");
			const { quietSeconds } = mine.settings;
			mine.rate = rate;
			mine.heard = createPauseListener(rate, { quiet: quietSeconds, first: Math.max(quietSeconds, FIRST_WORD_SECONDS), limit: MAX_CLIP_SECONDS });
			parts.changed({ step: "listening", settings: mine.settings });
		}
		mine.blocks.push(samples);
		watch(mine);
		const end = mine.heard(samples);
		if (end === null) return;
		if (end === "limit") mine.note = LIMIT_REACHED;
		// Where no voice was found, the desktop still listens to it: a low voice is not lost.
		finish(mine, "keep");
	}

	function finish(mine: Take, then: Then): void {
		mine.then = then;
		mine.callOff();
		mine.recording.stop();
		if (mine.blocks.length === 0) return discard(dictationProblem(""));
		parts.note("desktop: stopped");
		parts.changed({ step: "working" });
		void turnIntoWords(mine);
	}

	async function turnIntoWords(mine: Take): Promise<void> {
		const clip = toClip(mine.blocks, mine.rate);
		mine.blocks = [];
		const answer = await parts.engine().dictateClip(clip, mine.stop.signal)
			.catch((error: unknown): TranscribeResult => ({ outcome: "failed", message: messageOf(error) }));
		if (mine !== take) return;
		take = null;
		mine.callOff();
		parts.note("desktop: answer", answer.outcome);
		if (answer.outcome !== "words") {
			ready = false;
			return idle(answer.outcome === "failed" ? `${answer.message} What you said was not kept.` : null);
		}
		land(mine, answer.text);
	}

	/** The words came: after those already there, and sent when an Enter waits for them. */
	function land(mine: Take, words: string): void {
		const silent = words.trim() === "";
		if (!silent) parts.put(dictatedText(parts.text(), [words]));
		// Silence alone sends nothing, but a person's Enter does.
		if (silent && mine.then !== "enter") return idle(NOTHING_HEARD);
		const sent = mine.then === "enter";
		idle(sent ? null : mine.note);
		if (sent) parts.submit();
	}

	async function start(): Promise<void> {
		let mine: Take;
		try {
			const recording = parts.record({
				opened: () => {
					if (mine !== take || mine.then !== null) return;
					parts.note("desktop: opened");
					watch(mine);
				},
				block: (samples, rate) => block(mine, samples, rate),
				failed: code => {
					if (mine !== take || mine.then !== null) return;
					parts.note("desktop: error", code);
					failed(mine, code);
				},
			});
			mine = { recording, settings: parts.settings(), blocks: [], rate: 0, heard: null, then: null, stop: new AbortController(), callOff: () => undefined, note: null };
		} catch (error) {
			parts.note("desktop: start refused", (error as { name?: string } | null)?.name ?? "");
			return idle(dictationProblem(""));
		}
		take = mine;
		parts.note("desktop: start");
		parts.changed({ step: "starting" });
		parts.started();
		// Asked at every tap, since the desktop's switch may have changed, but a desktop that could is not waited for.
		const early = ready;
		if (early) open(mine);
		const why = await whyNot();
		if (mine !== take || mine.then !== null) return;
		if (why !== null) return discard(why);
		if (!early) open(mine);
	}

	/** Open the microphone, and say so when it never comes. */
	function open(mine: Take): void {
		mine.callOff();
		mine.callOff = parts.after(MICROPHONE_OPEN_MS, () => {
			parts.note("desktop: not started");
			discard(NOT_STARTED);
		});
		mine.recording.open();
	}

	/** The microphone did not open, or ended by itself: what was recorded until then is kept. */
	function failed(mine: Take, code: string): void {
		if (mine.blocks.length > 0) finish(mine, "keep");
		else discard(dictationProblem(code));
	}

	return {
		check: () => void whyNot(),
		toggle() {
			if (take === null) return void start();
			// Nothing recorded yet, or the desktop is at work: there is nothing to keep.
			if (take.then !== null || take.blocks.length === 0) return discard();
			finish(take, "keep");
		},
		stop() {
			if (take === null) return;
			if (take.then !== null) take.then = "keep";
			else if (take.blocks.length === 0) discard();
			else finish(take, "keep");
		},
		enter() {
			if (take === null) return false;
			if (take.then !== null) {
				take.then = "enter";
				return true;
			}
			if (take.blocks.length === 0) {
				discard();
				return false;
			}
			finish(take, "enter");
			return true;
		},
		discard,
		cut() {
			const recorded = take !== null && (take.then !== null || take.blocks.length > 0);
			discard(recorded ? WORDS_LOST : null);
		},
	};
}
