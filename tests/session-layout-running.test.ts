import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Timers } from "../src/bun/held-back";
import { createSessionLayout, sessionsFilePath, type SessionLayoutDependencies } from "../src/bun/session-layout";
import type { SessionsOwner } from "../src/bun/sessions-owner";
import type { RunningSession } from "../src/bun/terminals";
import { SAVED_SESSIONS_VERSION, type SavedSessions, parseSavedSessions, serializeSavedSessions } from "../src/shared/saved-sessions";
import { SLEEP_REFUSALS } from "../src/shared/sleep";

/**
 * The saved sessions written while the app runs, held back (issue 903), and
 * the copy of the app that owns them. Real files in a temporary folder; the
 * held-back timer is the test's, so nothing is written behind its back.
 */

const CLAUDE = "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a11";
const OTHER = "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a12";
const KEPT = "5d3e7c55-2a8b-4b1e-9a4f-0e6b7d8c9f10";

let root: string;
let file: string;
let live: RunningSession[];
let warnings: string[];
let due: (() => void)[];

beforeEach(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-running-")));
	file = sessionsFilePath(join(root, "settings.json"));
	live = [];
	warnings = [];
	due = [];
});
afterEach(() => {
	rmSync(root, { recursive: true, force: true });
});

/** Timers that run only when the test says so (`tick`). */
const timers: Timers = {
	set(run) {
		due.push(run);
		return run;
	},
	clear: handle => void (due = due.filter(run => run !== handle)),
};
/** Run the write that waits, if any. */
function tick(): void {
	const runs = due;
	due = [];
	for (const run of runs) run();
}

function layout(overrides: Partial<SessionLayoutDependencies> = {}) {
	return createSessionLayout({ file, running: () => live, find: () => null, warn: message => warnings.push(message), heldBack: { timers }, ...overrides });
}

const session = (id: string, worktree: string, more: Partial<RunningSession> = {}): RunningSession => ({
	id, worktree, path: `/r/${worktree}`, kind: "terminal", agent: null, resumable: null, conversation: null, startedAt: 10_000, name: null, restored: null, program: null, conversationFolder: null, pid: 0, typed: null, attempt: false, label: null, workflow: null, ...more,
});
const claude = (id: string, worktree: string, more: Partial<RunningSession> = {}) => session(id, worktree, { kind: "agent", agent: "Claude Code", resumable: "claude", program: "claude", conversation: CLAUDE, conversationFolder: "/home/a/.claude", ...more });

function onDisk(): SavedSessions | null {
	if (!existsSync(file)) return null;
	const read = parseSavedSessions(readFileSync(file, "utf8"));
	return read.ok ? read.saved : null;
}

/** Wait until a guest took over: the rest of the takeover runs at once after. */
async function tookOver(guest: { elsewhere(): boolean }): Promise<void> {
	const end = Date.now() + 2000;
	while (guest.elsewhere()) {
		if (Date.now() > end) throw new Error("the guest did not take over");
		await Bun.sleep(1);
	}
}

function seed(saved: SavedSessions): void {
	writeFileSync(file, serializeSavedSessions(saved));
}

/** A stand-in for the copy that owns the file: `claim` answers `owns`, and `free` acts out that copy quitting. */
function standInOwner(owns: boolean) {
	const listeners: (() => void)[] = [];
	let owned = owns;
	const owner: SessionsOwner = {
		claim: async () => owned,
		owns: () => owned,
		onOwned: listener => void listeners.push(listener),
		release: () => {
			owned = false;
		},
	};
	return {
		owner,
		free() {
			owned = true;
			for (const listener of listeners) listener();
		},
	};
}

