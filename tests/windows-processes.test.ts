import { afterAll, describe, expect, test } from "bun:test";
import { copyFileSync, existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ProcessEntry, commandLineArguments, entriesOf, epochMillisecondsOf, filledBuffer, folderWithoutSeparator, parametersWith, processOf, processTree, unicodeStringAt, windowsProcesses } from "../src/bun/windows-processes";
import { readWindowsForeground } from "../src/bun/windows-foreground";
import { typedAgent } from "../src/shared/typed-agent";

describe("splitting a Windows command line", () => {
	test("the first argument is read without escapes, quoted or up to a space", () => {
		expect(commandLineArguments("\"C:\\Program Files\\a\\claude.exe\" --resume x")).toEqual(["C:\\Program Files\\a\\claude.exe", "--resume", "x"]);
		expect(commandLineArguments("C:\\bin\\codex.exe resume")).toEqual(["C:\\bin\\codex.exe", "resume"]);
		expect(commandLineArguments("C:\\a\\b\\")).toEqual(["C:\\a\\b\\"]);
		expect(commandLineArguments("\"C:\\a\\\"")).toEqual(["C:\\a\\"]);
		expect(commandLineArguments("")).toEqual([]);
	});

	test("later arguments follow the C runtime's quotes and backslashes", () => {
		expect(commandLineArguments("x \"a b\" c\td")).toEqual(["x", "a b", "c", "d"]);
		expect(commandLineArguments("x a\\\\b \"c\\\\\" \\\"q")).toEqual(["x", "a\\\\b", "c\\", "\"q"]);
		expect(commandLineArguments("x \"say \"\"hi\"\"\" \"\"")).toEqual(["x", "say \"hi\"", ""]);
		expect(commandLineArguments("x   ")).toEqual(["x"]);
		expect(commandLineArguments("x a\"b c\"d")).toEqual(["x", "ab cd"]);
	});
});

describe("reading what Windows keeps of a process", () => {
	test("a working folder loses its last backslash, except at a drive's root", () => {
		expect(folderWithoutSeparator("C:\\Users\\me\\work\\")).toBe("C:\\Users\\me\\work");
		expect(folderWithoutSeparator("C:\\Users\\me")).toBe("C:\\Users\\me");
		expect(folderWithoutSeparator("C:\\")).toBe("C:\\");
	});

	test("a FILETIME is counted from the Unix epoch, exactly past what a number holds", () => {
		expect(epochMillisecondsOf(116_444_736_000_000_000n)).toBe(0);
		// The start Claude Code wrote as `procStart` beside its `startedAt`.
		expect(epochMillisecondsOf(134431442832618670n)).toBe(1798670683261);
	});
});

describe("a process tree", () => {
	const entries: ProcessEntry[] = [
		{ pid: 0, parent: 0, name: "", started: null },
		{ pid: 10, parent: 1, name: "powershell.exe", started: 100n },
		{ pid: 40, parent: 10, name: "claude.exe", started: 110n },
		{ pid: 30, parent: 10, name: "conhost.exe", started: 101n },
		{ pid: 50, parent: 40, name: "node.exe", started: 120n },
		{ pid: 60, parent: 50, name: "bash.exe", started: 120n },
		// Started before the shell, by a process that had its id once.
		{ pid: 20, parent: 10, name: "old.exe", started: 50n },
		{ pid: 70, parent: 99, name: "other.exe", started: 1n },
	];
	const unknown = entries.map(entry => ({ ...entry, started: null }));

	test("holds every process the root started, in any number of steps, in process id order", () => {
		expect(processTree(entries, 10).map(entry => entry.pid)).toEqual([40, 50, 60]);
	});

	test("leaves out a console host, and a child that started before its parent", () => {
		const pids = processTree(entries, 10).map(entry => entry.pid);
		expect(pids).not.toContain(30);
		expect(pids).not.toContain(20);
	});

	test("takes a child whose start is not known, and gives nothing for a root that started nothing", () => {
		expect(processTree(unknown, 10).map(entry => entry.pid)).toEqual([20, 40, 50, 60]);
		expect(processTree(entries, 60)).toEqual([]);
		expect(processTree(entries, 12345)).toEqual([]);
	});

	test("a loop of parents ends", () => {
		const loop: ProcessEntry[] = [{ pid: 1, parent: 2, name: "a.exe", started: null }, { pid: 2, parent: 1, name: "b.exe", started: null }];
		expect(processTree(loop, 1).map(entry => entry.pid)).toEqual([2]);
	});
});

/** UTF-16 bytes of a text. */
const wide = (text: string) => new Uint8Array(Buffer.from(text, "utf16le"));

