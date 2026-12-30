import { describe, expect, test } from "bun:test";
import type { CrewQuestion } from "../src/shared/crew";
import type { CrewNoticeItem } from "../src/shared/crew-notices";
import { type CrewWatchParts, type PersonsQuestion, QUESTION_HOLD_MILLISECONDS, STOPPED_WORKER_MILLISECONDS, createCrewWatch } from "../src/shared/crew-watch";
import type { SavedDispatches } from "../src/shared/dispatch-queue";
import { createKnownPulls } from "../src/shared/known-pulls";
import { defaultPreferences } from "../src/shared/preferences";
import type { TerminalSession } from "../src/shared/terminal";

const REPOSITORY = "/work/timber";
const WORKTREE = "/work/timber-worktrees/gh-12";

const agent = (change: Partial<TerminalSession> = {}) =>
	({ id: "w", kind: "agent", name: "Codex", repository: REPOSITORY, path: WORKTREE, worktree: "w12", state: { kind: "running" }, status: { state: "working" }, children: [], ...change }) as unknown as TerminalSession;
const idle = (change: Partial<TerminalSession> = {}) => agent({ status: { state: "done" } as TerminalSession["status"], ...change });
const worker = (more: object = {}) => ({ tracker: "github", key: "12", agent: "Codex", workflow: null, delegated: "GH-12", worktree: WORKTREE, ...more }) as SavedDispatches["workers"][number];
const question = (more: Partial<CrewQuestion> = {}): CrewQuestion =>
	({ id: "q1", session: "w", repository: REPOSITORY, path: WORKTREE, worktree: "w12", name: "Codex", text: "Which port?", askedAt: 0, waiting: true, ...more });

function scene() {
	let now = 1_000;
	const timers = new Set<{ at: number; run: () => void }>();
	const pulls = createKnownPulls();
	const state = {
		saved: { workers: [worker()], queue: [], limit: 2 } as SavedDispatches,
		sessions: [agent()], questions: [] as CrewQuestion[], whose: "now" as PersonsQuestion,
		on: true, mute: true, known: true, ready: true, leads: true, asleep: false, held: true,
	};
	/** What a read finds: a pull request, none, or a failed lookup. */
	let found: "open" | "none" | "failed" = "none";
	let reads = 0;
	let items: CrewNoticeItem[] = [];
	const read = () => pulls.take(REPOSITORY, {
		ok: true,
		worktrees: [found === "failed" ? { path: WORKTREE, branch: "gh-12", outcome: "failed", reason: "not-github" } : found === "none" ? { path: WORKTREE, branch: "gh-12", outcome: "none" } : { path: WORKTREE, branch: "gh-12", outcome: "found", pullRequest: { number: 7 } }],
	} as never, now);
	const parts: CrewWatchParts = {
		repositories: async () => [REPOSITORY],
		saved: { read: async () => state.saved },
		preferences: async () => ({ ...defaultPreferences(), showOrchestration: state.on, muteWorkerNotifications: state.mute }),
		sessions: () => state.sessions,
		sessionsKnown: () => state.known,
		ready: () => state.ready,
		leads: () => state.leads,
		asleep: async () => state.asleep,
		has: () => state.held,
		questions: () => state.questions,
		personsQuestion: async () => state.whose,
		pulls,
		readPullRequests: async () => {
			reads += 1;
			read();
		},
		tell: next => void (items = next),
		clock: {
			now: () => now,
			later(milliseconds, run) {
				const timer = { at: now + milliseconds, run };
				timers.add(timer);
				return () => void timers.delete(timer);
			},
		},
	};
	const watch = createCrewWatch(parts);
	const look = async () => {
		await watch.look();
		return items.map(item => item.kind);
	};
	return {
		watch, state, look,
		items: () => items,
		reads: () => reads,
		finds: (next: typeof found) => void (found = next),
		/** Time goes by, and what comes due runs, with what it sets off. */
		async pass(milliseconds: number) {
			now += milliseconds;
			for (let turn = 0; turn < 5; turn += 1) {
				for (const timer of [...timers]) {
					if (timer.at > now) continue;
					timers.delete(timer);
					timer.run();
				}
				await new Promise(resolve => setTimeout(resolve, 0));
				await watch.look();
			}
			return items.map(item => item.kind);
		},
	};
}

