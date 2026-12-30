import { describe, expect, test } from "bun:test";
import { describeCommandLine } from "../src/shared/command-line";
import { PLAN_RECHECK_MILLISECONDS } from "../src/shared/dispatch-runner";
import type { PlanReading } from "../src/shared/plan-hold";
import { PLAN_NOW, issue, listedIssue, pathOf, planRead, setUp, settle } from "./support/dispatch-scene";

/** Dispatch keeps an issue whose plan has too little left (issue 1230). How a reading is judged is tests/plan-hold.test.ts's. */

const RESET = new Date(PLAN_NOW + 2 * 3_600_000).toISOString();
const claude = (key: string) => issue(key, { agent: "Claude Code" });

/** Codex with 6% of its 5-hour limit left, and Claude Code with plenty. */
function low(options: Parameters<typeof setUp>[0] = {}) {
	const scene = setUp(options);
	scene.plans.set("codex", planRead("codex", 94));
	scene.plans.set("claude", planRead("claude", 40));
	return scene;
}
const names = (scene: ReturnType<typeof setUp>) => scene.created.map(request => request.name);

describe("a plan nearly used up", () => {
	test("keeps its issue in the queue with the limit and its reset, and issues of another plan pass it", async () => {
		const scene = low({ limit: 1 });
		expect(await scene.dispatch(issue("51"), claude("52"))).toEqual({ outcome: "started" });
		await settle();
		expect(names(scene)).toEqual(["github:52"]);
		const state = await scene.state();
		expect(state.queue).toMatchObject([{ key: "51", now: false, limit: { why: "Codex's 5-hour limit has 6% left.", resetsAt: RESET } }]);
		expect(state.starting).toEqual([]);
		expect(state.taken).toBe(1);
		expect(scene.told.at(-1)!.queue[0]!.limit).toBeDefined();
	});

	test("asks no plan for an issue that waits for a place", async () => {
		const scene = low({ limit: 1 });
		await scene.dispatch(claude("51"), issue("52"));
		await settle();
		expect(scene.asked).toEqual(["claude"]);
		expect((await scene.state()).queue[0]!.limit).toBeUndefined();
	});

	test("starts by itself once the window reset, on the timer", async () => {
		const scene = low();
		await scene.dispatch(issue("51"));
		await settle();
		expect(names(scene)).toEqual([]);
		// Its client is asked again no sooner than it may be.
		expect(scene.timers()).toEqual([PLAN_RECHECK_MILLISECONDS]);
		scene.pass(PLAN_RECHECK_MILLISECONDS);
		await settle();
		expect(names(scene)).toEqual([]);
		// Its numbers are old by then, but the window has reset all the same.
		scene.plans.set("codex", planRead("codex", 94, { readAt: PLAN_NOW + 2 * 3_600_000 }));
		scene.pass(2 * 3_600_000 - PLAN_RECHECK_MILLISECONDS);
		await settle();
		expect(names(scene)).toEqual(["github:51"]);
		expect(scene.timers()).toEqual([]);
	});

	test("the timer comes at a reset that is sooner than the next read", async () => {
		const scene = low();
		scene.plans.set("codex", planRead("codex", 94, { hours: 1 / 60 }));
		await scene.dispatch(issue("51"));
		await settle();
		expect(scene.timers()).toEqual([60_000]);
	});

	test("starts once a later reading has room, or less is kept back", async () => {
		const scene = low();
		await scene.dispatch(issue("51"));
		await settle();
		scene.plans.set("codex", planRead("codex", 10));
		scene.pass(PLAN_RECHECK_MILLISECONDS);
		await settle();
		expect(names(scene)).toEqual(["github:51"]);

		const other = low();
		await other.dispatch(issue("51"));
		await settle();
		other.amounts.floor = 5;
		other.runner.resume(false);
		await settle();
		expect(names(other)).toEqual(["github:51"]);
	});

	test("Start now starts it anyway, without asking again", async () => {
		const scene = low();
		await scene.dispatch(issue("51"));
		await settle();
		expect(scene.asked).toEqual(["codex"]);
		expect(await scene.change({ kind: "start", issue: { tracker: "github", key: "51" } })).toEqual({ outcome: "changed" });
		await settle();
		expect(names(scene)).toEqual(["github:51"]);
		expect(scene.opened.at(-1)).toMatchObject({ worktree: pathOf("51"), agent: "Codex" });
		expect(scene.asked).toEqual(["codex"]);
	});

	test("Start now does not wait for a client that does not answer, its own or another held issue's", async () => {
		const scene = low();
		await scene.dispatch(issue("51"), issue("52"));
		await settle();
		scene.plans.set("codex", new Promise<PlanReading>(() => {}));
		await scene.change({ kind: "start", issue: { tracker: "github", key: "52" } });
		await settle();
		expect(names(scene)).toEqual(["github:52"]);
	});

	test("the workflows are listed only for a workflow's own agent, and once for all that are held", async () => {
		const scene = setUp();
		let listed = 0;
		const list = scene.workflows.list;
		Object.defineProperty(scene.workflows, "list", { get: () => (listed += 1, list) });
		scene.plans.set("claude /implement", planRead("claude", 99));
		scene.plans.set("codex", planRead("codex", 99));
		await scene.dispatch(issue("51", { workflow: "implement", agent: null }), issue("52", { workflow: "implement", agent: null }), issue("53", { workflow: "implement" }));
		await settle();
		expect((await scene.state()).queue.map(line => line.limit !== undefined)).toEqual([true, true, true]);
		listed = 0;
		scene.runner.resume(false);
		await settle();
		// Once for why Dispatch may not start them, once for their plans.
		expect(listed).toBe(2);
	});

	test("Start now pressed while its plan is being read starts it", async () => {
		const read = Promise.withResolvers<PlanReading>();
		const scene = setUp();
		scene.plans.set("codex", read.promise);
		await scene.dispatch(issue("51"));
		await settle();
		// Not being made yet, so the press counts.
		expect((await scene.state()).starting).toEqual([]);
		await scene.change({ kind: "start", issue: { tracker: "github", key: "51" } });
		read.resolve(planRead("codex", 100));
		await settle();
		expect(names(scene)).toEqual(["github:51"]);
	});

	test("a closed issue it holds still leaves the queue", async () => {
		const scene = low();
		await scene.dispatch(issue("51"));
		await settle();
		scene.tracker.closed.add("51");
		await scene.change({ kind: "recheck" });
		await settle();
		expect((await scene.state()).queue).toEqual([]);
		expect((await scene.state()).failures).toMatchObject([{ key: "51", kind: "closed" }]);
		expect(scene.timers()).toEqual([]);
	});

	test("removing it, or the repository, leaves no timer", async () => {
		const scene = low();
		await scene.dispatch(issue("51"));
		await settle();
		await scene.change({ kind: "remove", issue: { tracker: "github", key: "51" } });
		await settle();
		expect(scene.timers()).toEqual([]);

		const gone = low();
		await gone.dispatch(issue("51"));
		await settle();
		gone.remove();
		expect(gone.timers()).toEqual([]);
	});

	test("no timer runs while Orchestration is off, or while the issue waits for another", async () => {
		const scene = low();
		await scene.dispatch(issue("51"));
		await settle();
		scene.switches.enabled = false;
		scene.pass(PLAN_RECHECK_MILLISECONDS);
		await settle();
		expect(scene.timers()).toEqual([]);
		expect(names(scene)).toEqual([]);

		const blocked = low();
		await blocked.dispatch(issue("51"));
		await settle();
		blocked.tracker.open = [listedIssue("51", ["50"])];
		await blocked.change({ kind: "recheck" });
		await settle();
		expect(blocked.timers()).toEqual([]);
	});

	test("a workflow's own agent is judged by its own command", async () => {
		const scene = setUp();
		scene.plans.set("claude /implement", planRead("claude", 99));
		await scene.dispatch(issue("51", { workflow: "implement", agent: null }));
		await settle();
		expect(scene.asked).toEqual(["claude /implement"]);
		expect((await scene.state()).queue[0]!.limit?.why).toBe("Claude Code's 5-hour limit has 1% left.");
	});
});

