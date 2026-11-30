import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bootTimeOf, pickEnvironment, readForeground, readStat } from "../src/bun/foreground";

let proc: string;
beforeEach(() => {
	proc = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-foreground-")));
	writeFileSync(join(proc, "stat"), "cpu  1 2 3\nbtime 1700000000\nprocesses 99\n");
});
afterEach(() => {
	rmSync(proc, { recursive: true, force: true });
});

/** A /proc/<pid>/stat line: state, parent, group, session, terminal, foreground group, then filler up to the start time (the 20th field). */
function statLine(pid: number, name: string, parent: number, group: number, foreground: number, ticks: number): string {
	const fields = ["S", parent, group, group, 34816, foreground, 4194560, 0, 0, 0, 0, 1, 1, 0, 0, 20, 0, 1, 0, ticks, 1000];
	return `${pid} (${name}) ${fields.join(" ")}\n`;
}

interface Made {
	name?: string;
	parent?: number;
	group: number;
	foreground?: number;
	ticks?: number;
	argv?: string[];
	exe?: string | null;
	cwd?: string | null;
	environ?: string | null;
}

/** One process folder of the fake /proc. */
function make(pid: number, made: Made): void {
	const folder = join(proc, String(pid));
	mkdirSync(folder, { recursive: true });
	const { name = "prog", parent = 1, group, foreground = group, ticks = 12345 } = made;
	writeFileSync(join(folder, "stat"), statLine(pid, name, parent, group, foreground, ticks));
	if (made.argv !== undefined) writeFileSync(join(folder, "cmdline"), `${made.argv.join("\0")}\0`);
	for (const link of ["exe", "cwd"] as const) {
		const target = made[link];
		if (typeof target === "string") symlinkSync(target, join(folder, link));
	}
	if (typeof made.environ === "string") writeFileSync(join(folder, "environ"), made.environ);
}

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
