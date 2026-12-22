import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSessionLayout, sessionsFilePath, type SessionLayoutDependencies } from "../src/bun/session-layout";
import { createSessionSleep } from "../src/bun/session-sleep";
import type { RunningSession } from "../src/bun/terminals";
import type { Attention } from "../src/shared/attention";
import type { IdleCandidate } from "../src/shared/idle-sleep";
import type { ProgramStatus, StatusState } from "../src/shared/program-status";
import { SAVED_SESSIONS_PER_WORKTREE, type SavedSessions, buildSavedSessions, createSavedCarry, parseSavedSessions, serializeSavedSessions } from "../src/shared/saved-sessions";
import { SLEEP_REFUSALS, type SessionsSlept, lostMessage } from "../src/shared/sleep";
import type { ForegroundProcess } from "../src/shared/typed-agent";

const CLAUDE = "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a11";
const claudeSaved = { kind: "agent", agent: "Claude Code", conversation: CLAUDE } as const;

describe("sleep marks in the sessions file", () => {
	test("a slept session, its idle minutes, and a snoozed worktree are read back the same", () => {
		const saved: SavedSessions = { worktrees: { w: { shown: 0, snoozed: true, sessions: [{ ...claudeSaved, asleep: true, idle: 30 }, { kind: "terminal", asleep: true }] } } };
		expect(parseSavedSessions(serializeSavedSessions(saved))).toEqual({ ok: true, saved });
	});

	test("a file from before sleeping is read as it was", () => {
		const read = parseSavedSessions(JSON.stringify({ version: 1, worktrees: { w: { shown: 0, sessions: [claudeSaved] } } }));
		expect(read).toEqual({ ok: true, saved: { worktrees: { w: { shown: 0, sessions: [claudeSaved] } } } });
	});

	test("marks that cannot be trusted are dropped: idle only on a slept session, and only whole minutes up to a day", () => {
		const read = parseSavedSessions(JSON.stringify({ version: 1, worktrees: { w: { shown: 0, snoozed: "yes", sessions: [
			{ ...claudeSaved, asleep: "yes", idle: 30 },
			{ ...claudeSaved, idle: 30 },
			{ ...claudeSaved, asleep: true, idle: 0 },
			{ ...claudeSaved, asleep: true, idle: 1.5 },
			{ ...claudeSaved, asleep: true, idle: 1441 },
		] } } }));
		expect(read).toEqual({ ok: true, saved: { worktrees: { w: { shown: 0, sessions: [claudeSaved, claudeSaved, { ...claudeSaved, asleep: true }, { ...claudeSaved, asleep: true }, { ...claudeSaved, asleep: true }] } } } });
	});
});

