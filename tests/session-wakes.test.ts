import { describe, expect, test } from "bun:test";
import type { OpenRefusal } from "../src/shared/open-request";
import type { SavedSession } from "../src/shared/saved-sessions";
import { CLOSED_MEANWHILE, NOT_ASLEEP, PICK_HOLD_MS, PICK_RUNS, type SavedEntry, WAKE_CHANGED, createSessionWakes } from "../src/shared/session-wakes";
import type { StartPreview } from "../src/shared/sleeping-sessions";
import type { OpenTerminalRequest, OpenTerminalResult, TerminalSession } from "../src/shared/terminal";

/*
 * The one way a saved session starts again, for the window and the phones (issue 1164, src/shared/session-wakes.ts),
 * over pretend saved sessions and terminals whose starts the test holds.
 */

const PLACE = { repository: "/r", worktree: "/r/feat" };
const WINNER = { sessions: ["s0"], snooze: "w1", attempts: true };
const TAG = { worktree: "w1", index: 0 };
const CLAUDE: SavedSession = { kind: "agent", agent: "Claude Code", conversation: "11111111-1111-4111-8111-111111111111" };
const START: StartPreview = { command: "claude --resume 1", program: "claude", loss: null, identity: "claude 1" };
const restore: OpenTerminalRequest = { ...PLACE, cols: 80, rows: 24, agent: "Claude Code", restore: TAG };

function desktop(sessions: SavedSession[] = [CLAUDE], snoozed = false) {
	const entries = new Map<number, SavedEntry>(sessions.map((session, index) => [index, { index, session, snoozed }]));
	const told: unknown[] = [];
	const running: TerminalSession[] = [{ id: "s0", repository: "/r", worktree: "w1", state: { kind: "running" }, restored: null } as unknown as TerminalSession];
	const state = {
		entries, told, running, starts: 0, now: 0, closed: [] as string[],
		start: START as StartPreview,
		refusal: null as OpenRefusal | null,
		/** The indexes whose look throws, and whether the repository could not be read. */
		broken: new Set<number>(),
		unread: false,
		/** What a start waits for between its look and its gate. */
		held: Promise.resolve() as Promise<void>,
		/** What a start waits for once its gate let it through. */
		spawning: Promise.resolve() as Promise<void>,
		outcome: null as OpenTerminalResult | null,
	};
	const wakes = createSessionWakes({
		saved: {
			sleepingIn: worktree => worktree === "w1" ? [...entries.values()] : [],
			restored(tag, outcome) {
				told.push([tag, outcome]);
				if (outcome === "opened") entries.delete((tag as { index: number }).index);
			},
			giveBack: tag => void told.push(["back", tag]),
			snooze: (worktree, on) => void told.push(["snooze", worktree, on]),
		},
		terminals: {
			list: () => running,
			close: async id => {
				state.closed.push(id);
				running.splice(running.findIndex(session => session.id === id), 1);
			},
		},
		async start(request, gate) {
			state.starts += 1;
			await state.held;
			const refused = gate?.(state.start) ?? null;
			if (refused !== null) return { outcome: "failed", message: refused };
			await state.spawning;
			if (state.outcome !== null) return state.outcome;
			const session = { id: `s${state.starts}`, worktree: "w1", state: { kind: "running" }, restored: request.restore } as TerminalSession;
			running.push(session);
			return { outcome: "opened", session };
		},
		preview: async request => {
			if (state.broken.has(request.restore!.index)) throw new Error("The settings could not be read.");
			return state.refusal ?? { ok: true, start: state.start };
		},
		find: async ({ worktree }) => state.unread ? { ok: false, message: "Git cannot read the repository.", unread: true }
			: worktree === PLACE.worktree ? { ok: true, worktree: { id: "w1" } } : { ok: false, message: "Not listed." },
		digest: text => text,
		now: () => state.now,
	});
	const keyOf = async (index = 0) => (await wakes.list(PLACE)).find(session => session.index === index)!.key;
	const wake = async (key: string, whyGone: () => string | null = () => null) => wakes.wake({ ...PLACE, index: 0, key }, whyGone);
	return { state, wakes, keyOf, wake };
}

