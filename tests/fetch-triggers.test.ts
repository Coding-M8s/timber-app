import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readBranchSync } from "../src/bun/git-engine";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { sessionsOf } from "../src/mainview/store/state";
import { FETCH_TRIGGER_SPACING_MS, createAppStore } from "../src/mainview/store/store";
import type { Engine } from "../src/shared/engine";
import type { Repository, SyncState, Worktree } from "../src/shared/model";
import { defaultPreferences } from "../src/shared/preferences";
import { pushSeen, worktreePushed } from "../src/shared/push-seen";
import { agentTurnEnded } from "../src/shared/session-status";
import { git, makeRepository } from "./support/timber";

const settle = async () => {
	for (let round = 0; round < 8; round += 1) await Bun.sleep(0);
};
/** Wait for a read that runs real Git, which takes longer than a few turns. */
const until = async (done: () => boolean) => {
	for (let round = 0; round < 400 && !done(); round += 1) await Bun.sleep(5);
	await settle();
};
const TIMBER = "/work/timber";
const FEATURE = "/work/timber-worktrees/feat-github-issue-lookup";
const SPIKE = "/work/timber-worktrees/spike-new-idea";
const idOf = (path: string) => sampleRepositories[0]!.worktrees.find(worktree => worktree.path === path)!.id;

/** A schedule the test moves by hand: `due` runs the waits asked for so far, at most `milliseconds` long. */
function manualSchedule() {
	let waits: { task: () => void; milliseconds: number; off: boolean }[] = [];
	const schedule = (task: () => void, milliseconds: number) => {
		const wait = { task, milliseconds, off: false };
		waits.push(wait);
		return () => void (wait.off = true);
	};
	const due = (milliseconds: number) => {
		const now = waits.filter(wait => !wait.off && wait.milliseconds <= milliseconds);
		waits = waits.filter(wait => !now.includes(wait));
		for (const wait of now) wait.task();
	};
	return { schedule, due };
}

/** A mock engine that counts the fetches asked of it. `adjust` changes every repository it reads, in the list and alone. */
function countingEngine(adjust?: (repository: Repository) => Promise<Repository>) {
	const mock = createMockEngine();
	const fetches: string[] = [];
	const engine = {
		...mock,
		fetchNow: (path: string) => {
			fetches.push(path);
			return mock.fetchNow(path);
		},
		...(adjust ? {
			loadRepository: async (path: string) => {
				const read = await mock.loadRepository(path);
				return read && adjust(read);
			},
			listRepositories: async () => Promise.all((await mock.listRepositories()).map(adjust)),
		} : {}),
	};
	return { mock, engine, fetches };
}

async function startedStore(engine: Engine) {
	const clock = manualSchedule();
	const store = createAppStore(engine, clock.schedule);
	store.start();
	await settle();
	return { store, clock };
}

const row = (sync: SyncState | null, head = "a".repeat(40), branch: string | null = "feat"): Worktree => ({
	id: "id", path: "/work/app-worktrees/feat", canonicalPath: "/work/app-worktrees/feat", branch, head, primary: false,
	detached: false, locked: false, prunable: false, pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync, baseCounts: null,
});
const tracking = (ahead: number, behind: number): SyncState => ({ kind: "tracking", upstream: "origin/feat", ahead, behind });

describe("a push seen between two reads", () => {
	test("is a branch published, or level with its upstream after being ahead, or a commit and its push in one read", () => {
		expect(worktreePushed(row({ kind: "unpublished", unpushed: 1 }), row(tracking(0, 0)))).toBe(true);
		expect(worktreePushed(row({ kind: "gone", upstream: "origin/feat" }), row(tracking(0, 0)))).toBe(true);
		expect(worktreePushed(row(tracking(2, 0)), row(tracking(0, 0)))).toBe(true);
		expect(worktreePushed(row(tracking(0, 0)), row(tracking(0, 0), "b".repeat(40)))).toBe(true);
		expect(worktreePushed(row(tracking(1, 0)), row(tracking(0, 0), "b".repeat(40)))).toBe(true);
	});

	test("is not a pull, a fetch, a read that recovered, another branch, or a branch still ahead", () => {
		// A pull: the branch was behind and moved to its upstream.
		expect(worktreePushed(row(tracking(0, 2)), row(tracking(0, 0), "b".repeat(40)))).toBe(false);
		// A fetch that only brought the upstream further.
		expect(worktreePushed(row(tracking(0, 0)), row(tracking(0, 1)))).toBe(false);
		expect(worktreePushed(row(tracking(0, 0)), row(tracking(0, 0)))).toBe(false);
		expect(worktreePushed(row(null), row(tracking(0, 0)))).toBe(false);
		expect(worktreePushed(row(tracking(2, 0)), row(tracking(1, 0)))).toBe(false);
		expect(worktreePushed(row({ kind: "unpublished", unpushed: 1 }), row({ kind: "unpublished", unpushed: 2 }))).toBe(false);
		expect(worktreePushed(row(tracking(2, 0)), row(tracking(0, 0), "a".repeat(40), "other"))).toBe(false);
		expect(worktreePushed(row(tracking(2, 0), "a".repeat(40), null), row(tracking(0, 0), "a".repeat(40), null))).toBe(false);
	});

	test("matches worktrees by identity, and a new worktree is no push", () => {
		const repository = (worktrees: Worktree[]): Repository => ({ ...sampleRepositories[0]!, worktrees });
		expect(pushSeen(repository([row(tracking(1, 0))]), repository([row(tracking(0, 0))]))).toBe(true);
		expect(pushSeen(repository([]), repository([row(tracking(0, 0))]))).toBe(false);
		expect(pushSeen(repository([{ ...row(tracking(1, 0)), id: "other" }]), repository([row(tracking(0, 0))]))).toBe(false);
	});
});