describe("which alerts are muted (issue 1514)", () => {
	test("a handed out worker's Done and crashed, never Needs you or Error", async () => {
		const { watch, look } = scene();
		expect(watch.mutes(agent(), "done")).toBe(false);
		await look();
		expect(watch.mutes(agent(), "done")).toBe(true);
		expect(watch.mutes(agent(), "crashed")).toBe(true);
		expect(watch.mutes(agent(), "needs-you")).toBe(false);
		expect(watch.mutes(agent(), "error")).toBe(false);
	});

	test("never a reviewer, a plain terminal, or a worker the person dispatched", async () => {
		const { watch, look, state } = scene();
		await look();
		expect(watch.mutes(agent({ reviewer: true }), "done")).toBe(false);
		expect(watch.mutes(agent({ kind: "terminal" }), "done")).toBe(false);
		expect(watch.mutes(agent({ kind: "terminal" }), "crashed")).toBe(false);
		// The shell a crashed agent left says so for the agent, not for what runs in it next.
		const shell = agent({ kind: "terminal", endedAgent: { command: "codex", exitCode: 1, signal: null } as NonNullable<TerminalSession["endedAgent"]> });
		expect(watch.mutes(shell, "crashed")).toBe(true);
		expect(watch.mutes(shell, "done")).toBe(false);
		state.saved = { ...state.saved, workers: [worker({ delegated: undefined })] };
		await look();
		expect(watch.mutes(agent(), "done")).toBe(false);
	});

	test("only while an orchestrator leads and the setting and Orchestration are on", async () => {
		const { watch, look, state } = scene();
		await look();
		state.leads = false;
		expect(watch.mutes(agent(), "done")).toBe(false);
		expect(watch.leads(REPOSITORY)).toBe(false);
		state.leads = true;
		state.mute = false;
		await look();
		expect(watch.mutes(agent(), "done")).toBe(false);
		// Turned off, nothing is summarized either.
		expect(watch.leads(REPOSITORY)).toBe(true);
		state.mute = true;
		state.on = false;
		await look();
		expect(watch.mutes(agent(), "done")).toBe(false);
	});
});

