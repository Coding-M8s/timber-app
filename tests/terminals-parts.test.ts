import { describe, expect, test } from "bun:test";
import { deliveredTextOf, nextPromptWait } from "../src/bun/terminals-parts";

describe("deliveredTextOf", () => {
	test("a review and a plain prompt", () => {
		expect(deliveredTextOf({ kind: "prompt", text: "x", review: true })).toBe("review");
		expect(deliveredTextOf({ kind: "prompt", text: "x" })).toBe("prompt");
		expect(deliveredTextOf({ kind: "prompt", text: "x", brief: true })).toBe("brief");
	});
});

describe("nextPromptWait", () => {
	test("at the deadline when the agent reports or paste is off", () => {
		expect(nextPromptWait({ left: 900, waitsForReport: true, pasteOn: true, quietWait: 100, busyWait: 200 })).toBe(900);
		expect(nextPromptWait({ left: 900, waitsForReport: false, pasteOn: false, quietWait: 100, busyWait: 200 })).toBe(900);
	});

	test("sooner, at the first wait still ahead, for an agent that never probed", () => {
		expect(nextPromptWait({ left: 900, waitsForReport: false, pasteOn: true, quietWait: 100, busyWait: 200 })).toBe(100);
		expect(nextPromptWait({ left: 900, waitsForReport: false, pasteOn: true, quietWait: -5, busyWait: 200 })).toBe(200);
		expect(nextPromptWait({ left: 50, waitsForReport: false, pasteOn: true, quietWait: 100, busyWait: 200 })).toBe(50);
		expect(nextPromptWait({ left: 900, waitsForReport: false, pasteOn: true, quietWait: 0, busyWait: -1 })).toBe(900);
	});
});
