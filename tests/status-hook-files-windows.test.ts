import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createStatusHookFiles } from "../src/bun/status-hook-files";
import type { AgentId } from "../src/shared/agent-registry";
import { OPENCODE_STATUS_PLUGIN, STATUS_HOOK_POWERSHELL_SCRIPT, type StatusHookView } from "../src/shared/status-hooks";

/**
 * Status hooks as the app offers them on Windows (issue 1595): the script is
 * `status-hook.ps1`, which Cursor CLI runs in PowerShell, and the files are
 * where Cursor CLI 2026.12.29 and OpenCode 1.19.6 read them there, as on
 * Linux. Runs on every system; the script itself runs only where PowerShell is.
 */
const windows = process.platform === "win32";

describe("status hooks on Windows, in a temporary home folder", () => {
	let home: string;
	let script: string;
	let cursorFile: string;
	let plugins: string;
	let rows: { name: string; agent: AgentId | null }[];

	beforeEach(() => {
		home = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-windows-hooks-")));
		const settings = join(home, "AppData", "Roaming", "timber-app");
		mkdirSync(settings, { recursive: true });
		script = join(settings, "status-hook.ps1");
		cursorFile = join(home, ".cursor", "hooks.json");
		plugins = join(home, ".config", "opencode", "plugins");
		rows = [{ name: "Cursor CLI", agent: "cursor" }, { name: "OpenCode", agent: "opencode" }];
	});

	afterEach(() => {
		rmSync(home, { recursive: true, force: true });
	});

	const hooks = () => createStatusHookFiles({ home, scriptPath: script, savedPrograms: async () => rows, platform: "win32" });
	const hookOf = (views: StatusHookView[], agent: AgentId) => views.find(view => view.agent === agent)!.hook!;
	const own = (event: string) => ({ command: `& '${script}' cursor ${event}`, timeout: 5 });

	test("Cursor CLI's hook is offered, and turning it on writes the PowerShell script and entries that call it", async () => {
		const files = hooks();
		const off = hookOf(await files.list(), "cursor");
		expect(off).toMatchObject({ state: { kind: "off" }, byHand: null, script: STATUS_HOOK_POWERSHELL_SCRIPT, exists: false });
		expect(off.scriptPath!.endsWith("status-hook.ps1")).toBe(true);
		const result = await files.install({ agent: "cursor", token: off.token });
		expect(result.outcome).toBe("done");
		expect(JSON.parse(readFileSync(cursorFile, "utf8"))).toEqual({ version: 1, hooks: { sessionStart: [own("sessionStart")], beforeSubmitPrompt: [own("beforeSubmitPrompt")], stop: [own("stop")] } });
		expect(readFileSync(script, "utf8")).toBe(STATUS_HOOK_POWERSHELL_SCRIPT);
		// Windows keeps no execute bit, and PowerShell needs none: the hook shows on, not broken.
		expect(hookOf(result.hooks, "cursor").state).toEqual({ kind: "on" });
	});

	test("Remove takes out only the app's entries from Cursor CLI's file", async () => {
		const theirs = {
			version: 1,
			hooks: {
				stop: [
					{ command: "& 'C:\\tools\\notify.ps1' stop", timeout: 10 },
					// The same path without the call operator, and another script beside it, are not the app's.
					{ command: `'${script}' cursor stop`, timeout: 5 },
					{ command: `& '${script}.bak' cursor stop`, timeout: 5 },
				],
				afterFileEdit: [{ command: "npx prettier --write", timeout: 30 }],
			},
			other: { kept: true },
		};
		mkdirSync(join(home, ".cursor"));
		writeFileSync(cursorFile, JSON.stringify(theirs));
		const files = hooks();
		const on = hookOf((await files.install({ agent: "cursor", token: hookOf(await files.list(), "cursor").token })).hooks, "cursor");
		expect(on.state).toEqual({ kind: "on" });
		expect(on.present).toHaveLength(3);
		const result = await files.remove({ agent: "cursor", token: on.token });
		expect(result.outcome).toBe("done");
		expect(JSON.parse(readFileSync(cursorFile, "utf8"))).toEqual(theirs);
		// The script stays: another install of the app may still run it.
		expect(existsSync(script)).toBe(true);
	});

	test("a script that is not the app's PowerShell script is not replaced", async () => {
		writeFileSync(script, "Write-Output mine\n");
		const files = hooks();
		const result = await files.install({ agent: "cursor", token: hookOf(await files.list(), "cursor").token });
		expect(result.outcome).toBe("refused");
		expect(readFileSync(script, "utf8")).toBe("Write-Output mine\n");
		expect(existsSync(cursorFile)).toBe(false);
	});

	test("OpenCode's plugin goes in ~/.config/opencode/plugins, and Remove deletes only it", async () => {
		mkdirSync(plugins, { recursive: true });
		writeFileSync(join(plugins, "other.js"), "export const Other = async () => ({})\n");
		const files = hooks();
		const off = hookOf(await files.list(), "opencode");
		expect(off.state).toEqual({ kind: "off" });
		const on = hookOf((await files.install({ agent: "opencode", token: off.token })).hooks, "opencode");
		expect(readFileSync(join(plugins, "timber-app-status.js"), "utf8")).toBe(OPENCODE_STATUS_PLUGIN);
		expect(on.state).toEqual({ kind: "on" });
		// The plugin runs no script: none is written for it.
		expect(existsSync(script)).toBe(false);
		expect((await files.remove({ agent: "opencode", token: on.token })).outcome).toBe("done");
		expect(existsSync(join(plugins, "timber-app-status.js"))).toBe(false);
		expect(readFileSync(join(plugins, "other.js"), "utf8")).toBe("export const Other = async () => ({})\n");
	});

	test("no retired Gemini CLI entries are looked for: none were written on Windows", async () => {
		expect(await hooks().retired()).toBeNull();
	});
});

