import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FOREGROUND_FIRST_REREAD_MS, FOREGROUND_REFRESH_MS, bootTimeOf, createForegroundWatch, pickEnvironment, readForeground, readStat, bashInFront, shellInFront } from "../src/bun/foreground";
import { type FakeProcess, makeFakeProc, makeProcess, statLine } from "./support/fake-proc";

let proc: string;
beforeEach(() => {
	proc = makeFakeProc();
});
afterEach(() => {
	rmSync(proc, { recursive: true, force: true });
});

const make = (pid: number, made: FakeProcess) => makeProcess(proc, pid, made);

const VARIABLES = new Set(["HOME", "CLAUDE_CONFIG_DIR"]);

describe("reading a stat line", () => {
	test("the fields come after the last closing parenthesis, so a name with spaces and parentheses is safe", () => {
		expect(readStat(statLine(7, "a (b) c", 3, 7, 9, 777))).toEqual({ parent: 3, group: 7, foreground: 9, startTicks: "777" });
		expect(readStat(statLine(7, "plain", 3, 7, 7, 5))).toEqual({ parent: 3, group: 7, foreground: 7, startTicks: "5" });
	});

	test("a line that is cut short or not numbers is not read", () => {
		expect(readStat("")).toBeNull();
		expect(readStat("7 (x) S 3 7 7")).toBeNull();
		expect(readStat(statLine(7, "x", 3, 7, 7, 5).replace(" S ", " S x "))).toBeNull();
	});
});

describe("reading the boot time and the environment", () => {
	test("btime is read from its own line", () => {
		expect(bootTimeOf("cpu 1\nbtime 1700000000\nprocesses 4\n")).toBe(1700000000);
		expect(bootTimeOf("cpu 1\nxbtime 5\n")).toBeNull();
		expect(bootTimeOf("")).toBeNull();
	});

	test("only the named variables are kept, with values that hold equals signs", () => {
		const text = "HOME=/home/a\0SECRET=token\0CLAUDE_CONFIG_DIR=/c=d\0=bad\0NOEQUALS\0";
		expect(pickEnvironment(text, VARIABLES)).toEqual({ HOME: "/home/a", CLAUDE_CONFIG_DIR: "/c=d" });
		expect(pickEnvironment("", VARIABLES)).toEqual({});
	});

	test("a Windows environment block is read in any case, under the names asked for", () => {
		const block = "=C:=C:\\work\0Home=C:\\h\0claude_config_dir=C:\\c\0Path=C:\\bin\0\0";
		expect(pickEnvironment(block, VARIABLES, true)).toEqual({ HOME: "C:\\h", CLAUDE_CONFIG_DIR: "C:\\c" });
		expect(pickEnvironment(block, VARIABLES)).toEqual({});
	});
});