describe("an agent's turn that ended", () => {
	const session = (kind: "agent" | "terminal", state: "working" | "done" | "blocked" | null) => ({
		kind, state: { kind: "running" as const },
		status: state === null ? null : { state, kind: null, progress: null, app: null, title: null, message: null },
	});
	test("is an agent going to done or needs you, never a shell, and never working", () => {
		expect(agentTurnEnded(session("agent", "working"), session("agent", "done"))).toBe(true);
		expect(agentTurnEnded(session("agent", null), session("agent", "blocked"))).toBe(true);
		expect(agentTurnEnded(session("agent", "blocked"), session("agent", "done"))).toBe(true);
		expect(agentTurnEnded(session("agent", "done"), session("agent", "done"))).toBe(false);
		expect(agentTurnEnded(session("agent", "done"), session("agent", "working"))).toBe(false);
		expect(agentTurnEnded(session("terminal", "working"), session("terminal", "done"))).toBe(false);
	});
});

describe("a push made outside the app, in a real repository", () => {
	let root: string;
	let primary: string;
	beforeAll(() => {
		root = mkdtempSync(join(tmpdir(), "timber-app-push-seen-"));
		primary = makeRepository(root, "app");
		const remote = join(root, "remote.git");
		git(root, "init", "--bare", remote);
		git(primary, "remote", "add", "origin", remote);
		git(primary, "push", "--set-upstream", "origin", "main");
		git(primary, "switch", "-c", "feat");
		git(primary, "push", "--set-upstream", "origin", "feat");
		git(primary, "commit", "--allow-empty", "-m", "Work an agent did");
	});
	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	/** The sample repository, with its feature worktree standing as the real branch `feat` does now. */
	const realRead = (branch: string) => async (read: Repository): Promise<Repository> => {
		if (read.path !== TIMBER) return read;
		const sync = (await readBranchSync(join(primary, ".git")))?.get(branch) ?? null;
		const head = git(primary, "rev-parse", branch).trim();
		return { ...read, worktrees: read.worktrees.map(worktree => worktree.path === FEATURE ? { ...worktree, sync, head } : worktree) };
	};

	test("fetches the repository once, and its pull requests are read again", async () => {
		const { mock, engine, fetches } = countingEngine(realRead("feat"));
		const { store } = await startedStore(engine);
		await until(() => store.getState().loaded);
		// The first reads come from the list; this one is the real branch, still ahead.
		mock.announceChange(TIMBER);
		await until(() => store.getState().operations.length === 0);
		expect(store.getState().repositories[0]!.worktrees.find(worktree => worktree.path === FEATURE)!.sync).toMatchObject({ ahead: 1, behind: 0 });
		expect(fetches).toEqual([]);
		const reads = mock.pullRequestReads(TIMBER);

		// An agent pushes from its own terminal: plain Git, nothing the app ran.
		git(primary, "push");
		const refsPushed = git(primary, "for-each-ref");
		mock.announceChange(TIMBER);
		await until(() => fetches.length > 0 && mock.pullRequestReads(TIMBER) > reads);
		expect(store.getState().repositories[0]!.worktrees.find(worktree => worktree.path === FEATURE)!.sync).toMatchObject({ ahead: 0, behind: 0 });
		expect(fetches).toEqual([TIMBER]);
		expect(mock.pullRequestReads(TIMBER)).toBe(reads + 1);
		// No toast for a fetch nobody pressed for.
		expect(store.getState().toasts).toEqual([]);

		// Read again with nothing new: no second fetch.
		mock.announceChange(TIMBER);
		await until(() => store.getState().operations.length === 0);
		expect(fetches).toEqual([TIMBER]);
		// The reads changed no ref of the real repository.
		expect(git(primary, "for-each-ref")).toBe(refsPushed);
	});

	test("a branch published from a terminal fetches too", async () => {
		git(primary, "switch", "-c", "feat-2");
		git(primary, "commit", "--allow-empty", "-m", "More work");
		const { mock, engine, fetches } = countingEngine(realRead("feat-2"));
		const { store } = await startedStore(engine);
		await until(() => store.getState().loaded);
		mock.announceChange(TIMBER);
		await until(() => store.getState().operations.length === 0);
		expect(fetches).toEqual([]);
		git(primary, "push", "--set-upstream", "origin", "feat-2");
		mock.announceChange(TIMBER);
		await until(() => fetches.length > 0);
		expect(fetches).toEqual([TIMBER]);
	});
});

