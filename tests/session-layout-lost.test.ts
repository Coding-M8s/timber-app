import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Timers } from "../src/bun/held-back";
import { createSessionLayout, sessionsFilePath, type SessionLayoutDependencies } from "../src/bun/session-layout";
import type { SessionsOwner } from "../src/bun/sessions-owner";
import type { RunningSession } from "../src/bun/terminals";
import { type SavedSessions, parseSavedSessions } from "../src/shared/saved-sessions";
import type { ForegroundProcess } from "../src/shared/typed-agent";

/**
 * Agents whose programs died, by the session host going away or one killed
 * alone (issue 953): kept asleep from what the last save while they ran read,
 * since their processes cannot be read any more. Real files in a temporary
 * folder; the held-back timers are the test's.
 */

const CLAUDE = "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a11";
const CODEX = "01a17995-a303-7160-8d6d-d7587e0d5d50";
const HOME = "/home/a";

let root: string;
let file: string;
let live: RunningSession[];
let due: { run: () => void; milliseconds: number }[];

beforeEach(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-lost-")));
	file = sessionsFilePath(join(root, "settings.json"));
	live = [];
	due = [];
});
afterEach(() => {
	rmSync(root, { recursive: true, force: true });
});

const timers: Timers = {
	set(run, milliseconds) {
		const entry = { run, milliseconds };
		due.push(entry);
		return entry;
	},
	clear: handle => void (due = due.filter(entry => entry !== handle)),
};
/** Run the timers that wait, if any. */
function tick(): void {
	const runs = due;
	due = [];
	for (const { run } of runs) run();
}

const program = (pid: number, argv: string[], more: Partial<ForegroundProcess> = {}): ForegroundProcess => ({
	pid, parent: 0, argv, realPath: `/usr/bin/${argv[0]}`, cwd: "/r/w1", environment: { HOME }, startedAt: 20_000, startTicks: "500", ...more,
});

function layout(programs: Record<number, ForegroundProcess[]> = {}, overrides: Partial<SessionLayoutDependencies> = {}) {
	return createSessionLayout({
		file, running: () => live, find: () => null, warn: () => undefined, heldBack: { timers },
		foreground: () => new Map(Object.entries(programs).map(([pid, list]) => [Number(pid), list])),
		agents: () => [], environment: { HOME }, home: HOME,
		...overrides,
	});
}

const session = (id: string, worktree: string, more: Partial<RunningSession> = {}): RunningSession => ({
	id, worktree, path: `/r/${worktree}`, kind: "terminal", agent: null, resumable: null, conversation: null, startedAt: 10_000, name: null, restored: null, program: null, conversationFolder: null, pid: 0, typed: null, attempt: false, label: null, workflow: null, ...more,
});
const claude = (id: string, worktree: string, more: Partial<RunningSession> = {}) => session(id, worktree, { kind: "agent", agent: "Claude Code", resumable: "claude", program: "claude", conversation: CLAUDE, conversationFolder: `${HOME}/.claude`, ...more });
const codex = (id: string, worktree: string, more: Partial<RunningSession> = {}) => session(id, worktree, { kind: "agent", agent: "Codex", resumable: "codex", program: "codex", conversationFolder: `${HOME}/.codex`, ...more });

function onDisk(): SavedSessions | null {
	if (!existsSync(file)) return null;
	const read = parseSavedSessions(readFileSync(file, "utf8"));
	return read.ok ? read.saved : null;
}

/** A layout that loaded, with one save while running done for what runs now. */
async function running(programs: Record<number, ForegroundProcess[]> = {}, overrides: Partial<SessionLayoutDependencies> = {}) {
	const made = layout(programs, overrides);
	await made.load();
	made.changed();
	tick();
	return made;
}

