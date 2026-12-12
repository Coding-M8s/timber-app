import { describe, expect, test } from "bun:test";
import {
	DEFAULT_DICTATION, FIELD_LIMIT, dictatedText, dictationAvailable, dictationProblem, listeningLine, quietOutcome, quietSecondsFrom, readDictationSettings,
	serializeDictationSettings, transcriptsOf,
} from "../src/phone/dictation";

describe("dictation on the phone", () => {
	test("is offered only in a secure context with a recognizer", () => {
		for (const [secure, recognizer, offered] of [[true, true, true], [true, false, false], [false, true, false], [false, false, false]] as const) {
			expect(dictationAvailable({ secure, recognizer })).toBe(offered);
		}
	});

	test("reads every transcript of a result event, final and interim, in order", () => {
		expect(transcriptsOf([[{ transcript: "hello " }], [{ transcript: "wor" }]])).toEqual(["hello ", "wor"]);
		expect(transcriptsOf([undefined, []])).toEqual(["", ""]);
		expect(transcriptsOf([])).toEqual([]);
	});

	const long = "x".repeat(FIELD_LIMIT);
	test.each([
		["an empty field", "", ["hello"], "hello"],
		["a field without a trailing space", "git", ["status"], "git status"],
		["a field with a trailing space", "git ", ["status"], "git status"],
		["a field with a trailing newline", "git\n", ["status"], "git\nstatus"],
		["interim then final", "ls", ["foo", " bar"], "ls foo bar"],
		["the same event again", "ls", ["foo", " bar"], "ls foo bar"],
		["no words", "ls", [], "ls"],
		["only a space", "ls", [" "], "ls"],
		["words that begin with a space", "ls", [" x"], "ls x"],
		["a newline and a tab in the words", "", ["a\nb\tc\r\x1b[A"], "a b c  [A"],
		["the field's limit", "", [long, "more"], long],
		["a field already at the limit", long, ["more"], long],
		["the limit in the words", "ab", [long], `ab ${"x".repeat(FIELD_LIMIT - 3)}`],
	] as const)("%s: dictatedText", (_name, base, transcripts, expected) => {
		expect(dictatedText(base, transcripts)).toBe(expected);
	});

	test("rebuilding from the same base is the same text each time, not added to", () => {
		const once = dictatedText("run", ["tests"]);
		expect(dictatedText("run", ["tests"])).toBe(once);
		expect(dictatedText("run", ["tests", " now"])).toBe("run tests now");
	});

	test.each([
		["not-allowed", "The microphone is blocked for Timber in this phone's settings."],
		["service-not-allowed", "The microphone is blocked for Timber in this phone's settings."],
		["audio-capture", "This phone has no microphone Timber can use."],
		["network", "Dictation needs the internet on this phone."],
		["no-speech", null],
		["aborted", null],
		["language-not-supported", "Dictation stopped. Try again."],
		["", "Dictation stopped. Try again."],
	])("error %p says %p", (code, said) => {
		expect(dictationProblem(code)).toBe(said);
	});

	test.each([
		["nothing kept", null, DEFAULT_DICTATION],
		["garbage JSON", "{nope", DEFAULT_DICTATION],
		["JSON that is no object", "7", DEFAULT_DICTATION],
		["wrong types", JSON.stringify({ whenQuiet: 1, quietSeconds: "2" }), DEFAULT_DICTATION],
		["an unknown choice", JSON.stringify({ whenQuiet: "later", quietSeconds: 3 }), { whenQuiet: "send", quietSeconds: 3 }],
		["too short a time", JSON.stringify({ whenQuiet: "keep", quietSeconds: 0.1 }), { whenQuiet: "keep", quietSeconds: 2 }],
		["too long a time", JSON.stringify({ whenQuiet: "keep", quietSeconds: 11 }), { whenQuiet: "keep", quietSeconds: 2 }],
		["not a number", JSON.stringify({ whenQuiet: "keep", quietSeconds: null }), { whenQuiet: "keep", quietSeconds: 2 }],
		["valid", JSON.stringify({ whenQuiet: "keep", quietSeconds: 3.775 }), { whenQuiet: "keep", quietSeconds: 3.775 }],
		["five decimal places", JSON.stringify({ whenQuiet: "send", quietSeconds: 1.23456 }), { whenQuiet: "send", quietSeconds: 1.23456 }],
		["more than five decimal places", JSON.stringify({ whenQuiet: "send", quietSeconds: 1.2345678 }), { whenQuiet: "send", quietSeconds: 1.23457 }],
		["the bounds", JSON.stringify({ whenQuiet: "send", quietSeconds: 0.5 }), { whenQuiet: "send", quietSeconds: 0.5 }],
	] as const)("settings read from %s", (_name, raw, expected) => {
		expect(readDictationSettings(raw)).toEqual(expected);
	});

	test("settings are written as JSON that reads back the same", () => {
		const settings = { whenQuiet: "keep", quietSeconds: 7.5 } as const;
		expect(readDictationSettings(serializeDictationSettings(settings))).toEqual(settings);
	});

	test.each([
		["1", 1], ["1.5", 1.5], ["3.775", 3.775], ["3,5", 3.5], ["abc", 4], ["", 4], ["  ", 4], ["0", 0.5], ["99", 10], [" 2 ", 2], ["1.23456", 1.23456], ["1.2345678", 1.23457], ["2,12345", 2.12345], ["-3", 0.5], ["Infinity", 4],
	])("the box's %p is %p, with 4 saved", (typed, expected) => {
		expect(quietSecondsFrom(typed, 4)).toBe(expected);
	});

	test("the quiet time sends only when the setting says send and the field holds more than spaces", () => {
		const send = { whenQuiet: "send", quietSeconds: 2 } as const;
		const keep = { whenQuiet: "keep", quietSeconds: 2 } as const;
		expect(quietOutcome(send, "ls")).toBe("send");
		expect(quietOutcome(send, "")).toBe("keep");
		expect(quietOutcome(send, "  \n ")).toBe("keep");
		expect(quietOutcome(keep, "ls")).toBe("keep");
	});

	test.each([
		[{ whenQuiet: "send", quietSeconds: 2 }, "Listening. Sends after 2 seconds of quiet. Tap the microphone to stop without sending."],
		[{ whenQuiet: "send", quietSeconds: 1 }, "Listening. Sends after 1 second of quiet. Tap the microphone to stop without sending."],
		[{ whenQuiet: "send", quietSeconds: 1.5 }, "Listening. Sends after 1.5 seconds of quiet. Tap the microphone to stop without sending."],
		[{ whenQuiet: "keep", quietSeconds: 2 }, "Listening. Stops after 2 seconds of quiet, or tap the microphone."],
		[{ whenQuiet: "keep", quietSeconds: 1 }, "Listening. Stops after 1 second of quiet, or tap the microphone."],
		[{ whenQuiet: "keep", quietSeconds: 3.775 }, "Listening. Stops after 3.775 seconds of quiet, or tap the microphone."],
	] as const)("the line while listening for %p", (settings, line) => {
		expect(listeningLine(settings)).toBe(line);
	});
});