/** A started store with an agent and a shell in the feature worktree. */
async function withSessions(engine = countingEngine()) {
	const started = await startedStore(engine.engine);
	await started.store.openTerminal({ repository: TIMBER, worktree: FEATURE, cols: 80, rows: 24, agent: "Codex" });
	await started.store.openTerminal({ repository: TIMBER, worktree: FEATURE, cols: 80, rows: 24 });
	await settle();
	const [agent, shell] = sessionsOf(started.store.getState(), idOf(FEATURE));
	const report = async (pairs: string, id = agent!.id) => {
		engine.mock.agentStatus(id, pairs);
		await settle();
	};
	return { ...engine, ...started, agent: agent!, shell: shell!, report };
}

describe("an agent session whose turn ends", () => {
	test("going to done fetches its repository, and its pull requests are read again", async () => {
		const { mock, fetches, report, store } = await withSessions();
		const reads = mock.pullRequestReads(TIMBER);
		await report("state=working");
		expect(fetches).toEqual([]);
		await report("state=done");
		expect(fetches).toEqual([TIMBER]);
		expect(mock.pullRequestReads(TIMBER)).toBe(reads + 1);
		expect(store.getState().toasts).toEqual([]);
	});

	test("going to needs you fetches too", async () => {
		const { fetches, report } = await withSessions();
		await report("state=blocked:kind=permission");
		expect(fetches).toEqual([TIMBER]);
	});

	test("a shell that reports done, and a status change to working, fetch nothing", async () => {
		const { fetches, report, shell } = await withSessions();
		await report("state=working");
		await report("state=working", shell.id);
		await report("state=done", shell.id);
		expect(fetches).toEqual([]);
	});

	test("five triggers inside the window give one fetch, and at most one more after it", async () => {
		const { fetches, report, clock } = await withSessions();
		for (let turn = 0; turn < 5; turn += 1) {
			await report("state=working");
			await report(turn % 2 === 0 ? "state=done" : "state=blocked");
		}
		expect(fetches).toEqual([TIMBER]);
		clock.due(FETCH_TRIGGER_SPACING_MS);
		await settle();
		expect(fetches).toEqual([TIMBER, TIMBER]);
		clock.due(FETCH_TRIGGER_SPACING_MS);
		await settle();
		expect(fetches).toEqual([TIMBER, TIMBER]);
		// After a quiet window, the next turn fetches at once.
		await report("state=working");
		await report("state=done");
		expect(fetches).toEqual([TIMBER, TIMBER, TIMBER]);
	});

	test("with background fetching off, neither trigger fetches", async () => {
		const engine = countingEngine();
		await engine.engine.savePreferences({ fetch: { background: false, intervalMinutes: 5 } });
		const { fetches, report, clock } = await withSessions(engine);
		await report("state=done");
		await report("state=working");
		await report("state=blocked");
		clock.due(FETCH_TRIGGER_SPACING_MS);
		await settle();
		expect(fetches).toEqual([]);
	});

	test("before the preferences were read, nothing is fetched", async () => {
		const counting = countingEngine();
		let answer!: () => void;
		const held = new Promise<void>(resolve => {
			answer = resolve;
		});
		const engine = { ...counting.engine, loadPreferences: async () => {
			await held;
			return defaultPreferences();
		} };
		const { fetches, report } = await withSessions({ ...counting, engine });
		await report("state=done");
		expect(fetches).toEqual([]);
		answer();
	});

	test("a repository with nothing to fetch is not fetched", async () => {
		const { fetches, report } = await withSessions(countingEngine(async repository => ({ ...repository, nothingToFetch: true })));
		await report("state=done");
		expect(fetches).toEqual([]);
	});
});