describe("agents whose programs died are kept asleep (issue 953)", () => {
	test("an agent the last save found in its conversation is kept asleep, and stays in the file after it stopped running", async () => {
		live = [claude("A", "w1"), session("S", "w1")];
		const sessions = await running();
		expect(onDisk()?.worktrees.w1!.sessions).toEqual([{ kind: "agent", agent: "Claude Code", conversation: CLAUDE }, { kind: "terminal" }]);
		// The host went away: the processes are gone, but nothing has been read since.
		const lost = sessions.lost(["A", "S"]);
		expect(lost.slept).toEqual([{ id: "A", tag: { worktree: "w1", index: 0 }, saved: { kind: "agent", agent: "Claude Code", conversation: CLAUDE, asleep: true } }]);
		// The shell has nothing to come back to and is not an agent whose conversation is missing.
		expect(lost.unknown).toEqual([]);
		live = [];
		tick();
		expect(onDisk()?.worktrees.w1!.sessions).toEqual([{ kind: "agent", agent: "Claude Code", conversation: CLAUDE, asleep: true }]);
	});

	test("it sleeps under a name the person gave it after that save (issue 1151)", async () => {
		live = [claude("A", "w1")];
		const sessions = await running();
		live = [claude("A", "w1", { name: "Review" })];
		expect(sessions.lost(["A"]).slept.map(item => item.saved.name)).toEqual(["Review"]);
	});

	test("it is read from the last save, not from the processes, which are gone by then", async () => {
		live = [session("T", "w1", { pid: 100 })];
		let alive = true;
		const sessions = await running({}, {
			foreground: () => new Map(alive ? [[100, [program(101, ["claude"], { cwd: "/r/w1/packages/app" })]]] : []),
			byProcess: () => alive ? CLAUDE : null,
		});
		alive = false;
		const lost = sessions.lost(["T"]);
		expect(lost.slept.map(item => item.saved)).toEqual([{ kind: "terminal", typed: { program: "claude", executable: "claude", conversation: CLAUDE, cwd: "packages/app" }, asleep: true }]);
	});

	test("a typed agent the app started again is kept asleep, and counted as unknown when its conversation is not found (issue 1195)", async () => {
		live = [session("W", "w1", { kind: "agent", pid: 200, conversation: CLAUDE, typed: { program: "claude", row: null, executable: "claude" } })];
		const processes = { 200: [program(200, ["claude", "--resume", CLAUDE])] };
		expect((await running(processes)).lost(["W"])).toEqual({ slept: [{ id: "W", tag: { worktree: "w1", index: 0 }, saved: { kind: "terminal", typed: { program: "claude", executable: "claude", conversation: CLAUDE }, asleep: true } }], unknown: [] });
		expect((await running(processes, { exists: () => false })).lost(["W"])).toEqual({ slept: [], unknown: ["W"] });
	});

	test("an agent with no conversation known is listed as unknown and not kept", async () => {
		live = [codex("C", "w1")];
		const sessions = await running();
		expect(sessions.lost(["C"])).toEqual({ slept: [], unknown: ["C"] });
		live = [];
		// The session is forgotten, which is a change.
		sessions.changed();
		tick();
		expect(onDisk()?.worktrees.w1).toBeUndefined();
	});

	test("a Claude Code given an id it never wrote is kept asleep: it had no conversation yet, so nothing is lost", async () => {
		live = [claude("A", "w1")];
		const sessions = await running({}, { exists: () => false });
		expect(sessions.lost(["A"]).slept.map(item => item.saved)).toEqual([{ kind: "agent", agent: "Claude Code", asleep: true }]);
	});

	test("an agent never read by a save, or asked for twice, is not kept again: it counts as unknown", async () => {
		live = [claude("A", "w1")];
		const sessions = layout();
		await sessions.load();
		expect(sessions.lost(["A"])).toEqual({ slept: [], unknown: ["A"] });
		sessions.changed();
		tick();
		expect(sessions.lost(["A"]).slept.length).toBe(1);
		expect(sessions.lost(["A"])).toEqual({ slept: [], unknown: ["A"] });
	});

	test("a guest keeps nothing: the copy that owns the file would not know it", async () => {
		live = [claude("A", "w1")];
		const owner: SessionsOwner = { claim: async () => false, owns: () => false, onOwned: () => undefined, release: () => undefined };
		const sessions = layout({}, { owner });
		await sessions.load();
		sessions.changed();
		tick();
		expect(sessions.lost(["A"])).toEqual({ slept: [], unknown: [] });
	});

	test("nothing is kept while quitting: the save at quit wrote what ran", async () => {
		live = [claude("A", "w1")];
		const sessions = await running();
		sessions.save();
		expect(sessions.lost(["A"])).toEqual({ slept: [], unknown: [] });
	});

	test("while an agent's conversation is not found yet, the sessions are read again later, so a crash finds it once it is written", async () => {
		live = [codex("C", "w1")];
		let id: string | null = null;
		const sessions = await running({}, { find: () => id });
		// A read again waits, and only the slow one.
		expect(due.map(entry => entry.milliseconds)).toEqual([30_000]);
		id = CODEX;
		// The read again asks for a save, which runs on the next tick.
		tick();
		tick();
		expect(onDisk()?.worktrees.w1!.sessions).toEqual([{ kind: "agent", agent: "Codex", conversation: CODEX }]);
		expect(due).toEqual([]);
		expect(sessions.lost(["C"]).slept.map(item => item.saved)).toEqual([{ kind: "agent", agent: "Codex", conversation: CODEX, asleep: true }]);
	});

	test("a workflow's own agent Timber gave an id is read again until it writes it, then saved as typed in it (issue 1043)", async () => {
		live = [session("W", "w1", { kind: "agent", pid: 300, workflow: "implement", name: "implement", program: "claude", resumable: "claude", conversation: CLAUDE, conversationFolder: `${HOME}/.claude` })];
		let written = false;
		const sessions = await running({ 300: [program(300, ["claude", "--session-id", CLAUDE, "/implement ABU-1162"])] }, { exists: () => written });
		expect(onDisk()?.worktrees.w1?.sessions ?? []).toEqual([]);
		expect(due.map(entry => entry.milliseconds)).toEqual([30_000]);
		written = true;
		tick();
		tick();
		expect(onDisk()?.worktrees.w1!.sessions).toEqual([{ kind: "terminal", name: "implement", typed: { program: "claude", executable: "claude", conversation: CLAUDE } }]);
		expect(sessions.lost(["W"]).slept).toHaveLength(1);
	});
});

