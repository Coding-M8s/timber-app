import { describe, expect, test } from "bun:test";
import { sampleRepositories } from "../src/mainview/engine/mock";
import type { AsleepWorktree } from "../src/shared/sleeping-sessions";
import type { OnScreen } from "../src/mainview/on-screen";
import { type AppState, type Operation, type SavedChip, initialState, withTerminal, withoutSession } from "../src/mainview/store/state";
import { type TerminalSessionsEngine, type TerminalSessionsHost, type TerminalSessionsState, createTerminalSessions, timberSessionStopped } from "../src/mainview/store/terminal-sessions";
import type { RunChopRequest, RunChopResult } from "../src/shared/chops";
import type { Repository, Worktree } from "../src/shared/model";
import type { SavedSessions } from "../src/shared/saved-sessions";
import type { SleepOutcome, SleepRequest } from "../src/shared/sleep";
import type { OpenTerminalRequest, OpenTerminalResult, PasteResult, TerminalOutput, TerminalSession } from "../src/shared/terminal";
import type { TimberSettingsReadResult } from "../src/shared/timber-config";
import { single } from "../src/mainview/tiling/layout";
import { forgetLayout, getLayout, setLayout } from "../src/mainview/tiling/layout-state";

/*
 * The terminal sessions module on its own: a fake engine whose answers the
 * test sets or holds, plain state, and host functions that record what they
 * were asked and change that state as the store would, with no store and no
 * component. The store-level wiring stays in the store's own tests, such as
 * tests/sessions.test.tsx and tests/session-restore.test.tsx.
 */

const REPO = "/work/timber";
const FEATURE = "/work/timber-worktrees/feature";
const OTHER = "/work/timber-worktrees/other";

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
	worktrees: [worktree(REPO, { primary: true }), ...paths.map(path => worktree(path))],
});

const session = (id: string, path: string, fields: Partial<TerminalSession> = {}): TerminalSession => ({
	id, kind: "terminal", name: id, repository: REPO, worktree: `id:${path}`, path, shell: "/bin/sh", command: "/bin/sh", state: { kind: "running" }, status: null, children: [], ...fields,
});

const chip = (id: string, path: string, index = 0): SavedChip => ({
	id, repository: REPO, worktree: `id:${path}`, path, index, saved: { kind: "terminal" },
});

const request = (path: string, fields: Partial<OpenTerminalRequest> = {}): OpenTerminalRequest => ({ repository: REPO, worktree: path, cols: 80, rows: 24, ...fields });

/** Timber's settings for the repository, with `[agent] wait_for_setup` as asked. */
const settingsWaiting = (wait: boolean) => ({
	outcome: "read", command: "timber config show", settings: { effective: { agent: { wait_for_setup: wait } } },
}) as unknown as TimberSettingsReadResult;

