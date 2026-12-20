import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import type { AgentSetting } from "../src/shared/agent";
import type { TypedMark } from "../src/shared/terminal";
import type { ForegroundProcess } from "../src/shared/typed-agent";
import { ACTIVE_CHECK_MS, QUIET_CHECK_MS, SAFETY_CHECK_MS, createTypedWatch } from "../src/bun/typed-watch";
import { createForegroundWatch } from "../src/bun/foreground";
import { manualClock } from "./support/clock";
import { makeFakeProc, makeProcess } from "./support/fake-proc";

function program(pid: number, parent: number, argv: string[], realPath: string | null = null): ForegroundProcess {
	return { pid, parent, argv, realPath, cwd: "/work", environment: null, startedAt: null, startTicks: null };
}

/** A watch over shells whose foreground a test sets, on a clock the test moves, with every mark it makes and every read written down. */
function watching(rows: AgentSetting[] = []) {
	const sessions = [{ id: "a", pid: 100 }, { id: "b", pid: 200 }];
	const front = new Map<number, ForegroundProcess[]>();
	const marks: [string, TypedMark | null][] = [];
	const asked: (readonly number[])[] = [];
	const clock = manualClock();
	let scheduled = 0;
	let throwOnMark = false;
	const watch = createTypedWatch({
		sessions: () => sessions,
		foreground: leaders => {
			asked.push(leaders);
			return front;
		},
		agents: () => rows,
		mark: (id, typed) => {
			marks.push([id, typed]);
			if (throwOnMark) throw new Error("a listener failed");
		},
		schedule: (task, milliseconds) => {
			scheduled += 1;
			return clock.schedule(task, milliseconds);
		},
		now: clock.now,
	});
	return {
		watch, sessions, front, marks, asked, clock,
		scheduled: () => scheduled,
		throwOnMark: () => {
			throwOnMark = true;
		},
		/** The reads of shell `pid`. */
		readsOf: (pid: number) => asked.filter(leaders => leaders.includes(pid)).length,
	};
}

const claude = () => [program(101, 100, ["claude"], "/usr/bin/claude")];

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

	test("the real timers check every shell when the safety check is due, and stop ends it", async () => {
		const front = new Map([[100, claude()]]);
		const marks: string[] = [];
		const watch = createTypedWatch({ sessions: () => [{ id: "a", pid: 100 }], foreground: () => front, agents: () => [], mark: id => marks.push(id) });
		const stop = watch.start(5);
		await Bun.sleep(40);
		stop();
		expect(marks).toEqual(["a"]);
	});
});