describe("the list of sleeping sessions", () => {
	test("says what the chip says, with the agent, its command, and what Start does", async () => {
		const { wakes, state } = desktop([{ ...CLAUDE, name: "Docs" }]);
		expect(await wakes.list(PLACE)).toEqual([{
			index: 0, key: expect.any(String), name: "Docs", agent: "Claude Code", program: "claude", what: "Claude Code, back in its conversation",
			note: "Start opens it again. What it printed last time is not kept.", lost: false, command: "claude --resume 1", problem: null,
		}]);
		expect([state.starts, state.told]).toEqual([0, []]);
		expect(await wakes.list({ ...PLACE, worktree: "/elsewhere" })).toEqual([]);
	});

	test("one that cannot be looked at says why in its own row, and a repository that cannot be read is no empty list (issue 1221)", async () => {
		const { wakes, state } = desktop([CLAUDE, { kind: "terminal" }]);
		state.broken.add(0);
		expect((await wakes.list(PLACE)).map(({ index, problem, command }) => [index, problem, command])).toEqual([[0, "The settings could not be read.", null], [1, null, "claude --resume 1"]]);
		state.unread = true;
		await expect(wakes.list(PLACE)).rejects.toThrow("Git cannot read the repository.");
	});

	test("an agent whose conversation is gone says so in the desktop's words, and never that it comes back in it", async () => {
		const { wakes, state } = desktop([{ ...CLAUDE, asleep: true }]);
		state.start = { ...START, loss: "lost" };
		expect((await wakes.list(PLACE))[0]).toMatchObject({ what: "Claude Code, in a new conversation", note: "The saved conversation was not found, so Claude Code started fresh.", lost: true });
	});

	test("an agent typed into a terminal is named, and says when only a shell would open", async () => {
		const typed: SavedSession = { kind: "terminal", typed: { program: "claude", executable: "claude", conversation: "11111111-1111-4111-8111-111111111111" } };
		const { wakes, state } = desktop([typed]);
		expect((await wakes.list(PLACE))[0]).toMatchObject({ name: "Terminal", agent: "Claude Code", program: "claude" });
		state.start = { ...START, program: null, loss: "shell" };
		expect((await wakes.list(PLACE))[0]).toMatchObject({ agent: "Claude Code", note: "Claude Code could not go back to its conversation, so this is a shell." });
	});

	test("one that cannot start says why and shows no command, and one in a snoozed worktree says it sleeps", async () => {
		const { wakes, state } = desktop([CLAUDE], true);
		state.refusal = { ok: false, result: { outcome: "not-configured", message: "No such agent." } };
		expect((await wakes.list(PLACE))[0]).toMatchObject({ command: null, problem: "No such agent.", note: expect.stringContaining("Asleep to free memory.") });
	});

	test("its key stays while only its misses change, and is another for another command, folder, or session", async () => {
		const { keyOf, state } = desktop();
		const key = await keyOf();
		state.entries.set(0, { index: 0, session: { ...CLAUDE, missed: 1 }, snoozed: false });
		expect(await keyOf()).toBe(key);
		state.start = { ...START, identity: "claude 1 elsewhere" };
		expect(await keyOf()).not.toBe(key);
		state.start = START;
		state.entries.set(0, { index: 0, session: { ...CLAUDE, name: "Other" }, snoozed: false });
		expect(await keyOf()).not.toBe(key);
	});
});

