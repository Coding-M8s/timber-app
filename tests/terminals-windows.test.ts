import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type TerminalDependencies, type TerminalSessions, createTerminalSessions } from "../src/bun/terminals";
import { startBunTerminal } from "../src/bun/pseudo-terminal";
import { processTree, windowsProcesses } from "../src/bun/windows-processes";
import type { Repository } from "../src/shared/model";
import { PROBE_ANSWER } from "../src/shared/program-status";
import type { TerminalChange, TerminalOutput } from "../src/shared/terminal";
import { npmExecutable, npmScript } from "./support/npm-launchers";
import { until, windows } from "./support/runtime";
import { gitWith } from "./support/timber";

/*
 * Terminal sessions on a real ConPTY. Most of these run cmd.exe, found
 * through ComSpec with PowerShell kept off the PATH, so what the shell prints
 * is known and no profile runs.
 */

const SYSTEM_ROOT = process.env.SystemRoot ?? "C:\\Windows";
const SYSTEM32 = join(SYSTEM_ROOT, "System32");
const CMD = join(SYSTEM32, "cmd.exe");

function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

/**
 * Every process's parent and program, read once in this process with the
 * system's own calls, which takes milliseconds. It was read with Windows
 * PowerShell, which took a second idle and several on a busy runner, and
 * ran the close test past its time limit (issue 1710). `childrenOf` then
 * lists the processes of `program` whose parent is `pid`.
 */
function processTable(): { childrenOf(pid: number, program: string): number[] } {
	const rows = windowsProcesses()?.list();
	if (!rows) throw new Error("The processes of Windows could not be listed.");
	// As processTree reads them: a process that started before the one whose id it names as parent is not its child,
	// since Windows gives an ended process's id to a later one.
	return { childrenOf: (pid, program) => processTree(rows, pid).filter(row => row.parent === pid && row.name.toLowerCase() === program).map(row => row.pid) };
}