describe("the gates on a triggered fetch", () => {
	/** A pretend read where the feature branch is ahead until `pushed`, then level with its upstream. */
	function pushable() {
		let pushed = false;
		const counting = countingEngine(async repository => repository.path !== TIMBER ? repository : {
			...repository,
			worktrees: repository.worktrees.map(worktree => worktree.path === FEATURE ? { ...worktree, sync: tracking(pushed ? 0 : 1, 0) } : worktree),
		});
		return { ...counting, push: () => void (pushed = true) };
	}

	test("a push seen with background fetching off fetches nothing", async () => {
		const engine = pushable();
		await engine.engine.savePreferences({ fetch: { background: false, intervalMinutes: 5 } });
		const { clock } = await startedStore(engine.engine);
		engine.push();
		engine.mock.announceChange(TIMBER);
		await settle();
		clock.due(FETCH_TRIGGER_SPACING_MS);
		await settle();
		expect(engine.fetches).toEqual([]);
	});

	test("a push seen by a full list read fetches too, and shares the window with a turn's end", async () => {
		const engine = pushable();
		const { store, clock } = await withSessions(engine);
		engine.push();
		await store.refresh();
		await settle();
		expect(engine.fetches).toEqual([TIMBER]);
		engine.mock.agentStatus(store.getState().terminals.find(session => session.kind === "agent")!.id, "state=done");
		await settle();
		expect(engine.fetches).toEqual([TIMBER]);
		clock.due(FETCH_TRIGGER_SPACING_MS);
		await settle();
		expect(engine.fetches).toEqual([TIMBER, TIMBER]);
	});

	test("while a Fetch now runs, none is added; its end reads the pull requests", async () => {
		const engine = countingEngine();
		engine.mock.setFetchDelay(20);
		const { store, report } = await withSessions(engine);
		const reads = engine.mock.pullRequestReads(TIMBER);
		const pressed = store.fetchNow(TIMBER);
		await report("state=done");
		await pressed;
		await settle();
		expect(engine.fetches).toEqual([TIMBER]);
		expect(engine.mock.pullRequestReads(TIMBER)).toBe(reads + 1);
	});

	test("preferences that could not be read fetch nothing", async () => {
		const counting = countingEngine();
		const engine = { ...counting.engine, loadPreferences: async () => {
			throw new Error("unreadable");
		} };
		const { fetches, report } = await withSessions({ ...counting, engine });
		await report("state=done");
		expect(fetches).toEqual([]);
	});

	test("while the latest fetch failed, none is triggered", async () => {
		const engine = countingEngine();
		engine.mock.endFetches("offline");
		const { store, report, fetches, clock } = await withSessions(engine);
		await store.fetchNow(TIMBER);
		await settle();
		expect(store.getState().fetches[TIMBER]?.failure).not.toBeNull();
		await report("state=done");
		clock.due(FETCH_TRIGGER_SPACING_MS);
		await settle();
		expect(fetches).toEqual([TIMBER]);
	});

	test("a trigger that waited for its window fetches nothing once the store stopped", async () => {
		const engine = countingEngine();
		const clock = manualSchedule();
		const store = createAppStore(engine.engine, clock.schedule);
		const stop = store.start();
		await settle();
		await store.openTerminal({ repository: TIMBER, worktree: FEATURE, cols: 80, rows: 24, agent: "Codex" });
		await settle();
		const agent = store.getState().terminals.find(session => session.kind === "agent")!;
		engine.mock.agentStatus(agent.id, "state=done");
		await settle();
		engine.mock.agentStatus(agent.id, "state=blocked");
		await settle();
		expect(engine.fetches).toEqual([TIMBER]);
		stop();
		clock.due(FETCH_TRIGGER_SPACING_MS);
		await settle();
		expect(engine.fetches).toEqual([TIMBER]);
	});
});

describe("the mock engine", () => {
	test("shows a pull request on the row once an agent's `gh pr create` turn ends", async () => {
		const counting = countingEngine();
		const { store } = await startedStore(counting.engine);
		await store.openTerminal({ repository: TIMBER, worktree: SPIKE, cols: 80, rows: 24, agent: "Codex" });
		await settle();
		const [agent] = sessionsOf(store.getState(), idOf(SPIKE));
		const entry = () => {
			const list = store.getState().pullRequests[TIMBER];
			return list?.ok ? list.worktrees.find(candidate => candidate.path === SPIKE) : undefined;
		};
		expect(entry()?.outcome).toBe("none");
		counting.mock.writeTerminal(agent!.id, "gh pr create\r");
		await settle();
		expect(counting.fetches).toEqual([TIMBER]);
		expect(entry()).toMatchObject({ outcome: "found", pullRequest: { title: "Work on spike/new-idea", state: "open" } });
		expect(store.getState().terminals.find(session => session.id === agent!.id)!.status?.state).toBe("done");
	});
});