/** Write a UNICODE_STRING at `at` of `bytes` for text at `textAt` of the same buffer, which starts at address `base`. */
function putString(bytes: Uint8Array, at: number, text: string, textAt: number, base: bigint): void {
	const view = new DataView(bytes.buffer);
	const data = wide(text);
	view.setUint16(at, data.length, true);
	view.setUint16(at + 2, data.length, true);
	view.setBigUint64(at + 8, base + BigInt(textAt), true);
	bytes.set(data, textAt);
}

describe("reading what the system's calls fill in", () => {
	const base = 0x10000n;

	test("a buffer grows while the system says it is too small, and none comes of another refusal", () => {
		const sizes: number[] = [];
		const filled = filledBuffer(new Uint8Array(8), (buffer, returned) => {
			sizes.push(buffer.length);
			if (buffer.length >= 100) return 0;
			returned[0] = 100;
			return 0xc0000004 | 0;
		});
		expect(filled!.length).toBeGreaterThanOrEqual(100);
		expect(sizes).toHaveLength(2);
		expect(filledBuffer(new Uint8Array(8), () => 0xc0000022 | 0)).toBeNull();
		expect(filledBuffer(new Uint8Array(8), (_buffer, returned) => {
			returned[0] = 1;
			return 0xc0000023 | 0;
		})).toBeNull();
	});

	test("a UNICODE_STRING is read where it points in the same buffer, and not outside it", () => {
		const bytes = new Uint8Array(64);
		putString(bytes, 0, "claude --resume", 16, base);
		expect(unicodeStringAt(bytes, 0, base)).toBe("claude --resume");
		expect(unicodeStringAt(bytes, 0, base + 40n)).toBeNull();
		expect(unicodeStringAt(new Uint8Array(16), 0, base)).toBe("");
	});

	test("the list of processes is read entry by entry, without the idle process", () => {
		const bytes = new Uint8Array(0x300);
		const view = new DataView(bytes.buffer);
		// The idle process, then PowerShell, then Claude Code, each 0x100 long with its name after it.
		const put = (at: number, pid: number, parent: number, created: bigint, name: string, last: boolean) => {
			view.setUint32(at, last ? 0 : 0x100, true);
			view.setBigInt64(at + 0x20, created, true);
			if (name !== "") putString(bytes, at + 0x38, name, at + 0x80, base);
			view.setBigUint64(at + 0x50, BigInt(pid), true);
			view.setBigUint64(at + 0x58, BigInt(parent), true);
		};
		put(0, 0, 0, 0n, "", false);
		put(0x100, 10, 4, 100n, "powershell.exe", false);
		put(0x200, 40, 10, 110n, "claude.exe", true);
		expect(entriesOf(bytes, base)).toEqual([
			{ pid: 10, parent: 4, name: "powershell.exe", started: 100n },
			{ pid: 40, parent: 10, name: "claude.exe", started: 110n },
		]);
	});

	test("the folder and the environment come from the process parameters the PEB points to", () => {
		const parameters = new Uint8Array(0x400);
		const view = new DataView(parameters.buffer);
		const folder = wide("C:\\work\\app\\");
		const environment = wide("=C:=C:\\work\0HOME=C:\\h\0\0");
		view.setUint16(0x38, folder.length, true);
		view.setBigUint64(0x40, 0x5000n, true);
		view.setBigUint64(0x80, 0x6000n, true);
		view.setBigUint64(0x3f0, BigInt(environment.length), true);
		const pointer = new Uint8Array(8);
		new DataView(pointer.buffer).setBigUint64(0, 0x4000n, true);
		const memory: Record<string, Uint8Array> = { "0x1020": pointer, "0x4000": parameters, "0x5000": folder, "0x6000": environment };
		const read = (address: bigint, size: number) => memory[`0x${address.toString(16)}`]?.slice(0, size) ?? null;
		expect(parametersWith(read, 0x1000n)).toEqual({ folder: "C:\\work\\app", environment: "=C:=C:\\work\0HOME=C:\\h\0\0" });
		expect(parametersWith(() => null, 0x1000n)).toEqual({ folder: null, environment: null });
	});

	test("a process is its command line split, or just its name when it could not be opened", () => {
		const entry = { pid: 40, parent: 10, name: "claude.exe", started: 134431442832618670n };
		const details = { commandLine: "\"C:\\bin\\claude.exe\" --resume x", realPath: "C:\\bin\\claude.exe", folder: "C:\\work", environment: "Home=C:\\h\0SECRET=x\0\0" };
		expect(processOf(entry, details, new Set(["HOME"]))).toEqual({
			pid: 40, parent: 10, argv: ["C:\\bin\\claude.exe", "--resume", "x"], realPath: "C:\\bin\\claude.exe", cwd: "C:\\work",
			environment: { HOME: "C:\\h" }, startedAt: 1798670683261, startTicks: "134431442832618670",
		});
		expect(processOf({ ...entry, started: null }, null, new Set())).toEqual({ pid: 40, parent: 10, argv: ["claude.exe"], realPath: null, cwd: null, environment: null, startedAt: null, startTicks: null });
	});
});