// The foreground is read from /proc on Linux only, and these use POSIX paths.
describe.skipIf(process.platform === "win32")("the programs in front of a shell", () => {
	test("a shell at its prompt has nothing in front of it", () => {
		make(100, { name: "bash", group: 100, foreground: 100, argv: ["bash"] });
		expect(readForeground([100], VARIABLES, [], proc).size).toBe(0);
	});

	test("a job's group gives each member in process id order, in full", () => {
		make(100, { name: "bash", group: 100, foreground: 250, argv: ["bash"] });
		make(251, { name: "node (v1)", parent: 250, group: 250, ticks: 20_000, argv: ["claude", "--model", "opus"], exe: "/usr/bin/claude", cwd: "/work/app", environ: "HOME=/home/a\0CLAUDE_CONFIG_DIR=/cfg\0SECRET=x\0" });
		make(250, { name: "sh", parent: 100, group: 250, ticks: 10_000, argv: ["sh", "-c", "claude"], exe: "/usr/bin/dash", cwd: "/work/app", environ: "HOME=/home/a\0" });
		// Another group's program and an unrelated one are left out.
		make(300, { group: 300, argv: ["other"] });
		const found = readForeground([100], VARIABLES, [], proc);
		expect([...found.keys()]).toEqual([100]);
		expect(found.get(100)).toEqual([
			{ pid: 250, parent: 100, argv: ["sh", "-c", "claude"], realPath: "/usr/bin/dash", cwd: "/work/app", environment: { HOME: "/home/a" }, startedAt: 1700000000_000 + 100_000, startTicks: "10000" },
			{ pid: 251, parent: 250, argv: ["claude", "--model", "opus"], realPath: "/usr/bin/claude", cwd: "/work/app", environment: { HOME: "/home/a", CLAUDE_CONFIG_DIR: "/cfg" }, startedAt: 1700000000_000 + 200_000, startTicks: "20000" },
		]);
	});

	test("the environment keeps only the variables asked for", () => {
		make(100, { name: "bash", group: 100, foreground: 250, argv: ["bash"] });
		make(250, { group: 250, argv: ["x"], environ: "HOME=/h\0SECRET=x\0PATH=/bin\0" });
		expect(readForeground([100], new Set(["PATH"]), [], proc).get(100)![0]!.environment).toEqual({ PATH: "/bin" });
		expect(readForeground([100], new Set(), [], proc).get(100)![0]!.environment).toEqual({});
	});

	test("two shells each get their own group", () => {
		make(100, { name: "bash", group: 100, foreground: 250, argv: ["bash"] });
		make(200, { name: "bash", group: 200, foreground: 350, argv: ["bash"] });
		make(250, { group: 250, argv: ["a"] });
		make(350, { group: 350, argv: ["b"] });
		const found = readForeground([100, 200], VARIABLES, [], proc);
		expect(found.get(100)!.map(one => one.argv)).toEqual([["a"]]);
		expect(found.get(200)!.map(one => one.argv)).toEqual([["b"]]);
	});

	test("a process listed in self gives just itself", () => {
		make(400, { name: "claude", group: 400, argv: ["claude"], exe: "/usr/bin/claude", cwd: "/w", environ: "HOME=/h\0", ticks: 500 });
		const found = readForeground([], VARIABLES, [400], proc);
		expect(found.get(400)).toEqual([{ pid: 400, parent: 1, argv: ["claude"], realPath: "/usr/bin/claude", cwd: "/w", environment: { HOME: "/h" }, startedAt: 1700000000_000 + 5000, startTicks: "500" }]);
	});

	test("nothing to read gives nothing", () => {
		expect(readForeground([], VARIABLES, [], proc).size).toBe(0);
		expect(readForeground([999], VARIABLES, [999], proc).size).toBe(0);
	});

	test("an entry that cannot be read is skipped, and what cannot be known is null", () => {
		make(100, { name: "bash", group: 100, foreground: 250, argv: ["bash"] });
		// No cmdline: it ended meanwhile.
		make(250, { group: 250 });
		// A damaged stat.
		mkdirSync(join(proc, "251"));
		writeFileSync(join(proc, "251", "stat"), "garbage");
		// No exe, cwd, or environ to read.
		make(252, { group: 250, argv: ["claude"] });
		// Not a process folder.
		mkdirSync(join(proc, "self-x"));
		const found = readForeground([100], VARIABLES, [], proc);
		expect(found.get(100)).toEqual([{ pid: 252, parent: 1, argv: ["claude"], realPath: null, cwd: null, environment: null, startedAt: 1700000000_000 + 123_450, startTicks: "12345" }]);
	});

	test("without a boot time the start in milliseconds is not known", () => {
		rmSync(join(proc, "stat"));
		make(100, { name: "bash", group: 100, foreground: 250, argv: ["bash"] });
		make(250, { group: 250, argv: ["x"] });
		const [one] = readForeground([100], VARIABLES, [], proc).get(100)!;
		expect(one).toMatchObject({ startedAt: null, startTicks: "12345" });
	});

	test("a shell that cannot be read is left out", () => {
		make(250, { group: 250, argv: ["x"] });
		expect(readForeground([100], VARIABLES, [], proc).size).toBe(0);
	});
});