describe("the saved sessions while the app runs", () => {
	test("a session that opens is written after the held-back wait, not at once", async () => {
		const running = layout();
		await running.load();
		live = [claude("1", "w1")];
		running.changed();
		expect(existsSync(file)).toBe(false);
		tick();
		expect(onDisk()).toEqual({ worktrees: { w1: { shown: 0, sessions: [{ kind: "agent", agent: "Claude Code", conversation: CLAUDE }] } } });
	});

	test("a burst of changes waits for one write", async () => {
		const running = layout();
		await running.load();
		for (let change = 0; change < 200; change += 1) {
			live = [session(`${change}`, "w1")];
			running.changed();
			running.attend({ visible: true, focused: true, selected: { repository: "/r", worktree: "/r/w1", id: "w1" }, session: `${change}` });
		}
		expect(due.length).toBe(1);
		tick();
		expect(onDisk()?.worktrees.w1?.sessions).toEqual([{ kind: "terminal" }]);
	});

	test("a change that leaves the file's text the same writes nothing", async () => {
		const running = layout();
		await running.load();
		live = [claude("1", "w1")];
		running.changed();
		tick();
		const before = statSync(file);
		rmSync(file);
		// A status flip of the agent: the session saves the same.
		running.changed();
		tick();
		expect(existsSync(file)).toBe(false);
		expect(before.size).toBeGreaterThan(0);
	});

	test("a session closed since is gone from the next write", async () => {
		const running = layout();
		await running.load();
		live = [session("1", "w1"), session("2", "w2")];
		running.changed();
		tick();
		live = [session("1", "w1")];
		running.changed();
		tick();
		expect(Object.keys(onDisk()!.worktrees)).toEqual(["w1"]);
	});

	test("nothing is written before the file was read, so its sessions are never dropped", () => {
		seed({ worktrees: { w0: { shown: 0, sessions: [{ kind: "terminal", name: "old" }] } } });
		const running = layout();
		live = [session("1", "w1")];
		running.changed();
		running.attend({ visible: true, focused: true, selected: { repository: "/r", worktree: "/r/w1", id: "w1" }, session: "1" });
		expect(due).toEqual([]);
	});

	test("the saved sessions not opened again yet are written with the running ones", async () => {
		seed({ worktrees: { w0: { shown: 0, sessions: [{ kind: "terminal", name: "old" }] } } });
		const running = layout();
		await running.load();
		live = [session("1", "w1")];
		running.changed();
		tick();
		expect(onDisk()!.worktrees).toEqual({ w1: { shown: 0, sessions: [{ kind: "terminal" }] }, w0: { shown: 0, sessions: [{ kind: "terminal", name: "old" }] } });
	});

	test("after the save at quit, sessions ending as the app quits never overwrite it", async () => {
		const running = layout();
		await running.load();
		live = [claude("1", "w1"), session("2", "w1")];
		running.changed();
		running.save();
		// The quit save took the write that waited.
		expect(due).toEqual([]);
		live = [];
		running.changed();
		tick();
		expect(onDisk()!.worktrees.w1!.sessions.length).toBe(2);
		// A quit that did not happen after all: what the quit ended is written out, and saving while running goes on.
		running.resume();
		tick();
		expect(onDisk()!.worktrees).toEqual({});
	});

	test("a session put to sleep is written once, asleep, while it still runs until it closes", async () => {
		const running = layout({ exists: () => true });
		await running.load();
		live = [claude("1", "w1")];
		const [outcome] = running.sleep(["1"]);
		expect(outcome?.outcome).toBe("asleep");
		// The write runs before the session closed.
		tick();
		expect(onDisk()!.worktrees.w1!.sessions).toEqual([{ kind: "agent", agent: "Claude Code", conversation: CLAUDE, asleep: true }]);
		live = [];
		running.changed();
		tick();
		expect(onDisk()!.worktrees.w1!.sessions).toEqual([{ kind: "agent", agent: "Claude Code", conversation: CLAUDE, asleep: true }]);
	});

	test("the file is never written after the app forgot it for uninstalling", async () => {
		const running = layout();
		await running.load();
		live = [session("1", "w1")];
		running.changed();
		running.discard();
		tick();
		running.changed();
		tick();
		expect(readdirSync(root)).toEqual([]);
	});
});

