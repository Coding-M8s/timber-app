import { describe, expect, test } from "bun:test";
import { describeSessionsNotEnded, endWorktreeSessions } from "../src/bun/worktree-sessions";

type Listed = { id: string; name: string; repository: string; path: string; state: { kind: "running" } | { kind: "exited"; exitCode: number; signal: null } };

const running = { kind: "running" } as const;
const listed = (id: string, path: string, state: Listed["state"] = running, repository = "/r"): Listed => ({ id, name: `Session ${id}`, repository, path, state });

/** Sessions whose close answers as `closing` says, recording each close. */
function terminalsOf(all: Listed[], closing: (id: string) => Promise<void> = async () => {}) {
	const closed: string[] = [];
	return {
		closed,
		terminals: {
			list: () => all,
			close: (id: string) => {
				closed.push(id);
				return closing(id);
			},
		},
	};
}

describe("ending a worktree's sessions before its removal", () => {
	test("every session of that worktree closes, at once, and no other", async () => {
		const started: string[] = [];
		let release!: () => void;
		const held = new Promise<void>(resolve => {
			release = resolve;
		});
		const { terminals, closed } = terminalsOf(
			[listed("a1", "/r-worktrees/a"), listed("a2", "/r-worktrees/a", { kind: "exited", exitCode: 0, signal: null }), listed("b1", "/r-worktrees/b"), listed("x1", "/r-worktrees/a", running, "/other"), listed("p1", "/r")],
			id => (started.push(id), held),
		);
		const ending = endWorktreeSessions(terminals, "/r", "/r-worktrees/a");
		// Both closes start before either has ended.
		expect(started).toEqual(["a1", "a2"]);
		release();
		expect(await ending).toEqual([]);
		expect(closed).toEqual(["a1", "a2"]);
	});

	test("a running session whose close fails or takes too long is named; one that had exited is not", async () => {
		const { terminals } = terminalsOf(
			[listed("ok", "/w"), listed("fails", "/w"), listed("hangs", "/w"), listed("gone", "/w", { kind: "exited", exitCode: 1, signal: null })],
			async id => {
				if (id === "fails" || id === "gone") throw new Error("no");
				if (id === "hangs") await new Promise(() => {});
			},
		);
		expect(await endWorktreeSessions(terminals, "/r", "/w", 50)).toEqual(["Session fails", "Session hangs"]);
	});

	test("a worktree with no session ends nothing", async () => {
		const { terminals, closed } = terminalsOf([listed("b1", "/r-worktrees/b")]);
		expect(await endWorktreeSessions(terminals, "/r", "/r-worktrees/a")).toEqual([]);
		expect(closed).toEqual([]);
	});

	test("the refusal names the sessions that did not end", () => {
		expect(describeSessionsNotEnded(["Terminal"], "/w")).toBe("The session Terminal in /w did not end, and a worktree cannot be removed while a program runs in it. Nothing was run, and this preview is used up. End what still runs there, then remove the worktree again.");
		expect(describeSessionsNotEnded(["Terminal", "Claude"], "/w")).toBe("These sessions in /w did not end: Terminal, Claude, and a worktree cannot be removed while a program runs in it. Nothing was run, and this preview is used up. End what still runs there, then remove the worktree again.");
	});
});