describe.skipIf(process.platform === "win32")("the programs in front of a shell, read again and again", () => {
	const argvOf = (found: Map<number, { argv: readonly string[] }[]>, leader: number) => found.get(leader)?.map(one => one.argv) ?? null;
	/** A watch whose clock moves `step` milliseconds before each check. */
	function watchStepping(step = FOREGROUND_FIRST_REREAD_MS) {
		let time = -step;
		const read = createForegroundWatch(proc, () => time);
		return (leaders: readonly number[]) => {
			time += step;
			return read(leaders);
		};
	}

	test("a new group is read at once and again half a second later, as its program may still be starting", () => {
		const read = watchStepping();
		make(100, { name: "bash", group: 100, foreground: 250, argv: ["bash"] });
		// Its programs not readable yet: nothing in front for now.
		make(250, { group: 250 });
		expect(read([100]).size).toBe(0);
		// The shell's child became the program it started, in the same group.
		make(250, { group: 250, argv: ["claude"] });
		expect(argvOf(read([100]), 100)).toEqual([["claude"]]);
	});

	test("while a group stays, it is read ever less often by the clock, then every FOREGROUND_REFRESH_MS", () => {
		const read = watchStepping();
		make(100, { name: "bash", group: 100, foreground: 250, argv: ["bash"] });
		const reads: number[] = [];
		for (let check = 0; check <= 92; check += 1) {
			// A program that changes at every check, each half a second apart, is seen only at a check that reads the group.
			make(250, { group: 250, argv: [`c${check}`] });
			if (argvOf(read([100]), 100)?.[0]?.[0] === `c${check}`) reads.push(check * FOREGROUND_FIRST_REREAD_MS);
		}
		expect(reads).toEqual([0, 500, 1500, 3500, 7500, 15_500, 15_500 + FOREGROUND_REFRESH_MS, 15_500 + 2 * FOREGROUND_REFRESH_MS]);
	});

	test("checks that come seldom read a staying group as soon as it is due, not after so many checks", () => {
		const read = watchStepping(FOREGROUND_REFRESH_MS);
		make(100, { name: "bash", group: 100, foreground: 250, argv: ["bash"] });
		for (let check = 0; check < 6; check += 1) {
			make(250, { group: 250, argv: [`c${check}`] });
			expect(argvOf(read([100]), 100)).toEqual([[`c${check}`]]);
		}
	});

	test("a check of one shell returns only that shell and keeps what was read for the others", () => {
		const read = watchStepping(100);
		make(100, { name: "bash", group: 100, foreground: 250, argv: ["bash"] });
		make(200, { name: "bash", group: 200, foreground: 350, argv: ["bash"] });
		make(250, { group: 250, argv: ["claude"] });
		make(350, { group: 350, argv: ["codex"] });
		read([100, 200]);
		const one = read([100]);
		expect([...one.keys()]).toEqual([100]);
		// Shell 200's group was not read again: what changed in it is not seen until it is due.
		make(350, { group: 350, argv: ["changed"] });
		expect(argvOf(read([200]), 200)).toEqual([["codex"]]);
	});

	test("what was read for a shell no check asks for any more is forgotten after a minute", () => {
		const read = watchStepping(30_000);
		make(100, { name: "bash", group: 100, foreground: 250, argv: ["bash"] });
		make(200, { name: "bash", group: 200, foreground: 350, argv: ["bash"] });
		make(250, { group: 250, argv: ["claude"] });
		make(350, { group: 350, argv: ["codex"] });
		read([100, 200]);
		read([100]);
		read([100]);
		read([100]);
		// Shell 200 was last asked for 90 s ago: forgotten, so read anew.
		make(350, { group: 350, argv: ["grok"] });
		expect(argvOf(read([200]), 200)).toEqual([["grok"]]);
	});

	test("between its reads, a program gone from the group and one new in it are not seen", () => {
		const read = watchStepping();
		make(100, { name: "bash", group: 100, foreground: 250, argv: ["bash"] });
		make(250, { group: 250, argv: ["claude"] });
		// Read at 0 and 0.5 s; not due again until 1.5 s.
		for (let check = 0; check < 2; check += 1) read([100]);
		rmSync(join(proc, "250"), { recursive: true });
		make(251, { group: 250, argv: ["codex"] });
		expect(argvOf(read([100]), 100)).toEqual([["claude"]]);
		expect(argvOf(read([100]), 100)).toEqual([["codex"]]);
	});

	test("another group in front is read at once, and a shell at its prompt is forgotten", () => {
		const read = watchStepping(1);
		make(100, { name: "bash", group: 100, foreground: 250, argv: ["bash"] });
		make(250, { group: 250, argv: ["claude"] });
		make(260, { group: 260, argv: ["codex"] });
		read([100]);
		read([100]);
		make(100, { name: "bash", group: 100, foreground: 260, argv: ["bash"] });
		expect(argvOf(read([100]), 100)).toEqual([["codex"]]);
		make(100, { name: "bash", group: 100, foreground: 100, argv: ["bash"] });
		expect(read([100]).size).toBe(0);
		// Back in front, the group is read again, not taken from before.
		make(100, { name: "bash", group: 100, foreground: 260, argv: ["bash"] });
		make(260, { group: 260, argv: ["grok"] });
		expect(argvOf(read([100]), 100)).toEqual([["grok"]]);
		expect(read([]).size).toBe(0);
	});

	test("each shell keeps its own group, and only the changed one is read", () => {
		const read = watchStepping();
		make(100, { name: "bash", group: 100, foreground: 250, argv: ["bash"] });
		make(200, { name: "bash", group: 200, foreground: 200, argv: ["bash"] });
		make(250, { group: 250, argv: ["claude"] });
		make(350, { group: 350, argv: ["codex"] });
		for (let check = 0; check < 2; check += 1) read([100, 200]);
		make(250, { group: 250, argv: ["changed"] });
		make(200, { name: "bash", group: 200, foreground: 350, argv: ["bash"] });
		const found = read([100, 200]);
		expect(argvOf(found, 100)).toEqual([["claude"]]);
		expect(argvOf(found, 200)).toEqual([["codex"]]);
	});
});