describe.skipIf(!windows)("the PowerShell script, run as Cursor CLI runs a hook on Windows", () => {
	let folder: string;
	let script: string;

	beforeEach(() => {
		folder = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-ps-hook-")));
		script = join(folder, "status-hook.ps1");
		writeFileSync(script, STATUS_HOOK_POWERSHELL_SCRIPT);
	});

	afterEach(() => {
		rmSync(folder, { recursive: true, force: true });
	});

	/**
	 * The command in Windows PowerShell, with the switches Cursor CLI
	 * 2026.12.29-c9d2c23 passes, and the hook's input from a temporary file
	 * piped in as its `windows_temp_file` transport does.
	 */
	async function run(status: string | undefined): Promise<{ code: number; output: string }> {
		const env: Record<string, string | undefined> = { ...process.env };
		delete env.TIMBER_APP_STATUS;
		if (status !== undefined) env.TIMBER_APP_STATUS = status;
		const payload = join(folder, "payload.json");
		writeFileSync(payload, '{"hook_event_name":"stop"}');
		const command = `Get-Content -LiteralPath '${payload}' -Raw -Encoding UTF8 | & { $input | & '${script}' cursor stop }`;
		const child = Bun.spawn(["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", command], { env, stdout: "pipe", stderr: "pipe" });
		const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
		return { code, output: stdout + stderr };
	}

	test("it appends the agent's event to the session's file, and prints nothing", async () => {
		const status = join(folder, "session.status");
		writeFileSync(status, "");
		expect(await run(status)).toEqual({ code: 0, output: "" });
		expect(await run(status)).toEqual({ code: 0, output: "" });
		expect(readFileSync(status, "utf8")).toBe("agent=cursor:event=stop\nagent=cursor:event=stop\n");
	}, 30_000);

	test("outside the app's sessions, or with a file it cannot write, it does nothing and exits 0", async () => {
		expect(await run(undefined)).toEqual({ code: 0, output: "" });
		const missing = join(folder, "gone", "session.status");
		expect(await run(missing)).toEqual({ code: 0, output: "" });
		expect(existsSync(join(folder, "gone"))).toBe(false);
	}, 30_000);
});
