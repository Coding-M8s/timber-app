import { describe, expect, test } from "bun:test";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import type { OnScreen } from "../src/mainview/on-screen";
import { type ArenaSessionsHost, type ArenaSessionsState, createArenaSessions } from "../src/mainview/store/arena-sessions";
import { type AppState, initialState } from "../src/mainview/store/state";
import type { ArenaCreation, ArenaList, ArenaPick, NewArenaRequest, NewArenaResult, PickArenaRequest, PickArenaResult } from "../src/shared/arenas";
import type { Repository, Worktree } from "../src/shared/model";
import type { SleepOutcome, SleepRequest } from "../src/shared/sleep";
import type { OpenTerminalRequest, TerminalSession } from "../src/shared/terminal";
import { manualClock } from "./support/clock";

/*
 * The arena sessions module on its own: a fake engine whose answers the test
 * sets or holds, plain state, and host functions that record what they were
 * asked and change that state as the store would, with no store and no
 * component. The store-level wiring is in tests/arenas-view.test.tsx.
 */

const REPO = "/work/timber";
const PRIMARY = "/work/timber";
const ONE = "/work/timber-worktrees/arena-demo-codex-1";
const TWO = "/work/timber-worktrees/arena-demo-codex-2";
const MANUAL = "/work/timber-worktrees/arena-demo-manual-1";
const RENAMED = "/work/timber-worktrees/demo";

/** A promise the test resolves when it chooses. */
function gate<T = void>() {
	let open!: (value: T) => void;
	const promise = new Promise<T>(resolve => {
		open = resolve;
	});
	return { promise, open };
}

/** Let every answer already given land. */
const settle = async () => {
	for (let round = 0; round < 12; round++) await Bun.sleep(0);
};

const worktree = (path: string, fields: Partial<Worktree> = {}): Worktree => ({
	id: `id:${path}`, path, canonicalPath: path, branch: path.split("/").at(-1)!, head: null, primary: false, detached: false, locked: false, prunable: false, pathExists: true,
	changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null, ...fields,
});

const repository = (paths: readonly string[]): Repository => ({
	...sampleRepositories[0]!, path: REPO, available: true, failure: null,
	worktrees: [worktree(PRIMARY, { primary: true }), ...paths.map(path => worktree(path))],
});

/** Timber's arena list with one arena, `demo`, whose attempts are at these labels and paths. */
const listOf = (attempts: readonly { label: string; path: string }[]): ArenaList => ({
	state: "listed",
	arenas: [{
		name: "demo", outcome: "read", base: { ref: "refs/heads/main", commit: "abcdef0123456789abcdef0123456789abcdef01" }, createdAt: null, ticket: null, active: false, winner: null,
		attempts: attempts.map(attempt => ({
			label: attempt.label, tool: "codex", preset: "codex", model: null, effort: null, branch: `arena/demo/${attempt.label}`, path: attempt.path,
			state: "prepared", stage: "ready", git: "ok", archive: null,
		})),
	}],
});
const BOTH = [{ label: "codex-1", path: ONE }, { label: "codex-2", path: TWO }];

const creation = (attempts: readonly { label: string; path: string; tool?: string; created?: boolean; stage?: string }[]): ArenaCreation => ({
	name: "demo", base: { ref: "refs/heads/main", commit: "abcdef0123456789abcdef0123456789abcdef01" }, failure: null,
	attempts: attempts.map(attempt => ({
		label: attempt.label, tool: attempt.tool ?? "codex", preset: attempt.tool ?? "codex", model: null, effort: null, branch: `arena/demo/${attempt.label}`, path: attempt.path,
		created: attempt.created ?? true, stage: attempt.stage ?? "ready", failedStage: null,
	})),
});

const session = (id: string, path: string, fields: Partial<TerminalSession> = {}): TerminalSession => ({
	id, kind: "agent", name: id, repository: REPO, worktree: `id:${path}`, path, shell: "/usr/local/bin/codex", command: "/usr/local/bin/codex", state: { kind: "running" }, status: null, children: [], ...fields,
});

