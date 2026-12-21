import { describe, expect, test } from "bun:test";
import { MAX_CLIP_BYTES, type SpeechStatus } from "../../../src/shared/speech";
import { type EngineFactory, onScene } from "../engines";

/** A second of silence, as a clip. */
const CLIP = Buffer.alloc(32_000).toString("base64");

/** Turning speech into text (issue 922), as both engines answer it: off at first, the model's download, and a clip. */
export function speechSuite(name: string, factory: EngineFactory): void {
	describe(`${name}: speech to text`, () => {
		const { engine, speech } = onScene(factory);
		const clip = (id: string, audio = CLIP) => engine().transcribeClip({ id, audio });
		const switchTo = async (speechToText: boolean) => expect((await engine().savePreferences({ speechToText })).outcome).toBe("saved");
		/** Asks until the download ended. */
		const ended = async (): Promise<SpeechStatus> => {
			for (;;) {
				const status = await engine().speechStatus();
				if (status.kind !== "downloading") return status;
				await new Promise(resolve => setImmediate(resolve));
			}
		};

		test("is off at first: nothing is downloaded, and a clip fails with the reason", async () => {
			expect(await engine().speechStatus()).toEqual({ kind: "off", model: false });
			expect(await engine().downloadSpeechModel()).toEqual({ kind: "off", model: false });
			expect(await clip("off")).toEqual({ outcome: "failed", message: "Speech to text is off. Turn it on in Settings, Speech." });
		});

		test("on, it downloads the model only when asked, says why a download failed, and can be cancelled", async () => {
			await switchTo(true);
			expect(await engine().speechStatus()).toEqual({ kind: "model-missing" });
			expect(await clip("missing")).toEqual({ outcome: "failed", message: "The speech model is not downloaded. Download it in Settings, Speech." });
			speech().endSpeechDownloads("fails");
			expect((await engine().downloadSpeechModel()).kind).toBe("downloading");
			expect(await ended()).toMatchObject({ kind: "failed", stage: "download", message: expect.stringContaining("The speech model was not downloaded: "), model: false });
			speech().endSpeechDownloads("holds");
			expect((await engine().downloadSpeechModel()).kind).toBe("downloading");
			expect(await clip("early")).toMatchObject({ outcome: "failed", message: expect.stringContaining("still downloading") });
			expect(await engine().cancelSpeechDownload()).toEqual({ kind: "model-missing" });
			speech().endSpeechDownloads("whole");
			await engine().downloadSpeechModel();
			expect(await ended()).toEqual({ kind: "ready" });
		});

		test("a clip becomes words, one at a time, and can be cancelled; one too long or unreadable is refused", async () => {
			speech().setSpeech({ text: " Run the tests. " });
			expect(await clip("words")).toEqual({ outcome: "words", text: "Run the tests." });
			expect(await clip("short", "")).toEqual({ outcome: "words", text: "" });
			expect(await clip("long", Buffer.alloc(MAX_CLIP_BYTES + 2).toString("base64"))).toEqual({ outcome: "failed", message: "The clip is longer than 60 seconds. Record a shorter one." });
			expect(await clip("odd", "not base64!")).toEqual({ outcome: "failed", message: "The clip could not be read." });
			speech().setSpeech("holds");
			const held = clip("held");
			expect(await clip("second")).toMatchObject({ outcome: "failed", message: expect.stringContaining("Another clip") });
			await engine().cancelTranscription("second");
			await engine().cancelTranscription("held");
			expect(await held).toEqual({ outcome: "cancelled" });
		});

		test("an engine that fails on a clip says so, and the next clip works", async () => {
			speech().setSpeech(null);
			expect(await clip("fails")).toEqual({ outcome: "failed", message: "The speech engine failed: It could not read the clip." });
			expect(await engine().speechStatus()).toEqual({ kind: "ready" });
			speech().setSpeech({ text: "Again." });
			expect(await clip("again")).toEqual({ outcome: "words", text: "Again." });
		});

		test("turned off, the clip that runs ends and the model stays, until it is removed", async () => {
			speech().setSpeech("holds");
			const held = clip("held");
			await switchTo(false);
			expect(await held).toEqual({ outcome: "failed", message: "Speech to text was turned off." });
			expect(await engine().speechStatus()).toEqual({ kind: "off", model: true });
			expect(await engine().removeSpeechModel()).toEqual({ kind: "off", model: false });
		});
	});
}