test("there is no reader on another system", () => {
	expect(windowsProcesses("linux")).toBeNull();
	expect(windowsProcesses("darwin")).toBeNull();
});

// The real system's calls, which only Windows has.
describe.skipIf(process.platform !== "win32")("the processes of this Windows machine", () => {
	const folder = realpathSync.native(mkdtempSync(join(tmpdir(), "windows-processes-")));
	afterAll(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10 }));
	const system = windowsProcesses()!;

	const system32 = join(process.env.SystemRoot ?? "C:\\Windows", "System32");

	/** A long-running program named `claude.exe`, a copy of ping, typed into PowerShell. */
	async function startChild() {
		const claude = join(folder, "claude.exe");
		if (!existsSync(claude)) copyFileSync(join(system32, "PING.EXE"), claude);
		const shell = Bun.spawn([join(system32, "WindowsPowerShell", "v1.0", "powershell.exe"), "-NoLogo", "-NoProfile", "-Command", `& '${claude}' -n 30 127.0.0.1`], {
			cwd: folder,
			env: { ...process.env, Claude_Config_Dir: "C:\\cfg dir", SECRET_FOR_TEST: "x" },
			stdout: "ignore",
			stderr: "ignore",
		});
		for (let tries = 0; tries < 200; tries += 1) {
			const tree = processTree(system.list() ?? [], shell.pid);
			const entry = tree.find(one => one.name.toLowerCase() === "claude.exe");
			if (entry !== undefined) return { shell, entry, claude };
			await Bun.sleep(50);
		}
		shell.kill();
		throw new Error("The child never started.");
	}

	test("lists this process under its parent", () => {
		const all = system.list()!;
		const own = all.find(entry => entry.pid === process.pid);
		expect(own?.parent).toBe(process.ppid);
		expect(own?.name.toLowerCase()).toBe("bun.exe");
		// This process started after its parent, and both within the last days, not at 1601.
		const parent = all.find(entry => entry.pid === process.ppid);
		if (parent?.started != null) expect(own!.started!).toBeGreaterThanOrEqual(parent.started);
		expect(epochMillisecondsOf(own!.started!)).toBeGreaterThan(Date.now() - 86_400_000);
	});

	test("reads a shell's program in full: its file, arguments, folder, start, and only the variables asked for", async () => {
		const { shell, entry, claude } = await startChild();
		try {
			const before = Date.now();
			const read = system.read(entry, new Set(["CLAUDE_CONFIG_DIR", "HOME_NOT_SET"]));
			expect(read.parent).toBe(shell.pid);
			expect(read.argv.slice(1)).toEqual(["-n", "30", "127.0.0.1"]);
			expect(read.argv[0]!.toLowerCase()).toBe(claude.toLowerCase());
			expect(read.realPath?.toLowerCase()).toBe(claude.toLowerCase());
			expect(read.cwd).toBe(folder);
			expect(read.environment).toEqual({ CLAUDE_CONFIG_DIR: "C:\\cfg dir" });
			expect(read.startTicks).toMatch(/^\d{18}$/);
			expect(read.startTicks).toBe(entry.started!.toString());
			expect(read.startedAt!).toBeLessThanOrEqual(before);
			expect(read.startedAt!).toBeGreaterThan(before - 60_000);
		} finally {
			process.kill(entry.pid);
			shell.kill();
		}
	});

	test("finds the agent typed into a shell, and nothing once it ended", async () => {
		const { shell, entry } = await startChild();
		try {
			const found = readWindowsForeground([shell.pid], new Set());
			expect(typedAgent(found.get(shell.pid) ?? [], [])).toMatchObject({ program: "claude", executable: "claude" });
			process.kill(entry.pid);
			// PowerShell still runs, and has nothing in front of it once the program ended.
			let left = readWindowsForeground([shell.pid], new Set());
			for (let tries = 0; tries < 100 && left.size > 0; tries += 1) {
				await Bun.sleep(50);
				left = readWindowsForeground([shell.pid], new Set());
			}
			expect(left.size).toBe(0);
		} finally {
			shell.kill();
		}
	});
});
