import { describe, expect, test } from "bun:test";
import { createPhoneClips } from "../src/bun/phone-clips";
import { readClipPartParams, readClipStartParams, whyNoDesktopSpeech } from "../src/shared/phone/clips";
import { MAX_CLIP_BYTES, type SpeechStatus, type TranscribeRequest, type TranscribeResult } from "../src/shared/speech";

/** A speech service that answers when told to, and records what it was asked. */
function pretendSpeech() {
	const asked: TranscribeRequest[] = [];
	const cancelled: string[] = [];
	const answers: ((result: TranscribeResult) => void)[] = [];
	const status = { now: { kind: "ready" } as SpeechStatus };
	return {
		asked, cancelled, answers, status,
		service: {
			status: async () => status.now,
			transcribe: (request: TranscribeRequest) => new Promise<TranscribeResult>(answer => {
				asked.push(request);
				answers.push(answer);
			}),
			cancel: (id: string) => void cancelled.push(id),
		},
	};
}

const BYTES = Uint8Array.of(1, 2, 3, 4);

describe("clips recorded on a phone (issue 829)", () => {
	const phone = {};
	function whole() {
		const speech = pretendSpeech();
		const clips = createPhoneClips(speech.service);
		const { id } = clips.start(phone, { size: 4 });
		clips.part(phone, { id, offset: 0, bytes: BYTES.slice(0, 2) });
		clips.part(phone, { id, offset: 2, bytes: BYTES.slice(2) });
		return { speech, clips, id };
	}

	test("the parts become one clip for the speech service, and its words are the answer; the clip is then gone", async () => {
		const { speech, clips, id } = whole();
		const answer = clips.finish(phone, id);
		expect(speech.asked).toEqual([{ id, audio: Buffer.from(BYTES).toString("base64") }]);
		speech.answers[0]!({ outcome: "words", text: "run the tests" });
		expect(await answer).toEqual({ outcome: "words", text: "run the tests" });
		await expect(clips.finish(phone, id)).rejects.toThrow("This recording was dropped. Record it again.");
		clips.closed(phone);
		expect(speech.cancelled).toEqual([]);
	});

	test("another connection cannot use a clip's id", async () => {
		const { speech, clips, id } = whole();
		const other = {};
		await expect(clips.finish(other, id)).rejects.toThrow("dropped");
		clips.drop(other, id);
		void clips.finish(phone, id);
		expect(speech.asked).toHaveLength(1);
	});

	test("a part out of order or past the size drops the clip, and one not whole is not read", async () => {
		const speech = pretendSpeech();
		const clips = createPhoneClips(speech.service);
		const first = clips.start(phone, { size: 4 });
		expect(() => clips.part(phone, { id: first.id, offset: 2, bytes: BYTES.slice(2) })).toThrow("does not follow");
		expect(() => clips.part(phone, { id: first.id, offset: 0, bytes: BYTES })).toThrow("dropped");
		const second = clips.start(phone, { size: 2 });
		expect(() => clips.part(phone, { id: second.id, offset: 0, bytes: BYTES })).toThrow("does not follow");
		const third = clips.start(phone, { size: 4 });
		await expect(clips.finish(phone, third.id)).rejects.toThrow("Not all of the recording came.");
		expect(speech.asked).toEqual([]);
	});

	test("the work stops when the phone drops the clip, begins another, or is gone", () => {
		for (const end of ["drop", "start", "closed"] as const) {
			const { speech, clips, id } = whole();
			void clips.finish(phone, id);
			clips.drop(phone, "another");
			expect(speech.cancelled).toEqual([]);
			if (end === "drop") clips.drop(phone, id);
			if (end === "start") clips.start(phone, { size: 2 });
			if (end === "closed") clips.closed(phone);
			expect({ end, cancelled: speech.cancelled }).toEqual({ end, cancelled: [id] });
		}
	});

	test("the end of a stopped clip leaves the phone's next one alone", async () => {
		const { speech, clips, id } = whole();
		const old = clips.finish(phone, id);
		const next = clips.start(phone, { size: 2 });
		speech.answers[0]!({ outcome: "cancelled" });
		expect(await old).toEqual({ outcome: "cancelled" });
		expect(() => clips.part(phone, { id: next.id, offset: 0, bytes: BYTES.slice(0, 2) })).not.toThrow();
	});

	test("a failure says why for a phone when speech to text was turned off meanwhile, and otherwise the desktop's reason", async () => {
		for (const [now, message] of [[{ kind: "off", model: true }, "Speech to text is off on the desktop. Turn it on there in Settings, Speech."], [{ kind: "ready" }, "Too slow."]] as const) {
			const { speech, clips, id } = whole();
			speech.status.now = now;
			const answer = clips.finish(phone, id);
			speech.answers[0]!({ outcome: "failed", message: "Too slow." });
			expect(await answer).toEqual({ outcome: "failed", message });
		}
	});
});

describe("what a phone sends of a clip", () => {
	test("the size is that of whole samples, up to a minute", () => {
		expect(readClipStartParams({ size: MAX_CLIP_BYTES })).toEqual({ size: MAX_CLIP_BYTES });
		for (const size of [0, 3, -2, 2.5, MAX_CLIP_BYTES + 2, "2", null]) expect(() => readClipStartParams({ size })).toThrow("at most a minute");
		expect(() => readClipStartParams(null)).toThrow();
	});

	test("a part carries bytes", () => {
		expect(readClipPartParams({ id: "c", offset: 0, data: "AQI=" })).toEqual({ id: "c", offset: 0, bytes: Uint8Array.of(1, 2) });
		expect(() => readClipPartParams({ id: "c", offset: 0, data: "" })).toThrow();
	});
});

test.each([
	[{ kind: "ready" }, null],
	[{ kind: "off", model: true }, "Speech to text is off on the desktop. Turn it on there in Settings, Speech."],
	[{ kind: "model-missing" }, "The desktop has no speech model yet. Download it there in Settings, Speech."],
	[{ kind: "downloading", received: 1, total: 4 }, "The desktop is still downloading its speech model (25%)."],
	[{ kind: "failed", stage: "engine-missing", message: "x", model: false }, "This desktop's Timber has no speech engine for its machine."],
	[{ kind: "failed", stage: "download", message: "x", model: false }, "The desktop could not download its speech model. Try again there in Settings, Speech."],
	[{ kind: "failed", stage: "engine", message: "x", model: true }, null],
] as [SpeechStatus, string | null][])("%j is said on a phone as %p", (status, said) => {
	expect(whyNoDesktopSpeech(status)).toBe(said);
});
