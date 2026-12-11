import { describe, expect, test } from "bun:test";
import { endedKey, loneSessions, searchSince } from "../src/bun/session-layout";
import type { RunningSession } from "../src/bun/terminals";

function session(overrides: Partial<RunningSession>): RunningSession {
	return {
		id: "s", worktree: "w", path: "/repo", kind: "agent", agent: "Codex", resumable: "codex", program: "codex",
		conversation: null, conversationFolder: "/home/.codex", startedAt: 10_000, name: null, restored: null, pid: 0, typed: null, attempt: false, label: null, workflow: null, ...overrides,
	};
}

describe("loneSessions", () => {
	test("keeps only sessions of agents found at quit that are alone in their group, in order", () => {
		const live = [
			session({ id: "a", worktree: "one" }),
			session({ id: "b", worktree: "two" }),
			session({ id: "c", worktree: "two" }),
			session({ id: "d", worktree: "two", conversationFolder: "/other" }),
			session({ id: "e", program: "claude", resumable: "claude" }),
			session({ id: "f", kind: "terminal", program: null, resumable: null }),
			session({ id: "g", program: "cursor", resumable: "cursor", worktree: "two" }),
		];
		expect(loneSessions(live).map(({ id }) => id)).toEqual(["a", "d", "g"]);
	});
});

describe("searchSince", () => {
	test("starts a little before the session started", () => {
		expect(searchSince(session({}), new Map())).toBe(8000);
	});

	test("none for a session not started as its agent's row, or with no folder", () => {
		expect(searchSince(session({ resumable: null }), new Map())).toBeNull();
		expect(searchSince(session({ resumable: "cursor" }), new Map())).toBeNull();
		expect(searchSince(session({ conversationFolder: null }), new Map())).toBeNull();
	});

	test("none when another session of the agent ended there since", () => {
		expect(searchSince(session({}), new Map([[endedKey("codex", "w"), 8000]]))).toBeNull();
		expect(searchSince(session({}), new Map([[endedKey("codex", "w"), 7999]]))).toBe(8000);
		expect(searchSince(session({}), new Map([[endedKey("codex", "other"), 9000]]))).toBe(8000);
	});
});
