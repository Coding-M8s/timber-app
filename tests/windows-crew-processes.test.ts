import { describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWaitingAsks } from "../src/bun/crew-waiting";
import { type AskProcess, commandLineArguments, windowsAskProcesses } from "../src/bun/windows-crew-processes";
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
