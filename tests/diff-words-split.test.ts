import { describe, expect, test } from "bun:test";
import { sharedEnds, wholeWords } from "../src/mainview/diff-words";

describe("the shared ends of two lines", () => {
	test("count the same characters at the start, then at the end, without overlapping", () => {
		expect(sharedEnds("let a = 1;", "let a = 2;")).toEqual([8, 1]);
		expect(sharedEnds("aaa", "aa")).toEqual([2, 0]);
		expect(sharedEnds("x", "y")).toEqual([0, 0]);
	});
});

describe("whole words", () => {
	test("move the ends back so a word changed in its middle is marked whole", () => {
		expect(wholeWords("total = count", "total = counter", 13, 0)).toEqual([8, 0]);
		expect(wholeWords("oldName()", "newName()", 0, 6)).toEqual([0, 2]);
	});

	test("leave ends that sit between words", () => {
		expect(wholeWords("a + b", "a - b", 2, 2)).toEqual([2, 2]);
	});
});
