import { describe, expect, test } from "bun:test";
import { editedThisTurn, withTurnStarts } from "../src/mainview/turn-edits";
import type { Worktree } from "../src/shared/model";
import type { StatusState } from "../src/shared/program-status";
import type { TerminalSession } from "../src/shared/terminal";

type Tree = Pick<Worktree, "id" | "changes">;
type Session = Pick<TerminalSession, "kind" | "worktree" | "state" | "status">;

const tree = (id: string, modified: string[], untracked: string[] = []): Tree => ({ id, changes: { kind: "known", modified, untracked } });
const unknown = (id: string): Tree => ({ id, changes: { kind: "unknown", reason: "The folder is missing." } });
const agent = (worktree: string, state: StatusState | null, more: Partial<Session> = {}): Session => ({
	kind: "agent",
	worktree,
	state: { kind: "running" },
	status: state === null ? null : { state, kind: state === "blocked" ? "permission" : null, progress: null, app: null, title: null, message: null },
	...more,
});

describe("a turn's start (issue 559)", () => {
	test("an agent that starts working keeps its worktree's changed files as the turn's start", () => {
		const starts = withTurnStarts({}, [tree("w", ["a.ts"], ["new.ts"]), tree("x", ["b.ts"])], [agent("w", "working")]);
		expect(starts).toEqual({ w: ["a.ts", "new.ts"] });
	});

	test("keeps the start while the turn goes on, through a Needs you, and answers the same object when nothing changed", () => {
		const starts = withTurnStarts({}, [tree("w", ["a.ts"])], [agent("w", "working")]);
		const later = [tree("w", ["a.ts", "b.ts"])];
		expect(withTurnStarts(starts, later, [agent("w", "working")])).toBe(starts);
		expect(withTurnStarts(starts, later, [agent("w", "blocked")])).toBe(starts);
	});

	test("lets the start go when the turn ends: Done, Idle, Error, the session exited or closed", () => {
		const starts = withTurnStarts({}, [tree("w", ["a.ts"])], [agent("w", "working")]);
		for (const state of ["done", "idle", "error"] as const) expect(withTurnStarts(starts, [tree("w", ["a.ts"])], [agent("w", state)])).toEqual({});
		expect(withTurnStarts(starts, [tree("w", ["a.ts"])], [agent("w", "working", { state: { kind: "exited", exitCode: 0, signal: null } })])).toEqual({});
		expect(withTurnStarts(starts, [tree("w", ["a.ts"])], [])).toEqual({});
	});

	test("an agent that reports nothing, and a shell that reports Working, start no turn", () => {
		expect(withTurnStarts({}, [tree("w", [])], [agent("w", null)])).toEqual({});
		expect(withTurnStarts({}, [tree("w", [])], [agent("w", "working", { kind: "terminal" })])).toEqual({});
	});

	test("a start not known yet, for a worktree not listed or not read, is filled in by the first known read", () => {
		const waiting = withTurnStarts({}, [], [agent("w", "working")]);
		expect(waiting).toEqual({ w: null });
		expect(withTurnStarts(waiting, [unknown("w")], [agent("w", "working")])).toBe(waiting);
		expect(withTurnStarts(waiting, [tree("w", ["a.ts"])], [agent("w", "working")])).toEqual({ w: ["a.ts"] });
	});
});

describe("the files a turn changed (issue 559)", () => {
	const working = [agent("w", "working")];
	const starts = withTurnStarts({}, [tree("w", ["a.ts"], ["new.ts"])], working);

	test("counts the changed files that were not changed when the turn started", () => {
		expect(editedThisTurn(starts, tree("w", ["a.ts", "b.ts", "c.ts"], ["new.ts", "d.ts"]), working)).toBe(3);
		expect(editedThisTurn(starts, tree("w", ["a.ts"], ["new.ts"]), working)).toBe(0);
	});

	test("shows only while an agent on the worktree is Working, not while it needs you", () => {
		expect(editedThisTurn(starts, tree("w", ["a.ts", "b.ts"]), [agent("w", "blocked")])).toBeNull();
		expect(editedThisTurn(starts, tree("w", ["a.ts", "b.ts"]), [agent("w", "working", { kind: "terminal" })])).toBeNull();
	});

	test("is not known without a start, or while the changes cannot be read", () => {
		expect(editedThisTurn({}, tree("w", ["b.ts"]), working)).toBeNull();
		expect(editedThisTurn({ w: null }, tree("w", ["b.ts"]), working)).toBeNull();
		expect(editedThisTurn(starts, unknown("w"), working)).toBeNull();
	});
});