const picked = (rename: ArenaPick["rename"] = null): PickArenaResult => ({ outcome: "picked", pick: { name: "demo", winner: "codex-1", attempts: [], rename, renameReason: null } });

const ARENA_REQUEST: NewArenaRequest = { repository: REPO, name: "demo", task: "make it faster", base: null, groups: [{ kind: "tool", tool: "codex", model: null, effort: null, runs: 2 }] };
const TAKE_NAME: PickArenaRequest = { repository: REPO, arena: "demo", winner: "codex-1", takeName: true };

function setup() {
	const clock = manualClock();
	// Timber's settings come from the mock engine, which the test can set or break.
	const settings = createMockEngine();
	const state: ArenaSessionsState & Pick<AppState, "tab" | "selection"> = {
		...initialState,
		timber: { known: true, status: { state: "ready", source: "bundled", path: "/usr/bin/timber", version: "0.5.0" } },
		repositories: [repository([ONE, TWO])],
		arenas: { [REPO]: listOf(BOTH) },
	};
	// What Timber's list says once a reload or arena read runs; the test changes it as Timber would.
	const next: { repositories: Repository[]; arenas: ArenaList } = { repositories: state.repositories as Repository[], arenas: listOf(BOTH) };
	const calls: string[] = [];
	const opened: OpenTerminalRequest[] = [];
	const toasts: { text: string; problem: boolean }[] = [];
	const sleeps: SleepRequest[] = [];
	/** The winners whose chips were held, and how each hold ended: still held, moved to a worktree, or dropped. */
	const holds: { worktree: string; ended: "held" | "dropped" | { to: string; path: string } }[] = [];
	const closed: string[] = [];
	const tagged: { paths: readonly string[]; tag: string | undefined }[] = [];
	const agentStarts: (boolean | undefined)[] = [];
	// Called while a repository reloads, so a test can look at the module then.
	/** The folders of the worktrees with text that is not saved. */
	const unsaved: string[] = [];
	const duringReload: { look: () => void } = { look: () => undefined };
	let sessionCount = 0;
	let screen: OnScreen = { kind: "none" };
	/** Held turns of terminal starts: each `terminalTurn` waits for this, while it is set. */
	let turn: Promise<void> | null = null;
	/** Answers for the engine, set by each test. */
	const answers: {
		newArena: () => Promise<NewArenaResult>;
		pickArena: () => Promise<PickArenaResult>;
		sleep: (request: SleepRequest) => Promise<SleepOutcome[]>;
		listArenas: () => Promise<ArenaList>;
		openTerminal: (request: OpenTerminalRequest) => Promise<string | null>;
		/** What of the winner's chips did not start again. */
		woken: string | null;
	} = {
		woken: null,
		newArena: async () => ({ outcome: "created", arena: creation(BOTH) }),
		pickArena: async () => picked(),
		// Every session sleeps; what it saved is the engine's, which the module never reads.
		sleep: async request => request.sessions.map(id => ({ id, outcome: "asleep" }) as SleepOutcome),
		listArenas: async () => next.arenas,
		openTerminal: async request => {
			const id = `s${++sessionCount}`;
			state.terminals = [...state.terminals, session(id, request.worktree, { kind: request.arenaAttempt ? "agent" : "terminal", name: request.arenaAttempt?.attempt ?? id })];
			return id;
		},
	};

	const host: ArenaSessionsHost = {
		engine: {
			listArenas: path => (calls.push(`listArenas ${path}`), answers.listArenas()),
			newArena: request => (calls.push(`newArena ${request.name}`), answers.newArena()),
			pickArena: request => (calls.push(`pickArena ${request.winner}`), answers.pickArena()),
			readTimberSettings: request => settings.readTimberSettings(request),
			sleepSessions: request => (sleeps.push(request), answers.sleep(request)),
		},
		state: () => state,
		onScreen: () => screen,
		update: patch => Object.assign(state, patch),
		schedule: clock.schedule,
		select: worktreeId => {
			state.selection = { repository: REPO, worktree: worktreeId };
			state.main = null;
		},
		showWorkspace: () => (state.tab = "workspace"),
		showToast: (text, problem = false) => void toasts.push({ text, problem }),
		reloadOne: async () => {
			duringReload.look();
			state.repositories = next.repositories;
		},
		tagCreated: async (_, paths, tag) => void tagged.push({ paths, tag }),
		openTerminal: request => (opened.push(request), answers.openTerminal(request)),
		closeTerminal: async id => {
			closed.push(id);
			state.terminals = state.terminals.filter(candidate => candidate.id !== id);
		},
		terminalTurn: async () => {
			if (turn !== null) await turn;
		},
		// What the hold does with the chips has tests of its own (tests/terminal-sessions.test.ts): here only how it ends.
		holdChips: worktreeId => {
			const hold: (typeof holds)[number] = { worktree: worktreeId, ended: "held" };
			holds.push(hold);
			return {
				moveTo: async after => (hold.ended = { to: after.id, path: after.path }, answers.woken),
				drop: () => void (hold.ended = "dropped"),
			};
		},
		keepAgentStarts: (_, starts) => void agentStarts.push(starts),
		unsavedWorktrees: () => unsaved,
	};
	const arenas = createArenaSessions(host);
	return {
		arenas, state, next, clock, duringReload, unsaved, settings, calls, opened, toasts, sleeps, holds, closed, tagged, agentStarts, answers,
		holdTurns() {
			const held = gate();
			turn = held.promise;
			return () => {
				turn = null;
				held.open();
			};
		},
		show(on: OnScreen) {
			screen = on;
		},
	};
}

