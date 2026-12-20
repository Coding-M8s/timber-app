import { describe, expect, test } from "bun:test";
import { takeLines } from "../src/bun/status-files";
import { STATUS_FILE_LINE_LIMIT } from "../src/shared/task-lines";

describe("takeLines", () => {
	test("whole lines go, the unended rest is kept", () => {
		expect(takeLines("ab", "c\nde\nf")).toEqual({ lines: ["abc", "de"], partial: "f" });
		expect(takeLines("", "a\n")).toEqual({ lines: ["a"], partial: "" });
		expect(takeLines("a", "b")).toEqual({ lines: [], partial: "ab" });
	});

	test("a rest over the limit becomes a NUL, so the line is dropped", () => {
		const long = "x".repeat(STATUS_FILE_LINE_LIMIT + 1);
		expect(takeLines("", long)).toEqual({ lines: [], partial: "\u0000" });
		expect(takeLines("", "x".repeat(STATUS_FILE_LINE_LIMIT))).toEqual({ lines: [], partial: "x".repeat(STATUS_FILE_LINE_LIMIT) });
		expect(takeLines("\u0000", "y\nz")).toEqual({ lines: ["\u0000y"], partial: "z" });
	});
});
