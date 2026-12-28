/** A failing check sent back to its worker (issue 1246), over the real Dispatch and follow-up runner, pretend sessions, and a clock a test moves. */
import { describe, expect, test } from "bun:test";
import { noCrewPlan } from "../src/shared/crew-plan";
import { FOLLOW_UP_WAITS, type FollowUpList, type FollowUpSession, type FollowUpSettled } from "../src/shared/follow-up";
import { CHECK_READ_MILLISECONDS } from "../src/shared/check-return-runner";
import { createFollowUpRunner, type FollowUpParts } from "../src/shared/follow-up-runner";
import type { CheckRun, PullRequest, PullRequestList } from "../src/shared/pull-requests";
import { REPOSITORY, issue, pathOf, settle, setUp } from "./support/dispatch-scene";

const WORKTREE = pathOf("12");
const ready = (change: Partial<FollowUpSession> = {}): FollowUpSession => ({ id: "s1", agent: "codex", name: "Codex", conversation: "c1", block: null, state: "idle", worked: true, asks: false, ...change });
const SWITCHED = { worktree: WORKTREE, history: [{ agent: "Codex", provider: "openai", account: "a" }, { agent: "Claude Code", provider: "anthropic", account: "b" }] } as never;
const run = (name: string, status: CheckRun["status"] = "failing"): CheckRun => ({ name, status, url: `https://github.com/o/r/actions/runs/1/job/${name.length}` });

interface PullOptions {
	runs?: CheckRun[];
	commit?: string;
	state?: PullRequest["state"];
}

function listOf({ runs = [run("test")], commit = "aaaaaaa1", state = "open" }: PullOptions = {}): PullRequestList {
	const count = (status: CheckRun["status"]) => runs.filter(each => each.status === status).length;
	const pending = count("pending");
	const failing = count("failing");
	const pullRequest = {
		number: 5, state, headCommit: commit,
		checks: { summary: failing > 0 ? "failing" : pending > 0 ? "pending" : runs.length > 0 ? "passing" : "none", passing: count("passing"), failing, pending, runs },
	} as unknown as PullRequest;
	return { ok: true, worktrees: [{ path: WORKTREE, branch: "GH-12", outcome: "found", pullRequest }] };
}