describe("creating an arena", () => {
	test("tags the attempts Timber made, reads the list and its arenas again, shows the first attempt, and starts each agent in its turn", async () => {
		const t = setup();
		t.answers.newArena = async () => ({ outcome: "created", arena: creation([...BOTH, { label: "manual-1", path: MANUAL, tool: "manual" }]) });
		t.next.repositories = [repository([ONE, TWO, MANUAL])];
		const result = await t.arenas.newArena(ARENA_REQUEST, "work");
		await settle();
		expect(result).toMatchObject({ outcome: "created", agentsStart: true });
		expect(t.tagged).toEqual([{ paths: [ONE, TWO, MANUAL], tag: "work" }]);
		expect(t.state.repositories).toBe(t.next.repositories);
		expect(t.calls.filter(call => call.startsWith("listArenas"))).toEqual([`listArenas ${REPO}`]);
		expect(t.state.selection?.worktree).toBe(`id:${ONE}`);
		expect(t.state.tab).toBe("workspace");
		// A manual attempt has no agent.
		expect(t.opened).toEqual([
			{ repository: REPO, worktree: ONE, cols: 80, rows: 24, arenaAttempt: { arena: "demo", attempt: "codex-1" } },
			{ repository: REPO, worktree: TWO, cols: 80, rows: 24, arenaAttempt: { arena: "demo", attempt: "codex-2" } },
		]);
		expect(t.agentStarts).toEqual([true]);
		expect(t.toasts).toEqual([]);
	});

	test("a create that stopped starts no agent, still tags what Timber made, and reads both lists again", async () => {
		const t = setup();
		const reserved = creation([{ label: "codex-1", path: ONE }, { label: "codex-2", path: TWO, created: false }]);
		t.answers.newArena = async () => ({ outcome: "failed", ran: true, arena: reserved, failure: { command: "timber arena new", diagnostic: "Setup failed.", output: null } });
		const result = await t.arenas.newArena(ARENA_REQUEST);
		await settle();
		expect(result).toMatchObject({ outcome: "failed", agentsStart: false });
		expect(t.tagged).toEqual([{ paths: [ONE], tag: undefined }]);
		expect(t.state.repositories).toBe(t.next.repositories);
		expect(t.calls.filter(call => call.startsWith("listArenas"))).toEqual([`listArenas ${REPO}`]);
		expect(t.state.selection).toBeNull();
		expect(t.opened).toEqual([]);
	});

	test("an engine that does not answer is a failure that says what to check, never a throw", async () => {
		const t = setup();
		t.answers.newArena = async () => {
			throw new Error("the bridge closed");
		};
		const result = await t.arenas.newArena(ARENA_REQUEST);
		expect(result).toMatchObject({ outcome: "failed", ran: true, arena: null, agentsStart: false, failure: { command: null, output: null } });
		expect(result.outcome === "failed" && result.failure.diagnostic).toContain("the bridge closed");
		expect(result.outcome === "failed" && result.failure.diagnostic).toContain("check the list before trying again");
	});

	test("with the repository's agent set not to start by itself, no agent starts, and the footer's answer is kept (issue 781)", async () => {
		const t = setup();
		t.settings.setTimberConfig(REPO, { agent: { command: "claude", args: [], enabled: false } });
		const result = await t.arenas.newArena(ARENA_REQUEST);
		await settle();
		expect(result).toMatchObject({ outcome: "created", agentsStart: false });
		expect(t.opened).toEqual([]);
		expect(t.agentStarts).toEqual([false]);
	});

	test("with settings that cannot be read, the agents start, and nothing is kept for the footer", async () => {
		const t = setup();
		t.settings.breakTimberConfig(REPO, "Timber could not read its settings.");
		const result = await t.arenas.newArena(ARENA_REQUEST);
		await settle();
		expect(result).toMatchObject({ outcome: "created", agentsStart: true });
		expect(t.opened.map(request => request.arenaAttempt?.attempt)).toEqual(["codex-1", "codex-2"]);
		expect(t.agentStarts).toEqual([undefined]);
	});

	test("answers once the attempts exist, and their agents start after, in the background", async () => {
		const t = setup();
		const release = t.holdTurns();
		const result = await t.arenas.newArena(ARENA_REQUEST);
		expect(result).toMatchObject({ outcome: "created", agentsStart: true });
		expect(t.opened).toEqual([]);
		release();
		await settle();
		expect(t.opened.map(request => request.arenaAttempt?.attempt)).toEqual(["codex-1", "codex-2"]);
	});

	test("an attempt whose agent was started by hand meanwhile is passed over", async () => {
		const t = setup();
		const release = t.holdTurns();
		await t.arenas.newArena(ARENA_REQUEST);
		// Start agent on the dashboard, while the background starts wait for their turn.
		t.arenas.startAttemptAgent({ repository: REPO, worktree: TWO, arena: "demo", attempt: "codex-2" }, true);
		await settle();
		release();
		await settle();
		expect(t.opened.map(request => [request.worktree, request.arenaAttempt?.attempt])).toEqual([[TWO, "codex-2"], [ONE, "codex-1"]]);
		expect(t.state.terminals.filter(candidate => candidate.path === TWO)).toHaveLength(1);
	});

	test("a shell opened in an attempt meanwhile does not keep its agent from starting", async () => {
		const t = setup();
		const release = t.holdTurns();
		await t.arenas.newArena(ARENA_REQUEST);
		t.state.terminals = [session("shell", TWO, { kind: "terminal" })];
		release();
		await settle();
		expect(t.opened.map(request => request.arenaAttempt?.attempt)).toEqual(["codex-1", "codex-2"]);
	});

	test("an attempt being removed meanwhile is passed over, and is not named among those that did not start", async () => {
		const t = setup();
		const release = t.holdTurns();
		await t.arenas.newArena(ARENA_REQUEST);
		const removed = t.state.repositories[0]!.worktrees.find(candidate => candidate.path === TWO)!;
		t.state.removals = [{ repository: REPO, worktree: removed, toast: "Removed.", status: { kind: "running" } }];
		release();
		await settle();
		expect(t.opened.map(request => request.arenaAttempt?.attempt)).toEqual(["codex-1"]);
		expect(t.toasts).toEqual([]);
	});

	test("an agent that does not start while its attempt is still listed is named in the toast", async () => {
		const t = setup();
		t.answers.openTerminal = async request => request.arenaAttempt?.attempt === "codex-2" ? null : `s-${request.arenaAttempt?.attempt}`;
		await t.arenas.newArena(ARENA_REQUEST);
		await settle();
		expect(t.toasts).toEqual([{ text: "The agent of codex-2 did not start in arena demo. Start each again with Start agent to see why.", problem: true }]);
	});

	test("an agent that did not start because its attempt left the list meanwhile is not named", async () => {
		const t = setup();
		t.answers.openTerminal = async request => {
			if (request.arenaAttempt?.attempt === "codex-2") t.state.repositories = [repository([ONE])];
			return null;
		};
		await t.arenas.newArena(ARENA_REQUEST);
		await settle();
		expect(t.toasts).toEqual([{ text: "The agent of codex-1 did not start in arena demo. Start each again with Start agent to see why.", problem: true }]);
	});

	test("agents that do not start are named in one toast for all of them", async () => {
		const t = setup();
		t.answers.openTerminal = async () => null;
		await t.arenas.newArena(ARENA_REQUEST);
		await settle();
		expect(t.toasts).toEqual([{ text: "The agents of codex-1, codex-2 did not start in arena demo. Start each again with Start agent to see why.", problem: true }]);
	});
});