describe("a workflow's command with quotes", () => {
	test("is judged for its model as Timber lists it, not as its row reads back", async () => {
		const args = ["-p", "don't", "--model", "opus", "--append-system-prompt", "can't"];
		const scene = setUp();
		scene.workflows.list = { ok: true, workflows: [{ name: "quoted", description: null, agent: { kind: "command", command: "claude", args } }] };
		const read = planRead("claude", 5);
		scene.plans.set(describeCommandLine(["claude", ...args]), { ...read, reading: { state: "read", windows: [{ label: "Weekly", percentUsed: 100, resetsAt: RESET, model: "Opus" }] } });
		await scene.dispatch(issue("51", { workflow: "quoted", agent: null }));
		await settle();
		expect((await scene.state()).queue[0]!.limit?.why).toBe("Claude Code's Weekly limit for Opus has 0% left.");
	});
});

describe("limits that cannot be read", () => {
	test("an agent with no reading starts, and its line says the limit is unknown", async () => {
		const made = Promise.withResolvers<never>();
		const scene = setUp({ results: { 51: made.promise } });
		await scene.dispatch(issue("51"));
		await settle();
		expect(names(scene)).toEqual(["github:51"]);
		expect((await scene.state()).queue).toMatchObject([{ key: "51", limitUnknown: true }]);
	});

	test("a read that fails, old numbers, or a window that does not say when it resets in them, never hold", async () => {
		for (const plan of ["fails", planRead("codex", 100, { readAt: PLAN_NOW - 3_600_001 }), planRead("codex", 100, { hours: null, stale: true }), planRead("codex", 100, { hours: -1 })] as const) {
			const scene = setUp();
			scene.plans.set("codex", plan);
			await scene.dispatch(issue("51"));
			await settle();
			expect(names(scene)).toEqual(["github:51"]);
		}
	});

	test("a held issue is released once its numbers can no longer be read", async () => {
		const scene = low();
		await scene.dispatch(issue("51"));
		await settle();
		scene.plans.set("codex", null);
		scene.pass(PLAN_RECHECK_MILLISECONDS);
		await settle();
		expect(names(scene)).toEqual(["github:51"]);
	});

	test("one racer's read that fails holds no race, though another racer's plan is low", async () => {
		const scene = low();
		scene.plans.set("claude", "fails");
		scene.tracker.found = [listedIssue("51")];
		await scene.dispatch(issue("51", { agent: null, racers: [{ agent: "Codex" }, { agent: "Claude Code" }] }));
		await settle();
		expect(scene.arenas.asked).toHaveLength(1);
		expect((await scene.state()).queue.filter(line => line.limit !== undefined)).toEqual([]);
	});

	test("with nothing kept back, no plan is asked", async () => {
		const scene = low();
		Object.assign(scene.amounts, { floor: 0, reserve: 0 });
		await scene.dispatch(issue("51"));
		await settle();
		expect(scene.asked).toEqual([]);
		expect(names(scene)).toEqual(["github:51"]);
	});
});

describe("the orchestrator's plan", () => {
	test("keeps more: a worker on its account waits, one on another account starts", async () => {
		const scene = setUp();
		scene.plans.set("codex", planRead("codex", 85));
		scene.plans.set("claude", planRead("claude", 85));
		scene.orchestrators.push("Claude Code");
		await scene.dispatch(issue("51"), claude("52"));
		await settle();
		expect(names(scene)).toEqual(["github:51"]);
		expect((await scene.state()).queue[0]!.limit?.why).toBe("Claude Code's 5-hour limit has 15% left, kept for the orchestrator.");
	});

	test("with no orchestrator, only the floor is kept", async () => {
		const scene = setUp();
		scene.plans.set("claude", planRead("claude", 85));
		await scene.dispatch(claude("52"));
		await settle();
		expect(names(scene)).toEqual(["github:52"]);
	});
});