/** Dispatch with one worker on issue 12, handed out by an approved plan unless a test says otherwise. */
async function scene({ approved = true, agent = "codex" as FollowUpSession["agent"] } = {}) {
	const dispatch = setUp({ limit: 3 });
	const running = new Map<string, FollowUpSession[]>([[WORKTREE, [ready({ agent })]]]);
	const typed: string[] = [];
	const enters: Array<(outcome: FollowUpSettled) => void> = [];
	const told: FollowUpList[] = [];
	const logs: string[] = [];
	const stuck: number[] = [];
	const state = { background: true, enabled: true, followUpsOff: [] as string[], asked: 0, log: "boom\n##[error]exit 1" as string | null };
	const clock = { time: 1_000_000, timers: new Set<{ at: number; run: () => void }>() };
	let ids = 0;
	const parts: FollowUpParts = {
		pulls: dispatch.known,
		saved: dispatch.parts.saved,
		get dispatch() { return dispatch.runner; },
		repositories: async () => [REPOSITORY],
		includes: async path => path === REPOSITORY,
		find: dispatch.parts.find,
		sessions: worktree => running.get(worktree) ?? [],
		type(_session, text, enter, settled) {
			typed.push(text);
			if (enter) enters.push(settled);
			return { outcome: "typed" };
		},
		asleep: async () => false,
		ready: () => true,
		elsewhere: () => null,
		enabled: async () => state.enabled,
		reviewing: async () => false,
		rules: async () => ({ agentSignInKinds: {}, agentFollowUpsOff: state.followUpsOff as never }),
		newId: () => `f${ids += 1}`,
		tell: list => void told.push(list),
		async checkLog(_repository, url) {
			logs.push(url);
			return state.log;
		},
		readAgain: () => void (state.asked += 1),
		backgroundFetches: async () => state.background,
		tellStuck: (_repository, _worktree, pull) => void stuck.push(pull),
		clock: {
			now: () => clock.time,
			later(milliseconds, later) {
				const timer = { at: clock.time + milliseconds, run: later };
				clock.timers.add(timer);
				return () => void clock.timers.delete(timer);
			},
		},
	};
	let runner = createFollowUpRunner(parts);
	await dispatch.dispatch(issue("12"));
	await settle();
	if (approved) {
		await dispatch.parts.saved.change(REPOSITORY, saved => ({
			...saved,
			workers: saved.workers.map(worker => ({ ...worker, delegated: "GH-12" })),
			crewPlan: { ...noCrewPlan(), approved: { id: "p1", goal: "Ship it", rows: [{ id: "r", task: "Do 12", role: "implementer", agent: "Codex", issue: { tracker: "github", key: "12" }, delegatedBy: "orchestrator" }] } as never },
		}));
	}

	const at = {
		dispatch, running, typed, told, logs, stuck, state, clock, parts,
		get runner() { return runner; },
		/** A read of the pull requests that begins now. */
		async reads(options: PullOptions = {}, startedAt = clock.time) {
			if (dispatch.known.take(REPOSITORY, listOf(options), startedAt)) await runner.checksRead(REPOSITORY);
			await settle();
		},
		press: () => runner.change({ repository: REPOSITORY, change: { kind: "checks", worktree: WORKTREE, session: "s1" } }),
		views: async () => (await runner.read(REPOSITORY))!,
		saved: () => dispatch.saved().followUps ?? [],
		record: () => (dispatch.saved().checkReturns ?? [])[0],
		async enter(outcome: FollowUpSettled = "entered") {
			enters.shift()!(outcome);
			await settle();
		},
		async becomes(block: FollowUpSession["block"]) {
			running.set(WORKTREE, [ready({ agent, block })]);
			await runner.look(REPOSITORY);
		},
		pass(milliseconds: number) {
			clock.time += milliseconds;
			for (const timer of [...clock.timers]) {
				if (timer.at > clock.time) continue;
				clock.timers.delete(timer);
				timer.run();
			}
		},
		restart() {
			enters.length = 0;
			clock.timers.clear();
			dispatch.forgetKnown();
			runner = createFollowUpRunner(parts);
		},
	};
	return at;
}

