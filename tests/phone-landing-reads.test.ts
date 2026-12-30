import { describe, expect, test } from "bun:test";
import { type LandingEngine, type Later, createPhoneLanding, planKey } from "../src/phone/landing-reads";
import { writeUnknown } from "../src/phone/socket-engine";
import type { LandingLook } from "../src/shared/landing-colors";
import type { Landing, LandingAnswer, LandingPlan, LandingPlanAnswer } from "../src/shared/landing";

/**
 * What the phone's Landing reads and keeps (issue 1549), over an engine whose
 * answers the test gives by hand, and a clock it turns itself.
 */

const REPOSITORY = "/work/timber";
const landingOf = (id: string, phase: Landing["phase"] = "ready"): Landing => ({
	id, repository: REPOSITORY, branch: "landing/x", worktree: "/work/w", main: { ref: "refs/heads/main", commit: "abc" }, check: "bun test", phase,
	message: "", order: [], now: null, landed: [], setAside: [], commit: "def", output: null, pullRequest: null, steps: [],
});
const PLAN: LandingPlan = { branches: [{ name: "a", head: "1" }], main: { ref: "refs/heads/main", commit: "abc" }, conflicts: [], order: ["a"], setAside: [], branch: "landing/x", command: "timber new landing/x" };

const settle = async () => {
	for (let round = 0; round < 20; round++) await Promise.resolve();
};

function made() {
	const waiting: (() => void)[] = [];
	const later: Later = act => {
		waiting.push(act);
		return () => void waiting.splice(waiting.indexOf(act), 1);
	};
	const calls: string[] = [];
	let hear: (look: LandingLook) => void = () => {};
	let changed: (news: { repository: string; landing: Landing | null }) => void = () => {};
	const reads: PromiseWithResolvers<Landing | null>[] = [];
	const plans: PromiseWithResolvers<LandingPlanAnswer>[] = [];
	const writes: PromiseWithResolvers<LandingAnswer>[] = [];
	const give = <Value,>(list: PromiseWithResolvers<Value>[], call: string) => {
		calls.push(call);
		list.push(Promise.withResolvers<Value>());
		return list.at(-1)!.promise;
	};
	const engine: LandingEngine = {
		readLandingLook: async () => ({ shown: true, colors: {} }),
		onLandingLookChanged: listener => {
			hear = listener;
			return () => {};
		},
		onLandingChanged: listener => {
			changed = listener;
			return () => {};
		},
		readLanding: () => give(reads, "read"),
		planLanding: request => give(plans, `plan ${request.branches.join()}`),
		suggestLandingCheck: async () => "bun test",
		startLanding: request => give(writes, `start ${request.check}`),
		changeLanding: request => give(writes, request.action),
		approveLanding: () => give(writes, "approve"),
	};
	const store = createPhoneLanding(later);
	const turn = () => waiting.splice(0).forEach(act => act());
	const of = () => store.of(REPOSITORY);
	return { store, engine, calls, reads, plans, writes, turn, of, shown: (value: boolean) => hear({ shown: value, colors: {} }), changed: (landing: Landing | null) => changed({ repository: REPOSITORY, landing }) };
}

/** Opened over the engine, with the repository listed and its landing read. */
async function opened(landing: Landing | null = null) {
	const app = made();
	const stop = app.store.open(app.engine);
	app.store.listed([REPOSITORY]);
	await settle();
	app.reads[0]!.resolve(landing);
	await settle();
	return { ...app, stop };
}