function setup(start: Partial<TerminalSessionsState> = {}) {
	let state: TerminalSessionsState = { ...initialState, loaded: true, repositories: [repository([FEATURE, OTHER])], ...start };
	const asked = {
		opened: [] as OpenTerminalRequest[],
		closed: [] as string[],
		dropped: [] as { worktree: string; index: number }[],
		forgotten: [] as string[][],
		slept: [] as SleepRequest[],
		snoozed: [] as [string, boolean][],
		taken: 0,
		toasts: [] as { text: string; problem: boolean }[],
		selected: [] as string[],
		drawn: [] as [string, number][],
		sleepable: [] as string[][],
		forgottenNow: 0,
		moved: [] as [string, string][],
		chops: [] as RunChopRequest[],
		revealed: [] as string[],
	};
	/** Who listens to the engine's terminal output, as `watchTerminal` asks. */
	const outputListeners = new Set<(part: TerminalOutput) => void>();
	let nextId = 0;
	/** How the engine answers a start; the test may hold or change it. */
	const answers = {
		open: async (opened: OpenTerminalRequest): Promise<OpenTerminalResult> => ({
			outcome: "opened",
			session: session(`s${++nextId}`, opened.worktree, opened.timberWorktreeSetup ? { kind: "timber", name: "Setup" } : opened.agent ? { kind: "agent", name: opened.agent } : {}),
		}),
		sleep: async (_asking: SleepRequest): Promise<SleepOutcome[]> => [],
		saved: null as SavedSessions | null,
		elsewhere: false,
		asleep: [] as AsleepWorktree[],
		settings: settingsWaiting(false),
		chop: async (run: RunChopRequest): Promise<RunChopResult> => ({ outcome: "opened", session: session(`s${++nextId}`, run.worktree, { name: run.chop }) }),
		paste: async (): Promise<PasteResult> => ({ outcome: "pasted" }),
		move: async (): Promise<boolean> => true,
	};
	const engine: TerminalSessionsEngine = {
		openTerminal: async opened => {
			asked.opened.push(opened);
			return answers.open(opened);
		},
		closeTerminal: async id => void asked.closed.push(id),
		readSleepingSaved: async () => answers.asleep,
		renameTerminal: async (id, name) => {
			const known = state.terminals.find(candidate => candidate.id === id);
			return known ? { ...known, name } : null;
		},
		readTerminal: async () => null,
		drawnTerminal: (id, seq) => void asked.drawn.push([id, seq]),
		onTerminalOutput: listener => {
			outputListeners.add(listener);
			return () => outputListeners.delete(listener);
		},
		sleepable: async ids => {
			asked.sleepable.push([...ids]);
			return Object.fromEntries(ids.map(id => [id, id === "busy" ? "it is busy" : null]));
		},
		sleepSessions: async asking => {
			asked.slept.push(asking);
			return answers.sleep(asking);
		},
		setSnoozed: async (worktreeId, on) => void asked.snoozed.push([worktreeId, on]),
		takeSavedSessions: async () => {
			asked.taken += 1;
			const saved = answers.saved;
			answers.saved = null;
			return saved;
		},
		savedSessionsElsewhere: async () => answers.elsewhere,
		forgetSavedSessions: async worktrees => void asked.forgotten.push([...worktrees]),
		dropSavedSession: async dropped => void asked.dropped.push(dropped),
		moveSavedSessions: async (from, to) => {
			asked.moved.push([from, to]);
			return answers.move();
		},
		readTimberSettings: async () => answers.settings,
		runChop: async run => {
			asked.chops.push(run);
			return answers.chop(run);
		},
		pasteTerminal: async () => answers.paste(),
	};
	const update = (patch: Partial<AppState>) => {
		state = { ...state, ...patch };
	};
	const host: TerminalSessionsHost = {
		engine,
		// The pane layouts have tests of their own (tests/pane-saves.test.ts).
		panes: { restore: () => undefined, slept: () => undefined },
		// The kept file and diff tabs too (tests/doc-restore.test.ts): none here.
		restoreDocs: () => ({ patch: {}, idOf: () => null, opened: [] }),
		readRestoredFiles: () => undefined,
		state: () => state,
		// As the store does: every change makes a new state, so a value read before it stays as it was.
		update,
		onScreen: () => ({ kind: "workspace" }) as unknown as OnScreen,
		// As the store does: the operation is listed while the task runs, so a second ask in that worktree is dropped.
		async track(operation: Operation, task) {
			update({ operations: [...state.operations, operation] });
			try {
				await task();
			} finally {
				update({ operations: state.operations.filter(candidate => candidate !== operation) });
			}
		},
		showToast: (text, problem = false) => void asked.toasts.push({ text, problem }),
		select: worktreeId => {
			asked.selected.push(worktreeId);
			const listed = state.repositories.flatMap(candidate => candidate.worktrees.map(found => ({ repository: candidate.path, worktree: found })))
				.find(candidate => candidate.worktree.id === worktreeId);
			if (listed) update({ selection: { repository: listed.repository, worktree: worktreeId } as AppState["selection"] });
		},
		showWorkspace: () => update({ tab: "workspace" }),
		listedReported: (repositoryPath, reported) => state.repositories.find(candidate => candidate.path === repositoryPath)?.worktrees.find(candidate => candidate.id === reported.id || candidate.path === reported.path),
		keepAgentStarts: () => {},
		revealSession: id => void asked.revealed.push(id),
	};
	const sessions = createTerminalSessions(host);
	const print = (part: TerminalOutput) => {
		for (const listener of [...outputListeners]) listener(part);
		sessions.terminalOutput(part);
	};
	/** A change the engine reports, taken into the state and told to the module as the store does. */
	const hear = (id: string, changed: TerminalSession | null) => {
		const before = state.terminals.find(candidate => candidate.id === id);
		if (changed) update({ terminals: withTerminal(state.terminals, id, changed) });
		else update(withoutSession(state, id));
		sessions.sessionChanged({ id, session: changed }, before);
	};
	return { now: () => state, update, asked, answers, sessions, print, hear };
}

describe("starting a session in its worktree's turn", () => {
	test("a second ask while one is being answered there is dropped, and one in turn waits for it", async () => {
		const { asked, answers, sessions, now } = setup();
		const held = gate();
		const open = answers.open;
		answers.open = async opened => (opened.worktree === FEATURE && await held.promise, open(opened));
		const first = sessions.openTerminal(request(FEATURE));
		expect(await sessions.openTerminal(request(FEATURE))).toBeNull();
		const inTurn = sessions.openTerminalInTurn(request(FEATURE));
		// Another worktree is free.
		expect(await sessions.openTerminal(request(OTHER))).toBe("s1");
		held.open();
		expect(await first).toBe("s2");
		expect(await inTurn).toBe("s3");
		expect(asked.opened.map(opened => opened.worktree)).toEqual([FEATURE, OTHER, FEATURE]);
		expect(now().operations).toEqual([]);
		expect(now().terminals.map(known => known.id).sort()).toEqual(["s1", "s2", "s3"]);
	});

	test("several in turn all start, one after another", async () => {
		const { asked, answers, sessions } = setup();
		const held = gate();
		const open = answers.open;
		answers.open = async opened => (await held.promise, open(opened));
		const first = sessions.openTerminal(request(FEATURE));
		const second = sessions.openTerminalInTurn(request(FEATURE));
		const third = sessions.openTerminalInTurn(request(FEATURE));
		held.open();
		expect(await Promise.all([first, second, third])).toEqual(["s1", "s2", "s3"]);
		expect(asked.opened.length).toBe(3);
	});

	test("a start that failed is said in the worktree's pane", async () => {
		const { answers, sessions, now } = setup();
		answers.open = async () => ({ outcome: "failed", message: "No shell", command: "sh" });
		expect(await sessions.openTerminal(request(FEATURE))).toBeNull();
		expect(now().terminalProblem).toEqual({ worktree: `id:${FEATURE}`, agent: null, message: "No shell", command: "sh" });
	});

	test("nothing starts in a worktree Timber is removing", async () => {
		const { asked, sessions } = setup({ removals: [{ repository: REPO, worktree: worktree(FEATURE), toast: "Removed feature", status: { kind: "running" } }] });
		expect(await sessions.openTerminal(request(FEATURE))).toBeNull();
		expect(asked.opened).toEqual([]);
	});
});