describe("a failing check in an approved plan", () => {
	test("asks for no reads while a review keeps it waiting (issue 1245)", async () => {
		const at = await scene();
		const reviewing = { worktree: WORKTREE, rounds: 0, extra: 0, points: [], state: { kind: "reviewing" as const, session: "r1", baseline: 0, commit: "abcdef1" } };
		await at.dispatch.parts.saved.change(REPOSITORY, saved => ({ ...saved, reviews: [reviewing] }));
		await at.reads();
		at.clock.timers.clear();
		await at.runner.look(REPOSITORY);
		await settle();
		expect(at.typed).toEqual([]);
		expect(at.state.asked).toBe(0);
		expect(at.clock.timers.size).toBe(0);
	});

	test("goes by itself to a race's winner, whose arena session has no name, and not to a racer", async () => {
		const at = await scene();
		const raced = (kept: boolean) => at.dispatch.parts.saved.change(REPOSITORY, saved => ({
			...saved,
			workers: saved.workers.map(worker => ({ ...worker, attempt: { arena: "gh-12", label: "codex-1", ...(kept ? { kept: true as const } : {}) } })),
			crewPlan: { ...saved.crewPlan!, approved: { ...saved.crewPlan!.approved!, rows: saved.crewPlan!.approved!.rows.map(row => ({ ...row, agent: "", racers: [{ agent: "Codex" }, { agent: "Codex" }] })) } },
		}));
		at.running.set(WORKTREE, [ready({ name: null })]);
		await raced(false);
		await at.reads();
		expect(at.typed).toHaveLength(0);
		await raced(true);
		await at.reads();
		expect(at.typed).toHaveLength(1);
	});

	test("goes to the worker by itself with its name, link and log, once for the commit", async () => {
		const at = await scene();
		await at.reads();
		expect(at.typed).toHaveLength(1);
		expect(at.typed[0]).toContain("A check failed on your pull request #5");
		expect(at.typed[0]).toContain("Check: test\nhttps://github.com/o/r/actions/runs/1/job/4\n");
		expect(at.typed[0]).toContain("##[error]exit 1");
		await at.enter();
		expect(at.record()).toMatchObject({ pull: 5, tries: 1, commits: [{ commit: "aaaaaaa1", sent: ["test"] }] });
		await at.reads();
		at.restart();
		await at.reads();
		expect(at.typed).toHaveLength(1);
		expect((await at.views()).checks).toEqual([{ worktree: WORKTREE, words: "Failing checks were sent to the worker. 2 tries left.", canSend: false, command: "" }]);
		await at.reads({ commit: "bbbbbbb2" });
		expect(at.typed).toHaveLength(2);
	});

	test("waits for the running checks, at most half an hour", async () => {
		const at = await scene();
		const runs = [run("test"), run("slow", "pending")];
		await at.reads({ runs });
		expect(at.typed).toEqual([]);
		expect((await at.views()).checks).toMatchObject([{ words: "Waits for 1 running check. 3 tries left.", canSend: true }]);
		at.pass(30 * 60_000);
		await at.reads({ runs });
		expect(at.typed).toHaveLength(1);
	});

	test("asks for reads while checks still run, and none with background fetching off", async () => {
		const at = await scene();
		await at.reads({ runs: [run("test", "pending")] });
		at.pass(CHECK_READ_MILLISECONDS);
		await settle();
		expect(at.state.asked).toBe(1);
		at.state.background = false;
		at.restart();
		at.state.asked = 0;
		await at.reads({ runs: [run("test", "pending")] });
		expect(at.clock.timers.size).toBe(0);
		expect(at.state.asked).toBe(0);
	});

	test("is not typed on a read older than the worker's last turn, and a newer commit takes the message back", async () => {
		const at = await scene();
		at.running.set(WORKTREE, [ready({ block: "busy" })]);
		await at.reads();
		expect(at.saved()).toMatchObject([{ from: "checks" }]);
		at.pass(1000);
		at.runner.ready(REPOSITORY, WORKTREE);
		await at.becomes(null);
		await settle();
		expect(at.typed).toEqual([]);
		expect(at.state.asked).toBe(1);
		expect((await at.views()).followUps).toMatchObject([{ reason: FOLLOW_UP_WAITS.unread }]);
		await at.reads({ commit: "bbbbbbb2", runs: [run("test", "pending")] });
		expect(at.typed).toEqual([]);
		expect(at.saved()).toEqual([]);
		expect(at.record()).toMatchObject({ tries: 0, commits: [] });
	});

	test("is not typed once the worker limit's own read shows it passing, which asks for a read (issue 1398)", async () => {
		const at = await scene();
		at.running.set(WORKTREE, [ready({ block: "busy" })]);
		await at.reads();
		at.dispatch.known.take(REPOSITORY, listOf({ runs: [run("test", "passing")] }), at.clock.time);
		await at.becomes(null);
		await settle();
		expect([at.typed, at.state.asked]).toEqual([[], 1]);
	});

	test("seen first by the worker limit's own read is waited for like any other (issue 1398)", async () => {
		const at = await scene();
		await at.reads({ runs: [run("test", "passing")] });
		at.clock.timers.clear();
		at.restart();
		// Long after the clock's start, so a head commit nobody noted would look too old to wait for.
		at.pass(24 * 3_600_000);
		at.dispatch.known.take(REPOSITORY, listOf({ commit: "bbbbbbb2", runs: [run("test", "pending")] }), at.clock.time);
		await at.becomes(null);
		await settle();
		expect(at.clock.timers.size).toBe(1);
	});

	test("is not typed after a lookup that failed, and stays queued (issue 1398)", async () => {
		const at = await scene();
		at.running.set(WORKTREE, [ready({ block: "busy" })]);
		await at.reads();
		at.dispatch.known.take(REPOSITORY, { ok: true, worktrees: [{ path: WORKTREE, branch: "GH-12", outcome: "failed", reason: "offline", diagnostic: "offline" }] }, at.clock.time);
		await at.runner.checksRead(REPOSITORY);
		await at.becomes(null);
		await settle();
		expect(at.typed).toEqual([]);
		expect(at.saved()).toMatchObject([{ from: "checks" }]);
		expect((await at.views()).checks).toEqual([]);
	});

	test("that passes on its own drops the waiting message, and goes if it fails again", async () => {
		const at = await scene();
		at.running.set(WORKTREE, [ready({ block: "busy" })]);
		await at.reads();
		await at.reads({ runs: [run("test", "passing")] });
		expect(at.saved()).toEqual([]);
		await at.becomes(null);
		expect(at.typed).toEqual([]);
		await at.reads();
		expect(at.typed).toHaveLength(1);
	});

	test("keeps a message whose text may be in the terminal", async () => {
		const at = await scene();
		await at.reads();
		await at.enter("asked");
		await at.reads({ runs: [run("test", "passing")] });
		expect(at.saved()).toMatchObject([{ problem: "asked" }]);
		expect(at.record()).toMatchObject({ tries: 0 });
	});

	test("stops after three tries and tells the person once", async () => {
		const at = await scene();
		for (const commit of ["aaaaaaa1", "bbbbbbb2", "ccccccc3"]) {
			await at.reads({ commit });
			await at.enter();
			await at.becomes(null);
		}
		expect(at.stuck).toEqual([]);
		await at.reads({ commit: "ddddddd4" });
		await at.reads({ commit: "ddddddd4" });
		at.restart();
		await at.reads({ commit: "ddddddd4" });
		expect(at.typed).toHaveLength(3);
		expect(at.stuck).toEqual([5]);
		expect((await at.views()).checks).toMatchObject([{ words: "Sent 3 times and a check still fails. Look at it yourself, or write in Follow up.", canSend: false }]);
		expect(await at.press()).toEqual({ outcome: "refused", message: "Sent 3 times already." });
	});

	test("is not sent by itself while the plan is paused, and goes once it resumes", async () => {
		const at = await scene();
		await at.dispatch.parts.saved.change(REPOSITORY, saved => ({ ...saved, crewPlan: { ...saved.crewPlan!, paused: true } }));
		await at.reads();
		expect(at.typed).toEqual([]);
		await at.dispatch.parts.saved.change(REPOSITORY, saved => {
			const { paused: _paused, ...crewPlan } = saved.crewPlan!;
			return { ...saved, crewPlan };
		});
		await at.runner.look(REPOSITORY);
		await settle();
		expect(at.typed).toHaveLength(1);
	});

	test("reaches an agent that starts after the read", async () => {
		const at = await scene();
		at.running.set(WORKTREE, []);
		await at.reads();
		expect(at.typed).toEqual([]);
		at.running.set(WORKTREE, [ready()]);
		await at.runner.look(REPOSITORY);
		await settle();
		expect(at.typed).toHaveLength(1);
	});

	test("goes to the agent that took the worker over at a limit (issue 1247)", async () => {
		const at = await scene();
		await at.dispatch.parts.saved.change(REPOSITORY, saved => ({ ...saved, switches: [SWITCHED] }));
		await at.reads();
		expect(at.typed).toEqual([]);
		at.running.set(WORKTREE, [ready({ id: "s2", agent: "claude", name: "Claude Code", conversation: "c2" })]);
		await at.runner.look(REPOSITORY);
		await settle();
		expect(at.typed).toHaveLength(1);
		expect(at.saved()[0]!.target).toMatchObject({ session: "s2" });
	});

	test("waits behind a wait for the plan limit's reset, which it would drop", async () => {
		const at = await scene();
		const notBefore = new Date(at.clock.time + 3_600_000).toISOString();
		expect(await at.runner.waitForReset(REPOSITORY, { worktree: WORKTREE, session: "s1", text: "Go on.", notBefore })).toBeNull();
		await at.reads();
		expect(at.typed).toEqual([]);
		expect((await at.views()).followUps).toMatchObject([{ text: "Go on." }, { from: "checks", reason: FOLLOW_UP_WAITS.reset }]);
		at.clock.timers.clear();
		at.state.asked = 0;
		at.pass(3_600_000);
		await at.runner.look(REPOSITORY);
		await settle();
		expect(at.typed).toEqual(["Go on."]);
		await at.enter();
		at.runner.ready(REPOSITORY, WORKTREE);
		await at.reads();
		expect(at.typed).toHaveLength(2);
		expect(at.typed[1]).toContain("A check failed");
	});

	test("that waits during a switch goes to the agent that takes over, once", async () => {
		const at = await scene();
		at.running.set(WORKTREE, [ready({ block: "busy" })]);
		await at.reads();
		await at.dispatch.parts.saved.change(REPOSITORY, saved => ({ ...saved, switches: [SWITCHED] }));
		at.running.set(WORKTREE, [ready({ id: "s2", agent: "claude", name: "Claude Code", conversation: "c2" })]);
		await at.reads();
		expect(at.typed).toHaveLength(1);
		await at.enter();
		expect(at.saved()).toEqual([]);
		expect(at.record()).toMatchObject({ tries: 1, commits: [{ agent: "Claude Code" }] });
	});

	test("sent to the agent that stopped is sent again to the one that took over, as another try", async () => {
		const at = await scene();
		await at.reads();
		await at.enter();
		await at.dispatch.parts.saved.change(REPOSITORY, saved => ({ ...saved, switches: [SWITCHED] }));
		at.running.set(WORKTREE, [ready({ id: "s2", agent: "claude", name: "Claude Code", conversation: "c2" })]);
		await at.reads();
		expect(at.typed).toHaveLength(2);
		await at.enter();
		await at.reads();
		expect(at.typed).toHaveLength(2);
		expect(at.record()).toMatchObject({ tries: 2 });
	});

	test("tells the person when the last try went to the agent that stopped", async () => {
		const at = await scene();
		for (const commit of ["aaaaaaa1", "bbbbbbb2", "ccccccc3"]) {
			await at.reads({ commit });
			await at.enter();
			await at.becomes(null);
		}
		await at.dispatch.parts.saved.change(REPOSITORY, saved => ({ ...saved, switches: [SWITCHED] }));
		await at.reads({ commit: "ccccccc3" });
		expect(at.stuck).toEqual([5]);
	});

	test("asks for no reads of a removed repository (issue 1407)", async () => {
		const at = await scene();
		await at.reads({ runs: [run("test", "pending")] });
		expect(at.clock.timers.size).toBe(1);
		at.runner.forget(REPOSITORY);
		await settle();
		expect(at.clock.timers.size).toBe(0);
	});

	test("sets no timer for one removed while it was being scheduled (issue 1407)", async () => {
		const at = await scene();
		// Read but not heard, so no timer is set yet.
		at.dispatch.known.take(REPOSITORY, listOf({ runs: [run("test", "pending")] }), at.clock.time);
		const background = Promise.withResolvers<boolean>();
		at.parts.backgroundFetches = () => background.promise;
		// The follow-ups' look schedules it outside the repository's turn.
		await at.runner.look(REPOSITORY);
		await settle();
		at.runner.forget(REPOSITORY);
		await settle();
		background.resolve(true);
		await settle();
		expect([at.clock.timers.size, at.state.asked]).toEqual([0, 0]);
	});

	test("stops asking for reads of a check that never ends", async () => {
		const at = await scene();
		await at.reads({ runs: [run("test", "pending")] });
		at.pass(4 * 60 * 60_000);
		await settle();
		at.state.asked = 0;
		await at.reads({ runs: [run("test", "pending")] });
		expect(at.clock.timers.size).toBe(0);
	});
});

