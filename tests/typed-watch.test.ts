import { describe, expect, test } from "bun:test";
import type { AgentSetting } from "../src/shared/agent";
import type { TypedMark } from "../src/shared/terminal";
import type { ForegroundProcess } from "../src/shared/typed-agent";
import { createTypedWatch } from "../src/bun/typed-watch";

function program(pid: number, parent: number, argv: string[], realPath: string | null = null): ForegroundProcess {
	return { pid, parent, argv, realPath, cwd: "/work", environment: null, startedAt: null, startTicks: null };
}

/** A watch over shells whose foreground a test sets, with every mark it makes written down. */
function watching(rows: AgentSetting[] = []) {
	const sessions = [{ id: "a", pid: 100 }, { id: "b", pid: 200 }];
	const front = new Map<number, ForegroundProcess[]>();
	const marks: [string, TypedMark | null][] = [];
	const asked: (readonly number[])[] = [];
	const watch = createTypedWatch({
		sessions: () => sessions,
		foreground: leaders => {
			asked.push(leaders);
			return front;
		},
		agents: () => rows,
		mark: (id, typed) => marks.push([id, typed]),
	});
	return { watch, sessions, front, marks, asked };
}

describe("watching Terminal chips for a typed agent", () => {
	test("reads every shell in one call and marks an agent once, not at each check", () => {
		const { watch, front, marks, asked } = watching();
		front.set(100, [program(101, 100, ["claude"], "/usr/bin/claude")]);
		watch.check();
		watch.check();
		expect(asked).toEqual([[100, 200], [100, 200]]);
		expect(marks).toEqual([["a", { program: "claude", executable: "claude" }]]);
	});

	test("a shell at its prompt is no agent and makes no mark at first", () => {
		const { watch, marks } = watching();
		watch.check();
		expect(marks).toEqual([]);
	});

	test("clears the mark when the agent leaves, once", () => {
		const { watch, front, marks } = watching();
		front.set(100, [program(101, 100, ["codex"], "/usr/bin/codex")]);
		watch.check();
		front.delete(100);
		watch.check();
		watch.check();
		expect(marks).toEqual([["a", { program: "codex", executable: "codex" }], ["a", null]]);
	});

	test("marks again when another agent takes the place", () => {
		const { watch, front, marks } = watching();
		front.set(100, [program(101, 100, ["codex"], "/usr/bin/codex")]);
		watch.check();
		front.set(100, [program(102, 100, ["claude"], "/usr/bin/claude")]);
		watch.check();
		expect(marks.map(([, typed]) => typed?.program)).toEqual(["codex", "claude"]);
	});

	test("forgets a session that is gone, so a new one with its id is marked again", () => {
		const { watch, front, marks, sessions } = watching();
		front.set(100, [program(101, 100, ["claude"], "/usr/bin/claude")]);
		watch.check();
		sessions.shift();
		watch.check();
		sessions.unshift({ id: "a", pid: 100 });
		watch.check();
		expect(marks).toHaveLength(2);
	});

	test("an agent row is matched by its own executable", () => {
		const { watch, front, marks } = watching([{ name: "Claude work", command: "claude-work", agent: "claude" }]);
		front.set(200, [program(201, 200, ["bash", "/home/a/bin/claude-work"], "/usr/bin/bash")]);
		watch.check();
		expect(marks).toEqual([["b", { program: "claude", executable: "claude-work" }]]);
	});

	test("start checks on a timer and its stop function ends it", async () => {
		const { watch, front, marks } = watching();
		front.set(100, [program(101, 100, ["claude"], "/usr/bin/claude")]);
		const stop = watch.start(5);
		await Bun.sleep(40);
		stop();
		const seen = marks.length;
		expect(seen).toBe(1);
		front.set(200, [program(201, 200, ["codex"], "/usr/bin/codex")]);
		await Bun.sleep(30);
		expect(marks).toHaveLength(seen);
	});
});