describe("sleeping chips", () => {
	test("a chip closed while its session starts does not keep the session", async () => {
		const sleeping = chip("saved-0", FEATURE);
		const { asked, answers, sessions, now } = setup({ savedChips: [sleeping], shownSessions: { [`id:${FEATURE}`]: "saved-0" } });
		const held = gate();
		const open = answers.open;
		answers.open = async opened => (await held.promise, open(opened));
		const waking = sessions.wakeChip("saved-0");
		await settle();
		await sessions.closeTerminal("saved-0");
		expect(asked.dropped).toEqual([{ worktree: `id:${FEATURE}`, index: 0 }]);
		held.open();
		await waking;
		expect(asked.closed).toEqual(["s1"]);
		expect(now().terminals).toEqual([]);
	});

	test("a chip chosen again while it waits its turn is asked for once", async () => {
		const sleeping = chip("saved-0", FEATURE);
		const { asked, answers, sessions, now } = setup({ savedChips: [sleeping], shownSessions: { [`id:${FEATURE}`]: "saved-0" } });
		const held = gate();
		const open = answers.open;
		answers.open = async opened => (await held.promise, opened.restore ? { outcome: "failed", message: "Not today" } : open(opened));
		const other = sessions.openTerminal(request(FEATURE));
		const first = sessions.wakeChip("saved-0");
		const again = sessions.wakeChip("saved-0");
		held.open();
		await Promise.all([other, first, again]);
		expect(asked.opened.filter(opened => opened.restore !== undefined).length).toBe(1);
		expect(now().waitingWakes).toEqual([]);
	});

	test("a woken chip's session takes its place as the chosen chip", async () => {
		const sleeping = chip("saved-0", FEATURE);
		const { sessions, now } = setup({ savedChips: [sleeping], shownSessions: { [`id:${FEATURE}`]: "saved-0" } });
		await sessions.wakeChip("saved-0");
		expect(now().settledChips).toEqual(["saved-0"]);
		expect(now().shownSessions[`id:${FEATURE}`]).toBe("s1");
	});

	test("a snooze that a session refuses leaves the worktree awake and says why", async () => {
		const { answers, sessions, now } = setup({ terminals: [session("a", FEATURE, { name: "Shell" })] });
		answers.sleep = async asking => asking.sessions.map(id => ({ id, outcome: "kept", reason: "it is busy" }));
		await sessions.snoozeWorktree(`id:${FEATURE}`);
		expect(now().snoozed).toEqual([]);
		expect(now().terminalProblem?.message).toBe("Shell was not put to sleep: it is busy");
		expect(now().sleepRefusals).toEqual({ a: "it is busy" });
	});

	test("a snooze with nothing running marks the worktree and closes what ended", async () => {
		const { asked, sessions, now } = setup({ terminals: [session("done", FEATURE, { state: { kind: "exited", exitCode: 0, signal: null } })] });
		await sessions.snoozeWorktree(`id:${FEATURE}`);
		expect(asked.closed).toEqual(["done"]);
		expect(now().snoozed).toEqual([`id:${FEATURE}`]);
	});

	test("a session running in a snoozed worktree wakes it", () => {
		const { asked, sessions, now } = setup({ snoozed: [`id:${FEATURE}`], terminals: [session("a", FEATURE)] });
		sessions.wakeRunningSnoozes();
		expect(now().snoozed).toEqual([]);
		expect(asked.snoozed).toEqual([[`id:${FEATURE}`, false]]);
	});

	test("dropping sleeping chips settles them and forgets their worktrees' saved sessions", () => {
		const { asked, sessions, now } = setup({ savedChips: [chip("saved-0", FEATURE), chip("saved-1", OTHER)], snoozed: [`id:${FEATURE}`] });
		sessions.dropSleepingChips(sleeping => sleeping.path === FEATURE);
		expect(now().settledChips).toEqual(["saved-0"]);
		expect(now().snoozed).toEqual([]);
		expect(asked.forgotten).toEqual([[`id:${FEATURE}`]]);
	});
});

describe("ending sessions whose worktree is gone", () => {
	test("a worktree the list lost ends its sessions, drops its chips, and forgets its pane layout", () => {
		const { asked, sessions, now, update } = setup({
			terminals: [session("a", FEATURE), session("b", OTHER)],
			savedChips: [chip("saved-0", FEATURE), chip("saved-1", OTHER)],
		});
		update({ repositories: [repository([])] });
		setLayout(`id:${FEATURE}`, single("p", ["a", "saved-0"]));
		sessions.endOrphanTerminals();
		expect(asked.closed).toEqual(["a", "b"]);
		expect(asked.toasts).toHaveLength(2);
		expect(now().settledChips).toEqual(["saved-0", "saved-1"]);
		// Its pane layout goes too (issue 840).
		expect(getLayout(`id:${FEATURE}`)).toBeUndefined();
	});

	test("a repository Timber could not list keeps its sessions", () => {
		const { asked, sessions, update } = setup({ terminals: [session("a", FEATURE)] });
		update({ repositories: [{ ...repository([]), failure: "Timber could not list the worktrees" }] });
		sessions.endOrphanTerminals();
		expect(asked.closed).toEqual([]);
	});
});