describe("two copies of the app running at once", () => {
	test("a guest opens none of the saved sessions, writes nothing, and puts nothing to sleep", async () => {
		seed({ worktrees: { w0: { shown: 0, sessions: [{ kind: "agent", agent: "Claude Code", conversation: CLAUDE }] } } });
		const before = readFileSync(file, "utf8");
		const { owner } = standInOwner(false);
		const guest = layout({ owner });
		await guest.load();
		expect(guest.elsewhere()).toBe(true);
		expect(guest.take()).toBeNull();
		live = [claude("1", "w1", { conversation: OTHER })];
		guest.changed();
		tick();
		guest.save();
		expect(readFileSync(file, "utf8")).toBe(before);
		expect(guest.sleep(["1"])).toEqual([{ id: "1", outcome: "kept", reason: SLEEP_REFUSALS.elsewhere }]);
		expect(guest.sleepable(["1"])).toEqual({ "1": SLEEP_REFUSALS.elsewhere });
		expect(warnings.length).toBe(1);
	});

	test("once the owner quits, the guest carries what it saved, hands it to the window, and saves its own sessions too", async () => {
		const { owner, free } = standInOwner(false);
		let handed = 0;
		const guest = layout({ owner, handedOver: () => handed++ });
		await guest.load();
		live = [claude("1", "w1", { conversation: OTHER })];
		guest.snooze("w1", true);
		// The owner saved at its quit.
		seed({ selected: "w0", worktrees: { w0: { shown: 0, sessions: [{ kind: "agent", agent: "Claude Code", conversation: CLAUDE }] } } });
		free();
		await tookOver(guest);
		expect(guest.elsewhere()).toBe(false);
		expect(handed).toBe(1);
		expect(guest.take()).toEqual({ selected: "w0", worktrees: { w0: { shown: 0, sessions: [{ kind: "agent", agent: "Claude Code", conversation: CLAUDE }] } } });
		tick();
		expect(onDisk()).toEqual({
			selected: "w0",
			worktrees: {
				w1: { shown: 0, snoozed: true, sessions: [{ kind: "agent", agent: "Claude Code", conversation: OTHER }] },
				w0: { shown: 0, sessions: [{ kind: "agent", agent: "Claude Code", conversation: CLAUDE }] },
			},
		});
	});

	test("a guest that took over keeps the pane layouts its window reported, and the owner's for the rest (issue 840)", async () => {
		const { owner, free } = standInOwner(false);
		const guest = layout({ owner });
		await guest.load();
		live = [session("1", "w1")];
		guest.panes("w1", { tree: { tabs: [{ session: "1" }], active: { session: "1" } } });
		seed({ worktrees: {
			w0: { shown: 0, sessions: [{ kind: "terminal" }, { kind: "terminal" }], panes: { tree: { axis: "row", sizes: [0.5, 0.5], children: [{ tabs: [1], active: 1 }, { tabs: [0], active: 0 }] } } },
			w1: { shown: 0, sessions: [{ kind: "terminal" }], panes: { tree: { tabs: [0], active: 0 } } },
		} });
		free();
		await tookOver(guest);
		tick();
		// w1: the owner's saved session first, then the guest's own, whose tab the guest's window reported.
		expect(onDisk()!.worktrees.w1!.panes).toEqual({ tree: { tabs: [1], active: 1 } });
		expect(onDisk()!.worktrees.w0!.panes).toEqual({ tree: { axis: "row", sizes: [0.5, 0.5], children: [{ tabs: [1], active: 1 }, { tabs: [0], active: 0 }] } });
	});

	test("a session the host kept that the guest took over already is not carried twice", async () => {
		const { owner, free } = standInOwner(false);
		let handed = 0;
		const guest = layout({ owner, handedOver: () => handed++ });
		await guest.load();
		live = [claude("1", "w1", { kept: KEPT })];
		seed({ worktrees: { w1: { shown: 0, sessions: [{ kind: "agent", agent: "Claude Code", conversation: CLAUDE, kept: KEPT }, { kind: "terminal", name: "server" }] } } });
		free();
		await tookOver(guest);
		// The saved answer leaves its worktree out, so no chip stands for the kept one; what sleeps there is told and listed (issue 1221).
		expect(handed).toBe(1);
		expect(guest.take()).toBeNull();
		expect(guest.asleep()).toEqual([{ worktree: "w1", snoozed: false, sessions: [{ index: 1, session: { kind: "terminal", name: "server" } }] }]);
		tick();
		// Once each: the carried one in its place, then the kept one this copy runs, which came from no saved index here.
		expect(onDisk()!.worktrees.w1!.sessions).toEqual([{ kind: "terminal", name: "server" }, { kind: "agent", agent: "Claude Code", conversation: CLAUDE, kept: KEPT }]);
	});

	test("a hand-over with one worktree held back hands over the rest and lists both (issue 1221)", async () => {
		const { owner, free } = standInOwner(false);
		let handed = 0;
		const guest = layout({ owner, handedOver: () => handed++ });
		await guest.load();
		live = [claude("1", "w1", { kept: KEPT })];
		seed({ worktrees: {
			w0: { shown: 0, sessions: [{ kind: "terminal", name: "docs" }] },
			w1: { shown: 0, sessions: [{ kind: "agent", agent: "Claude Code", conversation: CLAUDE, kept: KEPT }, { kind: "terminal", name: "server" }] },
		} });
		free();
		await tookOver(guest);
		expect(handed).toBe(1);
		expect(Object.keys(guest.take()!.worktrees)).toEqual(["w0"]);
		expect(guest.asleep().map(({ worktree, sessions }) => [worktree, sessions.map(({ index }) => index)])).toEqual([["w0", [0]], ["w1", [1]]]);
	});

	test("a kept agent the guest took over is matched by its conversation when the file has no id for it", async () => {
		const { owner, free } = standInOwner(false);
		const guest = layout({ owner });
		await guest.load();
		live = [claude("1", "w1", { kept: KEPT })];
		seed({ worktrees: { w1: { shown: 0, sessions: [{ kind: "agent", agent: "Claude Code", conversation: CLAUDE }] } } });
		free();
		await tookOver(guest);
		expect(guest.take()).toBeNull();
		tick();
		expect(onDisk()!.worktrees.w1!.sessions).toEqual([{ kind: "agent", agent: "Claude Code", conversation: CLAUDE, kept: KEPT }]);
	});

	test("an owner that ends while the guest quits is not taken over, unless the quit does not happen", async () => {
		const { owner, free } = standInOwner(false);
		let handed = 0;
		const guest = layout({ owner, handedOver: () => handed++ });
		await guest.load();
		seed({ worktrees: { w0: { shown: 0, sessions: [{ kind: "terminal", name: "theirs" }] } } });
		const before = readFileSync(file, "utf8");
		live = [session("1", "w1")];
		guest.save();
		free();
		await Bun.sleep(20);
		live = [];
		guest.changed();
		tick();
		expect(guest.elsewhere()).toBe(true);
		expect(handed).toBe(0);
		expect(readFileSync(file, "utf8")).toBe(before);
		// The quit did not happen: the takeover runs now.
		live = [session("1", "w1")];
		guest.resume();
		await tookOver(guest);
		expect(handed).toBe(1);
		tick();
		expect(Object.keys(onDisk()!.worktrees)).toEqual(["w1", "w0"]);
	});

	test("a guest that takes over a file of a newer version leaves it alone", async () => {
		const { owner, free } = standInOwner(false);
		const guest = layout({ owner });
		await guest.load();
		writeFileSync(file, JSON.stringify({ version: SAVED_SESSIONS_VERSION + 1, worktrees: {} }));
		const before = readFileSync(file, "utf8");
		free();
		await tookOver(guest);
		live = [session("1", "w1")];
		guest.changed();
		tick();
		guest.save();
		expect(readFileSync(file, "utf8")).toBe(before);
	});
});