describe("whether the shell itself is in front (issue 1455)", () => {
	test("it is when the foreground group is its own, and null where it cannot be read", () => {
		make(100, { name: "bash", group: 100, foreground: 100 });
		make(200, { name: "bash", group: 200, foreground: 250 });
		make(300, { name: "bash", group: 300, foreground: -1 });
		expect([100, 200, 300, 999].map(pid => shellInFront(pid, proc))).toEqual([true, false, null, null]);
	});
});

describe.skipIf(process.platform === "win32")("whether bash reads what is typed", () => {
	test("the program the leader runs tells, whatever name it was started by", () => {
		make(100, { group: 100, exe: "/usr/bin/bash" });
		expect(bashInFront(100, "/bin/sh", proc)).toBe(true);
		make(200, { group: 200, exe: "/usr/bin/fish" });
		expect(bashInFront(200, "/bin/bash", proc)).toBe(false);
	});

	test("not while something else has the foreground, such as a shell bash started", () => {
		make(100, { group: 100, foreground: 250, exe: "/usr/bin/bash" });
		expect(bashInFront(100, "/bin/bash", proc)).toBe(false);
	});

	test("where the program cannot be read, the shell that was started tells", () => {
		expect(bashInFront(100, "/opt/homebrew/bin/bash", proc)).toBe(true);
		expect(bashInFront(100, "/bin/zsh", proc)).toBe(false);
	});
});
