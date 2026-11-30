import { describe, expect, test } from "bun:test";
import { foundPath, notAPath } from "../src/mainview/terminal-paths";

describe("a path match that is not a path", () => {
	test("follows part of a word", () => {
		expect(notAPath("xa.ts", 1, 5, "a.ts", [])).toBe(true);
		expect(notAPath("(a.ts", 1, 5, "a.ts", [])).toBe(false);
		expect(notAPath("a.ts", 0, 4, "a.ts", [])).toBe(false);
	});

	test("sits inside a web address", () => {
		expect(notAPath(" a.ts", 1, 5, "a.ts", [[0, 3]])).toBe(true);
		expect(notAPath(" a.ts", 1, 5, "a.ts", [[5, 9]])).toBe(false);
	});

	test("is an email address, unless it has a folder", () => {
		expect(notAPath("me@host.com", 0, 11, "me@host.com", [])).toBe(true);
		expect(notAPath("@scope/x.ts", 0, 11, "@scope/x.ts", [])).toBe(false);
	});
});

describe("a found path", () => {
	test("leaves its line and column out of the path, as numbers", () => {
		const match = Object.assign(["a.ts:12:4", "12", "4"], { index: 3 }) as unknown as RegExpMatchArray;
		expect(foundPath(3, 12, match)).toEqual({ start: 3, end: 12, path: "a.ts", line: 12, column: 4 });
	});

	test("without a line has none", () => {
		const match = Object.assign(["a.ts", undefined, undefined], { index: 0 }) as unknown as RegExpMatchArray;
		expect(foundPath(0, 4, match)).toEqual({ start: 0, end: 4, path: "a.ts", line: null, column: null });
	});
});