describe("chips held while Timber moves a worktree's folder", () => {
	const MOVED = "/work/timber-worktrees/moved";

	test("a reload during a move keeps the chips, and they go to the new worktree and start there", async () => {
		const { asked, answers, sessions, now, update } = setup({
			savedChips: [chip("saved-0", FEATURE), chip("saved-1", OTHER)],
			shownSessions: { [`id:${FEATURE}`]: "saved-0" },
			selection: { repository: REPO, worktree: `id:${FEATURE}` } as AppState["selection"],
			snoozed: [`id:${FEATURE}`],
			tab: "workspace",
		});
		setLayout(`id:${FEATURE}`, single("p", ["saved-0"]));
		const held = sessions.holdChips(`id:${FEATURE}`);
		// The reload after Timber moved the folder: the old worktree is gone, the new one is listed, and the selection went elsewhere.
		update({ repositories: [repository([MOVED])], selection: null });
		sessions.endOrphanTerminals();
		expect(now().settledChips).toEqual(["saved-1"]);
		expect(getLayout(`id:${FEATURE}`)).toBeDefined();
		// A reload while the saved sessions move keeps them too.
		const moving = gate();
		answers.move = async () => (await moving.promise, true);
		const done = held.moveTo({ id: `id:${MOVED}`, path: MOVED });
		await settle();
		sessions.endOrphanTerminals();
		expect(now().settledChips).toEqual(["saved-1"]);
		moving.open();
		await done;
		expect(asked.moved).toEqual([[`id:${FEATURE}`, `id:${MOVED}`]]);
		expect(getLayout(`id:${FEATURE}`)).toBeUndefined();
		expect(getLayout(`id:${MOVED}`)).toBeDefined();
		expect(now().selection?.worktree).toBe(`id:${MOVED}`);
		// The chip, its choice, and the snooze went along, and Wake started it in the new folder.
		expect(asked.opened.map(opened => opened.worktree)).toEqual([MOVED]);
		expect(now().settledChips).toEqual(["saved-1", "saved-0"]);
		expect(now().shownSessions[`id:${MOVED}`]).toBe("s1");
		// The snooze moved with them, so starting them woke the new worktree.
		expect(asked.snoozed).toEqual([[`id:${MOVED}`, false]]);
		expect(now().snoozed).toEqual([]);
		forgetLayout(`id:${MOVED}`);
	});

	test("saved sessions the engine did not move still go to the new worktree and start there", async () => {
		const { answers, sessions, now, update } = setup({ savedChips: [chip("saved-0", FEATURE)], shownSessions: { [`id:${FEATURE}`]: "saved-0" }, tab: "workspace" });
		answers.move = async () => {
			throw new Error("the bridge closed");
		};
		const held = sessions.holdChips(`id:${FEATURE}`);
		update({ repositories: [repository([MOVED])] });
		await held.moveTo({ id: `id:${MOVED}`, path: MOVED });
		expect(now().savedChips[0]).toMatchObject({ worktree: `id:${MOVED}`, path: MOVED });
		expect(now().terminals.map(known => known.path)).toEqual([MOVED]);
		// A worktree that was not selected when held is not selected after.
		expect(now().selection).toBeNull();
	});

	test("chips moved to the same worktree only start again, with nothing moved", async () => {
		const { asked, sessions, now } = setup({ savedChips: [chip("saved-0", FEATURE)], shownSessions: { [`id:${FEATURE}`]: "saved-0" }, tab: "workspace" });
		expect(await sessions.holdChips(`id:${FEATURE}`).moveTo({ id: `id:${FEATURE}`, path: FEATURE })).toBeNull();
		expect(asked.moved).toEqual([]);
		expect(now().terminals.map(known => known.path)).toEqual([FEATURE]);
	});

	test("moving the chips answers what did not start again", async () => {
		const { answers, sessions } = setup({ savedChips: [chip("saved-0", FEATURE)], shownSessions: { [`id:${FEATURE}`]: "saved-0" }, tab: "workspace" });
		answers.open = async () => ({ outcome: "failed", message: "No shell", command: "sh" });
		expect(await sessions.holdChips(`id:${FEATURE}`).moveTo({ id: `id:${FEATURE}`, path: FEATURE })).toBe("A sleeping session did not start; its pane says why.");
	});

	test("dropped chips settle, their saved sessions and pane layout are forgotten, and a reload no longer keeps any", () => {
		const { asked, sessions, now, update } = setup({ savedChips: [chip("saved-0", FEATURE)] });
		setLayout(`id:${FEATURE}`, single("p", ["saved-0"]));
		sessions.holdChips(`id:${FEATURE}`).drop();
		expect(now().settledChips).toEqual(["saved-0"]);
		expect(asked.forgotten).toEqual([[`id:${FEATURE}`]]);
		expect(getLayout(`id:${FEATURE}`)).toBeUndefined();
		update({ savedChips: [...now().savedChips, chip("saved-1", FEATURE, 1)], repositories: [repository([])] });
		sessions.endOrphanTerminals();
		expect(now().settledChips).toEqual(["saved-0", "saved-1"]);
	});
});

