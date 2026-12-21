import { messageOf } from "./error-message";
import {
	MIN_CLIP_BYTES, type SpeechStatus, type TranscribeRequest, type TranscribeResult, clipBytes, clipProblem, downloadPercent, whyNoSpeech,
} from "./speech";

/**
 * Turning clips into words (issue 922): when it may, the model's download,
 * one clip at a time, its time limit, and what is told of it. The main
 * process gives it the real model and engine (src/bun/speech-model.ts and
 * src/bun/speech-engine.ts), and the mock engine pretend ones, so both follow
 * these rules. It holds no audio and no words after an answer, and logs
 * neither.
 */

/** The model on disk. */
export interface SpeechModelStore {
	/** What a whole model weighs, in bytes. */
	bytes: number;
	/** Whether every file of it is there, whole and checked. */
	present(): Promise<boolean>;
	/** Download what is missing. Rejects with the reason, as soon as the signal aborts too; nothing unchecked is kept. */
	download(signal: AbortSignal, onProgress: (received: number) => void): Promise<void>;
	/** Read every file whole again and delete one that is not the known one, for a model the engine could not load. */
	check(): Promise<void>;
	remove(): Promise<void>;
}

/** The engine ended before the model was loaded: no clip can be read, whatever it holds. */
export class SpeechNotLoadedError extends Error {}

/** What turns a clip into words. */
export interface SpeechEngine {
	/** Why this machine has none, or null. */
	problem(): string | null;
	/** Rejects with the reason, and at once when the signal aborts, with its work stopped. */
	transcribe(audio: string, signal: AbortSignal): Promise<string>;
	/** Let go of the model and end what runs. */
	stop(): Promise<void>;
}

/** Runs `run` later, and answers how to call it off. */
export type After = (milliseconds: number, run: () => void) => () => void;

export const afterTimeout: After = (milliseconds, run) => {
	const timer = setTimeout(run, milliseconds);
	return () => clearTimeout(timer);
};

export interface SpeechServiceParts {
	/** The Settings switch as saved now. */
	enabled(): Promise<boolean>;
	model: SpeechModelStore;
	engine: SpeechEngine;
	tell(status: SpeechStatus): void;
	after?: After;
}

export interface SpeechService {
	status(): Promise<SpeechStatus>;
	/** Start the download, and answer at once. */
	download(): Promise<SpeechStatus>;
	cancelDownload(): Promise<SpeechStatus>;
	remove(): Promise<SpeechStatus>;
	transcribe(request: TranscribeRequest): Promise<TranscribeResult>;
	/** Stop the clip of this id. One that is done, or was never asked, is left. */
	cancel(id: string): void;
	/** The Settings switch was saved: off ends the download and the clip that run. */
	switched(on: boolean): void;
	/** The app quits. */
	stop(): void;
}

/** How long one clip may take, with the model still to load. A minute of speech took 7 seconds on the laptop it was measured on. */
export const TRANSCRIBE_LIMIT_MILLISECONDS = 90_000;

const BUSY = "Another clip is being turned into words. Try again in a moment.";
const TOO_SLOW = "Turning the clip into words took longer than 90 seconds, so it was stopped.";
const REMOVED = "The speech model was removed.";
const TURNED_OFF = "Speech to text was turned off.";
const QUITTING = "Timber is quitting.";
/** Why a clip was stopped, when its asker did it. */
const CANCELLED = Symbol("cancelled");

const failed = (message: string): TranscribeResult => ({ outcome: "failed", message });

/** What an aborted clip answers, by the reason it was aborted for. */
function stoppedResult(reason: unknown): TranscribeResult {
	return reason === CANCELLED ? { outcome: "cancelled" } : failed(String(reason));
}

/** Why a clip cannot run now. A model that did not load last time is tried again. */
function whyNoClip(status: SpeechStatus): string | null {
	return status.kind === "failed" && status.stage === "engine" ? null : whyNoSpeech(status);
}

/** Tell the service that the Settings switch was saved, when it changed. */
export function followSpeechSwitch(service: Pick<SpeechService, "switched">, before: { speechToText: boolean }, after: { speechToText: boolean }): void {
	if (before.speechToText !== after.speechToText) service.switched(after.speechToText);
}

/** Whether a download may start: also after a model that did not load, to try again with whole files. */
function mayDownload(status: SpeechStatus): boolean {
	return status.kind === "model-missing" || (status.kind === "failed" && status.stage !== "engine-missing");
}

