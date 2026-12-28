import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { type MockEngine, createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { type MockSessionStorage, memorySessionStorage } from "../src/mainview/engine/mock-session-storage";
import { BUSY_NOTE, sleepMenuItem, snoozeEntry } from "../src/mainview/sleep-format";
import { asleepNote, sleepingChipName } from "../src/shared/sleeping-sessions";
import { describeAttemptSession, offersAttemptAgent } from "../src/mainview/arena-format";
import { type SavedChip, chipsOf, isSnoozed, sessionsOf, shownChip, sleepsAnAgent, withSleptSessions } from "../src/mainview/store/state";
import { createAppStore } from "../src/mainview/store/store";
import { parseSavedSessions } from "../src/shared/saved-sessions";
import type { TerminalSession } from "../src/shared/terminal";

const settle = async (rounds = 8) => {
	for (let round = 0; round < rounds; round += 1) await Bun.sleep(0);
};
async function until(check: () => boolean, milliseconds = 1000): Promise<void> {
	const end = Date.now() + milliseconds;
	while (!check() && Date.now() < end) await Bun.sleep(1);
	if (!check()) throw new Error("did not happen in time");
}

const TIMBER = "/work/timber";
const FEATURE = "/work/timber-worktrees/feat-github-issue-lookup";
const timberRepository = sampleRepositories[0]!;
const featureId = timberRepository.worktrees.find(worktree => worktree.path === FEATURE)!.id;
const primaryId = timberRepository.worktrees.find(worktree => worktree.path === TIMBER)!.id;
type Store = ReturnType<typeof createAppStore>;

function run(storage: MockSessionStorage) {
	const engine = createMockEngine(sampleRepositories, undefined, { savedSessions: storage });
	const store = createAppStore(engine, () => () => {});
	store.start();
	return { engine, store };
}
const open = (store: Store, worktree: string, agent?: string) => store.openTerminal({ repository: TIMBER, worktree, cols: 80, rows: 24, ...(agent ? { agent } : {}) });
const quit = async (engine: MockEngine, store: Store) => {
	if (!engine.requestQuit()) await store.confirmQuit();
};
const chips = (store: Store, worktree: string) => chipsOf(store.getState(), worktree).map(chip => chip.kind === "session" ? [chip.session.name, chip.session.state.kind] : ["sleeping", sleepingChipName(chip.chip.saved)]);

/** FEATURE with a terminal and Claude Code, Claude Code shown and selected. */
async function started(storage = memorySessionStorage()) {
	const { engine, store } = run(storage);
	await settle();
	store.select(featureId);
	await open(store, FEATURE);
	await open(store, FEATURE, "Claude Code");
	await settle();
	const [terminal, claude] = sessionsOf(store.getState(), featureId);
	store.showSession(claude!.id);
	return { engine, store, storage, terminal: terminal!, claude: claude! };
}

describe("putting a session to sleep", () => {
	test("its chip sleeps in its place, stays shown, and stays asleep when shown again; Start brings back the same conversation", async () => {
		const { engine, store, claude } = await started();
		const conversation = engine.conversationOf(claude.id);
		await store.sleepSession(claude.id);
		await settle();
		expect(chips(store, featureId)).toEqual([["Terminal", "running"], ["sleeping", "Claude Code"]]);
		const shown = shownChip(store.getState(), featureId)!;
		expect(shown.kind).toBe("sleeping");
		const chip = (shown as { chip: SavedChip }).chip;
		expect(chip.saved.asleep).toBe(true);
		store.showSession(sessionsOf(store.getState(), featureId)[0]!.id);
		store.showSession(chip.id);
		await settle();
		expect(sessionsOf(store.getState(), featureId)).toHaveLength(1);
		await store.startSavedChip(chip.id);
		await until(() => sessionsOf(store.getState(), featureId).length === 2);
		expect(chips(store, featureId)).toEqual([["Terminal", "running"], ["Claude Code", "running"]]);
		const woken = sessionsOf(store.getState(), featureId)[1]!;
		expect(engine.conversationOf(woken.id)).toBe(conversation);
	});

	test("one that could not sleep keeps running, says why in its pane, and Sleep is off with the reason", async () => {
		const { engine, store, claude } = await started();
		engine.sleepSessions = async request => request.sessions.map(id => ({ id, outcome: "kept" as const, reason: "No." }));
		await store.sleepSession(claude.id);
		expect(sessionsOf(store.getState(), featureId)).toHaveLength(2);
		expect(store.getState().terminalProblem?.message).toBe("Claude Code was not put to sleep: No.");
		expect(store.getState().sleepRefusals[claude.id]).toBe("No.");
	});

	test("asking whether sessions can sleep keeps each answer, and asks again at most every 10 seconds unless a menu opens", async () => {
		const { engine, store, claude, terminal } = await started();
		const asked: string[][] = [];
		engine.sleepable = async ids => (asked.push([...ids]), Object.fromEntries(ids.map(id => [id, id === terminal.id ? "No." : null])));
		await store.checkSleepable([claude.id, terminal.id]);
		expect(store.getState().sleepRefusals).toEqual({ [terminal.id]: "No." });
		await store.checkSleepable([claude.id], false);
		await store.checkSleepable([], true);
		expect(asked).toHaveLength(1);
		engine.sleepable = async () => {
			throw new Error("gone");
		};
		await store.checkSleepable([terminal.id]);
		expect(store.getState().sleepRefusals).toEqual({ [terminal.id]: "No." });
	});

	test("a slept chip stays asleep after a restart until Start", async () => {
		const first = await started();
		await first.store.sleepSession(first.claude.id);
		await settle();
		await quit(first.engine, first.store);
		const { store } = run(first.storage);
		await until(() => chipsOf(store.getState(), featureId).length === 2);
		store.select(featureId);
		for (const chip of chipsOf(store.getState(), featureId)) if (chip.kind === "sleeping") store.showSession(chip.chip.id);
		await settle(20);
		// After a restart the order is the file's: what slept comes first (see docs/architecture.md).
		expect(chips(store, featureId)).toContainEqual(["sleeping", "Claude Code"]);
		expect(sessionsOf(store.getState(), featureId).map(session => session.name)).toEqual(["Terminal"]);
	});
});

describe("a workflow's own agent in the mock (issue 640)", () => {
	/** FEATURE with the agent a workflow's own command starts, shown and selected. */
	async function withWorkflowAgent(command: string) {
		const storage = memorySessionStorage();
		const { engine, store } = run(storage);
		engine.setWorkflows(TIMBER, { ok: true, workflows: [{ name: "loop-review", description: null, agent: { kind: "command", command, args: ["/loop-review"] } }] });
		await settle();
		store.select(featureId);
		await store.openTerminal({ repository: TIMBER, worktree: FEATURE, cols: 80, rows: 24, workflowAgent: { workflow: "loop-review" } });
		await settle();
		const [agent] = sessionsOf(store.getState(), featureId);
		store.showSession(agent!.id);
		return { engine, store, storage, agent: agent! };
	}

	/** FEATURE's sessions in the file the mock wrote. */
	function savedWorktree(storage: MockSessionStorage) {
		const read = parseSavedSessions(storage.read()!);
		if (!read.ok) throw new Error(`The saved file is ${read.reason}.`);
		return read.saved.worktrees[featureId];
	}

	test("sleeps as its agent typed into a Terminal chip with its chip's name and conversation, kept after a restart, and Start keeps the name", async () => {
		const { engine, store, storage, agent } = await withWorkflowAgent("claude");
		expect(agent.name).toBe("loop-review");
		expect(await engine.sleepable([agent.id])).toEqual({ [agent.id]: null });
		await store.sleepSession(agent.id);
		await settle();
		expect(chips(store, featureId)).toEqual([["sleeping", "loop-review"]]);
		const chip = (shownChip(store.getState(), featureId) as { chip: SavedChip }).chip;
		expect(chip.saved).toMatchObject({ kind: "terminal", name: "loop-review", asleep: true, typed: { program: "claude", executable: "claude" } });
		const conversation = chip.saved.kind === "terminal" ? chip.saved.typed?.conversation : undefined;
		expect(conversation).toBeString();
		await quit(engine, store);
		const next = run(storage);
		await until(() => chipsOf(next.store.getState(), featureId).length === 1);
		next.store.select(featureId);
		const restored = chipsOf(next.store.getState(), featureId)[0]!;
		expect(restored.kind === "sleeping" && restored.chip.saved).toMatchObject({ name: "loop-review", typed: { program: "claude", conversation } });
		if (restored.kind === "sleeping") await next.store.startSavedChip(restored.chip.id);
		await until(() => sessionsOf(next.store.getState(), featureId).length === 1);
		const woken = sessionsOf(next.store.getState(), featureId)[0]!;
		expect(woken).toMatchObject({ name: "loop-review", kind: "agent", program: "claude" });
		expect(next.engine.conversationOf(woken.id)).toBe(conversation!);
	});

	test("a running one is saved at quit as its agent typed into a Terminal chip, with its chip's name and conversation", async () => {
		const { engine, store, storage } = await withWorkflowAgent("claude");
		await quit(engine, store);
		const [session] = savedWorktree(storage)?.sessions ?? [];
		expect(session).toMatchObject({ kind: "terminal", name: "loop-review", typed: { program: "claude", executable: "claude" } });
		expect(session?.kind === "terminal" ? session.typed?.conversation : undefined).toBeString();
	});

	test("a running one that is no agent Timber can bring back is not saved at quit", async () => {
		const { engine, store, storage } = await withWorkflowAgent("my-wrapper");
		await quit(engine, store);
		expect(savedWorktree(storage)).toBeUndefined();
	});

	test("its worktree snoozes", async () => {
		const { store } = await withWorkflowAgent("claude");
		await store.snoozeWorktree(featureId);
		await settle();
		expect(isSnoozed(store.getState(), featureId)).toBe(true);
		expect(chips(store, featureId)).toEqual([["sleeping", "loop-review"]]);
	});

	test("one that is no agent Timber can bring back keeps running, with a reason that names the workflow", async () => {
		const { engine, agent } = await withWorkflowAgent("my-wrapper");
		const reason = "It runs the loop-review workflow's own command, and Timber could not find that agent's conversation.";
		expect(await engine.sleepable([agent.id])).toEqual({ [agent.id]: reason });
		expect(await engine.sleepSessions({ sessions: [agent.id], snooze: featureId })).toEqual([{ id: agent.id, outcome: "kept", reason }]);
	});
});

describe("an agent typed into a Terminal chip (issue 1195)", () => {
	const only = (store: Store) => sessionsOf(store.getState(), featureId)[0]!;
	/** Wake FEATURE from its snooze, and answer the session that started. */
	async function wake(store: Store) {
		await store.wakeWorktree(featureId);
		await until(() => sessionsOf(store.getState(), featureId).length === 1);
		return only(store);
	}

	test("its worktree snoozes again after each Wake, also after a restart, in the same conversation", async () => {
		const storage = memorySessionStorage();
		const first = run(storage);
		await settle();
		first.store.select(featureId);
		await open(first.store, FEATURE);
		await settle();
		first.engine.writeTerminal(only(first.store).id, "claude\r");
		await settle();
		const conversation = first.engine.conversationOf(only(first.store).id);
		expect(conversation).toBeString();
		for (let turn = 0; turn < 2; turn += 1) {
			await first.store.snoozeWorktree(featureId);
			await settle();
			expect(isSnoozed(first.store.getState(), featureId)).toBe(true);
			const woken = await wake(first.store);
			expect(woken).toMatchObject({ kind: "agent", program: "claude" });
			expect(first.engine.conversationOf(woken.id)).toBe(conversation);
		}
		await quit(first.engine, first.store);
		const next = run(storage);
		await until(() => chipsOf(next.store.getState(), featureId).length === 1);
		for (let turn = 0; turn < 2; turn += 1) {
			const back = await wake(next.store);
			expect(next.engine.conversationOf(back.id)).toBe(conversation);
			await next.store.snoozeWorktree(featureId);
			await settle();
			expect(isSnoozed(next.store.getState(), featureId)).toBe(true);
		}
	});
});

describe("an arena attempt's agent in the mock at quit (issue 791)", () => {
	const ATTEMPT = "/work/timber-worktrees/arena-demo-codex-1";
	const SECOND = "/work/timber-worktrees/arena-demo-codex-2";
	const TASK = "Fix the flaky test";
	const listed = (store: Store) => store.getState().repositories.find(repository => repository.path === TIMBER)!.worktrees;
	const idOf = (store: Store, path: string) => listed(store).find(entry => entry.path === path)!.id;

	/** An arena of two Codex attempts, each with its agent running in its own worktree. */
	async function withAttempts() {
		const storage = memorySessionStorage();
		const { engine, store } = run(storage);
		await settle();
		await store.newArena({ repository: TIMBER, name: "demo", task: TASK, base: null, groups: [{ kind: "tool", tool: "codex", model: null, effort: null, runs: 2 }] });
		await settle();
		return { engine, store, storage };
	}

	test("a running one is saved as its agent typed into a Terminal chip, under its label, in its own conversation, without the task", async () => {
		const { engine, store, storage } = await withAttempts();
		await quit(engine, store);
		const read = parseSavedSessions(storage.read()!);
		if (!read.ok) throw new Error(`The saved file is ${read.reason}.`);
		const [one] = read.saved.worktrees[idOf(store, ATTEMPT)]?.sessions ?? [];
		const [two] = read.saved.worktrees[idOf(store, SECOND)]?.sessions ?? [];
		expect(one).toMatchObject({ kind: "terminal", name: "codex-1", typed: { program: "codex", executable: "codex" } });
		expect(two).toMatchObject({ kind: "terminal", name: "codex-2", typed: { program: "codex", executable: "codex" } });
		const conversation = (saved: typeof one) => saved?.kind === "terminal" ? saved.typed?.conversation : undefined;
		expect(conversation(one)).toBeString();
		expect(conversation(one)).not.toBe(conversation(two));
		expect(storage.read()).not.toContain(TASK);
	});

	test("asleep, as when Pick moves the winner, it keeps no name", async () => {
		const { engine, store } = await withAttempts();
		const [agent] = sessionsOf(store.getState(), idOf(store, ATTEMPT));
		expect(agent).toMatchObject({ kind: "agent", name: "codex-1" });
		const slept = await engine.sleepSessions({ sessions: [agent!.id], attempts: true });
		expect(slept).toMatchObject([{ outcome: "asleep", saved: { kind: "terminal", typed: { program: "codex" } } }]);
		expect(slept[0]).not.toHaveProperty("saved.name");
	});

	test("after a restart its chip sleeps under its label, Compare counts it as running and offers no Start agent, and Start brings it back", async () => {
		const first = await withAttempts();
		const repositories = first.store.getState().repositories;
		const id = idOf(first.store, ATTEMPT);
		// Another worktree is selected, so the restored chip waits asleep; selecting its own starts it, as any saved chip.
		first.store.select(primaryId);
		await quit(first.engine, first.store);
		const store = createAppStore(createMockEngine([...repositories], undefined, { savedSessions: first.storage }), () => () => {});
		store.start();
		await until(() => chipsOf(store.getState(), id).length === 1);
		const [chip] = chipsOf(store.getState(), id);
		expect(chip?.kind === "sleeping" && chip.chip.saved).toMatchObject({ kind: "terminal", name: "codex-1", typed: { program: "codex" } });
		expect(sleepsAnAgent(store.getState(), id)).toBe(true);
		const asleep = describeAttemptSession(sessionsOf(store.getState(), id), true);
		expect(asleep).toEqual({ text: "Agent asleep", running: true });
		expect(offersAttemptAgent({ tool: "codex", branch: "arena/demo/codex-1" }, "demo", asleep.running)).toBe(false);
		if (chip?.kind === "sleeping") await store.startSavedChip(chip.chip.id);
		await until(() => sessionsOf(store.getState(), id).length === 1);
		expect(sessionsOf(store.getState(), id)[0]!.name).toBe("codex-1");
		expect(sleepsAnAgent(store.getState(), id)).toBe(false);
		expect(describeAttemptSession(sessionsOf(store.getState(), id)).running).toBe(true);
	});
});

describe("snoozing a worktree", () => {
	test("every session sleeps, the worktree shows as snoozed, selecting it starts nothing, and Wake starts every chip", async () => {
		const { store } = await started();
		await store.snoozeWorktree(featureId);
		await settle();
		expect(isSnoozed(store.getState(), featureId)).toBe(true);
		expect(chips(store, featureId)).toEqual([["sleeping", "Terminal"], ["sleeping", "Claude Code"]]);
		store.select(primaryId);
		store.select(featureId);
		await settle(20);
		expect(sessionsOf(store.getState(), featureId)).toHaveLength(0);
		await store.wakeWorktree(featureId);
		await until(() => sessionsOf(store.getState(), featureId).length === 2);
		expect(isSnoozed(store.getState(), featureId)).toBe(false);
		expect(chips(store, featureId)).toEqual([["Terminal", "running"], ["Claude Code", "running"]]);
	});

	test("the snooze survives a restart, and a new session there ends it", async () => {
		const first = await started();
		await first.store.snoozeWorktree(featureId);
		await settle();
		await quit(first.engine, first.store);
		const { store } = run(first.storage);
		await until(() => chipsOf(store.getState(), featureId).length === 2);
		store.select(featureId);
		await settle(20);
		expect(isSnoozed(store.getState(), featureId)).toBe(true);
		expect(sessionsOf(store.getState(), featureId)).toHaveLength(0);
		await open(store, FEATURE);
		await settle();
		expect(isSnoozed(store.getState(), featureId)).toBe(false);
	});

	test("any session that runs there ends the snooze, as one the engine reports", async () => {
		const { engine, store } = await started();
		await store.snoozeWorktree(featureId);
		await settle();
		// A session the window first hears of from the engine, such as a chop's.
		await engine.openTerminal({ repository: TIMBER, worktree: FEATURE, cols: 80, rows: 24 });
		await until(() => sessionsOf(store.getState(), featureId).length === 1);
		expect(isSnoozed(store.getState(), featureId)).toBe(false);
	});

	test("a worktree with no chips cannot be snoozed", () => {
		expect(snoozeEntry(false, 0, [], {}).note).toBe("It has no sessions to put to sleep.");
	});
});

describe("a new review round on a snoozed worktree (issue 1488)", () => {
	const drawn = (store: Store) => renderToStaticMarkup(<App store={store} />);
	const hasRow = (store: Store) => drawn(store).includes(`data-row-path="${FEATURE}"`);
	const branch = timberRepository.worktrees.find(worktree => worktree.path === FEATURE)!.branch!;

	/** FEATURE snoozed, the primary checkout selected, and round 2 on FEATURE's branch. */
	async function reviewed() {
		const first = await started();
		await first.store.snoozeWorktree(featureId);
		first.store.select(primaryId);
		await settle();
		return { ...first, mark: async () => {
			expect(first.engine.markNewReview(TIMBER, branch, 2, "alice")).toBe(true);
			await settle();
		} };
	}

	test("a click on its chip shows the Review tab at that round and wakes nothing, and the chip stays gone when the window starts again", async () => {
		const { engine, store, mark } = await reviewed();
		await mark();
		expect(drawn(store)).toContain("Snoozed. New review round 2 by alice.");
		const before = chips(store, featureId);
		store.showReview(featureId);
		await settle(20);
		expect(store.getState().selection?.worktree).toBe(featureId);
		expect(store.getState().tab).toBe("review");
		expect(store.getState().reviewTabs[featureId]!.record!.round).toBe(2);
		expect(engine.seenReviewRounds()).toEqual([{ repository: TIMBER, branch, round: 2 }]);
		expect(isSnoozed(store.getState(), featureId)).toBe(true);
		expect(sessionsOf(store.getState(), featureId)).toHaveLength(0);
		expect(chips(store, featureId)).toEqual(before);
		expect(drawn(store)).not.toContain("row-new-review");
		// The window started again on the engine, which kept that the round was seen.
		const again = createAppStore(engine, () => () => {});
		again.start();
		await settle(20);
		expect(drawn(again)).toContain("Primary checkout");
		expect(drawn(again)).not.toContain("row-new-review");
	});

	test("with Hide snoozed on, its row shows while the round is unseen and while it is selected, also under the issues board, then hides", async () => {
		const { store, mark } = await reviewed();
		store.toggleSnoozedFilter();
		expect(hasRow(store)).toBe(false);
		await mark();
		expect(hasRow(store)).toBe(true);
		store.showReview(featureId);
		await settle(20);
		expect(drawn(store)).not.toContain("row-new-review");
		expect(hasRow(store)).toBe(true);
		store.openBoard(TIMBER);
		expect(hasRow(store)).toBe(true);
		store.select(primaryId);
		expect(hasRow(store)).toBe(false);
	});
});

describe("what Sleep and Snooze say", () => {
	const session = (more: Partial<TerminalSession> = {}) => ({ id: "s", name: "Claude Code", kind: "agent", state: { kind: "running" }, status: null, ...more }) as TerminalSession;

	test("Sleep is on with no note, warns for a busy session, and is off with the reason", () => {
		expect(sleepMenuItem(session(), undefined)).toMatchObject({ id: "sleep", disabled: false, note: null });
		expect(sleepMenuItem(session({ status: { state: "working" } } as Partial<TerminalSession>), undefined).note).toBe(BUSY_NOTE);
		expect(sleepMenuItem(session({ status: { state: "blocked" } } as Partial<TerminalSession>), undefined).note).toBe(BUSY_NOTE);
		expect(sleepMenuItem(session(), "Timber does not know its conversation, so it could not come back to it.")).toMatchObject({ disabled: true, note: "Timber does not know its conversation, so it could not come back to it." });
		expect(sleepMenuItem(session({ kind: "timber" } as Partial<TerminalSession>), undefined).disabled).toBe(true);
		expect(sleepMenuItem(session({ kind: "multiplexer" } as Partial<TerminalSession>), undefined)).toMatchObject({ disabled: true, note: "A multiplexer keeps running after its chip closes, so it is not put to sleep." });
	});

	test("Snooze is off with the first session's reason", () => {
		expect(snoozeEntry(false, 1, [session()], { s: "No." }).note).toBe("Claude Code: No.");
		expect(snoozeEntry(true, 1, [], {})).toEqual({ snoozed: true, note: null });
	});

	test("the pane of a slept chip says what Start does, and how long it was idle", () => {
		expect(asleepNote({ kind: "agent", agent: "Claude Code", asleep: true })).toBe("Asleep to free memory. Start brings it back in the same conversation. What it printed is not kept.");
		expect(asleepNote({ kind: "agent", agent: "Claude Code", asleep: true, idle: 30 })).toBe("Put to sleep after 30 minutes idle. Start brings it back in the same conversation. What it printed is not kept.");
		// One that has not started, in a snoozed worktree (issue 1115).
		expect(asleepNote({ kind: "multiplexer", multiplexer: "Zellij" })).toBe("Asleep to free memory. Start attaches to its session again. What it printed is not kept.");
		expect(asleepNote({ kind: "terminal", asleep: true })).toBe("Asleep to free memory. Start opens a new shell in its folder. What it printed is not kept.");
	});

	test("a slept session with no saved chip keeps its place among the others", () => {
		const terminal = (id: string) => ({ id, worktree: "w", repository: "/r", path: "/r/w", kind: "terminal", name: id, state: { kind: "running" } }) as unknown as TerminalSession;
		const state = { terminals: [terminal("a"), terminal("b"), terminal("c")], savedChips: [], settledChips: [], shownSessions: { w: "b" }, unseenSessions: [], snoozed: [], sleepRefusals: {} };
		const next = withSleptSessions(state, { slept: [{ id: "b", tag: { worktree: "w", index: 0 }, saved: { kind: "terminal", asleep: true } }], snoozed: null }, () => "slept-0");
		expect(chipsOf(next, "w").map(chip => chip.kind === "session" ? chip.session.id : chip.chip.id)).toEqual(["a", "slept-0", "c"]);
		expect(next.shownSessions.w).toBe("slept-0");
	});
});

describe("a session host that went away (issue 953)", () => {
	test("each kept agent in its conversation becomes a sleeping chip in its place, the rest end, and a message says how many can be resumed", async () => {
		const storage = memorySessionStorage();
		const { engine, store } = run(storage);
		await settle();
		store.select(featureId);
		await store.savePreferences({ keepSessions: true });
		await open(store, FEATURE);
		await open(store, FEATURE, "Claude Code");
		await settle();
		const [, claude] = sessionsOf(store.getState(), featureId);
		const conversation = engine.conversationOf(claude!.id);
		engine.loseSessionHost();
		await settle();
		expect(chips(store, featureId)).toEqual([["Terminal", "exited"], ["sleeping", "Claude Code"]]);
		expect(store.getState().toasts.map(toast => toast.text)).toContain("The session host stopped, so its sessions ended. 1 conversation can be resumed from its sleeping chip.");
		// Nothing started again by itself: the chip waits to be opened.
		const chip = chipsOf(store.getState(), featureId).find(candidate => candidate.kind === "sleeping")!;
		expect(sessionsOf(store.getState(), featureId)).toHaveLength(1);
		await store.startSavedChip((chip as { chip: SavedChip }).chip.id);
		await until(() => sessionsOf(store.getState(), featureId).some(session => session.state.kind === "running"));
		const woken = sessionsOf(store.getState(), featureId).find(session => session.state.kind === "running")!;
		expect(engine.conversationOf(woken.id)).toBe(conversation);
	});

	test("an agent typed into a Terminal chip sleeps too, and one not found ends as a shell does, not counted (issue 1195)", async () => {
		const { engine, store } = run(memorySessionStorage());
		await settle();
		store.select(featureId);
		await store.savePreferences({ keepSessions: true });
		await open(store, FEATURE);
		await open(store, FEATURE);
		await settle();
		const [found, lost] = sessionsOf(store.getState(), featureId);
		for (const session of [found!, lost!]) engine.writeTerminal(session.id, "claude\r");
		engine.missingConversations([engine.conversationOf(lost!.id)!]);
		engine.loseSessionHost();
		await settle();
		expect(chipsOf(store.getState(), featureId).map(chip => chip.kind)).toEqual(["sleeping", "session"]);
		expect(store.getState().toasts.map(toast => toast.text)).toContain("The session host stopped, so its sessions ended. 1 conversation can be resumed from its sleeping chip.");
	});
});