describe("starting an attempt's agent by hand", () => {
	test("shows its worktree and starts its agent, or with stay only starts it", () => {
		const t = setup();
		t.arenas.startAttemptAgent({ repository: REPO, worktree: ONE, arena: "demo", attempt: "codex-1" });
		expect(t.state.selection?.worktree).toBe(`id:${ONE}`);
		expect(t.state.tab).toBe("workspace");
		t.state.selection = null;
		t.arenas.startAttemptAgent({ repository: REPO, worktree: TWO, arena: "demo", attempt: "codex-2" }, true);
		expect(t.state.selection).toBeNull();
		expect(t.opened.map(request => request.arenaAttempt)).toEqual([{ arena: "demo", attempt: "codex-1" }, { arena: "demo", attempt: "codex-2" }]);
	});

	test("a worktree the list no longer has starts nothing", () => {
		const t = setup();
		t.arenas.startAttemptAgent({ repository: REPO, worktree: "/work/gone", arena: "demo", attempt: "codex-9" });
		expect(t.opened).toEqual([]);
	});
});

describe("keeping an attempt", () => {
	test("without the arena's name, nothing sleeps or is held: Timber picks, and both lists are read again", async () => {
		const t = setup();
		t.state.terminals = [session("a", ONE)];
		t.next.repositories = [repository([ONE])];
		const result = await t.arenas.pickArena({ repository: REPO, arena: "demo", winner: "codex-1" });
		expect(result.outcome).toBe("picked");
		expect(t.sleeps).toEqual([]);
		expect(t.holds).toEqual([]);
		expect(t.state.repositories).toBe(t.next.repositories);
		expect(t.calls.filter(call => call.startsWith("listArenas"))).toEqual([`listArenas ${REPO}`]);
	});

	test("with the arena's name, the winner's sessions sleep, the ended ones close, and its chips move to the new folder", async () => {
		const t = setup();
		t.state.terminals = [session("agent", ONE), session("shell", ONE, { kind: "terminal" }), session("ended", ONE, { kind: "terminal", state: { kind: "exited", exitCode: 0, signal: null } }), session("other", TWO)];
		t.answers.pickArena = async () => {
			t.next.repositories = [repository([RENAMED])];
			t.next.arenas = listOf([{ label: "codex-1", path: RENAMED }]);
			return picked({ fromBranch: "arena/demo/codex-1", toBranch: "demo", fromPath: ONE, toPath: RENAMED });
		};
		const result = await t.arenas.pickArena(TAKE_NAME);
		expect(result.outcome).toBe("picked");
		// Only the winner's running sessions sleep, all at once, its attempt's agent included.
		expect(t.sleeps).toEqual([{ sessions: ["agent", "shell"], snooze: `id:${ONE}`, attempts: true }]);
		expect(t.closed).toEqual(["ended"]);
		expect(t.holds).toEqual([{ worktree: `id:${ONE}`, ended: { to: `id:${RENAMED}`, path: RENAMED } }]);
	});

	test("a pick while a session cannot sleep runs nothing, holds nothing, and says which session and why", async () => {
		const t = setup();
		t.state.terminals = [session("agent", ONE), session("ended", ONE, { state: { kind: "exited", exitCode: 0, signal: null } })];
		t.answers.sleep = async request => request.sessions.map(id => ({ id, outcome: "kept", reason: "A program runs in it that Timber could not bring back." }));
		const result = await t.arenas.pickArena(TAKE_NAME);
		expect(result).toEqual({
			outcome: "failed", ran: false, pick: null,
			failure: { command: null, diagnostic: "These sessions in codex-1 cannot stop now and start again in the new folder: agent (A program runs in it that Timber could not bring back.). Close them, then keep codex-1 again. Nothing was run.", output: null },
		});
		expect(t.calls).toEqual([]);
		expect(t.closed).toEqual([]);
		expect(t.holds).toEqual([]);
	});

	test("a phone's pick is refused before anything sleeps while it would lose unsaved text, and runs once that is saved; the dialog's runs either way (issue 920)", async () => {
		const t = setup();
		t.state.terminals = [session("agent", ONE)];
		t.unsaved.push(TWO);
		expect(await t.arenas.pickAsked(TAKE_NAME)).toEqual({
			outcome: "failed", ran: false, pick: null,
			failure: { command: null, diagnostic: "The desktop has edits in codex-2 that are not saved. Save or discard them there first. Nothing was run.", output: null },
		});
		expect([t.sleeps, t.holds, t.calls, t.closed]).toEqual([[], [], [], []]);
		// The winner's own text is lost only when it takes the arena's name, which moves its folder.
		t.unsaved.splice(0, 1, ONE);
		expect((await t.arenas.pickAsked(TAKE_NAME)).outcome).toBe("failed");
		expect(t.calls).toEqual([]);
		expect((await t.arenas.pickAsked({ ...TAKE_NAME, takeName: false })).outcome).toBe("picked");
		expect((await t.arenas.pickArena(TAKE_NAME)).outcome).toBe("picked");
		t.unsaved.length = 0;
		expect((await t.arenas.pickAsked(TAKE_NAME)).outcome).toBe("picked");
	});

	test("with no arena list read, a phone's pick goes on to the main process, which asks with the attempts Timber lists", async () => {
		const t = setup();
		t.state.arenas = {};
		t.unsaved.push(TWO);
		await t.arenas.pickAsked(TAKE_NAME);
		expect(t.sleeps).toEqual([]);
		expect(t.calls[0]).toBe("pickArena codex-1");
	});

	test("a pick the main process refused after the winner's sessions slept says that they did, and whether they run again, not that nothing was run (issue 920)", async () => {
		const refusal = (diagnostic: string): PickArenaResult => ({ outcome: "failed", ran: false, pick: null, failure: { command: null, diagnostic, output: null } });
		const told = async (change: (t: ReturnType<typeof setup>) => void = () => undefined) => {
			const t = setup();
			t.state.terminals = [session("agent", ONE), session("zsh", ONE, { kind: "terminal" })];
			t.next.repositories = [repository([ONE, TWO])];
			t.answers.pickArena = async () => refusal("This phone is not connected. Nothing was run.");
			change(t);
			const result = await t.arenas.pickArena(TAKE_NAME);
			if (result.outcome !== "failed") throw new Error("picked");
			return { text: result.failure.diagnostic, ran: result.ran };
		};
		const slept = "This phone is not connected. Timber was not run, but these sessions in codex-1 were put to sleep first: agent, zsh.";
		expect(await told()).toEqual({ text: `${slept} They were started again.`, ran: false });
		expect((await told(t => void (t.answers.woken = "A sleeping session did not start; its pane says why."))).text).toBe(`${slept} A sleeping session did not start; its pane says why.`);
		expect((await told(t => {
			t.next.repositories = [repository([TWO])];
			t.next.arenas = listOf([{ label: "codex-2", path: TWO }]);
		})).text).toBe(`${slept} Its worktree is not in the list now, so they were not started again.`);
		// Other sessions that ended are still told of.
		expect((await told(t => void (t.answers.pickArena = async () => refusal("Stopped. No worktree was removed.")))).text).toStartWith("Stopped. No worktree was removed. Timber was not run, but");
		// With nothing to put to sleep, nothing was run.
		expect((await told(t => void (t.state.terminals = []))).text).toBe("This phone is not connected. Nothing was run.");
	});

	test("a sleep the engine did not answer refuses the pick the same way", async () => {
		const t = setup();
		t.state.terminals = [session("agent", ONE)];
		t.answers.sleep = async () => {
			throw new Error("the bridge closed");
		};
		const result = await t.arenas.pickArena(TAKE_NAME);
		expect(result).toMatchObject({ outcome: "failed", ran: false, failure: { diagnostic: expect.stringContaining("agent (The app did not hear whether it slept: the bridge closed)") } });
		expect(t.calls).toEqual([]);
		expect(t.holds).toEqual([]);
	});

	test("the winner's chips stay held from the sleep until both lists are read again", async () => {
		const t = setup();
		t.state.terminals = [session("agent", ONE)];
		const seen: [string, string][] = [];
		const look = (when: string) => seen.push([when, JSON.stringify(t.holds.map(hold => hold.ended))]);
		const pick = gate<PickArenaResult>();
		t.answers.pickArena = () => pick.promise;
		const done = t.arenas.pickArena(TAKE_NAME);
		await settle();
		look("during the pick");
		t.duringReload.look = () => look("during the reload");
		t.next.repositories = [repository([RENAMED])];
		t.next.arenas = listOf([{ label: "codex-1", path: RENAMED }]);
		pick.open(picked({ fromBranch: "arena/demo/codex-1", toBranch: "demo", fromPath: ONE, toPath: RENAMED }));
		await done;
		look("after");
		const moved = JSON.stringify([{ to: `id:${RENAMED}`, path: RENAMED }]);
		expect(seen).toEqual([["during the pick", '["held"]'], ["during the reload", '["held"]'], ["after", moved]]);
	});

	test("when the arenas cannot be read again, the winner's chips move to the folder the pick named", async () => {
		const t = setup();
		t.state.terminals = [session("agent", ONE)];
		t.answers.pickArena = async () => {
			t.next.repositories = [repository([RENAMED])];
			t.answers.listArenas = async () => ({ state: "failed", message: "Timber did not answer." });
			return picked({ fromBranch: "arena/demo/codex-1", toBranch: "demo", fromPath: ONE, toPath: RENAMED });
		};
		await t.arenas.pickArena(TAKE_NAME);
		expect(t.holds).toEqual([{ worktree: `id:${ONE}`, ended: { to: `id:${RENAMED}`, path: RENAMED } }]);
	});

	test("a pick Timber refused moves the winner's chips nowhere: they start where they were", async () => {
		const t = setup();
		t.state.terminals = [session("agent", ONE)];
		t.answers.pickArena = async () => ({ outcome: "failed", ran: true, pick: null, failure: { command: "timber arena pick", diagnostic: "Branch demo already exists.", output: null } });
		const result = await t.arenas.pickArena(TAKE_NAME);
		expect(result.outcome).toBe("failed");
		expect(t.holds).toEqual([{ worktree: `id:${ONE}`, ended: { to: `id:${ONE}`, path: ONE } }]);
	});

	test("a winner the list lost has nowhere to go: its held chips are dropped", async () => {
		const t = setup();
		t.state.terminals = [session("agent", ONE)];
		t.answers.pickArena = async () => {
			t.next.repositories = [repository([])];
			t.next.arenas = { state: "listed", arenas: [] };
			return picked();
		};
		await t.arenas.pickArena(TAKE_NAME);
		expect(t.holds).toEqual([{ worktree: `id:${ONE}`, ended: "dropped" }]);
	});

	test("from the arena's dashboard, a pick that left it no header shows the winner, and a failed one puts the dashboard away", async () => {
		for (const outcome of ["picked", "failed"] as const) {
			const t = setup();
			t.arenas.showArena(REPO, "demo");
			t.show({ kind: "worktree", worktree: `id:${ONE}`, tab: "workspace" });
			t.answers.pickArena = async () => outcome === "picked" ? picked() : { outcome: "failed", ran: true, pick: null, failure: { command: null, diagnostic: "No.", output: null } };
			await t.arenas.pickArena({ repository: REPO, arena: "demo", winner: "codex-1" });
			expect(t.state.main).toBeNull();
			expect(t.state.selection?.worktree ?? null).toBe(outcome === "picked" ? `id:${ONE}` : null);
		}
	});

	test("a dashboard that still shows, or that the person left during the pick, stays as it is", async () => {
		const t = setup();
		t.arenas.showArena(REPO, "demo");
		t.show({ kind: "arena", repository: REPO, arena: "demo" });
		await t.arenas.pickArena({ repository: REPO, arena: "demo", winner: "codex-1" });
		expect(t.state.main).toEqual({ kind: "arena", repository: REPO, arena: "demo" });

		const left = setup();
		left.arenas.showArena(REPO, "demo");
		left.answers.pickArena = async () => {
			left.state.main = { kind: "board", repository: REPO };
			return picked();
		};
		await left.arenas.pickArena({ repository: REPO, arena: "demo", winner: "codex-1" });
		expect(left.state.main).toEqual({ kind: "board", repository: REPO });
		expect(left.state.selection).toBeNull();
	});
});

