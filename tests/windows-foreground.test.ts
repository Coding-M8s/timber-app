import { describe, expect, test } from "bun:test";
import { createWindowsForegroundWatch, readWindowsForeground } from "../src/bun/windows-foreground";
import type { ProcessEntry, ProcessSystem } from "../src/bun/windows-processes";
import type { ForegroundProcess } from "../src/shared/typed-agent";

/** A pretend Windows: its processes, each one's start, and what was opened, to count. */
function fakeSystem(entries: Entry[], environments: Record<number, Record<string, string>> = {}) {
	const reads: number[] = [];
	const full = (some: Entry[]): ProcessEntry[] => some.map(entry => ({ started: null, ...entry }));
	let listed: ProcessEntry[] | null = full(entries);
	const system: ProcessSystem = {
		list: () => listed,
		read: (entry, variables) => {
			reads.push(entry.pid);
			const start = entry.started ?? undefined;
			const environment = Object.fromEntries(Object.entries(environments[entry.pid] ?? {}).filter(([name]) => variables.has(name)));
			return { pid: entry.pid, parent: entry.parent, argv: [`C:\\bin\\${entry.name}`], realPath: `C:\\bin\\${entry.name}`, cwd: "C:\\work", environment, startedAt: null, startTicks: start === undefined ? null : start.toString() };
		},
	};
	return { system, reads, set: (next: Entry[] | null) => { listed = next === null ? null : full(next); } };
}

/** A process as a test gives it: its start only when it matters. */
type Entry = Omit<ProcessEntry, "started"> & { started?: bigint | null };

const shell = { pid: 10, parent: 1, name: "powershell.exe" };
const claude = { pid: 40, parent: 10, name: "claude.exe" };
const argvOf = (found: Map<number, ForegroundProcess[]>, leader: number) => found.get(leader)?.map(one => one.argv[0]);

describe("the programs in front of a shell on Windows, read at quit", () => {
	test("a shell's process tree, with only the variables asked for", () => {
		const { system } = fakeSystem([shell, claude, { pid: 41, parent: 40, name: "node.exe" }], { 40: { CLAUDE_CONFIG_DIR: "C:\\cfg", SECRET: "x" } });
		const found = readWindowsForeground([10], new Set(["CLAUDE_CONFIG_DIR"]), [], system);
		expect(argvOf(found, 10)).toEqual(["C:\\bin\\claude.exe", "C:\\bin\\node.exe"]);
		expect(found.get(10)![0]!.environment).toEqual({ CLAUDE_CONFIG_DIR: "C:\\cfg" });
	});

	test("a shell at its prompt, a shell that is gone, and a list that cannot be read give nothing", () => {
		const { system, set } = fakeSystem([shell]);
		expect(readWindowsForeground([10, 99], new Set(), [], system).size).toBe(0);
		set(null);
		expect(readWindowsForeground([10], new Set(), [10], system).size).toBe(0);
		expect(readWindowsForeground([10], new Set(), [], null).size).toBe(0);
	});

	test("each of `self` gives just itself, and one that is gone nothing", () => {
		const { system } = fakeSystem([shell, claude, { pid: 41, parent: 40, name: "node.exe" }]);
		const found = readWindowsForeground([], new Set(), [40, 77], system);
		expect([...found.keys()]).toEqual([40]);
		expect(argvOf(found, 40)).toEqual(["C:\\bin\\claude.exe"]);
	});

	test("a program that holds a shell's id from before the shell started is not in front of it", () => {
		const { system } = fakeSystem([{ ...shell, started: 100n }, { ...claude, started: 110n }, { pid: 20, parent: 10, name: "codex.exe", started: 90n }]);
		expect(argvOf(readWindowsForeground([10], new Set(), [], system), 10)).toEqual(["C:\\bin\\claude.exe"]);
	});

	test("nothing is read with no shells and no `self`", () => {
		const { system, reads } = fakeSystem([shell, claude]);
		expect(readWindowsForeground([], new Set(), [], system).size).toBe(0);
		expect(reads).toEqual([]);
	});
});

describe("the watch for the marks on Windows", () => {
	test("opens each process once while it runs, and none at all while a shell stays at its prompt", () => {
		const { system, reads, set } = fakeSystem([shell]);
		const watch = createWindowsForegroundWatch(system);
		expect(watch([10]).size).toBe(0);
		expect(watch([10]).size).toBe(0);
		// A shell at its prompt is never opened.
		expect(reads).toEqual([]);
		set([shell, claude]);
		expect(argvOf(watch([10]), 10)).toEqual(["C:\\bin\\claude.exe"]);
		expect(argvOf(watch([10]), 10)).toEqual(["C:\\bin\\claude.exe"]);
		expect(reads).toEqual([40]);
		set([shell]);
		expect(watch([10]).size).toBe(0);
	});

	test("reads a process again when its id came back as another process, and only the shells asked for", () => {
		const { system, reads, set } = fakeSystem([shell, { ...claude, started: 5n }, { pid: 11, parent: 1, name: "powershell.exe" }]);
		const watch = createWindowsForegroundWatch(system);
		expect([...watch([10, 11]).keys()]).toEqual([10]);
		set([shell, { pid: 40, parent: 10, name: "codex.exe", started: 6n }]);
		expect(argvOf(watch([10]), 10)).toEqual(["C:\\bin\\codex.exe"]);
		set([shell, { pid: 40, parent: 10, name: "codex.exe", started: 7n }]);
		watch([10]);
		expect(reads.filter(pid => pid === 40)).toHaveLength(3);
	});

	test("keeps no environment, and finds nothing without a reader", () => {
		const { system } = fakeSystem([shell, claude], { 40: { HOME: "C:\\h" } });
		expect(createWindowsForegroundWatch(system)([10]).get(10)![0]!.environment).toEqual({});
		expect(createWindowsForegroundWatch(null)([10]).size).toBe(0);
		const { system: unlisted, set } = fakeSystem([]);
		set(null);
		expect(createWindowsForegroundWatch(unlisted)([10]).size).toBe(0);
	});
});