describe("waking a session", () => {
	test("starts it, tells the saved sessions, and wakes its worktree; a second tap is answered the same session", async () => {
		const { state, keyOf, wake } = desktop([CLAUDE], true);
		const key = await keyOf();
		const [first, second] = await Promise.all([wake(key), wake(key)]);
		expect(first).toMatchObject({ outcome: "opened", session: { id: "s1" } });
		expect(second).toMatchObject({ outcome: "opened", session: { id: "s1" } });
		expect(await wake(key)).toMatchObject({ outcome: "opened", session: { id: "s1" } });
		expect(state.starts).toBe(1);
		expect(state.told).toContainEqual([TAG, "opened"]);
		expect(state.told).toContainEqual(["snooze", "w1", false]);
	});

	test("the window's Start and a phone's at the same moment start it once", async () => {
		const { state, wakes, keyOf, wake } = desktop();
		const key = await keyOf();
		const [window, phone] = await Promise.all([wakes.open(restore), wake(key)]);
		expect([window, phone]).toMatchObject([{ session: { id: "s1" } }, { session: { id: "s1" } }]);
		expect(state.starts).toBe(1);
	});

	test("a command that changed since it was shown starts nothing, also when it changes while the start waits", async () => {
		const { state, keyOf, wake } = desktop();
		const key = await keyOf();
		const held = Promise.withResolvers<void>();
		state.held = held.promise;
		const waiting = wake(key);
		state.start = { ...START, identity: "claude 2" };
		held.resolve();
		expect(await waiting).toEqual({ outcome: "failed", message: WAKE_CHANGED });
		expect(await wake("0")).toEqual({ outcome: "failed", message: WAKE_CHANGED });
		expect(state.running).toEqual([expect.objectContaining({ id: "s0" })]);
		// A start called off is no miss of the saved session, and a typed agent it took is given back.
		expect(state.told).toEqual([["back", TAG], ["back", TAG]]);
	});

	test("a phone removed while its start waits starts nothing, and the window that waited for it starts its own", async () => {
		const { state, wakes, keyOf, wake } = desktop();
		const key = await keyOf();
		const held = Promise.withResolvers<void>();
		state.held = held.promise;
		let gone: string | null = null;
		const phone = wake(key, () => gone);
		while (state.starts === 0) await Promise.resolve();
		const window = wakes.open(restore);
		gone = "This phone is not connected.";
		held.resolve();
		expect(await phone).toEqual({ outcome: "failed", message: "This phone is not connected." });
		expect(await window).toMatchObject({ outcome: "opened", session: { id: "s2" } });
		expect(await wake(key, () => "Off now.")).toEqual({ outcome: "failed", message: "Off now." });
	});

	test("a chip closed on the desktop while it starts leaves no session, and the one asleep in its place stays asleep", async () => {
		const { state, keyOf, wake } = desktop();
		const key = await keyOf();
		const spawning = Promise.withResolvers<void>();
		state.spawning = spawning.promise;
		const waking = wake(key);
		while (state.starts === 0) await Promise.resolve();
		await state.held;
		const other: SavedEntry = { index: 0, session: { kind: "terminal", name: "Another" }, snoozed: false };
		state.entries.set(0, other);
		spawning.resolve();
		const ended = await waking;
		expect([CLOSED_MEANWHILE, NOT_ASLEEP]).toContain((ended as { message: string }).message);
		expect(state.running).toEqual([expect.objectContaining({ id: "s0" })]);
		expect(state.entries.get(0)).toBe(other);
		expect(state.told.filter(each => (each as unknown[])[1] === "opened")).toEqual([]);
	});

	test("one that sleeps no more and does not run, one that cannot start, and an unlisted worktree start nothing", async () => {
		const { state, wakes, keyOf, wake } = desktop();
		const key = await keyOf();
		state.refusal = { ok: false, result: { outcome: "not-configured", message: "No such agent." } };
		expect(await wake(key)).toEqual({ outcome: "not-configured", message: "No such agent." });
		state.entries.clear();
		expect(await wake(key)).toEqual({ outcome: "failed", message: NOT_ASLEEP });
		expect(await wakes.wake({ ...PLACE, worktree: "/elsewhere", index: 0, key }, () => null)).toEqual({ outcome: "not-listed", message: "Not listed." });
		expect([state.starts, state.told]).toEqual([0, []]);
	});

	test("a start that failed counts as a miss, and can be tried again with the same key", async () => {
		const { state, keyOf, wake } = desktop();
		const key = await keyOf();
		state.outcome = { outcome: "failed", message: "no pty" };
		expect(await wake(key)).toEqual({ outcome: "failed", message: "no pty" });
		expect(state.told).toEqual([[TAG, "failed"]]);
		state.outcome = null;
		expect(await wake(key)).toMatchObject({ outcome: "opened" });
	});

	test("none starts from when a pick puts its winner to sleep until the pick ran, or when a session stayed awake", async () => {
		const { wakes, keyOf, wake } = desktop();
		const key = await keyOf();
		const refused = { outcome: "failed", message: PICK_RUNS } as const;
		await wakes.sleeping(WINNER, async () => [{ id: "s0", outcome: "kept", reason: "busy" }]);
		expect(await wake("0")).toEqual({ outcome: "failed", message: WAKE_CHANGED });
		await wakes.sleeping({ sessions: ["s0"], snooze: "w1" }, async () => []);
		expect(await wake("0")).toEqual({ outcome: "failed", message: WAKE_CHANGED });
		await wakes.sleeping(WINNER, async () => []);
		await wakes.duringPick("/other", async () => {});
		expect(await wake(key)).toEqual(refused);
		await wakes.duringPick("/r", async () => expect(await wake(key)).toEqual(refused));
		await wakes.duringPick("/other", async () => expect(await wake(key)).toMatchObject({ outcome: "opened" }));
	});

	test("a winner put to sleep for a pick that never begins can wake again after a while", async () => {
		const { state, wakes, keyOf, wake } = desktop();
		const key = await keyOf();
		await wakes.sleeping(WINNER, async () => []);
		state.now = PICK_HOLD_MS - 1;
		expect(await wake(key)).toEqual({ outcome: "failed", message: PICK_RUNS });
		state.now = PICK_HOLD_MS;
		expect(await wake(key)).toMatchObject({ outcome: "opened" });
	});

	test("a plan asked with a session that another started, or that runs, is refused rather than dropped (issue 1229)", async () => {
		const { state, wakes } = desktop();
		const planned: OpenTerminalRequest = { ...restore, orchestrator: { plan: { issues: [], goal: "Ship it" } } };
		const refused = { outcome: "failed", message: expect.stringContaining("the plan was not sent") };
		const [, joined] = await Promise.all([wakes.open(restore), wakes.open(planned)]);
		expect(joined).toMatchObject(refused);
		expect(await wakes.open(planned)).toMatchObject(refused);
		// With no plan, the running session is the answer, as before.
		expect(await wakes.open({ ...restore, orchestrator: {} })).toMatchObject({ outcome: "opened" });
		expect(state.starts).toBe(1);
	});

	test("the window still starts a chip whose saved session was dropped, and a session with no tag passes through", async () => {
		const { state, wakes } = desktop([]);
		expect(await wakes.open(restore)).toMatchObject({ outcome: "opened" });
		expect(await wakes.open({ ...PLACE, cols: 80, rows: 24 })).toMatchObject({ outcome: "opened" });
		expect(state.starts).toBe(2);
	});
});

describe("a start with no saved session", () => {
	test("is asked the gate it was given, right before its program starts", async () => {
		const { state, wakes } = desktop();
		const { restore: _, ...plain } = restore;
		expect(await wakes.open(plain, () => "Not now.")).toEqual({ outcome: "failed", message: "Not now." });
		expect(state.running.map(session => session.id)).toEqual(["s0"]);
	});
});
