import { describe, expect, test } from "bun:test";
import { buildWarnings } from "../scripts/check-web-build";

describe("what counts as a warning of the web build", () => {
	test("Bun's echo of each command, plain or colored, and blank lines are not", () => {
		expect(buildWarnings("$ vite build && bun run build:phone\n\n\u001b[0m\u001b[2m\u001b[35m$\u001b[0m \u001b[2m\u001b[1mvite build\u001b[0m\n\u001b[0m\n")).toEqual([]);
		expect(buildWarnings("")).toEqual([]);
	});

	test("Vite's three kinds of warning are, without their colors", () => {
		const stderr = [
			"$ vite build",
			"(!) Your Vite config uses features that are unsupported by `configLoader: 'native'`",
			"\u001b[33m[INEFFECTIVE_DYNAMIC_IMPORT] \u001b[0msrc/a.ts is dynamically imported by src/b.ts",
			"(!) Some chunks are larger than 500 kB after minification. Consider:",
		].join("\n");
		expect(buildWarnings(stderr)).toEqual([
			"(!) Your Vite config uses features that are unsupported by `configLoader: 'native'`",
			"[INEFFECTIVE_DYNAMIC_IMPORT] src/a.ts is dynamically imported by src/b.ts",
			"(!) Some chunks are larger than 500 kB after minification. Consider:",
		]);
	});
});
