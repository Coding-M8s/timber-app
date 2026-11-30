import { describe, expect, test } from "bun:test";
import { isNewest } from "../src/bun/agent-conversations";

describe("isNewest", () => {
	test("anything beats nothing", () => {
		expect(isNewest(1, "a", null)).toBe(true);
	});

	test("later wins, and a tie goes to the later key", () => {
		const best = { time: 10, key: "m" };
		expect(isNewest(11, "a", best)).toBe(true);
		expect(isNewest(9, "z", best)).toBe(false);
		expect(isNewest(10, "n", best)).toBe(true);
		expect(isNewest(10, "m", best)).toBe(false);
		expect(isNewest(10, "l", best)).toBe(false);
	});
});