describe("the phone's landing reads", () => {
	test("Landing shown at the desktop is read on opening, and each listed repository's landing with it", async () => {
		const app = await opened(landingOf("one"));
		expect(app.store.getState().shown).toBe(true);
		expect(app.of().landing?.id).toBe("one");
		app.shown(false);
		expect(app.store.getState().shown).toBe(false);
		app.shown(true);
		expect(app.calls).toEqual(["read", "read"]);
	});

	test("a new connection reads again and keeps what was ticked and typed", async () => {
		const app = await opened(landingOf("one"));
		app.store.keep(REPOSITORY, { ticked: { a: false }, title: "Mine" });
		app.stop();
		app.store.open(app.engine);
		await settle();
		expect(app.calls).toEqual(["read", "read"]);
		expect(app.of()).toMatchObject({ ticked: { a: false }, title: "Mine", landing: { id: "one" } });
	});

	test("an event is newer than a read that was asked before it", async () => {
		const app = made();
		app.store.open(app.engine);
		app.store.listed([REPOSITORY]);
		await settle();
		app.changed(landingOf("told"));
		app.reads[0]!.resolve(landingOf("old"));
		await settle();
		expect(app.of().landing?.id).toBe("told");
	});

	test("an answer's own landing shows at once, and a second tap while it waits sends nothing", async () => {
		const app = await opened();
		const first = app.store.start(REPOSITORY, PLAN, ["a"], " bun test ");
		const second = app.store.start(REPOSITORY, PLAN, ["a"], "bun test");
		expect(app.of().busy).toBe(true);
		app.writes[0]!.resolve({ outcome: "done", landing: landingOf("new", "planning") });
		await Promise.all([first, second]);
		expect(app.calls.filter(call => call.startsWith("start"))).toEqual(["start bun test"]);
		expect(app.of()).toMatchObject({ busy: false, problem: null, landing: { id: "new" }, started: { branches: ["a"] } });
	});

	test("a landing told while a write waited is kept over the write's older answer", async () => {
		const app = await opened(landingOf("one", "combining"));
		const sent = app.store.change(REPOSITORY, "one", "stop");
		app.changed(landingOf("one", "stopped"));
		app.writes[0]!.resolve({ outcome: "done", landing: landingOf("one", "combining") });
		await sent;
		expect(app.of().landing?.phase).toBe("stopped");
	});

	test("a write with no answer is told as not known, one never sent as it is, and the landing is read again after either", async () => {
		const app = await opened(landingOf("one", "stopped"));
		for (const [message, told] of [
			[writeUnknown("gone"), `${writeUnknown("gone")} Look at the mass-merge before trying again.`],
			["The desktop is not connected.", "The desktop is not connected."],
		] as const) {
			const read = app.reads.length;
			const sent = app.store.change(REPOSITORY, "one", "continue");
			app.writes.at(-1)!.reject(new Error(message));
			await sent;
			expect(app.of()).toMatchObject({ busy: false, problem: told });
			expect(app.reads).toHaveLength(read + 1);
		}
	});

	test("with no engine nothing is sent", async () => {
		const app = await opened(landingOf("one"));
		app.stop();
		await app.store.change(REPOSITORY, "one", "stop");
		expect(app.calls).toEqual(["read"]);
		expect(app.of().problem).toBe("Not connected to Timber, so nothing was sent.");
	});

	test("Forget and Again drop the title and description written for the old landing, and only when done", async () => {
		const app = await opened(landingOf("one"));
		for (const action of ["forget", "again"] as const) {
			app.store.keep(REPOSITORY, { title: "Mine", body: "Words" });
			const refused = app.store.change(REPOSITORY, "one", action);
			app.writes.at(-1)!.resolve({ outcome: "refused", message: "No." });
			await refused;
			expect(app.of()).toMatchObject({ title: "Mine", body: "Words", problem: "No." });
			const done = app.store.change(REPOSITORY, "one", action);
			app.writes.at(-1)!.resolve({ outcome: "done", landing: null });
			await done;
			expect(app.of()).not.toHaveProperty("title");
			expect(app.of()).not.toHaveProperty("body");
		}
	});

	test("the plan of ticks that changed meanwhile is dropped, and a refused start asks the plan again", async () => {
		const app = await opened();
		app.store.want(REPOSITORY, ["a"], ["1"]);
		app.turn();
		app.store.want(REPOSITORY, ["a", "b"], ["1", "2"]);
		app.turn();
		app.plans[0]!.resolve({ outcome: "planned", plan: PLAN });
		await settle();
		expect(app.of().planned).toMatchObject({ of: planKey(["a", "b"], ["1", "2"]), answer: null });
		app.plans[1]!.resolve({ outcome: "planned", plan: PLAN });
		await settle();
		expect(app.of().planned?.answer?.outcome).toBe("planned");
		app.store.want(REPOSITORY, ["a", "b"], ["1", "2"]);
		app.turn();
		expect(app.plans).toHaveLength(2);

		const sent = app.store.start(REPOSITORY, PLAN, ["a", "b"], "bun test");
		app.writes[0]!.resolve({ outcome: "refused", message: "Main moved." });
		await sent;
		expect(app.of()).toMatchObject({ problem: "Main moved.", planned: undefined });
	});

	test("another desktop takes everything with it, and a late answer counts for nothing", async () => {
		const app = await opened(landingOf("one"));
		const sent = app.store.change(REPOSITORY, "one", "stop");
		app.store.clear();
		app.writes[0]!.resolve({ outcome: "done", landing: landingOf("one", "stopped") });
		await sent;
		expect(app.store.getState()).toMatchObject({ shown: null, repositories: {} });
	});

	test("the check the desktop suggests is kept, and one that was not answered leaves what was there", async () => {
		const app = await opened();
		await app.store.suggest(REPOSITORY);
		expect(app.of().suggested).toBe("bun test");
		app.engine.suggestLandingCheck = async () => {
			throw new Error("gone");
		};
		await app.store.suggest(REPOSITORY);
		expect(app.of().suggested).toBe("bun test");
		app.store.clear();
		await app.store.suggest(REPOSITORY);
		expect(app.of().suggested).toBeNull();
		app.stop();
		await app.store.suggest(REPOSITORY);
		expect(app.of().suggested).toBeNull();
	});
});
