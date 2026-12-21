import type { Preferences } from "../../shared/preferences";
import { SPEECH_MODEL, type SpeechStatus, modelBytes } from "../../shared/speech";
import { type SpeechService, createSpeechService } from "../../shared/speech-service";

/** What every clip says in the mock until told otherwise. */
export const MOCK_WORDS = "Rebase this branch onto main and run the tests.";

/** How the acted download goes: whole at once, step by step as in the browser build, held where it is until cancelled, or failing. */
export type SpeechDownloadEnding = "whole" | "steps" | "holds" | "fails";

export interface SpeechControls {
	/** Decide how every later download of the speech model goes. "steps" is the start. */
	endSpeechDownloads(ending: SpeechDownloadEnding): void;
	/** Decide what later clips say: words, or null for an engine that fails on them, or "holds" for one that never answers. */
	setSpeech(words: { text: string } | "holds" | null): void;
}

const STEPS = 25;
const STEP_MILLISECONDS = 120;

/** Rejects once the signal aborts. */
const untilAborted = (signal: AbortSignal) => new Promise<never>((_, reject) => {
	const stop = () => reject(new Error("Stopped."));
	if (signal.aborted) stop();
	signal.addEventListener("abort", stop, { once: true });
});

/**
 * Speech to text in the mock (issue 922): the main process's own rules
 * (../../shared/speech-service.ts) over a pretend model and engine. Nothing
 * is downloaded, and no audio is read.
 */
export function createMockSpeech(preferences: () => Preferences, tell: (status: SpeechStatus) => void): { service: SpeechService; controls: SpeechControls } {
	const bytes = modelBytes(SPEECH_MODEL);
	let present = false;
	let ending: SpeechDownloadEnding = "steps";
	let speech: { text: string } | "holds" | null = { text: MOCK_WORDS };

	async function steps(signal: AbortSignal, onProgress: (received: number) => void): Promise<void> {
		for (let step = 1; step <= STEPS; step += 1) {
			await Promise.race([new Promise(resolve => setTimeout(resolve, STEP_MILLISECONDS)), untilAborted(signal)]);
			onProgress((bytes * step) / STEPS);
		}
	}

	const service = createSpeechService({
		enabled: async () => preferences().speechToText,
		tell,
		model: {
			bytes,
			present: async () => present,
			async download(signal, onProgress) {
				if (ending === "fails") throw new Error("huggingface.co answered HTTP 503.");
				if (ending === "holds") {
					onProgress(bytes * 0.42);
					await untilAborted(signal);
				}
				if (ending === "steps") await steps(signal, onProgress);
				present = true;
			},
			check: async () => undefined,
			remove: async () => void (present = false),
		},
		engine: {
			problem: () => null,
			async transcribe(_audio, signal) {
				if (speech === null) throw new Error("It could not read the clip.");
				return speech === "holds" ? untilAborted(signal) : speech.text;
			},
			stop: async () => undefined,
		},
	});
	return {
		service,
		controls: {
			endSpeechDownloads: next => void (ending = next),
			setSpeech: next => void (speech = next),
		},
	};
}
