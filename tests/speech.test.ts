import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MAX_CLIP_BYTES, SPEECH_MODEL, clipBytes, clipProblem, downloadPercent, modelBytes, whyNoSpeech } from "../src/shared/speech";
import { SPEECH_MODEL_SIZE, SPEECH_TEXT, speechActions, speechStatusText } from "../src/mainview/speech-format";

const clip = (bytes: number) => Buffer.alloc(bytes, 7).toString("base64");

describe("a clip", () => {
	test("is counted from its base64, whatever its padding", () => {
		for (const bytes of [0, 2, 4, 6, 8, 3200]) expect(clipBytes(clip(bytes))).toBe(bytes);
	});

	test("may last a minute and not a sample longer", () => {
		expect(clipProblem(clip(MAX_CLIP_BYTES))).toBeNull();
		expect(clipProblem(clip(MAX_CLIP_BYTES + 2))).toContain("longer than 60 seconds");
		// Refused by its length, before it is read.
		expect(clipProblem("!".repeat(MAX_CLIP_BYTES * 2))).toContain("longer than 60 seconds");
	});

	test("that is no base64 of whole samples could not be read", () => {
		for (const audio of [null, 7, "abc", "ab!=", "=AAA", clip(3)]) expect(clipProblem(audio)).toBe("The clip could not be read.");
		expect(clipProblem("")).toBeNull();
	});
});

describe("the speech model", () => {
	test("is the one decision 0004 lists, file by file", () => {
		const decision = readFileSync(join(import.meta.dir, "..", "docs/decisions/0004-microphone-and-speech-to-text.md"), "utf8");
		for (const file of SPEECH_MODEL.files) expect(decision).toContain(`| \`${file.name}\` | ${file.bytes.toLocaleString("en-US")} | \`${file.sha256}\` |`);
		expect(modelBytes(SPEECH_MODEL)).toBe(671_607_391);
		expect(SPEECH_MODEL_SIZE).toBe("672 MB");
	});

	test("is credited in the licenses that ship with the app, with its engine", () => {
		const notice = (name: string) => readFileSync(join(import.meta.dir, "..", "licenses", name), "utf8");
		expect(notice("parakeet.txt")).toContain(SPEECH_MODEL.url.replace("/resolve/47ae16ffe8296c615b38407145d645adf5f9e8c0", ""));
		expect(notice("parakeet.txt")).toContain("CC-BY-4.0");
		const { dependencies } = JSON.parse(readFileSync(join(import.meta.dir, "..", "package.json"), "utf8")) as { dependencies: Record<string, string> };
		expect(notice("sherpa-onnx.txt")).toContain(`sherpa-onnx-node ${dependencies["sherpa-onnx-node"]}`);
	});
});

describe("where it stands, in words", () => {
	test("every state but ready says why no clip can be read", () => {
		expect(whyNoSpeech({ kind: "ready" })).toBeNull();
		expect(whyNoSpeech({ kind: "off", model: true })).toContain("is off");
		expect(whyNoSpeech({ kind: "model-missing" })).toContain("not downloaded");
		expect(whyNoSpeech({ kind: "downloading", received: 429, total: 1000 })).toContain("(42%)");
		expect(whyNoSpeech({ kind: "failed", stage: "engine", message: "It broke.", model: true })).toBe("It broke.");
	});

	test("a percent is whole and never past 100", () => {
		expect([downloadPercent(0, 0), downloadPercent(999, 1000), downloadPercent(1001, 1000)]).toEqual([0, 99, 100]);
	});

	test("Settings offers what each state allows", () => {
		const labels = (...status: Parameters<typeof speechActions>) => speechActions(...status).map(action => action.label);
		expect(labels({ kind: "off", model: false })).toEqual([]);
		expect(labels({ kind: "off", model: true })).toEqual([SPEECH_TEXT.remove]);
		expect(labels({ kind: "model-missing" })).toEqual([SPEECH_TEXT.download]);
		expect(labels({ kind: "downloading", received: 1, total: 2 })).toEqual([SPEECH_TEXT.cancel]);
		expect(labels({ kind: "ready" })).toEqual([SPEECH_TEXT.remove]);
		expect(labels({ kind: "failed", stage: "download", message: "", model: false })).toEqual([SPEECH_TEXT.again]);
		expect(labels({ kind: "failed", stage: "engine", message: "", model: true })).toEqual([SPEECH_TEXT.again, SPEECH_TEXT.remove]);
		expect(labels({ kind: "failed", stage: "engine-missing", message: "", model: false })).toEqual([]);
	});

	test("Settings says each state in one line", () => {
		expect(speechStatusText({ kind: "off", model: false })).toContain("Turn it on");
		expect(speechStatusText({ kind: "off", model: true })).toContain("is downloaded");
		expect(speechStatusText({ kind: "model-missing" })).toBe("Not downloaded yet.");
		expect(speechStatusText({ kind: "downloading", received: 336_000_000, total: 672_000_000 })).toBe("Downloading: 336 MB of 672 MB (50%).");
		expect(speechStatusText({ kind: "ready" })).toContain("Ready");
		expect(speechStatusText({ kind: "failed", stage: "download", message: "No network.", model: false })).toBe("No network.");
	});
});