describe("setup and the agent that waits for it", () => {
	const reported = { id: `id:${FEATURE}`, path: FEATURE, branch: "feature" };

	test("a workflow's agent carries what the person saw, null too, and nothing when nothing was shown (issue 1415)", async () => {
		const { asked, sessions } = setup();
		const agents = [
			{ kind: "workflow" as const, workflow: "review", shown: "claude --permission-mode plan" },
			{ kind: "workflow" as const, workflow: "explore", agent: "codex", shown: null },
			{ kind: "workflow" as const, workflow: "review" },
		];
		for (const agent of agents) {
			sessions.startSessionsIn(REPO, reported, { setup: false, agent });
			await settle();
		}
		expect(asked.opened.map(opened => opened.workflowAgent)).toEqual([
			{ workflow: "review", shown: "claude --permission-mode plan" },
			{ workflow: "explore", agent: "codex", shown: null },
			{ workflow: "review" },
		]);
	});

	test("an agent that waits for setup starts once setup succeeds", async () => {
		const { asked, answers, sessions, now, update } = setup();
		answers.settings = settingsWaiting(true);
		expect(sessions.startSessionsIn(REPO, reported, { setup: true, agent: { kind: "saved", name: "codex" } })).toBe(true);
		await settle();
		expect(asked.opened.map(opened => opened.agent ?? "setup")).toEqual(["setup"]);
		expect(asked.toasts.map(toast => toast.problem)).toEqual([false]);
		const ended = { ...now().terminals[0]!, state: { kind: "exited" as const, exitCode: 0, signal: null } };
		update({ terminals: [ended] });
		sessions.sessionChanged({ id: ended.id, session: ended }, undefined);
		await settle();
		expect(asked.opened.map(opened => opened.agent ?? "setup")).toEqual(["setup", "codex"]);
		expect(now().tab).toBe("workspace");
		expect(asked.selected).toEqual([`id:${FEATURE}`]);
	});

	test("setup that fails holds the agent back and says why", async () => {
		const { asked, answers, sessions, now } = setup();
		answers.settings = settingsWaiting(true);
		sessions.startSessionsIn(REPO, reported, { setup: true, agent: { kind: "saved", name: "codex" } });
		await settle();
		const ended = { ...now().terminals[0]!, state: { kind: "exited" as const, exitCode: 2, signal: null } };
		sessions.sessionChanged({ id: ended.id, session: ended }, undefined);
		await settle();
		expect(asked.opened).toHaveLength(1);
		expect(asked.toasts.at(-1)?.problem).toBe(true);
	});

	test("an agent that does not wait starts right after setup's start", async () => {
		const { asked, sessions } = setup();
		sessions.startSessionsIn(REPO, reported, { setup: true, agent: { kind: "saved", name: "codex" } });
		await settle();
		expect(asked.opened.map(opened => opened.agent ?? "setup")).toEqual(["setup", "codex"]);
	});

	test("a worktree not in the list starts nothing", () => {
		const { asked, sessions } = setup();
		expect(sessions.startSessionsIn(REPO, { id: "gone", path: "/gone", branch: "gone" }, { setup: true, agent: null })).toBe(false);
		expect(asked.opened).toEqual([]);
	});

	test("a Timber session stops when it ends, goes on as a shell, or is closed, judged by the session before the change", () => {
		const setupRunning = session("t", FEATURE, { kind: "timber" });
		expect(timberSessionStopped([setupRunning], { id: "t", session: null })).toBe(true);
		expect(timberSessionStopped([setupRunning], { id: "t", session: { ...setupRunning, state: { kind: "exited", exitCode: 0, signal: null } } })).toBe(true);
		expect(timberSessionStopped([setupRunning], { id: "t", session: setupRunning })).toBe(false);
		expect(timberSessionStopped([{ ...setupRunning, state: { kind: "exited", exitCode: 0, signal: null } }], { id: "t", session: null })).toBe(false);
		expect(timberSessionStopped([session("s", FEATURE)], { id: "s", session: null })).toBe(false);
	});
});

describe("the sessions of the last run", () => {
	const saved: SavedSessions = { worktrees: { [`id:${FEATURE}`]: { shown: 0, sessions: [{ kind: "terminal" }] } } };

	test("are asked for once, when both the list of worktrees and the list of sessions are in", async () => {
		const { asked, answers, sessions, now, update } = setup({ loaded: false });
		answers.saved = saved;
		sessions.restoreOnce();
		sessions.listed();
		await settle();
		expect(asked.taken).toBe(0);
		update({ loaded: true });
		sessions.restoreOnce();
		sessions.restoreOnce();
		await settle();
		expect(asked.taken).toBe(1);
		expect(now().savedChips.map(saved => saved.worktree)).toEqual([`id:${FEATURE}`]);
	});

	test("a hand-over before the first ask waits for it, and one after shows them without a selection", async () => {
		const { asked, answers, sessions, now } = setup();
		sessions.savedSessionsHandedOver();
		await settle();
		expect(asked.taken).toBe(0);
		sessions.listed();
		await settle();
		expect(asked.taken).toBe(1);
		answers.saved = saved;
		sessions.savedSessionsHandedOver();
		await settle();
		expect(now().savedChips).toHaveLength(1);
		expect(asked.selected).toEqual([]);
		expect(asked.toasts).toHaveLength(1);
	});

	test("a hand-over that hands nothing over still shows what sleeps (issue 1221)", async () => {
		const { answers, asked, sessions, now } = setup({ repositories: [repository([FEATURE])] });
		sessions.listed();
		await settle();
		answers.asleep = [{ worktree: `id:${FEATURE}`, snoozed: false, sessions: [{ index: 1, session: { kind: "terminal" } }] }];
		sessions.savedSessionsHandedOver();
		await settle();
		expect(now().savedChips.map(chip => chip.index)).toEqual([1]);
		expect(asked.toasts).toEqual([]);
	});

	test("saved by another running copy: a toast says so", async () => {
		const { answers, asked, sessions } = setup();
		answers.elsewhere = true;
		sessions.listed();
		await settle();
		expect(asked.toasts).toHaveLength(1);
	});
});