describe("a kill between saves", () => {
	test("the session opened since the last clean quit comes back, as of the last held-back write", async () => {
		seed({ worktrees: { w0: { shown: 0, sessions: [{ kind: "terminal", name: "from the last clean quit" }] } } });
		const module = resolve(import.meta.dir, "../src/bun/session-layout.ts");
		// A copy of the app in its own process: it opens a session, writes it held back, then opens another, which waits a minute.
		const script = `
			const { existsSync, readFileSync } = require("node:fs");
			const { createSessionLayout } = require(${JSON.stringify(module)});
			const file = ${JSON.stringify(file)};
			const at = (id, worktree, more) => ({ id, worktree, path: "/r/" + worktree, kind: "terminal", agent: null, resumable: null, conversation: null, startedAt: 10000, name: null, restored: null, program: null, conversationFolder: null, pid: 0, typed: null, attempt: false, label: null, workflow: null, ...more });
			let live = [];
			const layout = createSessionLayout({ file, running: () => live, find: () => null, heldBack: { interval: 60000, settle: 10 } });
			await layout.load();
			const before = readFileSync(file, "utf8");
			live = [at("1", "w1", { kind: "agent", agent: "Claude Code", resumable: "claude", program: "claude", conversation: ${JSON.stringify(CLAUDE)}, conversationFolder: "/nowhere" })];
			layout.changed();
			while (readFileSync(file, "utf8") === before) await Bun.sleep(5);
			live = [...live, at("2", "w2", { name: "opened after the write" })];
			layout.changed();
			console.log("written");
			await Bun.sleep(60000);
		`;
		const child = Bun.spawn(["bun", "-e", script], { stdout: "pipe", stderr: "inherit" });
		const { value } = await child.stdout.getReader().read();
		expect(new TextDecoder().decode(value)).toContain("written");
		child.kill("SIGKILL");
		await child.exited;
		expect(child.signalCode).toBe("SIGKILL");
		const next = layout();
		await next.load();
		expect(next.take()).toEqual({
			worktrees: {
				w1: { shown: 0, sessions: [{ kind: "agent", agent: "Claude Code", conversation: CLAUDE }] },
				w0: { shown: 0, sessions: [{ kind: "terminal", name: "from the last clean quit" }] },
			},
		});
		// Nothing half written is left beside it.
		expect(readdirSync(root)).toEqual(["sessions.json"]);
	});
});
