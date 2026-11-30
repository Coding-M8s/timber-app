import { describe, expect, test } from "bun:test";
import {
	answersWithin, comeBackStep, findWorktree, forgetReload, keptProblem, pastPairing, probeOutcome, reloadsOnce, settleStep, workspaceProblem,
} from "../src/phone/app-parts";
import type { Repository } from "../src/shared/model";

const memory = () => {
	const items = new Map<string, string>();
	return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value), removeItem: (key: string) => void items.delete(key) };
};
const workspace = (repositories: unknown[] | null, problem: string | null) => ({ repositories, problem, refreshing: false });
const refusing = () => {
	throw new Error("no storage");
};

describe("settling a connection", () => {
	test("names what the page does for each result", () => {
		expect(settleStep({ state: "connected" }, false)).toBe("connected");
		expect(settleStep({ state: "refused", message: "no" }, true)).toBe("refused");
		expect(settleStep({ state: "stale", build: "b" }, true)).toBe("stale");
		expect(settleStep({ state: "busy" }, true)).toBe("pair");
		expect(settleStep({ state: "unreachable" }, false)).toBe("problem");
	});
});

describe("a stale page's reload", () => {
	test("happens once per build, and again after a connection forgets it", () => {
		const storage = memory();
		expect(reloadsOnce(() => storage, "b1")).toBe(true);
		expect(reloadsOnce(() => storage, "b1")).toBe(false);
		expect(reloadsOnce(() => storage, "b2")).toBe(true);
		forgetReload(() => storage);
		expect(reloadsOnce(() => storage, "b2")).toBe(true);
	});

	test("never happens without storage, and forgetting then does nothing", () => {
		expect(reloadsOnce(refusing, "b1")).toBe(false);
		expect(() => forgetReload(refusing)).not.toThrow();
	});
});

describe("the workspace after a failure", () => {
	test("says why while it has no list, and keeps its own problem once it has one", () => {
		expect(keptProblem(workspace(null, null), "why")).toEqual(workspace(null, "why"));
		expect(keptProblem(workspace([], "old"), "why")).toEqual(workspace([], "old"));
	});

	test("says another phone took over only when no other problem shows", () => {
		expect(workspaceProblem("why", { state: "lost", replaced: true })).toBe("why");
		expect(workspaceProblem(null, { state: "lost", replaced: true })).toBe("Another phone paired with Timber. Come back to this tab to take over again.");
		expect(workspaceProblem(null, { state: "lost", replaced: false })).toBeNull();
		expect(workspaceProblem(null, { state: "connected" })).toBeNull();
	});
});

describe("pairing", () => {
	test("moves Pair on to the Workspace, and leaves another screen", () => {
		expect(pastPairing({ name: "pair", reason: null })).toEqual({ name: "workspace" });
		const worktree = { name: "worktree", id: "w" };
		expect(pastPairing(worktree)).toBe(worktree);
	});
});

describe("coming back to the front", () => {
	test("does nothing without a token or while connecting, checks a connected socket, else connects", () => {
		expect(comeBackStep(null, "connected")).toBe("stay");
		expect(comeBackStep("t", "connecting")).toBe("stay");
		expect(comeBackStep("t", "connected")).toBe("probe");
		expect(comeBackStep("t", "lost")).toBe("connect");
		expect(comeBackStep("t", undefined)).toBe("connect");
	});

	test("after the check: nothing when another socket took over, reread when it answered, else connect", () => {
		expect(probeOutcome(true, false)).toBe("gone");
		expect(probeOutcome(true, true)).toBe("alive");
		expect(probeOutcome(false, true)).toBe("dead");
	});

	test("the check answers whether the desktop read in time", async () => {
		expect(await answersWithin({ listTerminals: async () => [] }, 1000)).toBe(true);
		expect(await answersWithin({ listTerminals: async () => Promise.reject(new Error("closed")) }, 1000)).toBe(false);
		expect(await answersWithin({ listTerminals: () => new Promise(() => {}) }, 10)).toBe(false);
	});
});

describe("the worktree screen", () => {
	const repositories = [{ worktrees: [{ id: "a" }] }, { worktrees: [{ id: "b" }] }] as unknown as Repository[];

	test("finds the worktree and its repository", () => {
		expect(findWorktree(repositories, "b")).toEqual({ repository: repositories[1]!, worktree: repositories[1]!.worktrees[0]! });
	});

	test("finds nothing for a worktree not listed, or without a list", () => {
		expect(findWorktree(repositories, "c")).toBeNull();
		expect(findWorktree(null, "a")).toBeNull();
	});
});