describe("the card's button", () => {
	test("is how a worker outside a plan gets it", async () => {
		const at = await scene({ approved: false });
		await at.reads();
		expect(at.typed).toEqual([]);
		expect((await at.views()).checks).toMatchObject([{ words: "1 check fails. 3 tries left.", canSend: true }]);
		expect((await at.views()).checks[0]!.command).toBe("timber __app-pr log --url https://github.com/o/r/actions/runs/1/job/4 --json");
		expect(await at.press()).toEqual({ outcome: "done" });
		expect(at.typed).toHaveLength(1);
		await at.enter();
		expect(await at.press()).toEqual({ outcome: "refused", message: "No check fails that was not sent for this commit." });
	});

	test("is how an agent with automatic follow-ups off, or not offered, gets it", async () => {
		const off = await scene();
		off.state.followUpsOff = ["codex"];
		await off.reads();
		expect(off.typed).toEqual([]);
		expect(await off.press()).toEqual({ outcome: "done" });
		expect(off.typed).toHaveLength(1);

		const cursor = await scene({ approved: false, agent: "cursor" });
		await cursor.reads();
		expect(await cursor.press()).toEqual({ outcome: "done" });
		expect(cursor.typed).toHaveLength(1);
	});

	test("pressed twice at once queues one message", async () => {
		const at = await scene({ approved: false });
		at.running.set(WORKTREE, [ready({ block: "busy" })]);
		await at.reads();
		const answers = await Promise.all([at.press(), at.press()]);
		expect(answers.map(answer => answer.outcome).sort()).toEqual(["done", "refused"]);
		expect(at.saved()).toHaveLength(1);
	});

	test("is typed later only on a new read, which is asked for", async () => {
		const at = await scene({ approved: false });
		at.running.set(WORKTREE, [ready({ block: "busy" })]);
		await at.reads();
		await at.press();
		at.pass(10 * 60_000);
		at.runner.ready(REPOSITORY, WORKTREE);
		await at.becomes(null);
		await settle();
		expect(at.typed).toEqual([]);
		expect(at.state.asked).toBeGreaterThan(0);
		await at.reads({ runs: [run("test", "passing")] });
		expect(at.typed).toEqual([]);
		expect(at.saved()).toEqual([]);
	});

	test("goes on Send without a new read, with background fetching off", async () => {
		const at = await scene({ approved: false });
		at.state.background = false;
		at.running.set(WORKTREE, [ready({ block: "busy" })]);
		await at.reads();
		await at.press();
		at.pass(10 * 60_000);
		await at.becomes(null);
		expect(at.typed).toEqual([]);
		expect((await at.views()).followUps).toMatchObject([{ reason: FOLLOW_UP_WAITS.unreadOff, send: "send" }]);
		await at.runner.change({ repository: REPOSITORY, change: { kind: "send", id: "f1", paste: false } });
		expect(at.typed).toHaveLength(1);
	});

	test("is not queued when 10 messages wait for the worker", async () => {
		const at = await scene({ approved: false });
		at.running.set(WORKTREE, [ready({ block: "busy" })]);
		await at.dispatch.parts.saved.change(REPOSITORY, saved => ({
			...saved, followUps: Array.from({ length: 10 }, (_, index) => ({ id: `m${index}`, worktree: WORKTREE, from: "person" as const, text: "Fix it." })),
		}));
		await at.reads();
		expect(await at.press()).toEqual({ outcome: "refused", message: "10 messages wait for this worker already. Remove one first." });
		expect(at.saved()).toHaveLength(10);
		expect(at.record()).toBeUndefined();
	});

	test("sends a check that failed after the first ones, on the same commit", async () => {
		const at = await scene({ approved: false });
		await at.reads({ runs: [run("lint"), run("test", "pending")] });
		await at.press();
		await at.enter();
		await at.becomes(null);
		await at.reads({ runs: [run("lint"), run("test")] });
		expect(await at.press()).toEqual({ outcome: "done" });
		expect(at.typed[1]).toContain("Check: test");
		expect(at.typed[1]).not.toContain("Check: lint");
	});

	test("may send again what the person removed, and an edited message still counts a try", async () => {
		const at = await scene();
		at.running.set(WORKTREE, [ready({ block: "busy" })]);
		await at.reads();
		await at.runner.change({ repository: REPOSITORY, change: { kind: "remove", id: "f1" } });
		await at.reads();
		expect(at.saved()).toEqual([]);
		expect(await at.press()).toEqual({ outcome: "done" });
		await at.runner.change({ repository: REPOSITORY, change: { kind: "edit", id: "f2", text: "Only fix the lint." } });
		await at.reads({ runs: [run("test", "passing")] });
		expect(at.saved()).toMatchObject([{ from: "person", text: "Only fix the lint." }]);
		await at.becomes(null);
		await at.enter();
		expect(at.record()).toMatchObject({ tries: 1 });
	});
});