describe("what waits on the person (issue 1514)", () => {
	const plan: NonNullable<SavedDispatches["crewPlan"]> = {
		proposed: { id: "p1", session: "o", goal: "Ship it", rows: [], revision: 0 },
		asks: [{ id: "a1", session: "o", worker: "GH-13", brief: "", agent: "Codex", reason: "Not in the plan." }],
		adds: [{ id: "d1", session: "x", from: "Claude Code", path: WORKTREE, worker: "GH-14", brief: "", agent: "" }],
		replies: [], events: [], reported: [], asked: [], passed: [], pulls: [],
	} as unknown as NonNullable<SavedDispatches["crewPlan"]>;
	const followUp = (more: object) => ({ id: "f1", worktree: WORKTREE, from: "orchestrator", text: "Go on.", ask: { session: "o", why: "Not in the plan." }, ...more }) as NonNullable<SavedDispatches["followUps"]>[number];

	test("a waiting plan, a task outside it, and a request to add", async () => {
		const { look, state, items } = scene();
		state.saved = { ...state.saved, crewPlan: plan };
		expect(await look()).toEqual(["plan", "delegate", "add"]);
		expect(items().map(item => item.text)).toEqual(["Ship it", "GH-13: Not in the plan.", "Claude Code asks for GH-14."]);
		// No decision reaches a plan whose session is gone.
		state.held = false;
		expect(await look()).toEqual(["delegate", "add"]);
	});

	test("an orchestrator's message until Send is pressed, and no other follow-up", async () => {
		const { look, state } = scene();
		state.saved = { ...state.saved, followUps: [followUp({}), followUp({ id: "f2", from: "person", ask: undefined }), followUp({ id: "f3", approved: true })] };
		expect(await look()).toEqual(["follow-up"]);
	});

	test("a pull request that waits for the person to merge it, while the plan merges and is not paused (issue 1554)", async () => {
		const { look, state, items } = scene();
		const record = (change: object) => ({ worktree: WORKTREE, worker: "GH-12", pull: 7, url: "u", since: 0, conflicts: 0, ...change });
		const merging = (waits: object, approved: object = { merge: true }, more: object = {}) => ({
			...state.saved, crewPlan: { ...plan, proposed: undefined, asks: [], adds: [], approved: { id: "p", goal: "", rows: [{ id: 1, title: "T", brief: "", issue: { kind: "use", tracker: "github", key: "12" }, agent: "Codex", delegatedBy: "r" }], ...approved }, ...more },
			merges: { pulls: [record(waits)] },
		}) as unknown as typeof state.saved;
		state.saved = merging({ waits: { why: "2 review threads are unresolved.", person: true } });
		expect(await look()).toEqual(["merge"]);
		expect(items()[0]).toMatchObject({ kind: "merge", who: "GH-12", text: "2 review threads are unresolved." });
		for (const quiet of [
			merging({ waits: { why: "Its agent is at work.", person: false } }),
			merging({ waits: { why: "No.", person: true }, merged: true }),
			merging({ waits: { why: "No.", person: true } }, {}),
			merging({ waits: { why: "No.", person: true } }, { merge: true }, { paused: true }),
		]) {
			state.saved = quiet;
			expect(await look()).toEqual([]);
		}
	});

	test("a race once every racer stopped, until one is kept", async () => {
		const { look, state, items } = scene();
		const racer = (label: string, more: object = {}) => worker({ worktree: `${WORKTREE}-${label}`, attempt: { arena: "gh-12", label, stopped: true, ...more } });
		state.sessions = [];
		state.saved = { ...state.saved, workers: [racer("a"), racer("b", { stopped: undefined })] };
		expect(await look()).toEqual([]);
		state.saved = { ...state.saved, workers: [racer("a"), racer("b")] };
		expect(await look()).toEqual(["race"]);
		expect(items()[0]!.who).toBe("GH-12");
		state.saved = { ...state.saved, workers: [racer("a", { kept: true }), racer("b")] };
		expect(await look()).toEqual([]);
	});

	test("a question that is the person's at once, and one waiting on an idle orchestrator after a hold", async () => {
		const { look, state, pass } = scene();
		state.questions = [question()];
		expect(await look()).toEqual(["question"]);
		// Told once, it stays while it is open, whoever is at work meanwhile.
		state.whose = null;
		expect(await look()).toEqual(["question"]);
		state.questions = [];
		expect(await look()).toEqual([]);

		state.questions = [question({ id: "q2" })];
		expect(await look()).toEqual([]);
		state.whose = "unled";
		expect(await look()).toEqual([]);
		expect(await pass(QUESTION_HOLD_MILLISECONDS)).toEqual(["question"]);
	});

	test("a worker stopped for 5 minutes with no pull request, read by the watch itself", async () => {
		const { look, state, pass, reads, items } = scene();
		state.sessions = [idle()];
		expect(await look()).toEqual([]);
		expect(await pass(STOPPED_WORKER_MILLISECONDS - 1)).toEqual([]);
		expect(reads()).toBe(0);
		expect(await pass(1)).toEqual(["stopped"]);
		expect(reads()).toBe(1);
		expect(items()[0]!.who).toBe("GH-12");
		// Asleep after it stopped, it has still stopped.
		state.sessions = [];
		state.asleep = true;
		expect(await look()).toEqual(["stopped"]);
		state.asleep = false;
		expect(await look()).toEqual([]);
	});

	test("a crashed agent counts as stopped; background tasks, a seen session, a message, or a question do not", async () => {
		for (const [session, expected] of [
			[agent({ state: { kind: "exited", exitCode: 1, signal: null } }), ["stopped"]],
			[idle({ children: [{ id: "c", state: "working" }] as unknown as TerminalSession["children"] }), []],
			[idle({ seen: "done" }), []],
		] as const) {
			const { look, state, pass } = scene();
			state.sessions = [session];
			await look();
			expect(await pass(STOPPED_WORKER_MILLISECONDS)).toEqual([...expected]);
		}
		for (const waiting of ["message", "question"] as const) {
			const { look, state, pass } = scene();
			state.sessions = [idle()];
			state.whose = null;
			if (waiting === "message") state.saved = { ...state.saved, followUps: [followUp({ ask: undefined })] };
			else state.questions = [question()];
			await look();
			expect(await pass(STOPPED_WORKER_MILLISECONDS)).toEqual([]);
		}
	});

	test("none with a pull request or where it cannot be looked up, and a failed read is not asked again at once", async () => {
		for (const found of ["open", "failed"] as const) {
			const { look, state, pass, finds, reads } = scene();
			finds(found);
			state.sessions = [idle()];
			await look();
			expect(await pass(STOPPED_WORKER_MILLISECONDS)).toEqual([]);
			expect(await pass(1_000)).toEqual([]);
			expect(reads()).toBe(1);
			// Where none can ever be looked up, it is not asked for again.
			expect(await pass(STOPPED_WORKER_MILLISECONDS)).toEqual([]);
			expect(reads()).toBe(1);
		}
	});

	test("workers that come due together share one read of their repository", async () => {
		const { look, state, pass, reads } = scene();
		const other = `${WORKTREE}-other`;
		state.saved = { ...state.saved, workers: [worker(), worker({ key: "13", delegated: "GH-13", worktree: other })] };
		state.sessions = [idle(), idle({ id: "w13", path: other })];
		await look();
		await pass(STOPPED_WORKER_MILLISECONDS);
		expect(reads()).toBe(1);
	});

	test("nothing with Orchestration off or before the sessions are known", async () => {
		const { watch, look, state } = scene();
		state.saved = { ...state.saved, crewPlan: plan };
		state.known = state.ready = false;
		expect(await look()).toEqual([]);
		expect(watch.looked()).toBe(false);
		// Another copy has the queue: nothing waits here, which is known all the same.
		state.known = true;
		expect(await look()).toEqual([]);
		expect(watch.looked()).toBe(true);
		state.ready = true;
		state.on = false;
		expect(await look()).toEqual([]);
		expect(watch.looked()).toBe(true);
	});
});