describe.if(windows)("terminal sessions on Windows, on a real ConPTY", () => {
	let root: string;
	let repository: string;
	let worktree: string;
	let bin: string;
	let sessions: TerminalSessions;
	let outputs: TerminalOutput[];
	let changes: TerminalChange[];

	// An empty global config file, as this was run on Windows with, rather than the helper's empty path.
	const git = (cwd: string, ...args: string[]) => gitWith({ GIT_CONFIG_GLOBAL: join(root, "empty.gitconfig") }, cwd, ...args);

	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-conpty-")));
		writeFileSync(join(root, "empty.gitconfig"), "");
		repository = join(root, "my repo");
		worktree = join(root, "my repo-worktrees", "feat login");
		bin = join(root, "agent bin");
		mkdirSync(repository, { recursive: true });
		mkdirSync(bin);
		writeFileSync(join(bin, "batch-agent.cmd"), "@echo off\r\necho batch agent ran\r\n");
		git(repository, "init", "-q", "-b", "main");
		writeFileSync(join(repository, "README.md"), "hello\n");
		git(repository, "add", "README.md");
		git(repository, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-q", "-m", "first");
		git(repository, "worktree", "add", "-q", "-b", "feat/login", worktree);
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	const listed = (): Repository => ({
		path: repository, name: "my repo", available: true, failure: null,
		setup: "repository",
		fallbackBase: null,
		worktrees: [repository, worktree].map((path, index) => ({
			id: `id:${path}`, path, canonicalPath: path, branch: index === 0 ? "main" : "feat/login", head: null, primary: index === 0, detached: false,
			locked: false, prunable: false, pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
		})),
	});

	/** cmd.exe through ComSpec: only the system folder and the agents' folder are on the PATH, so no PowerShell is found. */
	const cmdEnvironment = () => ({ PATH: `${bin};${SYSTEM32}`, PATHEXT: ".COM;.EXE;.BAT;.CMD", SystemRoot: SYSTEM_ROOT, ComSpec: CMD, PROMPT: "$G " });

	function start(overrides: Partial<TerminalDependencies> = {}): TerminalSessions {
		outputs = [];
		changes = [];
		sessions = createTerminalSessions({
			findRepository: async path => path === repository ? listed() : null,
			onOutput: output => outputs.push(output),
			onChange: change => changes.push(change),
			environment: cmdEnvironment(),
			closeMilliseconds: 1000,
			...overrides,
		});
		return sessions;
	}

	afterEach(() => {
		sessions?.killAll();
	});

	const printed = (id: string) => outputs.filter(output => output.id === id).map(output => output.data).join("");

	async function opened(request: { agent?: string } = {}) {
		const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, ...request });
		if (result.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(result)}`);
		return result.session;
	}

	async function seen(id: string, expected: string | RegExp): Promise<void> {
		const matches = () => typeof expected === "string" ? printed(id).includes(expected) : expected.test(printed(id));
		if (!(await until(matches, 8000))) throw new Error(`Did not see ${expected}. Printed: ${JSON.stringify(printed(id))}`);
	}

	async function run(id: string, line: string, expected: string | RegExp): Promise<void> {
		sessions.write(id, `${line}\r`);
		await seen(id, expected);
	}

	test("a terminal starts the shell in the worktree's folder, takes typed input, and shows what it prints", async () => {
		start();
		const session = await opened();
		expect(session).toMatchObject({ kind: "terminal", name: "Terminal", shell: CMD, path: worktree, state: { kind: "running" } });
		await seen(session.id, ">");
		await run(session.id, "cd", worktree);
		await run(session.id, "echo hello from %CD%", `hello from ${worktree}`);
	});

	test("a resize reaches the shell", async () => {
		start();
		const session = await opened();
		await seen(session.id, ">");
		sessions.resize(session.id, 123, 41);
		await run(session.id, "mode con", /Columns:\s+123/);
	});

	test("a shell that exits by itself is kept, with how it ended", async () => {
		start();
		const session = await opened();
		await seen(session.id, ">");
		sessions.write(session.id, "exit 3\r");
		const ended = await until(() => changes.some(change => change.id === session.id && change.session?.state.kind === "exited"), 8000);
		expect(ended).toBe(true);
		expect(sessions.list()[0]?.state).toEqual({ kind: "exited", exitCode: 3, signal: null });
		expect(sessions.liveCount()).toBe(0);
	});

	for (const how of ["close", "killAll"] as const) {
		test(`${how} ends the shell and what it started`, async () => {
			start();
			const session = await opened();
			await seen(session.id, ">");
			sessions.write(session.id, "ping -n 600 127.0.0.1\r");
			// The echo of the typed line shows 127.0.0.1 before the ping starts. Its own first lines show it twice more, once
			// it runs and is attached to the console: a ping closed while it starts may never hear of it (issue 1710).
			await seen(session.id, /127\.0\.0\.1[^]*127\.0\.0\.1[^]*127\.0\.0\.1/);
			// The shell is the test process's cmd.exe that runs the ping, each found by its program: other test files run in
			// the same process, and what they started may have children too.
			let shells: number[] = [];
			let children: number[] = [];
			await until(() => {
				const table = processTable();
				shells = table.childrenOf(process.pid, "cmd.exe").filter(pid => table.childrenOf(pid, "ping.exe").length > 0);
				children = shells.length === 1 ? table.childrenOf(shells[0]!, "ping.exe") : [];
				return shells.length === 1;
			}, 15_000);
			expect(shells.length).toBe(1);
			expect(children.length).toBeGreaterThan(0);

			if (how === "close") await sessions.close(session.id);
			else sessions.killAll();

			expect(await until(() => [...shells, ...children].every(pid => !alive(pid)), 8000)).toBe(true);
			expect(sessions.list()).toEqual([]);
		}, 30_000);
	}

	test("an agent starts from its own executable, found on the PATH", async () => {
		start({ agents: async () => [{ name: "Where", command: "where.exe where.exe" }] });
		const session = await opened({ agent: "Where" });
		expect(session).toMatchObject({ kind: "agent", name: "Where", shell: join(SYSTEM32, "where.exe") });
		// Windows paths ignore case, and where.exe prints the folder as the file system spells it.
		const where = join(SYSTEM32, "where.exe").toLowerCase();
		expect(await until(() => printed(session.id).toLowerCase().includes(where), 8000)).toBe(true);
	});

	test("an agent whose executable is a batch file is refused, and nothing starts", async () => {
		start({ agents: async () => [{ name: "Batch", command: "batch-agent --flag" }] });
		const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, agent: "Batch" });
		const file = join(bin, "batch-agent.cmd");
		expect(result).toEqual({
			outcome: "failed",
			command: `'${file}' --flag`,
			message: `${file} is a batch file, which Windows runs through cmd.exe, so the app does not start Batch with it. Only npm's launchers, and VS Code's and Cursor's, are read for the program they run, and this is none of them. Use Batch's own .exe, as a full path if needed, in Settings, Agents. Nothing was started.`,
		});
		expect(sessions.list()).toEqual([]);
		expect(printed("anything")).toBe("");
	});

	/**
	 * npm's launchers, as npm writes them (issue 1597), in a folder of their
	 * own, made once: one of a copy of where.exe as the package's executable,
	 * and one of a script run with the node.exe next to it, which is Bun
	 * here. That words with `&`, `%`, and `^` reach the script as they are
	 * shows cmd.exe never read them. A third launcher has a line npm never
	 * writes, which leaves a mark if cmd.exe runs it.
	 */
	let prefix: { folder: string; marker: string } | null = null;
	function npmPrefix(): { folder: string; marker: string } {
		if (prefix !== null) return prefix;
		const folder = join(root, "npm prefix");
		const marker = join(root, "launcher-ran");
		const pkg = join(folder, "node_modules", "fake-agent");
		mkdirSync(join(pkg, "bin"), { recursive: true });
		copyFileSync(join(SYSTEM32, "where.exe"), join(pkg, "bin", "where-agent.exe"));
		writeFileSync(join(pkg, "bin", "cli.js"), "console.log(`script args:${JSON.stringify(process.argv.slice(2))}:end`);\n");
		try {
			linkSync(process.execPath, join(folder, "node.exe"));
		} catch {
			copyFileSync(process.execPath, join(folder, "node.exe"));
		}
		writeFileSync(join(folder, "where-agent.cmd"), npmExecutable(String.raw`node_modules\fake-agent\bin\where-agent.exe`));
		writeFileSync(join(folder, "script-agent.cmd"), npmScript(String.raw`node_modules\fake-agent\bin\cli.js`));
		writeFileSync(join(folder, "stray-agent.cmd"), `${npmScript(String.raw`node_modules\fake-agent\bin\cli.js`)}echo ran> "${marker}"\r\n`);
		prefix = { folder, marker };
		return prefix;
	}

	test("an agent installed by npm as an executable starts that executable, never cmd.exe", async () => {
		const { folder, marker } = npmPrefix();
		start({ agents: async () => [{ name: "Where", command: "where-agent where.exe" }], environment: { ...cmdEnvironment(), PATH: `${folder};${SYSTEM32}` } });
		const session = await opened({ agent: "Where" });
		const exe = join(folder, "node_modules", "fake-agent", "bin", "where-agent.exe");
		expect(session).toMatchObject({ kind: "agent", name: "Where", shell: join(folder, "where-agent.cmd"), command: `'${exe}' where.exe` });
		const where = join(SYSTEM32, "where.exe").toLowerCase();
		expect(await until(() => printed(session.id).toLowerCase().includes(where), 8000)).toBe(true);
		expect(existsSync(marker)).toBe(false);
	});

	test("an agent installed by npm as a script runs it with node, and words cmd.exe would read reach it as they are", async () => {
		const { folder, marker } = npmPrefix();
		start({ agents: async () => [{ name: "Script", command: `script-agent "a&b" "%PATH%" "x^y"` }], environment: { ...cmdEnvironment(), PATH: `${folder};${SYSTEM32}` } });
		const session = await opened({ agent: "Script" });
		await seen(session.id, /script args:.*:end/);
		expect(printed(session.id)).toContain(`script args:${JSON.stringify(["a&b", "%PATH%", "x^y"])}:end`);
		expect(existsSync(marker)).toBe(false);
	});

	test("a batch file npm did not write is refused, and never runs", async () => {
		const { folder, marker } = npmPrefix();
		start({ agents: async () => [{ name: "Stray", command: "stray-agent" }], environment: { ...cmdEnvironment(), PATH: `${folder};${SYSTEM32}` } });
		const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, agent: "Stray" });
		expect(result.outcome === "failed" && result.message).toContain("this is none of them");
		expect(sessions.list()).toEqual([]);
		expect(existsSync(marker)).toBe(false);
	});

	/**
	 * A program in raw mode, as an agent reads its input. It probes, and with
	 * `attributes` sends primary device attributes (`CSI c`) right after, as
	 * Claude Code does, taking the reply to that as the end of the answers.
	 * It prints what it read and reports `done`.
	 */
	function writeProber(attributes: boolean): string {
		const prober = join(root, attributes ? "prober-da1.ts" : "prober.ts");
		const until = attributes ? "/\\x1b\\[\\?[0-9;]*c/" : "/\\x1b\\\\/";
		writeFileSync(prober, [
			"process.stdin.setRawMode(true);",
			"let read = '';",
			"const end = (text) => { process.stdout.write(`got:${Buffer.from(text).toString('hex')}:end\\r\\n`); process.stdout.write('\\x1b]7501;state=done\\x1b\\\\'); setTimeout(() => process.exit(0), 200); };",
			"const timer = setTimeout(() => end(read), 5000);",
			`process.stdin.on('data', bytes => { read += bytes.toString(); const last = ${until}.exec(read); if (last) { clearTimeout(timer); process.stdin.pause(); end(read.slice(0, last.index + last[0].length)); } });`,
			`process.stdout.write('\\x1b]7501;?\\x1b\\\\${attributes ? "\\x1b[c" : ""}');`,
		].join("\n"));
		return prober;
	}

	const proberEnvironment = () => ({ ...cmdEnvironment(), PATH: `${dirname(process.execPath)};${SYSTEM32}` });
	const statusDone = (id: string) => until(() => changes.some(change => change.id === id && change.session?.status?.state === "done"), 8000);
	const hex = (text: string) => Buffer.from(text).toString("hex");

	test("a program that probes and then asks for device attributes gets the probe's answer first, so its report sets the status", async () => {
		start({ agents: async () => [{ name: "Prober", command: `bun '${writeProber(true)}'` }], environment: proberEnvironment() });
		const session = await opened({ agent: "Prober" });
		// The program's query reaches the session's output, where the window answers it, after the app answered the probe.
		await seen(session.id, "\x1b[c");
		sessions.write(session.id, "\x1b[?1;2c");
		await seen(session.id, /got:[0-9a-f]*:end/);
		expect(printed(session.id)).toContain(`got:${hex(PROBE_ANSWER + "\x1b[?1;2c")}:end`);
		expect(await statusDone(session.id)).toBe(true);
	});

	test("on Windows' own ConPTY, through Bun.Terminal, a program that probes reads the answer, sent as typed keys", async () => {
		start({ agents: async () => [{ name: "Prober", command: `bun '${writeProber(false)}'` }], environment: proberEnvironment(), startTerminal: startBunTerminal });
		const session = await opened({ agent: "Prober" });
		await seen(session.id, /got:[0-9a-f]*:end/);
		expect(printed(session.id)).toContain(`got:${hex(PROBE_ANSWER)}:end`);
		expect(await statusDone(session.id)).toBe(true);
	});

	test("the pseudo console's own startup query is answered by the app and never shown, so a program starts at once", async () => {
		start({ agents: async () => [{ name: "Where", command: "where.exe where.exe" }] });
		const started = Date.now();
		const session = await opened({ agent: "Where" });
		const where = join(SYSTEM32, "where.exe").toLowerCase();
		expect(await until(() => printed(session.id).toLowerCase().includes(where), 8000)).toBe(true);
		// Unanswered, ConPTY holds the program back for 3 seconds.
		expect(Date.now() - started).toBeLessThan(2000);
		expect(printed(session.id)).not.toContain("\x1b[c");
	});

	test("a workflow's agent whose executable is a batch file is refused the same way", async () => {
		start({ workflows: async () => ({ ok: true, workflows: [{ name: "review", description: null, agent: { kind: "command", command: "batch-agent", args: ["--flag"] } }] }) });
		const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, workflowAgent: { workflow: "review" } });
		const file = join(bin, "batch-agent.cmd");
		expect(result).toEqual({
			outcome: "failed",
			command: `'${file}' --flag`,
			message: `${file} is a batch file, which Windows runs through cmd.exe, so the app does not start review with it. Only npm's launchers, and VS Code's and Cursor's, are read for the program they run, and this is none of them. Use review's own .exe, as a full path if needed, in Timber's settings. Nothing was started.`,
		});
		expect(sessions.list()).toEqual([]);
	});

	test("with the real environment the shell is PowerShell", async () => {
		start({ environment: process.env });
		const session = await opened();
		expect(session.shell).toMatch(/\\(pwsh|powershell)\.exe$/i);
		await sessions.close(session.id);
	});

	/** What PowerShell holds as its encodings, printed on one line. */
	const encodingsLine = "'encodings=' + [Console]::OutputEncoding.WebName + ',' + [Console]::InputEncoding.WebName + ',' + $OutputEncoding.WebName";

	/** A repository of its own whose one commit's subject is `subject`, listed as the session's repository. */
	function repositoryWithSubject(name: string, subject: string): { path: string; find: TerminalDependencies["findRepository"] } {
		const path = join(root, name);
		mkdirSync(path);
		git(path, "init", "-q", "-b", "main");
		git(path, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-q", "--allow-empty", "-m", subject);
		const own: Repository = {
			...listed(), path, name,
			worktrees: [{ ...listed().worktrees[0]!, id: `id:${path}`, path, canonicalPath: path }],
		};
		return { path, find: async asked => asked === path ? own : null };
	}

	for (const [index, [through, startTerminal]] of ([["node-pty's ConPTY", undefined], ["Windows' own ConPTY", startBunTerminal]] as const).entries()) {
		test(`on ${through}, PowerShell keeps non-ASCII text that it captures or pipes from Git (issue 1371)`, async () => {
			const subject = "Zażółć gęślą jaźń ✓";
			const notes = repositoryWithSubject(`notes ${index}`, subject);
			const before = git(notes.path, "rev-parse", "HEAD");
			start({ environment: process.env, findRepository: notes.find, ...(startTerminal === undefined ? {} : { startTerminal }) });
			const result = await sessions.open({ repository: notes.path, worktree: notes.path, cols: 160, rows: 24 });
			if (result.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(result)}`);
			const session = result.session;
			expect(session.shell).toMatch(/\\(pwsh|powershell)\.exe$/i);
			await seen(session.id, /PS [A-Z]:\\/i);
			const codes = Array.from(subject, letter => letter.codePointAt(0)).join(",");
			// Captured into a variable: each letter as PowerShell holds it.
			await run(session.id, "$m = git log -1 --format=%s; 'codes=' + ([int[]][char[]]$m -join ',')", `codes=${codes}`);
			// Piped, and found by a word typed with non-ASCII letters.
			await run(session.id, "'found=' + @(git log -1 --format=%s | Select-String jaźń).Count", "found=1");
			await run(session.id, encodingsLine, "encodings=utf-8,utf-8,utf-8");
			// The read-only queries left the repository as it was.
			expect(git(notes.path, "rev-parse", "HEAD")).toBe(before);
			expect(git(notes.path, "status", "--porcelain")).toBe("");
			await sessions.close(session.id);
		}, 30_000);
	}

	test("the PowerShell that takes over from an ended agent starts with UTF-8 encodings too (issue 1371)", async () => {
		start({ environment: process.env, agents: async () => [{ name: "Where", command: "where.exe where.exe" }] });
		const session = await opened({ agent: "Where" });
		// where.exe prints its own path and ends; the shell starts in its place.
		await seen(session.id, /PS [A-Z]:\\/i);
		expect(sessions.list().find(listed => listed.id === session.id)?.state.kind).toBe("running");
		await run(session.id, encodingsLine, "encodings=utf-8,utf-8,utf-8");
		await sessions.close(session.id);
	}, 30_000);

	test("a command chop is typed into PowerShell at its prompt, with PSReadLine loaded and UTF-8 encodings (issue 1371)", async () => {
		start({ environment: process.env });
		const result = await sessions.open({ repository, worktree, cols: 160, rows: 24 }, { kind: "command", name: "Check", text: "'chop=' + (Get-Module PSReadLine).Name + ',' + $OutputEncoding.WebName + ',' + 'jaźń'" });
		if (result.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(result)}`);
		await seen(result.session.id, "chop=PSReadLine,utf-8,jaźń");
		await sessions.close(result.session.id);
	}, 30_000);

	test("a Program Status report printed in PowerShell passes ConPTY and sets the session's status", async () => {
		start({ environment: process.env });
		const session = await opened();
		const status = () => sessions.list().find(listed => listed.id === session.id)?.status ?? null;
		// Typed at its prompt: what comes while PowerShell still starts can be dropped.
		await seen(session.id, /PS [A-Z]:\\/i);
		sessions.write(session.id, `Write-Host -NoNewline "$([char]27)]7501;state=working$([char]27)\\"; Write-Host sent1\r`);
		await seen(session.id, "sent1");
		expect(await until(() => status()?.state === "working", 8000)).toBe(true);
		sessions.write(session.id, `Write-Host -NoNewline "$([char]27)]7501;state=done$([char]7)"; Write-Host sent2\r`);
		await seen(session.id, "sent2");
		expect(await until(() => status()?.state === "done", 8000)).toBe(true);
		await sessions.close(session.id);
	}, 20_000);
});