describe("the carry of sessions put to sleep", () => {
	test("one put to sleep from a saved chip takes that chip's place again, so sleeping it again and again never fills the worktree", () => {
		const previous: SavedSessions = { worktrees: { w: { shown: 0, sessions: [{ kind: "terminal" }, claudeSaved] } } };
		const carry = createSavedCarry(previous);
		for (let round = 0; round < SAVED_SESSIONS_PER_WORKTREE + 5; round++) {
			carry.settle({ worktree: "w", index: 1 });
			expect(carry.put("w", { ...claudeSaved, asleep: true }, { worktree: "w", index: 1 })).toEqual({ worktree: "w", index: 1 });
		}
		expect(carry.pending().get("w")).toEqual([{ index: 0, session: { kind: "terminal" } }, { index: 1, session: { ...claudeSaved, asleep: true } }]);
		// What was handed to the window is never changed.
		expect(previous.worktrees.w!.sessions[1]).toEqual(claudeSaved);
	});

	test("one that never came from a saved chip is added, until the worktree has no room", () => {
		const carry = createSavedCarry(null);
		expect(carry.put("w", { kind: "terminal", asleep: true }, null)).toEqual({ worktree: "w", index: 0 });
		for (let index = 1; index < SAVED_SESSIONS_PER_WORKTREE; index++) carry.put("w", { kind: "terminal", asleep: true }, null);
		expect(carry.put("w", { kind: "terminal", asleep: true }, null)).toBeNull();
	});

	test("a closed chip's index is taken again, so closed slept chips never fill the worktree", () => {
		const carry = createSavedCarry(null);
		for (let round = 0; round < SAVED_SESSIONS_PER_WORKTREE + 5; round++) {
			const tag = carry.put("w", { kind: "terminal", asleep: true }, null);
			expect(tag).toEqual({ worktree: "w", index: 0 });
			carry.free(tag!);
		}
		expect(carry.pending().get("w") ?? []).toEqual([]);
	});

	test("a forgotten worktree's entries never come back when a session of a worktree made again at its folder sleeps", () => {
		const carry = createSavedCarry({ worktrees: { w: { shown: 0, sessions: [claudeSaved, { kind: "terminal" }] } } });
		carry.forget(["w"]);
		expect(carry.put("w", { kind: "terminal", asleep: true }, null)).toEqual({ worktree: "w", index: 0 });
		expect(buildSavedSessions([], {}, null, carry).worktrees.w!.sessions).toEqual([{ kind: "terminal", asleep: true }]);
	});

	test("room counts the indexes a set of sessions would take", () => {
		const carry = createSavedCarry({ worktrees: { w: { shown: 0, sessions: Array.from({ length: SAVED_SESSIONS_PER_WORKTREE - 1 }, () => ({ kind: "terminal" as const })) } } });
		expect(carry.room("w", [null])).toBe(true);
		expect(carry.room("w", [null, null])).toBe(false);
		expect(carry.room("w", [{ worktree: "w", index: 0 }, null])).toBe(true);
	});

	test("a move takes a worktree's carried sessions, snooze, and misses to its new id, at the same indexes (issue 530)", () => {
		const carry = createSavedCarry({ selected: "old", worktrees: { old: { shown: 1, snoozed: true, sessions: [claudeSaved, { kind: "terminal", asleep: true }] }, other: { shown: 0, sessions: [{ kind: "terminal" }] } } });
		carry.miss({ worktree: "old", index: 0 });
		const slept = carry.put("old", { kind: "terminal", asleep: true }, null);
		expect(carry.move("old", "new")).toBe(true);
		expect(slept).toEqual({ worktree: "old", index: 2 });
		expect(carry.pending().get("old")).toBeUndefined();
		expect(carry.pending().get("new")).toEqual([
			{ index: 0, session: { ...claudeSaved, missed: 1 } }, { index: 1, session: { kind: "terminal", asleep: true } }, { index: 2, session: { kind: "terminal", asleep: true } },
		]);
		expect([...carry.snoozed()]).toEqual(["new"]);
		const built = buildSavedSessions([], {}, null, carry);
		expect(Object.keys(built.worktrees).sort()).toEqual(["new", "other"]);
		expect(built).toMatchObject({ selected: "new", worktrees: { new: { shown: 1, snoozed: true } } });
		// One that opened again is not carried under its new id either.
		carry.settle({ worktree: "new", index: 1 });
		expect(carry.pending().get("new")!.map(entry => entry.index)).toEqual([0, 2]);
	});

	test("a move to a worktree that has sessions carried, or to itself, moves nothing", () => {
		const carry = createSavedCarry({ worktrees: { a: { shown: 0, sessions: [claudeSaved] }, b: { shown: 0, sessions: [{ kind: "terminal" }] } } });
		expect(carry.move("a", "b")).toBe(false);
		expect(carry.move("a", "a")).toBe(false);
		expect([...carry.pending().keys()].sort()).toEqual(["a", "b"]);
	});

	test("a snooze is read from the file, written at quit, and dropped when the window finds its worktree gone", () => {
		const carry = createSavedCarry({ worktrees: { a: { shown: 0, snoozed: true, sessions: [{ kind: "terminal", asleep: true }] }, b: { shown: 0, sessions: [{ kind: "terminal" }] } } });
		carry.snooze("b", true);
		expect([...carry.snoozed()].sort()).toEqual(["a", "b"]);
		expect(buildSavedSessions([], {}, null, carry).worktrees.b!.snoozed).toBe(true);
		carry.snooze("b", false);
		carry.forget(["a"]);
		expect([...carry.snoozed()]).toEqual([]);
		expect(buildSavedSessions([], {}, null, carry).worktrees.b!.snoozed).toBeUndefined();
	});
});

let root: string;
let live: RunningSession[];
beforeEach(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-sleep-")));
	live = [];
});
afterEach(() => {
	rmSync(root, { recursive: true, force: true });
});