export function createSpeechService({ enabled, model, engine, tell, after = afterTimeout }: SpeechServiceParts): SpeechService {
	let download: { controller: AbortController; received: number; done: Promise<void> } | null = null;
	let clip: { id: string; controller: AbortController } | null = null;
	let failure: { stage: "download" | "engine"; message: string } | null = null;
	let told = 0;

	/** Where it stands while the switch is on. */
	function statusOn(present: boolean): SpeechStatus {
		if (download !== null) return { kind: "downloading", received: download.received, total: model.bytes };
		const missing = engine.problem();
		if (missing !== null) return { kind: "failed", stage: "engine-missing", message: missing, model: present };
		// A download that failed no longer counts once the model is there, nor a model that did not load once it is gone.
		if (failure !== null && (failure.stage === "engine") === present) return { kind: "failed", ...failure, model: present };
		return present ? { kind: "ready" } : { kind: "model-missing" };
	}

	async function status(): Promise<SpeechStatus> {
		const [on, present] = await Promise.all([enabled(), model.present()]);
		return on ? statusOn(present) : { kind: "off", model: present };
	}

	/** Tell where it stands now. Only the newest is told, so an older answer never comes last. */
	async function announce(): Promise<void> {
		told += 1;
		const mine = told;
		const now = await status();
		if (mine === told) tell(now);
	}

	async function runDownload(controller: AbortController): Promise<void> {
		try {
			// Read again: the switch may have gone off before this download could be stopped.
			if (!await enabled()) return;
			await model.download(controller.signal, received => {
				if (download === null) return;
				const before = downloadPercent(download.received, model.bytes);
				download.received = received;
				if (downloadPercent(received, model.bytes) !== before) void announce();
			});
		} catch (error) {
			if (!controller.signal.aborted) failure = { stage: "download", message: `The speech model was not downloaded: ${messageOf(error)}` };
		} finally {
			download = null;
			void announce();
		}
	}

	/** What a clip the engine gave up on answers. Only a model that does not load stands in the way of the next one. */
	async function engineFailed(error: unknown): Promise<TranscribeResult> {
		const message = `The speech engine failed: ${messageOf(error)}`;
		if (!(error instanceof SpeechNotLoadedError)) return failed(message);
		// A file damaged since its download is deleted, so the model shows as missing and can be downloaded again.
		await model.check().catch(() => undefined);
		failure = { stage: "engine", message };
		void announce();
		return failed(message);
	}

	/** The engine answered, so the model loads again. */
	function engineWorked(): void {
		if (failure?.stage !== "engine") return;
		failure = null;
		void announce();
	}

	async function endDownload(): Promise<void> {
		download?.controller.abort();
		await download?.done;
	}

	return {
		status,
		async download() {
			const now = await status();
			if (download !== null) return status();
			if (!mayDownload(now)) return now;
			failure = null;
			const controller = new AbortController();
			download = { controller, received: 0, done: Promise.resolve() };
			download.done = runDownload(controller);
			void announce();
			return { kind: "downloading", received: 0, total: model.bytes };
		},
		async cancelDownload() {
			await endDownload();
			return status();
		},
		async remove() {
			await endDownload();
			clip?.controller.abort(REMOVED);
			await engine.stop();
			await model.remove();
			failure = null;
			void announce();
			return status();
		},
		async transcribe({ id, audio }) {
			const problem = clipProblem(audio);
			if (problem !== null) return failed(problem);
			if (clip !== null) return failed(BUSY);
			const { signal } = (clip = { id, controller: new AbortController() }).controller;
			const { controller } = clip;
			const callOff = after(TRANSCRIBE_LIMIT_MILLISECONDS, () => controller.abort(TOO_SLOW));
			try {
				const why = whyNoClip(await status());
				if (why !== null) return failed(why);
				if (clipBytes(audio) < MIN_CLIP_BYTES) return { outcome: "words", text: "" };
				signal.throwIfAborted();
				const text = (await engine.transcribe(audio, signal)).trim();
				engineWorked();
				return { outcome: "words", text };
			} catch (error) {
				const answer = signal.aborted ? null : await engineFailed(error);
				// It may also have been cancelled while the files were checked.
				return answer === null || signal.aborted ? stoppedResult(signal.reason) : answer;
			} finally {
				callOff();
				clip = null;
			}
		},
		cancel(id) {
			if (clip?.id === id) clip.controller.abort(CANCELLED);
		},
		switched(on) {
			if (!on) {
				download?.controller.abort();
				clip?.controller.abort(TURNED_OFF);
				void engine.stop();
			}
			void announce();
		},
		stop() {
			download?.controller.abort();
			clip?.controller.abort(QUITTING);
			void engine.stop();
		},
	};
}