describe("more of the module's rules", () => {
	test("a start whose agent left Settings keeps the sleeping chip, with why (issue 1221)", async () => {
		const sleeping = chip("saved-0", FEATURE);
		const { answers, sessions, now } = setup({ savedChips: [sleeping], shownSessions: { [`id:${FEATURE}`]: "saved-0" } });
		answers.open = async () => ({ outcome: "not-configured", message: "codex is not in Settings" });
		await sessions.wakeChip("saved-0");
		expect(now().settledChips).toEqual([]);
		expect(now().terminalProblem?.message).toBe("codex is not in Settings");
	});

	test("a session that ended while its start was answered stays ended", async () => {
		const { answers, sessions, now, update } = setup();
		const open = answers.open;
		answers.open = async opened => {
			const answer = await open(opened);
			if (answer.outcome === "opened") update({ terminals: [{ ...answer.session, state: { kind: "exited", exitCode: 1, signal: null } }] });
			return answer;
		};
		await sessions.openTerminal(request(FEATURE));
		expect(now().terminals[0]?.state).toEqual({ kind: "exited", exitCode: 1, signal: null });
	});

	test("Wake starts every sleeping chip of a worktree, not just the chosen one", async () => {
		const { asked, sessions, now } = setup({ savedChips: [chip("saved-0", FEATURE, 0), chip("saved-1", FEATURE, 1)], shownSessions: { [`id:${FEATURE}`]: "saved-0" } });
		await sessions.wakeWorktree(`id:${FEATURE}`);
		expect(asked.opened).toHaveLength(2);
		expect(now().settledChips).toEqual(["saved-0", "saved-1"]);
	});

	test("selecting a worktree starts its chosen sleeping chip only when the selection moved and the Workspace tab shows", () => {
		const { asked, sessions, update } = setup({ savedChips: [chip("saved-0", FEATURE)], tab: "issues" as AppState["tab"] });
		update({ selection: { repository: REPO, worktree: `id:${FEATURE}` } as AppState["selection"] });
		sessions.wakeIfMoved(`id:${FEATURE}`);
		sessions.wakeShown(`id:${FEATURE}`);
		expect(asked.opened).toEqual([]);
		update({ tab: "workspace" });
		sessions.wakeIfMoved(null);
		expect(asked.opened).toHaveLength(1);
	});

	test("asking which sessions can sleep is spaced out unless a menu asks fresh", async () => {
		const { asked, sessions, now } = setup();
		await sessions.checkSleepable(["busy", "free"]);
		await sessions.checkSleepable(["busy", "free"], false);
		expect(asked.sleepable).toEqual([["busy", "free"]]);
		expect(now().sleepRefusals).toEqual({ busy: "it is busy" });
		await sessions.checkSleepable(["free"]);
		expect(asked.sleepable).toEqual([["busy", "free"], ["free"]]);
	});

	test("a session that could not be put to sleep says why in its pane", async () => {
		const { answers, sessions, now } = setup({ terminals: [session("a", FEATURE, { name: "Shell" })] });
		answers.sleep = async () => { throw new Error("bridge closed"); };
		await sessions.sleepSession("a");
		expect(now().terminalProblem?.message).toBe("Shell was not put to sleep: The app did not hear whether it slept: bridge closed");
	});

	test("a removed worktree ends its sessions and drops its sleeping chips", () => {
		const { asked, sessions, now } = setup({ terminals: [session("a", FEATURE), session("b", OTHER)], savedChips: [chip("saved-0", FEATURE)] });
		setLayout(`id:${FEATURE}`, single("p", ["a", "saved-0"]));
		setLayout(`id:${OTHER}`, single("q", ["b"]));
		sessions.closeTerminalsOf(REPO, FEATURE);
		expect(asked.closed).toEqual(["a"]);
		expect(now().settledChips).toEqual(["saved-0"]);
		// Its pane layout goes with it (issue 840); another worktree keeps its own.
		expect(getLayout(`id:${FEATURE}`)).toBeUndefined();
		expect(getLayout(`id:${OTHER}`)).toBeDefined();
		forgetLayout(`id:${OTHER}`);
	});

	test("a rename keeps the engine's answer only while the session is known", async () => {
		const { sessions, now } = setup({ terminals: [session("a", FEATURE)] });
		expect(await sessions.renameTerminal("a", "Tests")).toBe(true);
		expect(now().terminals[0]?.name).toBe("Tests");
		expect(await sessions.renameTerminal("gone", "Tests")).toBe(false);
	});

	test("output of a session no pane draws is acknowledged at once and marks it unseen", () => {
		const { asked, sessions, now, print } = setup({ terminals: [session("a", FEATURE)] });
		const draws: number[] = [];
		const stop = sessions.watchTerminal("a", (draw, done) => {
			draws.push(draw.seq);
			done();
		});
		print({ id: "a", seq: 1, data: "hi" } as TerminalOutput);
		stop();
		print({ id: "a", seq: 2, data: "there" } as TerminalOutput);
		expect(asked.drawn.map(([, seq]) => seq)).toContain(2);
		expect(now().unseenSessions).toEqual(["a"]);
	});

	test("the sessions of the last run select the worktree saved as selected", async () => {
		const { asked, answers, sessions } = setup();
		answers.saved = {
			selected: `id:${FEATURE}`,
			worktrees: { [`id:${FEATURE}`]: { shown: 0, sessions: [{ kind: "terminal" }] } },
		};
		sessions.listed();
		await settle();
		expect(asked.selected).toEqual([`id:${FEATURE}`]);
	});
});

/** An answer held back until the test lets it go. */
function held<A extends unknown[], R>(answer: (...args: A) => Promise<R>) {
	const release = gate();
	const made: R[] = [];
	return {
		made,
		open: () => release.open(),
		answer: async (...args: A) => {
			const result = await answer(...args);
			made.push(result);
			await release.promise;
			return result;
		},
	};
}

/** The session a held answer will bring. */
function brought(result: OpenTerminalResult | RunChopResult | undefined): TerminalSession {
	if (result === undefined || (result.outcome !== "opened" && result.outcome !== "sent")) throw new Error("No session was made");
	return result.session;
}