function layout(overrides: Partial<SessionLayoutDependencies> = {}) {
	return createSessionLayout({ file: sessionsFilePath(join(root, "settings.json")), running: () => live, find: () => null, exists: () => true, warn: () => undefined, heldBack: { timers: { set: () => 0, clear: () => undefined } }, ...overrides });
}
const session = (id: string, worktree: string, more: Partial<RunningSession> = {}): RunningSession => ({
	id, worktree, path: `/r/${worktree}`, kind: "terminal", agent: null, resumable: null, conversation: null, startedAt: 10_000, name: null, restored: null, program: null, conversationFolder: null, pid: 0, typed: null, attempt: false, label: null, workflow: null, ...more,
});
const claude = (id: string, worktree: string, more: Partial<RunningSession> = {}) => session(id, worktree, { kind: "agent", agent: "Claude Code", resumable: "claude", program: "claude", conversation: CLAUDE, conversationFolder: "/home/a/.claude", ...more });
const aider = (id: string, worktree: string) => session(id, worktree, { kind: "agent", agent: "Aider" });

describe("putting sessions to sleep in the main process", () => {
	test("an agent with its conversation and a shell can sleep; an agent with no conversation it could come back to cannot", () => {
		live = [claude("c", "w"), session("t", "w"), aider("a", "w")];
		expect(layout().sleepable(["c", "t", "a", "gone"])).toEqual({ c: null, t: null, a: SLEEP_REFUSALS.conversation, gone: SLEEP_REFUSALS.notRunning });
	});

	test("a slept agent is kept as asleep, with its conversation, and saved at quit even when no file was read", async () => {
		live = [claude("c", "w"), session("t", "w")];
		const first = layout();
		const outcomes = first.sleep(["c"], { idle: 30 });
		expect(outcomes).toEqual([{ id: "c", outcome: "asleep", tag: { worktree: "w", index: 0 }, saved: { ...claudeSaved, asleep: true, idle: 30 } }]);
		live = [session("t", "w")];
		first.save();
		const next = layout();
		await next.load();
		expect(next.take()?.worktrees.w!.sessions).toEqual([{ ...claudeSaved, asleep: true, idle: 30 }, { kind: "terminal" }]);
	});

	test("a snooze puts none to sleep unless all can, and is saved with the worktree", async () => {
		live = [claude("c", "w"), aider("a", "w")];
		const first = layout();
		expect(first.sleep(["c", "a"], { snooze: "w" })).toEqual([
			{ id: "c", outcome: "kept", reason: SLEEP_REFUSALS.others },
			{ id: "a", outcome: "kept", reason: SLEEP_REFUSALS.conversation },
		]);
		live = [claude("c", "w")];
		expect(first.sleep(["c"], { snooze: "w" })[0]!.outcome).toBe("asleep");
		live = [];
		first.save();
		const next = layout();
		await next.load();
		expect(next.take()?.worktrees.w).toEqual({ shown: 0, snoozed: true, sessions: [{ ...claudeSaved, asleep: true }] });
	});

	test("a snooze with no room for every session puts none to sleep and does not snooze", async () => {
		live = Array.from({ length: SAVED_SESSIONS_PER_WORKTREE - 1 }, (_, index) => session(`old${index}`, "w"));
		const first = layout();
		for (const old of live) expect(first.sleep([old.id])[0]!.outcome).toBe("asleep");
		live = [claude("a", "w"), session("b", "w")];
		expect(first.sleep(["a", "b"], { snooze: "w" }).map(outcome => outcome.outcome)).toEqual(["kept", "kept"]);
		first.save();
		const next = layout();
		await next.load();
		expect(next.take()?.worktrees.w!.snoozed).toBeUndefined();
	});

	test("the timer never puts a shell to sleep", () => {
		live = [session("t", "w"), claude("c", "w")];
		expect(layout().sleep(["t", "c"], { idle: 30 }).map(outcome => [outcome.id, outcome.outcome])).toEqual([["t", "kept"], ["c", "asleep"]]);
	});

	test("after a move, the old id hands out nothing, and the save at quit keeps the sleeping sessions under the new id", async () => {
		live = [session("t", "old"), claude("c", "old")];
		const first = layout();
		const outcomes = first.sleep(["t", "c"], { snooze: "old" });
		expect(outcomes.every(outcome => outcome.outcome === "asleep")).toBe(true);
		live = [];
		expect(first.move("old", "new")).toBe(true);
		expect(first.move("new", "new")).toBe(false);
		expect(first.typedAt({ worktree: "old", index: 0 })).toBeNull();
		first.save();
		const next = layout();
		await next.load();
		const saved = next.take()!;
		expect(Object.keys(saved.worktrees)).toEqual(["new"]);
		expect(saved.worktrees.new).toEqual({ shown: 0, snoozed: true, sessions: [{ kind: "terminal", asleep: true }, { ...claudeSaved, asleep: true }] });
	});

	test("a session restored from the file sleeps back into its own entry", async () => {
		live = [claude("c", "w")];
		const first = layout();
		first.save();
		const second = layout();
		await second.load();
		second.take();
		live = [claude("c2", "w", { restored: { worktree: "w", index: 0 } })];
		second.restored({ worktree: "w", index: 0 }, "opened");
		expect(second.sleep(["c2"])[0]).toMatchObject({ outcome: "asleep", tag: { worktree: "w", index: 0 } });
	});
});

