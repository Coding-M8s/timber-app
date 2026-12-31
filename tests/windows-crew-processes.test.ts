import { describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWaitingAsks } from "../src/bun/crew-waiting";
import { type AskProcess, type MemoryReader, type ProcessCalls, askOf, askProcessesWith, commandLineArguments, parametersWith, windowsAskProcesses } from "../src/bun/windows-crew-processes";
import { CREW_VARIABLE } from "../src/shared/crew";
import { until } from "./support/runtime";

describe("a Windows command line's arguments (issue 1591)", () => {
	test("are split as the C runtime splits them", () => {
		expect(commandLineArguments("timber.exe crew ask q.md")).toEqual(["timber.exe", "crew", "ask", "q.md"]);
		expect(commandLineArguments("\"C:\\Program Files\\timber.exe\"  crew\task \"C:\\a b\\q.md\"")).toEqual(["C:\\Program Files\\timber.exe", "crew", "ask", "C:\\a b\\q.md"]);
		expect(commandLineArguments("t a\\\\b \"x\\\"y\" \"two \"\"quoted\"\"\" end\\")).toEqual(["t", "a\\\\b", "x\"y", "two \"quoted\"", "end\\"]);
		expect(commandLineArguments("t \"c:\\dir\\\\\" next")).toEqual(["t", "c:\\dir\\", "next"]);
		expect(commandLineArguments("C:\\no\\quotes\\t.exe")).toEqual(["C:\\no\\quotes\\t.exe"]);
	});
});

/** A process's memory as a stand-in: its PEB, its process parameters, its folder, and its environment, at made-up addresses. */
function memoryOf(cwd: string, environment: string): MemoryReader {
	const peb = 0x1000n;
	const parameters = new Uint8Array(0x400);
	const view = new DataView(parameters.buffer);
	const folder = Buffer.from(cwd, "utf16le");
	const block = Buffer.from(environment, "utf16le");
	view.setUint16(0x38, folder.length, true);
	view.setBigUint64(0x40, 0x3000n, true);
	view.setBigUint64(0x80, 0x4000n, true);
	view.setBigUint64(0x3f0, BigInt(block.length), true);
	const pointer = new Uint8Array(8);
	new DataView(pointer.buffer).setBigUint64(0, 0x2000n, true);
	const regions = new Map<bigint, Uint8Array>([[peb + 0x20n, pointer], [0x2000n, parameters], [0x3000n, folder], [0x4000n, block]]);
	return (address, size) => regions.get(address)?.subarray(0, size) ?? null;
}

describe("a Windows process read through its calls (issue 1591)", () => {
	test("its folder and environment come from its process parameters", () => {
		expect(parametersWith(memoryOf("C:\\work\\", `PATH=x\0${CREW_VARIABLE}=C:\\crew\0\0`), 0x1000n)).toEqual({ cwd: "C:\\work\\", environment: ["PATH=x", `${CREW_VARIABLE}=C:\\crew`] });
		expect(parametersWith(memoryOf("C:\\", ""), null)).toEqual({ cwd: null, environment: null });
		expect(parametersWith(() => null, 0x1000n)).toEqual({ cwd: null, environment: null });
	});

	const calls = (lines: Record<number, string | null>, readable = true): ProcessCalls => ({
		pids: () => Object.keys(lines).map(Number),
		commandLine: pid => lines[pid] ?? null,
		readMemory: (pid, use) => readable ? use(memoryOf("C:\\work\\", `${CREW_VARIABLE}=C:\\crew\0`), 0x1000n, `start-${pid}`) : null,
	});

	test("only a `crew ask` is read further, and one that cannot be opened for reading has no folder or environment", () => {
		const system = calls({ 1: "timber.exe crew ask q.md", 2: "timber.exe crew wait", 3: "notepad.exe ask crew", 4: null });
		expect(askOf(system, 1)).toEqual({ key: "1:start-1", argv: ["timber.exe", "crew", "ask", "q.md"], cwd: "C:\\work\\", environment: [`${CREW_VARIABLE}=C:\\crew`] });
		for (const pid of [2, 3, 4]) expect(askOf(system, pid)).toBeNull();
		expect(askOf(calls({ 1: "timber.exe crew ask q.md" }, false), 1)).toEqual({ key: "1:", argv: ["timber.exe", "crew", "ask", "q.md"], cwd: null, environment: null });
	});

	test("every process is looked at, with turns for the main thread, and a list that cannot be made gives null", async () => {
		const lines = Object.fromEntries(Array.from({ length: 40 }, (_, at) => [at + 1, at === 30 ? "timber.exe crew ask q.md" : "other.exe"]));
		expect((await askProcessesWith(calls(lines))())?.map(each => each.key)).toEqual(["31:start-31"]);
		expect(await askProcessesWith({ ...calls({}), pids: () => null })()).toBeNull();
	});
});