describe("reading arenas", () => {
	test("an answer from the Timber before another was found is dropped, and the arenas are read again", async () => {
		const t = setup();
		t.state.arenas = {};
		const first = gate<ArenaList>();
		t.answers.listArenas = () => first.promise;
		const reading = t.arenas.refresh(REPO);
		await settle();
		t.arenas.forget();
		t.answers.listArenas = async () => listOf([{ label: "codex-1", path: ONE }]);
		first.open(listOf(BOTH));
		await reading;
		await settle();
		const list = t.state.arenas[REPO];
		const arena = list?.state === "listed" ? list.arenas[0] : undefined;
		expect(arena?.outcome === "read" && arena.attempts.map(attempt => attempt.label)).toEqual(["codex-1"]);
		expect(t.calls.filter(call => call.startsWith("listArenas"))).toHaveLength(2);
	});

	test("forget drops every answer, and catch-up reads each listed repository that has none", async () => {
		const t = setup();
		t.arenas.forget();
		expect(t.state.arenas).toEqual({});
		t.arenas.catchUp();
		await settle();
		expect(t.state.arenas[REPO]).toEqual(listOf(BOTH));
	});

	test("reads asked for by changes are spaced out, and a Timber without arenas is asked again only on Refresh", async () => {
		const t = setup();
		t.arenas.request(REPO);
		t.arenas.request(REPO);
		t.arenas.request(REPO);
		await settle();
		expect(t.calls).toEqual([`listArenas ${REPO}`]);
		t.clock.advance(15_000);
		await settle();
		expect(t.calls).toEqual([`listArenas ${REPO}`, `listArenas ${REPO}`]);

		t.state.arenas = { [REPO]: { state: "unsupported" } };
		t.clock.advance(15_000);
		t.arenas.request(REPO);
		await settle();
		expect(t.calls).toHaveLength(2);
		await t.arenas.refresh(REPO);
		expect(t.calls).toHaveLength(3);
	});
});

describe("showing an arena's dashboard", () => {
	test("shows it for a listed repository only, and leaves the same one as it is", () => {
		const t = setup();
		t.arenas.showArena("/work/elsewhere", "demo");
		expect(t.state.main).toBeNull();
		t.arenas.showArena(REPO, "demo");
		const shown = t.state.main;
		t.arenas.showArena(REPO, "demo");
		expect(t.state.main).toBe(shown);
	});
});