describe("checking a shell's foreground only when it is active", () => {
	test("an idle shell is read only at the safety check", () => {
		const { watch, clock, asked } = watching();
		watch.start();
		clock.advance(SAFETY_CHECK_MS - 1);
		expect(asked).toEqual([]);
		clock.advance(1);
		expect(asked).toEqual([[100, 200]]);
		clock.advance(SAFETY_CHECK_MS);
		expect(asked).toHaveLength(2);
	});

	test("activity checks only that shell, at once", () => {
		const { watch, clock, asked, front, marks } = watching();
		watch.start();
		front.set(100, claude());
		watch.active("a");
		expect(asked).toEqual([]);
		clock.advance(0);
		expect(asked).toEqual([[100]]);
		expect(marks).toEqual([["a", { program: "claude", executable: "claude" }]]);
	});

	test("an agent typed at the prompt is marked within a second", () => {
		const { watch, clock, front, marks } = watching();
		watch.start();
		// Enter is typed while the shell is still in front.
		watch.active("a");
		clock.advance(10);
		// The agent starts and draws its screen.
		front.set(100, claude());
		watch.active("a");
		clock.advance(ACTIVE_CHECK_MS);
		expect(marks).toEqual([["a", { program: "claude", executable: "claude" }]]);
	});

	test("the quiet check after the last activity brings back the shell once the agent quit", () => {
		const { watch, clock, front, marks, readsOf } = watching();
		front.set(100, claude());
		watch.start();
		watch.active("a");
		clock.advance(0);
		// The agent quits as its last output; the shell has not printed its prompt yet.
		watch.active("a");
		front.delete(100);
		clock.advance(QUIET_CHECK_MS);
		expect(marks.map(([, typed]) => typed?.program ?? null)).toEqual(["claude", null]);
		expect(clock.now()).toBeLessThanOrEqual(2000);
		const reads = readsOf(100);
		clock.advance(SAFETY_CHECK_MS - QUIET_CHECK_MS - 1);
		expect(readsOf(100)).toBe(reads);
	});

	test("a shell streaming output is read at most twice a second, and costs no timer per part", () => {
		const { watch, clock, readsOf, scheduled } = watching();
		watch.start();
		const before = scheduled();
		for (let time = 0; time < 10_000; time += 10) {
			watch.active("a");
			clock.advance(10);
		}
		// Every half second at most, plus the first at once.
		expect(readsOf(100)).toBeLessThanOrEqual(21);
		expect(readsOf(100)).toBeGreaterThanOrEqual(19);
		expect(readsOf(200)).toBe(0);
		// A check and a quiet check at most for each read, not one for each of the 1000 parts.
		expect(scheduled() - before).toBeLessThanOrEqual(2 * readsOf(100) + 1);
	});

	test("a safety check counts as the shell's last check, so activity right after waits", () => {
		const { watch, clock, readsOf } = watching();
		watch.start();
		clock.advance(SAFETY_CHECK_MS);
		watch.active("a");
		clock.advance(ACTIVE_CHECK_MS - 1);
		expect(readsOf(100)).toBe(1);
		clock.advance(1);
		expect(readsOf(100)).toBe(2);
	});

	test("activity of a session that is no shell of a Terminal chip reads nothing and keeps no timer", () => {
		const { watch, clock, asked } = watching();
		watch.start();
		watch.active("agent");
		clock.advance(QUIET_CHECK_MS * 2);
		expect(asked).toEqual([]);
		expect(clock.waiting()).toBe(1);
	});

	test("nothing is read before start, and stop leaves no timer", () => {
		const { watch, clock, asked } = watching();
		watch.active("a");
		clock.advance(SAFETY_CHECK_MS);
		expect(asked).toEqual([]);
		const stop = watch.start();
		watch.active("a");
		watch.active("b");
		stop();
		expect(clock.waiting()).toBe(0);
		clock.advance(SAFETY_CHECK_MS);
		expect(asked).toEqual([]);
	});

	test("a mark that throws ends neither the safety checks nor the shell's quiet check", () => {
		const { watch, clock, front, readsOf, throwOnMark } = watching();
		throwOnMark();
		watch.start();
		front.set(100, claude());
		watch.active("a");
		expect(() => clock.advance(0)).toThrow("a listener failed");
		front.delete(100);
		expect(() => clock.advance(QUIET_CHECK_MS)).toThrow("a listener failed");
		expect(readsOf(100)).toBe(2);
		front.set(100, claude());
		expect(() => clock.advance(SAFETY_CHECK_MS)).toThrow("a listener failed");
		expect(readsOf(100)).toBe(3);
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

	/** Each check half a second after the one before, as for a shell that streams output. */
	function watchingProc() {
		const marks: [string, string | null][] = [];
		let time = -ACTIVE_CHECK_MS;
		const read = createForegroundWatch(proc, () => time);
		const watch = createTypedWatch({
			sessions: () => [{ id: "a", pid: 100 }, { id: "b", pid: 200 }],
			foreground: leaders => {
				time += ACTIVE_CHECK_MS;
				return read(leaders);
			},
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
		// Read at the first two checks, 0.5 s apart, then not at the third, before 1.5 s.
		for (let check = 0; check < 2; check += 1) watch.check();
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

	test("with timers that fire a little early, a group read before its program ran is read again at the next check", () => {
		const clock = manualClock();
		const marks: [string, string | null][] = [];
		let reads = 0;
		const read = createForegroundWatch(proc, clock.now);
		const watch = createTypedWatch({
			sessions: () => [{ id: "a", pid: 100 }],
			foreground: leaders => {
				reads += 1;
				return read(leaders);
			},
			agents: () => [],
			mark: (id, typed) => marks.push([id, typed?.program ?? null]),
			// Real timers can fire a fraction of a millisecond before they are due.
			schedule: (task, milliseconds) => clock.schedule(task, Math.max(0, milliseconds - 0.5)),
			now: clock.now,
		});
		watch.start();
		// The shell's child is in front, not yet the agent it will become.
		typed(["bash"]);
		watch.active("a");
		clock.advance(0);
		expect(marks).toEqual([]);
		typed(["claude"]);
		watch.active("a");
		clock.advance(ACTIVE_CHECK_MS);
		expect(reads).toBe(2);
		expect(marks).toEqual([["a", "claude"]]);
		// One quiet check after the activity, even with its timer early, then nothing until the safety check.
		clock.advance(SAFETY_CHECK_MS - ACTIVE_CHECK_MS - 1);
		expect(reads).toBe(3);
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