describe("a session that goes before its start is answered", () => {
	test("closed as heard from the engine, it does not come back, and the next one is kept", async () => {
		const { answers, sessions, now, hear } = setup();
		const open = answers.open;
		const late = held(open);
		answers.open = late.answer;
		const starting = sessions.openTerminal(request(FEATURE));
		await settle();
		const made = brought(late.made[0]);
		hear(made.id, made);
		hear(made.id, null);
		late.open();
		expect(await starting).toBe(made.id);
		expect(now().terminals).toEqual([]);
		expect(now().terminalProblem).toBeNull();
		answers.open = open;
		await sessions.openTerminal(request(FEATURE));
		expect(now().terminals.length).toBe(1);
	});

	test("closed by the person, it does not come back", async () => {
		const { answers, sessions, now, hear } = setup();
		const late = held(answers.open);
		answers.open = late.answer;
		const starting = sessions.openTerminal(request(FEATURE));
		await settle();
		const made = brought(late.made[0]);
		hear(made.id, made);
		await sessions.closeTerminal(made.id);
		late.open();
		await starting;
		expect(now().terminals).toEqual([]);
	});

	test("a woken chip's session closed before the answer takes its chip with it, and the wake does not count as failed", async () => {
		const sleeping = chip("saved-0", FEATURE);
		const { asked, answers, sessions, now, hear } = setup({ savedChips: [sleeping] });
		const late = held(answers.open);
		answers.open = late.answer;
		const waking = sessions.wakeWorktree(`id:${FEATURE}`);
		await settle();
		// As the engine tells it: the session first, saying which chip it took.
		const made = brought(late.made[0]);
		hear(made.id, { ...made, restored: { worktree: `id:${FEATURE}`, index: 0 } });
		hear(made.id, null);
		late.open();
		expect(await waking).toBeNull();
		expect(now().terminals).toEqual([]);
		expect(now().settledChips).toEqual(["saved-0"]);
		expect(asked.closed).toEqual([]);
	});

	test("a woken chip's session closed with no chip named still settles the chip", async () => {
		const sleeping = chip("saved-0", FEATURE);
		const { answers, sessions, now, hear } = setup({ savedChips: [sleeping] });
		const late = held(answers.open);
		answers.open = late.answer;
		const waking = sessions.wakeChip("saved-0");
		await settle();
		hear(brought(late.made[0]).id, null);
		late.open();
		await waking;
		expect(now().settledChips).toEqual(["saved-0"]);
	});

	test("put to sleep before the answer, its chip still sleeps and no session comes back", async () => {
		const sleeping = chip("saved-0", FEATURE);
		const { answers, sessions, now, hear } = setup({ savedChips: [sleeping] });
		const late = held(answers.open);
		answers.open = late.answer;
		const waking = sessions.wakeChip("saved-0");
		await settle();
		const made = brought(late.made[0]);
		hear(made.id, { ...made, restored: { worktree: `id:${FEATURE}`, index: 0 } });
		sessions.sessionsSlept({ slept: [{ id: made.id, tag: { worktree: `id:${FEATURE}`, index: 0 }, saved: { kind: "terminal" } }], snoozed: null });
		hear(made.id, null);
		late.open();
		await waking;
		expect(now().terminals).toEqual([]);
		expect(now().settledChips).toEqual([]);
		expect(now().savedChips.map(candidate => candidate.id)).toEqual(["saved-0"]);
	});

	test("setup closed before its answer holds back the agent that waits for it", async () => {
		const { asked, answers, sessions, now, hear } = setup();
		answers.settings = settingsWaiting(true);
		const late = held(answers.open);
		answers.open = late.answer;
		sessions.startSessionsIn(REPO, worktree(FEATURE) as { id: string; path: string; branch: string }, { setup: true, agent: { kind: "saved", name: "Claude Code" } });
		await settle();
		const made = brought(late.made[0]);
		hear(made.id, made);
		hear(made.id, null);
		late.open();
		await settle();
		expect(now().terminals).toEqual([]);
		expect(asked.opened.length).toBe(1);
		expect(asked.toasts.at(-1)?.text).toContain("setup was closed or stopped before it finished");
	});
});

const chopStart = (name = "Tests") => ({ repository: REPO, worktreeId: `id:${FEATURE}`, worktreePath: FEATURE, name, size: { cols: 80, rows: 24 } });

