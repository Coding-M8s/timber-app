import { randomUUID } from "node:crypto";
import { whyNoDesktopSpeech } from "../shared/phone/clips";
import type { TranscribeResult } from "../shared/speech";
import type { SpeechService } from "../shared/speech-service";

/**
 * Clips recorded on a phone, turned into words by the desktop's speech to
 * text (issue 829, see docs/phone.md). A clip comes in parts and is held in
 * memory only, one a socket: it is never written to a file or logged, and
 * neither are its words. A clip is dropped, and its work stopped, when the
 * phone cancels it or begins another, and when its socket closes.
 */
export interface PhoneClipStore {
	/** Begin a clip for a socket, in place of one it began before. */
	start(owner: object, request: { size: number }): { id: string };
	/** The next part. Throws when it does not follow the last one, and the clip is then gone. */
	part(owner: object, part: { id: string; offset: number; bytes: Uint8Array }): void;
	/** Turn the clip into words. Throws when it is not whole. */
	finish(owner: object, id: string): Promise<TranscribeResult>;
	/** Forget a clip. Another id than the socket's own does nothing. */
	drop(owner: object, id: string): void;
	/** The socket closed or its phone was removed. */
	closed(owner: object): void;
}

interface Clip {
	id: string;
	bytes: Uint8Array;
	received: number;
	/** The speech service has it. */
	working: boolean;
}

const DROPPED = "This recording was dropped. Record it again.";

export function createPhoneClips(speech: Pick<SpeechService, "status" | "transcribe" | "cancel">): PhoneClipStore {
	const clips = new Map<object, Clip>();

	function current(owner: object, id: string): Clip {
		const clip = clips.get(owner);
		if (clip === undefined || clip.id !== id || clip.working) throw new Error(DROPPED);
		return clip;
	}

	function forget(owner: object): void {
		const clip = clips.get(owner);
		clips.delete(owner);
		if (clip?.working) speech.cancel(clip.id);
	}

	return {
		start(owner, { size }) {
			forget(owner);
			const id = randomUUID();
			clips.set(owner, { id, bytes: new Uint8Array(size), received: 0, working: false });
			return { id };
		},
		part(owner, { id, offset, bytes }) {
			const clip = current(owner, id);
			if (offset !== clip.received || offset + bytes.length > clip.bytes.length) {
				forget(owner);
				throw new Error(`A part of the recording does not follow the last one. ${DROPPED}`);
			}
			clip.bytes.set(bytes, offset);
			clip.received += bytes.length;
		},
		async finish(owner, id) {
			const clip = current(owner, id);
			if (clip.received !== clip.bytes.length) {
				forget(owner);
				throw new Error(`Not all of the recording came. ${DROPPED}`);
			}
			const audio = Buffer.from(clip.bytes).toString("base64");
			clip.working = true;
			clip.bytes = new Uint8Array(0);
			try {
				const result = await speech.transcribe({ id, audio });
				if (result.outcome !== "failed") return result;
				// Turned off or removed meanwhile: said in words for the phone.
				return { outcome: "failed", message: whyNoDesktopSpeech(await speech.status()) ?? result.message };
			} finally {
				// A later clip of the same phone is left alone.
				if (clips.get(owner) === clip) clips.delete(owner);
			}
		},
		drop(owner, id) {
			if (clips.get(owner)?.id === id) forget(owner);
		},
		closed: forget,
	};
}