describe("the questions waited for on Windows", () => {
	const ask = (fields: Partial<AskProcess> = {}): AskProcess => ({ key: "10:1", argv: ["timber.exe", "crew", "ask", "q.md"], cwd: null, environment: [], ...fields });

	test("are read through each command's own folder, and only for the folders asked about", async () => {
		const work = mkdtempSync(join(tmpdir(), "timber-app-crew-ask-"));
		try {
			writeFileSync(join(work, "q.md"), "Which port?");
			const list = async () => [
				ask({ cwd: work, environment: ["PATH=x", `${CREW_VARIABLE}=C:\\crew\\one`] }),
				ask({ key: "11:1", cwd: work, environment: [`${CREW_VARIABLE}=C:\\crew\\other`] }),
				ask({ key: "12:1", argv: ["timber.exe", "crew", "wait"], cwd: null, environment: null }),
			];
			const find = createWaitingAsks({ platform: "win32", windows: list });
			expect(await find(new Set(["C:\\crew\\one"]))).toEqual(new Map([["C:\\crew\\one", ["Which port?"]]]));
		} finally {
			rmSync(work, { recursive: true, force: true });
		}
	});

	test("cannot be told when a command's environment or folder cannot be read, or the processes cannot be listed", async () => {
		expect(await createWaitingAsks({ platform: "win32", windows: async () => [ask({ cwd: "C:\\", environment: null })] })(new Set(["C:\\crew"]))).toBeNull();
		expect(await createWaitingAsks({ platform: "win32", windows: async () => [ask({ cwd: null })] })(new Set(["C:\\crew"]))).toBeNull();
		expect(await createWaitingAsks({ platform: "win32", windows: async () => null })(new Set(["C:\\crew"]))).toBeNull();
		expect(await createWaitingAsks({ platform: "win32", windows: null })(new Set(["C:\\crew"]))).toBeNull();
	});

	test.skipIf(process.platform !== "win32")("on Windows, a running `crew ask` is found with its folder, environment, and question", async () => {
		const work = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-crew-ask-")));
		writeFileSync(join(work, "question.md"), "Which port?");
		const folder = join(work, "crew-folder");
		// A stand-in for Timber: a process whose arguments are `crew ask <file>`, started in `work`.
		const child = Bun.spawn([process.execPath, "-e", "setTimeout(() => {}, 20000)", "crew", "ask", "question.md"], { cwd: work, env: { ...process.env, [CREW_VARIABLE]: folder }, stdout: "ignore", stderr: "ignore" });
		try {
			const list = windowsAskProcesses()!;
			let mine: AskProcess | undefined;
			await until(async () => (mine = (await list())?.find(each => each.key.startsWith(`${child.pid}:`))) !== undefined);
			expect(mine!.argv.slice(-3)).toEqual(["crew", "ask", "question.md"]);
			expect(mine!.cwd?.replace(/\\$/, "").toLowerCase()).toBe(work.toLowerCase());
			expect(mine!.environment).toContain(`${CREW_VARIABLE}=${folder}`);
			const found = await createWaitingAsks({ platform: "win32" })(new Set([folder]));
			expect(found?.get(folder) ?? null).toEqual(["Which port?"]);
		} finally {
			child.kill();
			await child.exited;
			rmSync(work, { recursive: true, force: true });
		}
	});
});