describe("the account an agent comes back on (issue 953)", () => {
	test("a typed Codex whose wrapper set its own CODEX_HOME comes back with that folder", async () => {
		live = [session("T", "w1", { pid: 100 })];
		const sessions = await running({ 100: [program(101, ["codex", "resume", CODEX], { environment: { HOME, CODEX_HOME: "/home/a/codex-work" } })] });
		expect(sessions.lost(["T"]).slept.map(item => item.saved)).toEqual([{ kind: "terminal", typed: { program: "codex", executable: "codex", conversation: CODEX, folder: "/home/a/codex-work" }, asleep: true }]);
	});

	test("a typed Claude Code whose alias set its own CLAUDE_CONFIG_DIR comes back with that folder", async () => {
		live = [session("T", "w1", { pid: 100 })];
		const sessions = await running({ 100: [program(101, ["claude"], { environment: { HOME, CLAUDE_CONFIG_DIR: "/home/a/personal" } })] }, { byProcess: () => CLAUDE });
		expect(sessions.lost(["T"]).slept.map(item => item.saved)).toEqual([{ kind: "terminal", typed: { program: "claude", executable: "claude", conversation: CLAUDE, folder: "/home/a/personal" }, asleep: true }]);
	});

	test("a Codex started from its Settings row comes back as that row, whose config folder it starts with again", async () => {
		live = [codex("C", "w1", { agent: "Codex work", conversation: CODEX, conversationFolder: "/home/a/codex-work" })];
		const sessions = await running();
		expect(sessions.lost(["C"]).slept.map(item => item.saved)).toEqual([{ kind: "agent", agent: "Codex work", conversation: CODEX, asleep: true }]);
	});
});

describe("an agent typed in a subfolder of the worktree (issue 953)", () => {
	test("is saved with the subfolder it runs in, and the file holds no full path", async () => {
		live = [session("T", "w1", { pid: 100 })];
		const sessions = layout({ 100: [program(101, ["claude"], { cwd: "/r/w1/packages/app" })] }, { byProcess: () => CLAUDE });
		await sessions.load();
		sessions.save();
		expect(onDisk()?.worktrees.w1!.sessions).toEqual([{ kind: "terminal", typed: { program: "claude", executable: "claude", conversation: CLAUDE, cwd: "packages/app" } }]);
		expect(readFileSync(file, "utf8")).not.toContain("/r/w1");
	});

	test("can be put to sleep, where before it could not", async () => {
		live = [session("T", "w1", { pid: 100 })];
		const sessions = layout({ 100: [program(101, ["claude"], { cwd: "/r/w1/src" })] }, { byProcess: () => CLAUDE });
		await sessions.load();
		expect(sessions.sleepable(["T"])).toEqual({ T: null });
	});

	test("one outside the worktree, even beside it, is still a shell", async () => {
		live = [session("T", "w1", { pid: 100 })];
		const sessions = layout({ 100: [program(101, ["claude"], { cwd: "/r/w1-other" })] }, { byProcess: () => CLAUDE });
		await sessions.load();
		sessions.save();
		expect(onDisk()?.worktrees.w1!.sessions).toEqual([{ kind: "terminal" }]);
	});
});

describe("reading again while a conversation is not found (issue 953)", () => {
	test("stops after twenty reads in a row for the same sessions, as for a program in front that is no agent", async () => {
		live = [codex("C", "w1")];
		await running();
		let reads = 1;
		while (due.some(entry => entry.milliseconds === 30_000)) {
			tick();
			tick();
			reads += 1;
			if (reads > 50) break;
		}
		expect(reads).toBe(21);
	});

	test("is not asked for an agent with no way back, or a plain shell", async () => {
		live = [session("S", "w1"), session("X", "w1", { kind: "agent", agent: "Aider" })];
		await running();
		expect(due).toEqual([]);
	});

	test("leaves no timer after the save at quit", async () => {
		live = [codex("C", "w1")];
		const sessions = layout();
		await sessions.load();
		sessions.save();
		expect(due).toEqual([]);
	});

	test("an agent started after the last save is counted as unknown when its host goes away", async () => {
		const sessions = await running();
		live = [claude("A", "w1"), session("S", "w1")];
		expect(sessions.lost(["A", "S"])).toEqual({ slept: [], unknown: ["A"] });
	});
});
