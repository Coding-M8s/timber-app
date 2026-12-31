import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSessionLayout, sessionsFilePath } from "../src/bun/session-layout";
import { type TerminalDependencies, type TerminalSessions, createTerminalSessions } from "../src/bun/terminals";
import { readWindowsForeground } from "../src/bun/windows-foreground";
import type { Repository } from "../src/shared/model";
import type { OpenTerminalRequest } from "../src/shared/terminal";
import type { WorkflowList } from "../src/shared/workflows";

/**
 * An arena attempt's agent and a workflow's own agent on Windows (issue
 * 1593): the app starts each in a real ConPTY, reads its own process with
 * Windows' process calls, and puts it to sleep as its agent typed into a
 * Terminal chip, as on Linux. The agent is a copy of ping named codex.exe,
 * so no real agent is needed; finding its conversation is the search's
 * part, given here.
 */

const FOUND = "01a17995-a303-7160-8d6d-d7587e0d5d51";

async function until(check: () => boolean, milliseconds = 10_000): Promise<boolean> {
	const end = Date.now() + milliseconds;
	while (Date.now() < end) {
		if (check()) return true;
		await Bun.sleep(50);
	}
	return check();
}

function git(cwd: string, ...args: string[]): void {
	const run = Bun.spawnSync(["git", "-c", "user.name=Test", "-c", "user.email=test@example.invalid", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
	if (run.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr.toString()}`);
}

describe.skipIf(process.platform !== "win32")("a workflow's own agent and an arena attempt's on Windows (issue 1593)", () => {
	let root: string;
	let repository: string;
	let worktree: string;
	let bin: string;
	let sessions: TerminalSessions;
	let searched: { store: string; cwd: string }[];
	let file: string;

	beforeAll(() => {
		root = realpathSync.native(mkdtempSync(join(tmpdir(), "windows-own-agents-")));
		repository = join(root, "repo");
		worktree = join(root, "repo-worktrees", "attempt one");
		mkdirSync(repository, { recursive: true });
		git(repository, "init", "-q", "-b", "main");
		writeFileSync(join(repository, "README.md"), "hello\n");
		git(repository, "add", "README.md");
		git(repository, "commit", "-q", "-m", "first");
		git(repository, "worktree", "add", "-q", "-b", "attempt-one", worktree);
		bin = join(root, "agent bin");
		mkdirSync(bin);
		copyFileSync(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "PING.EXE"), join(bin, "codex.exe"));
	});
	afterEach(() => sessions?.killAll());
	afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));

	const listed = (): Repository => ({
		path: repository, name: "repo", available: true, failure: null, setup: "repository", fallbackBase: null,
		worktrees: [repository, worktree].map((path, index) => ({
			id: `id:${path}`, path, canonicalPath: path, branch: index === 0 ? "main" : "attempt-one", head: null, primary: index === 0, detached: false,
			locked: false, prunable: false, pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
		})),
	});
	const PING = ["-n", "600", "127.0.0.1"];
	const workflows: WorkflowList = { ok: true, workflows: [{ name: "loop-review", description: null, agent: { kind: "command", command: "codex", args: PING } }] };

	function start(): ReturnType<typeof createSessionLayout> {
		searched = [];
		// One search path, whatever case the machine gives its name in.
		const environment: Record<string, string | undefined> = { ...process.env };
		const path = environment.PATH ?? environment.Path ?? "";
		delete environment.Path;
		environment.PATH = `${bin};${path}`;
		const dependencies: TerminalDependencies = {
			findRepository: async path => path === repository ? listed() : null,
			onOutput: () => {},
			onChange: () => {},
			environment,
			agents: async () => [],
			workflows: async () => workflows,
			arenaLaunch: async () => ({ outcome: "ready", argv: ["codex", ...PING], cwd: worktree, environment: {}, unset: [] }),
			closeMilliseconds: 2000,
		};
		sessions = createTerminalSessions(dependencies);
		file = sessionsFilePath(join(root, `settings-${crypto.randomUUID()}.json`));
		return createSessionLayout({
			file,
			running: () => sessions.running(),
			find: () => null,
			exists: () => true,
			foreground: (leaders, self, variables) => readWindowsForeground(leaders, variables, self),
			agents: () => [],
			findTyped: (store, options) => (searched.push({ store, cwd: options.cwd }), FOUND),
			heldBack: { timers: { set: () => 0, clear: () => undefined } },
		});
	}

	async function opened(request: Partial<OpenTerminalRequest>) {
		const result = await sessions.open({ repository, worktree, cols: 80, rows: 24, ...request } as OpenTerminalRequest);
		if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
		const running = sessions.running().find(session => session.id === result.session.id)!;
		// The session's process is the agent itself, which Windows' process calls read.
		expect(await until(() => readWindowsForeground([], new Set(), [running.pid]).get(running.pid)?.[0]?.cwd === worktree)).toBe(true);
		return running;
	}

	test("an attempt's agent sleeps only when asked to, in the conversation found in its folder, and its process ends", async () => {
		const layout = start();
		const attempt = await opened({ arenaAttempt: { arena: "demo", attempt: "codex-1" } });
		expect(attempt).toMatchObject({ attempt: true, program: "codex", label: "codex-1" });
		const own = readWindowsForeground([], new Set(), [attempt.pid]).get(attempt.pid)![0]!;
		expect(own.realPath?.toLowerCase()).toBe(join(bin, "codex.exe").toLowerCase());
		expect(own.argv.slice(1)).toEqual(PING);
		expect(layout.sleepable([attempt.id])[attempt.id]).not.toBeNull();
		const outcomes = layout.sleep([attempt.id], { snooze: `id:${worktree}`, attempts: true });
		expect(outcomes).toEqual([{ id: attempt.id, outcome: "asleep", tag: { worktree: `id:${worktree}`, index: 0 }, saved: { kind: "terminal", typed: { program: "codex", executable: "codex", conversation: FOUND }, asleep: true } }]);
		expect(searched.at(-1)).toEqual({ store: "codex-sessions", cwd: worktree });
		await sessions.close(attempt.id);
		expect(await until(() => readWindowsForeground([], new Set(), [attempt.pid]).get(attempt.pid) === undefined)).toBe(true);
	});

	/** What the app finds in the file when it starts again. */
	async function reopened() {
		const next = createSessionLayout({ file, running: () => [], find: () => null, heldBack: { timers: { set: () => 0, clear: () => undefined } } });
		await next.load();
		return next.take()?.worktrees[`id:${worktree}`]?.sessions;
	}

	test("an attempt's agent still running at quit is saved as its agent typed, under its label, without Timber's arguments", async () => {
		const layout = start();
		await opened({ arenaAttempt: { arena: "demo", attempt: "codex-1" } });
		layout.save();
		expect(await reopened()).toEqual([{ kind: "terminal", name: "codex-1", typed: { program: "codex", executable: "codex", conversation: FOUND } }]);
	});

	test("a workflow's own agent sleeps by hand with its chip's name, and is saved at quit", async () => {
		const layout = start();
		const own = await opened({ workflowAgent: { workflow: "loop-review" } } as Partial<OpenTerminalRequest>);
		expect(own).toMatchObject({ workflow: "loop-review", program: "codex", name: "loop-review" });
		expect(layout.sleepable([own.id])).toEqual({ [own.id]: null });
		const outcomes = layout.sleep([own.id]);
		expect(outcomes).toEqual([{ id: own.id, outcome: "asleep", tag: { worktree: `id:${worktree}`, index: 0 }, saved: { kind: "terminal", name: "loop-review", typed: { program: "codex", executable: "codex", conversation: FOUND }, asleep: true } }]);
	});

	test("a workflow's own agent still running at quit is saved as its agent typed, under its chip's name", async () => {
		const layout = start();
		await opened({ workflowAgent: { workflow: "loop-review" } } as Partial<OpenTerminalRequest>);
		layout.save();
		expect(await reopened()).toEqual([{ kind: "terminal", name: "loop-review", typed: { program: "codex", executable: "codex", conversation: FOUND } }]);
	});
});
