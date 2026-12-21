import { MAX_CLIP_BYTES, type SpeechStatus, type TranscribeResult, downloadPercent } from "../speech";
import { isRecord } from "./changes-params";
import { readUploadPartParams } from "./uploads";

/**
 * A phone's recording turned into words on the desktop (issue 829, see
 * docs/phone.md): the requests, their readers, and why the desktop cannot, in
 * words for somebody who holds the phone. A clip (src/shared/speech.ts)
 * crosses in parts, as an attached file does, since one message is at most
 * MAX_MESSAGE_BYTES. Pure; a bad shape throws an Error, which the bridge
 * answers without keeping anything.
 */

/** Dictation through the desktop, as the page sees it. Whether the desktop can is `speechStatus`. */
export interface PhoneClips {
	/** Turn a clip into words. Once `signal` aborts, the desktop drops the clip, and what this answers means nothing any more. */
	dictateClip(clip: Uint8Array, signal: AbortSignal): Promise<TranscribeResult>;
}

/** The calls `dictateClip` makes in turn over the socket: the bridge answers each with the result declared here. */
export interface PhoneClipCalls {
	/** Begin a clip of `size` bytes, in place of one this phone began before. The desktop answers the id its parts are sent under. */
	startClip(start: { size: number }): Promise<{ id: string }>;
	/** The next part of the clip. */
	clipPart(part: { id: string; offset: number; data: string }): Promise<void>;
	/** Turn the clip that came whole into words. */
	finishClip(id: string): Promise<TranscribeResult>;
	/** Forget a clip, and stop turning it into words. */
	dropClip(id: string): Promise<void>;
}

/** How long the page waits for the words: past the desktop's own limit for one clip, 90 seconds, so its reason comes first. */
export const FINISH_CLIP_WAIT_MS = 100_000;

export function readClipStartParams(params: unknown): { size: number } {
	const size = isRecord(params) ? params.size : null;
	// Samples are two bytes each.
	if (typeof size !== "number" || !Number.isSafeInteger(size) || size <= 0 || size > MAX_CLIP_BYTES || size % 2 !== 0) throw new Error("The request needs size as the bytes of a clip of at most a minute.");
	return { size };
}

/** The next part of a clip: the shape of an attached file's part. */
export const readClipPartParams = readUploadPartParams;

/**
 * Why the desktop cannot turn a clip into words now, for the phone's screen, or null when it can try. The desktop's own
 * words (`whyNoSpeech`) name "Settings", which on a phone would be the phone's. After a model that did not load, the
 * desktop tries again with the next clip.
 */
export function whyNoDesktopSpeech(status: SpeechStatus): string | null {
	switch (status.kind) {
		case "ready": return null;
		case "off": return "Speech to text is off on the desktop. Turn it on there in Settings, Speech.";
		case "model-missing": return "The desktop has no speech model yet. Download it there in Settings, Speech.";
		case "downloading": return `The desktop is still downloading its speech model (${downloadPercent(status.received, status.total)}%).`;
		case "failed": return FAILED[status.stage];
	}
}

const FAILED = {
	"engine-missing": "This desktop's Timber has no speech engine for its machine.",
	download: "The desktop could not download its speech model. Try again there in Settings, Speech.",
	engine: null,
} as const;