describe("the idle timer", () => {
	const attention: Attention = { visible: true, focused: true, selected: null, session: "shown" };
	const status = (state: StatusState): ProgramStatus => ({ state, kind: null, progress: null, app: null, message: null }) as unknown as ProgramStatus;
	const idle = (id: string, more: Partial<IdleCandidate> = {}): Omit<IdleCandidate, "onScreen"> => ({ id, running: true, status: status("idle"), children: [], lastActive: 0, ...more });

	function timer(activity: Omit<IdleCandidate, "onScreen">[], refuse: readonly string[] = [], minutes: 0 | 30 = 30) {
		const told: SessionsSlept[] = [];
		const closed: string[] = [];
		const asked: string[][] = [];
		const sleep = createSessionSleep({
			layout: {
				sleepable: () => ({}),
				lost: () => ({ slept: [], unknown: [] }),
				sleep: ids => (asked.push([...ids]), ids.map(id => refuse.includes(id) ? { id, outcome: "kept" as const, reason: SLEEP_REFUSALS.conversation } : { id, outcome: "asleep" as const, tag: { worktree: "w", index: 0 }, saved: { kind: "terminal" as const, asleep: true as const } })),
			},
			terminals: { close: async id => void closed.push(id), activity: () => activity },
			tell: slept => told.push(slept),
			idleMinutes: async () => minutes,
			attention: () => attention,
			now: () => 31 * 60_000,
		});
		return { sleep, told, closed, asked };
	}

	test("puts to sleep only sessions idle longer than the setting, not on screen, not busy, with a known status", async () => {
		const run = timer([idle("a"), idle("shown"), idle("busy", { status: status("working") }), idle("waits", { status: status("blocked") }), idle("fresh", { lastActive: 5 * 60_000 }), idle("unknown", { status: null }), idle("done", { status: status("done") })]);
		expect(await run.sleep.tick()).toEqual(["a", "done"]);
		expect(run.told).toEqual([{ slept: [{ id: "a", tag: { worktree: "w", index: 0 }, saved: { kind: "terminal", asleep: true } }, { id: "done", tag: { worktree: "w", index: 0 }, saved: { kind: "terminal", asleep: true } }], snoozed: null }]);
		expect(run.closed.sort()).toEqual(["a", "done"]);
	});

	test("a request from the window is read with care, and a snooze is told only when every session slept", async () => {
		const run = timer([], ["b"]);
		expect(await run.sleep.sleep({ sessions: ["a", 7, ""], snooze: "w" })).toMatchObject([{ id: "a", outcome: "asleep" }]);
		expect(run.told.at(-1)!.snoozed).toBe("w");
		await run.sleep.sleep({ sessions: ["a", "b"], snooze: "w" });
		expect(run.told.at(-1)!.snoozed).toBeNull();
		expect(await run.sleep.sleep(null)).toEqual([]);
		expect(run.asked.at(-1)).toEqual([]);
		expect(run.sleep.sleepable("x")).toEqual({});
	});

	test("does nothing set to Never", async () => {
		const run = timer([idle("a")], [], 0);
		expect(await run.sleep.tick()).toEqual([]);
		expect(run.asked).toEqual([]);
	});

	test("one that could not sleep is not tried again until it was active", async () => {
		const activity = [idle("a")];
		const run = timer(activity, ["a"]);
		await run.sleep.tick();
		await run.sleep.tick();
		expect(run.asked).toEqual([["a"]]);
		activity[0] = idle("a", { lastActive: 1 });
		await run.sleep.tick();
		expect(run.asked).toEqual([["a"], ["a"]]);
		expect(run.told).toEqual([]);
	});

	test("puts a typed agent woken from its chip to sleep, and leaves one whose conversation is not found until it is active again (issue 1195)", async () => {
		const LOST = "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a12";
		const typed = { program: "claude", row: null, executable: "claude" } as const;
		live = [session("woken", "w", { kind: "agent", pid: 1, typed, conversation: CLAUDE }), session("lost", "w", { kind: "agent", pid: 2, typed, conversation: LOST })];
		let reads = 0;
		const process = (pid: number, conversation: string): ForegroundProcess => ({ pid, parent: 0, argv: ["claude", "--resume", conversation], realPath: null, cwd: "/r/w", environment: { HOME: "/home/a" }, startedAt: 10_000, startTicks: "5" });
		const activity = [idle("woken"), idle("lost")];
		const told: SessionsSlept[] = [];
		const closed: string[] = [];
		const sleep = createSessionSleep({
			layout: layout({
				foreground: () => (reads += 1, new Map([[1, [process(1, CLAUDE)]], [2, [process(2, LOST)]]])),
				exists: (_store, id) => id === CLAUDE, environment: { HOME: "/home/a" }, home: "/home/a",
			}),
			terminals: { close: async id => void closed.push(id), activity: () => activity.filter(({ id }) => !closed.includes(id)) },
			tell: slept => told.push(slept), idleMinutes: async () => 30, attention: () => attention, now: () => 31 * 60_000,
		});
		expect(await sleep.tick()).toEqual(["woken"]);
		expect(closed).toEqual(["woken"]);
		expect(told.flatMap(({ slept }) => slept.map(({ saved }) => saved))).toEqual([{ kind: "terminal", typed: { program: "claude", executable: "claude", conversation: CLAUDE }, asleep: true, idle: 30 }]);
		expect(await sleep.tick()).toEqual([]);
		expect(reads).toBe(1);
		activity[1] = idle("lost", { lastActive: 1 });
		expect(await sleep.tick()).toEqual([]);
		expect(reads).toBe(2);
	});
});

