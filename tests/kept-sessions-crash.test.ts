import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readForeground } from "../src/bun/foreground";
import { readToken } from "../src/bun/host-paths";
import { type HostClient, createHostClient, spawnHostProcess, stopHostAt } from "../src/bun/kept-sessions";
import { createSessionLayout, sessionsFilePath } from "../src/bun/session-layout";
import { createSessionSleep } from "../src/bun/session-sleep";
import { type TerminalSessions, createTerminalSessions } from "../src/bun/terminals";
import type { AgentSetting } from "../src/shared/agent";
import type { Repository } from "../src/shared/model";
import { parseSavedSessions } from "../src/shared/saved-sessions";
import type { SessionsSlept } from "../src/shared/sleep";
import { until } from "./support/runtime";

/**
 * The session host killed for real, with its agents (issue 953): an agent
 * started from the app and one typed into a Terminal chip in a subfolder,
 * both kept in the host, which is a process of its own as the app starts it.
 * The agents are a pretend `claude`, a shell script on the path. After the
 * kill each comes back as a sleeping chip in its conversation, told to the
 * window with what happened, and kept in the saved sessions.
 */

const TYPED = "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a11";

describe.skipIf(process.platform !== "linux")("a session host that is killed", () => {
	let folder: string;
	let worktree: string;
	let runs: TerminalSessions[];
	let clients: HostClient[];

	beforeEach(() => {
		folder = realpathSync(mkdtempSync("/tmp/tc-"));
		worktree = join(folder, "work");
		mkdirSync(join(worktree, "packages", "app"), { recursive: true });
		mkdirSync(join(folder, "bin"));
		// The pretend agent: it ignores its arguments and waits, as an agent waits for a prompt.
		writeFileSync(join(folder, "bin", "claude"), "#!/bin/sh\necho pretend-claude-ready\nsleep 600\n", { mode: 0o755 });
		runs = [];
		clients = [];
	});

	afterEach(async () => {
		for (const run of runs) run.killAll();
		for (const client of clients) client.detach();
		const token = readToken(join(folder, "token"));
		if (token !== null) await stopHostAt(join(folder, "h.sock"), token, 5000).catch(() => undefined);
		rmSync(folder, { recursive: true, force: true });
	});

	const listed = (): Repository => ({
		path: worktree, name: "work", available: true, failure: null, setup: "repository", fallbackBase: null,
		worktrees: [{
			id: "id:work", path: worktree, canonicalPath: worktree, branch: "main", head: null, primary: true, detached: false,
			locked: false, prunable: false, pathExists: true, changes: { kind: "known" as const, modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
		}],
	});

	/** The app's parts as src/bun/index.ts wires them: sessions in a real host process, the saved sessions, and putting to sleep. */
	function app() {
		const environment = { PATH: `${join(folder, "bin")}:${process.env.PATH}`, HOME: folder, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8" };
		const client = createHostClient({
			socketPath: join(folder, "h.sock"), tokenFile: join(folder, "token"), startupMilliseconds: 10_000,
			// Only PATH and HOME: no user manager is reached, so the test makes no systemd scope.
			spawnHost: path => spawnHostProcess(path, { PATH: environment.PATH, HOME: folder }, folder),
		});
		clients.push(client);
		const rows: AgentSetting[] = [{ name: "Claude Code", command: "claude" }];
		const told: SessionsSlept[] = [];
		const file = sessionsFilePath(join(folder, "settings.json"));
		const due: (() => void)[] = [];
		const layout = createSessionLayout({
			file, running: () => terminals.running(), endedAgents: () => terminals.endedAgents(), find: () => null,
			// The launched agent's conversation was written; the typed one is known by its process, as Claude Code's own file tells it.
			exists: () => true,
			byProcess: (_store, program) => program.cwd === join(worktree, "packages", "app") ? TYPED : null,
			foreground: (leaders, self, variables) => readForeground(leaders, variables, self),
			agents: () => rows, environment, home: folder, warn: () => undefined,
			heldBack: { timers: { set: run => (due.push(run), run), clear: () => undefined } },
		});
		const terminals: TerminalSessions = createTerminalSessions({
			findRepository: async () => listed(), onOutput: () => {}, onChange: () => layout.changed(),
			environment, host: client, keepSessions: async () => true, closeMilliseconds: 500, agents: async () => rows,
			asleepInstead: (ids, cause) => sleep.lost(ids, cause),
		});
		runs.push(terminals);
		const sleep = createSessionSleep({
			layout, terminals, tell: slept => told.push(slept), idleMinutes: async () => 0,
			attention: () => ({ visible: true, focused: true, selected: null, session: null }),
		});
		/** Run the held-back save now, as its timer would. */
		const saveNow = () => {
			for (const run of due.splice(0)) run();
		};
		return { client, terminals, layout, told, file, saveNow };
	}

	/** The process id of the host listening at the test's socket. */
	function hostPid(): number {
		const found = Bun.spawnSync(["pgrep", "-f", "--", `--socket ${join(folder, "h.sock")}`]).stdout.toString().trim().split("\n").filter(line => line !== "");
		expect(found.length).toBe(1);
		return Number(found[0]);
	}

	test("its agents, started from the app and typed in a subfolder, come back as sleeping chips in their conversations", async () => {
		const { terminals, layout, told, file, saveNow } = app();
		await layout.load();
		const launched = await terminals.open({ repository: worktree, worktree, cols: 80, rows: 24, agent: "Claude Code" });
		const shell = await terminals.open({ repository: worktree, worktree, cols: 80, rows: 24 });
		if (launched.outcome !== "opened" || shell.outcome !== "opened") throw new Error("not opened");
		expect(launched.session.kept).toBe(true);
		expect(shell.session.kept).toBe(true);
		terminals.write(shell.session.id, "cd packages/app && claude\n");
		expect(await until(() => (terminals.read(launched.session.id)?.data ?? "").includes("pretend-claude-ready") && (terminals.read(shell.session.id)?.data ?? "").includes("pretend-claude-ready"), 10_000)).toBe(true);
		const given = terminals.running().find(session => session.id === launched.session.id)!.conversation!;
		// The save while the app runs reads both agents, the typed one from its process.
		layout.changed();
		saveNow();
		const before = parseSavedSessions(readFileSync(file, "utf8"));
		if (!before.ok) throw new Error("not saved");
		expect(before.saved.worktrees["id:work"]!.sessions.map(({ kept: _kept, ...session }) => session)).toEqual([
			{ kind: "agent", agent: "Claude Code", conversation: given },
			{ kind: "terminal", typed: { program: "claude", row: "Claude Code", executable: "claude", conversation: TYPED, cwd: "packages/app" } },
		]);

		process.kill(hostPid(), "SIGKILL");
		expect(await until(() => told.length > 0, 10_000)).toBe(true);

		const asleep = [
			{ kind: "agent", agent: "Claude Code", conversation: given, asleep: true },
			{ kind: "terminal", typed: { program: "claude", row: "Claude Code", executable: "claude", conversation: TYPED, cwd: "packages/app" }, asleep: true },
		];
		expect(told).toEqual([{ slept: [
			{ id: launched.session.id, tag: { worktree: "id:work", index: 0 }, saved: asleep[0] },
			{ id: shell.session.id, tag: { worktree: "id:work", index: 1 }, saved: asleep[1] },
		], snoozed: null, lost: { cause: "host", resumable: 2, unknown: 0 } }] as unknown as SessionsSlept[]);
		// Forgotten here as sessions put to sleep are, so the next save keeps them only as sleeping chips.
		expect(terminals.list()).toEqual([]);
		saveNow();
		const after = parseSavedSessions(readFileSync(file, "utf8"));
		if (!after.ok) throw new Error("not saved");
		expect(after.saved.worktrees["id:work"]!.sessions).toEqual(asleep as never);
	}, 30_000);
});