describe("starting a chop", () => {
	test("it is refused while another session starts there", async () => {
		const { asked, answers, sessions } = setup();
		const late = held(answers.open);
		answers.open = late.answer;
		const starting = sessions.openTerminal(request(FEATURE));
		await settle();
		expect(await sessions.startChop(chopStart())).toBe("another session is starting there. Run it again in a moment.");
		expect(asked.chops).toEqual([]);
		late.open();
		await starting;
		expect(await sessions.startChop(chopStart())).toBeNull();
		expect(asked.chops.length).toBe(1);
	});

	test("a session closed before the answer does not come back", async () => {
		const { answers, sessions, now, hear } = setup();
		const late = held(answers.chop);
		answers.chop = late.answer;
		const starting = sessions.startChop(chopStart());
		await settle();
		const made = brought(late.made[0]);
		hear(made.id, made);
		hear(made.id, null);
		late.open();
		await starting;
		expect(now().terminals).toEqual([]);
		expect(now().shownSessions).toEqual({});
	});

	test("an answer that was lost says it may have started", async () => {
		const { answers, sessions, now } = setup();
		answers.chop = async () => {
			throw new Error("gone");
		};
		await sessions.startChop(chopStart());
		expect(now().terminalProblem).toEqual({ worktree: `id:${FEATURE}`, agent: "Tests", message: "The app did not hear whether Tests started: gone", command: null });
	});

	test("one from the repository asks for approval, never over another dialog", async () => {
		const { asked, answers, sessions, update, now } = setup();
		answers.chop = async () => ({ outcome: "needs-approval", chop: { name: "Tests", text: "bun test" }, path: ".timber/chops.json" }) as unknown as RunChopResult;
		await sessions.startChop(chopStart());
		expect(now().dialog).toMatchObject({ kind: "approve-chop", worktree: `id:${FEATURE}` });
		update({ dialog: { kind: "settings" } });
		await sessions.startChop(chopStart());
		expect(now().dialog).toEqual({ kind: "settings" });
		expect(asked.toasts.at(-1)?.text).toBe("Tests comes from the repository and needs your approval. Run it again once this dialog is closed.");
	});

	test("its session does not clear why setup did not start", async () => {
		const problem = { worktree: `id:${FEATURE}`, agent: "Setup", message: "Setup did not start", command: null };
		const { sessions, now } = setup({ terminalProblem: problem });
		await sessions.startChop(chopStart());
		expect(now().terminals.length).toBe(1);
		expect(now().terminalProblem).toEqual(problem);
	});

	test("sent into an agent that was closed meanwhile, it does not bring the agent back", async () => {
		const { asked, answers, sessions, now, hear } = setup({ terminals: [session("a1", FEATURE, { kind: "agent" })] });
		const late = held(async (_run: RunChopRequest) => ({ outcome: "sent", session: session("a1", FEATURE, { kind: "agent" }) }) as RunChopResult);
		answers.chop = late.answer;
		const sending = sessions.sendChop({ ...chopStart("Ask"), session: "a1" });
		await settle();
		hear("a1", null);
		late.open();
		await sending;
		expect(now().terminals).toEqual([]);
		expect(asked.toasts.length).toBe(1);
	});

	test("a send whose answer was lost says it may have been sent", async () => {
		const { asked, answers, sessions } = setup();
		answers.chop = async () => {
			throw new Error("gone");
		};
		await sessions.sendChop({ ...chopStart("Ask"), session: "a1" });
		expect(asked.toasts).toEqual([{ text: "The app did not hear back about the prompt: gone. It may have been sent: look at the agent before you send it again.", problem: true }]);
	});
});

const reviewPrompt = (state: "pending" | "sent") => ({ what: "review" as const, state });

describe("starting an agent with a review", () => {
	const pasteStart = (pasted: () => void = () => {}) => ({
		repository: REPO, worktree: worktree(FEATURE), agent: "Claude Code", message: "Look again", size: { cols: 80, rows: 24 }, dialog: "send-review" as const, pasted,
	});
	/** A setup whose new agents still have the review to paste. */
	const pending = () => {
		const made = setup({ dialog: { kind: "send-review", worktree: `id:${FEATURE}` } });
		let next = 0;
		made.answers.open = async opened => ({ outcome: "opened", session: session(`r${++next}`, opened.worktree, { kind: "agent", name: "Claude Code", prompt: reviewPrompt("pending") }) });
		return made;
	};

	test("what it was given is done with once it pastes", async () => {
		const { sessions, now, hear } = pending();
		let pasted = 0;
		expect(await sessions.startPasteAgent(pasteStart(() => pasted++))).toBeNull();
		expect(now().dialog).toBeNull();
		hear("r1", { ...now().terminals[0]!, prompt: reviewPrompt("sent") });
		expect(pasted).toBe(1);
	});

	test("pasted before the answer came, also a lost one, what it was given is still done with", async () => {
		for (const lost of [false, true]) {
			const { answers, sessions, now, hear } = pending();
			const open = answers.open;
			const late = held(open);
			answers.open = async opened => {
				const result = await late.answer(opened);
				if (lost) throw new Error("gone");
				return result;
			};
			let pasted = 0;
			const starting = sessions.startPasteAgent(pasteStart(() => pasted++));
			await settle();
			const made = brought(late.made[0]);
			hear(made.id, made);
			hear(made.id, { ...made, prompt: reviewPrompt("sent") });
			expect(pasted).toBe(0);
			late.open();
			const problem = await starting;
			expect(problem === null).toBe(!lost);
			expect(pasted).toBe(1);
			expect(now().terminals[0]?.prompt).toEqual(reviewPrompt("sent"));
		}
	});

	test("closed before the answer, it does not come back, and another can start", async () => {
		const { answers, sessions, now, hear } = pending();
		const open = answers.open;
		const late = held(open);
		answers.open = late.answer;
		let pasted = 0;
		const starting = sessions.startPasteAgent(pasteStart(() => pasted++));
		await settle();
		const made = brought(late.made[0]);
		hear(made.id, made);
		hear(made.id, null);
		late.open();
		expect(await starting).toBeNull();
		expect(now().terminals).toEqual([]);
		expect(now().dialog).toBeNull();
		expect(pasted).toBe(0);
		answers.open = open;
		expect(await sessions.startPasteAgent(pasteStart())).toBeNull();
		expect(now().terminals.length).toBe(1);
	});

	test("none starts while another session starts there, also one that began since the dialog's check", async () => {
		const { asked, answers, sessions } = pending();
		const late = held(answers.open);
		answers.open = late.answer;
		expect(sessions.whyNoPasteAgentNow(REPO, worktree(FEATURE))).toBeNull();
		const starting = sessions.openTerminal(request(FEATURE));
		await settle();
		expect(await sessions.startPasteAgent(pasteStart())).toBe("Another session is starting there. Send again in a moment.");
		expect(asked.opened.length).toBe(1);
		late.open();
		await starting;
	});

	test("a paste whose answer was lost says it may have been pasted", async () => {
		const { answers, sessions } = setup();
		answers.paste = async () => {
			throw new Error("gone");
		};
		expect(await sessions.pasteInto("a1", "Look again")).toEqual({ outcome: "gone", message: "The app did not hear back about the paste: gone. It may have been pasted: look at the agent before you send it again." });
	});
});