describe("agents whose programs died (issue 953)", () => {
	const saved = { kind: "agent" as const, agent: "Claude Code", conversation: CLAUDE, asleep: true as const };
	function lostSleep(answer: { slept: { id: string; tag: { worktree: string; index: number }; saved: typeof saved }[]; unknown: string[] }) {
		const told: SessionsSlept[] = [];
		const closed: string[] = [];
		const sleep = createSessionSleep({
			layout: { sleepable: () => ({}), sleep: () => [], lost: () => answer },
			terminals: { close: async id => void closed.push(id), activity: () => [] },
			tell: slept => told.push(slept),
			idleMinutes: async () => 0,
			attention: () => ({ visible: true, focused: true, selected: null, session: null }),
		});
		return { sleep, told, closed };
	}

	test("those kept asleep are told with what happened and how many, at once, and closed by nobody here", () => {
		const { sleep, told, closed } = lostSleep({ slept: [{ id: "A", tag: { worktree: "w", index: 0 }, saved }], unknown: ["B"] });
		expect([...sleep.lost(["A", "B", "S"], "host")]).toEqual(["A"]);
		expect(told).toEqual([{ slept: [{ id: "A", tag: { worktree: "w", index: 0 }, saved }], snoozed: null, lost: { cause: "host", resumable: 1, unknown: 1 } }]);
		expect(closed).toEqual([]);
	});

	test("a host that went away with only agents whose conversations were not known still says so", () => {
		const { sleep, told } = lostSleep({ slept: [], unknown: ["B"] });
		expect(sleep.lost(["B"], "host").size).toBe(0);
		expect(told).toEqual([{ slept: [], snoozed: null, lost: { cause: "host", resumable: 0, unknown: 1 } }]);
	});

	test("one agent killed with no conversation known says nothing: it goes on as a shell with its own note", () => {
		const { sleep, told } = lostSleep({ slept: [], unknown: ["B"] });
		expect(sleep.lost(["B"], "killed").size).toBe(0);
		expect(told).toEqual([]);
	});

	test("the window's words say what happened and what can be resumed", () => {
		expect(lostMessage({ cause: "host", resumable: 3, unknown: 0 })).toBe("The session host stopped, so its sessions ended. 3 conversations can be resumed from their sleeping chips.");
		expect(lostMessage({ cause: "host", resumable: 1, unknown: 2 })).toBe("The session host stopped, so its sessions ended. 1 conversation can be resumed from its sleeping chip. The conversations of 2 agents were not known, so they cannot be resumed.");
		expect(lostMessage({ cause: "host", resumable: 0, unknown: 1 })).toBe("The session host stopped, so its sessions ended. The conversation of 1 agent was not known, so it cannot be resumed.");
		expect(lostMessage({ cause: "killed", resumable: 1, unknown: 0 })).toBe("An agent was killed, so its session ended. Its conversation can be resumed from its sleeping chip.");
	});
});
