import { describe, expect, test } from "bun:test";
import { baseName } from "../src/shared/base-name";

const REMOTES = ["origin", "fork"];

describe("baseName", () => {
	test("a local branch is named by its branch, and a remote one by remote and branch", () => {
		expect(baseName("refs/heads/main", REMOTES)).toBe("main");
		expect(baseName("refs/heads/release/2.4", REMOTES)).toBe("release/2.4");
		expect(baseName("refs/remotes/origin/main", REMOTES)).toBe("origin/main");
		expect(baseName("refs/remotes/fork/feat/x", REMOTES)).toBe("fork/feat/x");
	});

	test("a local branch whose name could be read as a remote branch keeps its full ref", () => {
		expect(baseName("refs/heads/origin/main", REMOTES)).toBe("refs/heads/origin/main");
		expect(baseName("refs/heads/fork/x", REMOTES)).toBe("refs/heads/fork/x");
		// Only a remote's whole name counts: originals/x is no branch of origin.
		expect(baseName("refs/heads/originals/x", REMOTES)).toBe("originals/x");
	});

	test("a local branch whose name looks like a ref or a commit keeps its full ref", () => {
		expect(baseName("refs/heads/refs/heads/main", REMOTES)).toBe("refs/heads/refs/heads/main");
		expect(baseName("refs/heads/a1b2c3d", REMOTES)).toBe("refs/heads/a1b2c3d");
		expect(baseName("refs/heads/9f8e7d6c5b4a39281706f5e4d3c2b1a098765432", REMOTES)).toBe("refs/heads/9f8e7d6c5b4a39281706f5e4d3c2b1a098765432");
		// Not every hex-looking word: too short, or not all hex.
		expect(baseName("refs/heads/cafe", REMOTES)).toBe("cafe");
		expect(baseName("refs/heads/deadbeefy", REMOTES)).toBe("deadbeefy");
	});

	test("a remote branch whose remote is not configured keeps its full ref, since its short name could be a local branch", () => {
		expect(baseName("refs/remotes/gone/main", REMOTES)).toBe("refs/remotes/gone/main");
	});

	test("with the remotes unknown, a local branch with a slash keeps its full ref, and a remote branch is shortened", () => {
		expect(baseName("refs/heads/main")).toBe("main");
		expect(baseName("refs/heads/origin/main")).toBe("refs/heads/origin/main");
		expect(baseName("refs/heads/release/2.4")).toBe("refs/heads/release/2.4");
		expect(baseName("refs/remotes/origin/main")).toBe("origin/main");
	});

	test("a commit is named by the first seven characters of its hash, and anything else as it is", () => {
		expect(baseName("9f8e7d6c5b4a39281706f5e4d3c2b1a098765432", REMOTES)).toBe("9f8e7d6");
		expect(baseName("refs/tags/v1", REMOTES)).toBe("refs/tags/v1");
		expect(baseName("refs/heads/", REMOTES)).toBe("refs/heads/");
		expect(baseName("origin/main", REMOTES)).toBe("origin/main");
	});
});
