import { describe, expect, test } from "bun:test";
import { PHONE_METHODS } from "../src/shared/phone/methods";
import { readWatchWorktreeParams } from "../src/shared/phone/watch-params";

describe("watchWorktree", () => {
	test("is a call the bridge answers itself, and writes nothing", () => {
		expect(PHONE_METHODS.watchWorktree).toMatchObject({ kind: "socket", writes: false });
	});

	test("takes a repository and a worktree, and keeps nothing else", () => {
		expect(PHONE_METHODS.watchWorktree.params({ repository: "/r", worktree: "/r-wt/a", extra: 1 })).toEqual({ ok: true, value: { repository: "/r", worktree: "/r-wt/a" } });
	});

	test("takes null, which stops watching", () => {
		expect(PHONE_METHODS.watchWorktree.params(null)).toEqual({ ok: true, value: null });
	});

	test("refuses anything else, with a reason", () => {
		for (const bad of [undefined, "x", 4, [], {}, { repository: "/r" }, { repository: "", worktree: "/w" }, { repository: "/r", worktree: "" }, { repository: 1, worktree: "/w" }, { repository: "/r", worktree: "x".repeat(5000) }]) {
			expect(PHONE_METHODS.watchWorktree.params(bad)).toMatchObject({ ok: false, reason: expect.any(String) });
		}
		expect(() => readWatchWorktreeParams({})).toThrow();
	});
});
