import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import type { AgentSetting } from "../src/shared/agent";
import type { TypedMark } from "../src/shared/terminal";
import type { ForegroundProcess } from "../src/shared/typed-agent";
import { createTypedWatch } from "../src/bun/typed-watch";
import { createForegroundWatch } from "../src/bun/foreground";
import { makeFakeProc, makeProcess } from "./support/fake-proc";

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

/** The watch as the app wires it, over a fake /proc: two shells, 100 and 200, at their prompts. */
describe.skipIf(process.platform === "win32")("watching Terminal chips through /proc", () => {
	let proc: string;
	beforeEach(() => {
		proc = makeFakeProc();
		for (const pid of [100, 200]) makeProcess(proc, pid, { name: "bash", group: pid, argv: ["bash"] });
	});
	afterEach(() => rmSync(proc, { recursive: true, force: true }));

	function watchingProc() {
		const marks: [string, string | null][] = [];
		const watch = createTypedWatch({
			sessions: () => [{ id: "a", pid: 100 }, { id: "b", pid: 200 }],
			foreground: createForegroundWatch(proc),
			agents: () => [],
			mark: (id, typed) => marks.push([id, typed?.program ?? null]),
		});
		return { watch, marks };
	}

	/** Shell 100 runs `argv` in front, as group 250. */
	function typed(argv: string[], pid = 250): void {
		makeProcess(proc, 100, { name: "bash", group: 100, foreground: 250, argv: ["bash"] });
		makeProcess(proc, pid, { group: 250, parent: 100, argv, exe: `/usr/bin/${argv[0]}` });
	}

	test("an agent typed is marked at the next check, and cleared at the check after it ends", () => {
		const { watch, marks } = watchingProc();
		watch.check();
		typed(["claude"]);
		watch.check();
		expect(marks).toEqual([["a", "claude"]]);
		makeProcess(proc, 100, { name: "bash", group: 100, argv: ["bash"] });
		watch.check();
		expect(marks).toEqual([["a", "claude"], ["a", null]]);
	});

	test("while nothing changes in front of a shell, its programs are taken from the last read", () => {
		const { watch, marks } = watchingProc();
		typed(["claude"]);
		// Read at the first three checks, then not at the fourth.
		for (let check = 0; check < 3; check += 1) watch.check();
		// Its programs gone from /proc, with the shell's group unchanged: not read, so still marked.
		rmSync(join(proc, "250"), { recursive: true });
		watch.check();
		expect(marks).toEqual([["a", "claude"]]);
	});

	test("an agent the shell's child becomes is marked at the check after the group came in front", () => {
		const { watch, marks } = watchingProc();
		typed(["bash"]);
		watch.check();
		expect(marks).toEqual([]);
		typed(["codex"]);
		watch.check();
		expect(marks).toEqual([["a", "codex"]]);
	});

	test("a new group in front, after one that stayed, is read at once", () => {
		const { watch, marks } = watchingProc();
		typed(["claude"]);
		watch.check();
		watch.check();
		makeProcess(proc, 100, { name: "bash", group: 100, foreground: 260, argv: ["bash"] });
		makeProcess(proc, 260, { group: 260, parent: 100, argv: ["codex"], exe: "/usr/bin/codex" });
		watch.check();
		expect(marks).toEqual([["a", "claude"], ["a", "codex"]]);
	});
});
