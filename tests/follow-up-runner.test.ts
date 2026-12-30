/** What waits for a worker and when it is typed (issue 1239), over the real Dispatch and pretend sessions. */
import { describe, expect, test } from "bun:test";
import { crewRefusalFile, crewReplyFile } from "../src/shared/crew";
import { PAUSED, noCrewPlan } from "../src/shared/crew-plan";
import {
	FOLLOW_UP_PROBLEMS, FOLLOW_UP_WAITS, type FollowUp, type FollowUpChange, type FollowUpList, type FollowUpSession, type FollowUpSettled, ORCHESTRATOR_FOLLOW_UP, readFollowUps, reasonForOrchestrator,
} from "../src/shared/follow-up";
import { readDispatchedWorkers } from "../src/shared/dispatch";
import { createFollowUpRunner, type FollowUpParts } from "../src/shared/follow-up-runner";
import type { WorktreeCommandResult } from "../src/shared/model";
import { REPOSITORY, issue, made, pathOf, settle, setUp } from "./support/dispatch-scene";

const WORKTREE = pathOf("12");
const ready = (change: Partial<FollowUpSession> = {}): FollowUpSession => ({ id: "s1", agent: "codex", name: "Codex", conversation: "c1", block: null, state: "idle", worked: true, asks: false, ...change });

/** Dispatch with one worker on issue 12, and follow-ups over sessions a test drives. */
async function scene(options: { limit?: number; results?: Record<string, Promise<WorktreeCommandResult>> } = {}) {
	const dispatch = setUp({ limit: options.limit ?? 3, ...(options.results ? { results: options.results } : {}) });
	const running = new Map<string, FollowUpSession[]>([[WORKTREE, [ready()]]]);
	const typed: Array<{ session: string; text: string; enter: boolean }> = [];
	const enters: Array<(outcome: FollowUpSettled) => void> = [];
	const told: FollowUpList[] = [];
	const state = { asleep: false, ready: true, elsewhere: null as string | null, enabled: true, followUpsOff: [] as string[], failSave: false, failSaves: 0 };
	let ids = 0;
	const parts: FollowUpParts = {
		pulls: dispatch.known,
		saved: {
			read: repository => dispatch.parts.saved.read(repository),
			async change(repository, next) {
				if (state.failSave) throw new Error("The disk is full.");
				if (state.failSaves > 0 && --state.failSaves === 0) throw new Error("The disk is full.");
				await dispatch.parts.saved.change(repository, next);
			},
		},
		get dispatch() { return dispatch.runner; },
		repositories: async () => [REPOSITORY],
		includes: async path => path === REPOSITORY,
		find: dispatch.parts.find,
		sessions: worktree => running.get(worktree) ?? [],
		type(session, text, enter, settle) {
			const block = [...running.values()].flat().find(each => each.id === session)?.block;
			if (block === undefined) return { outcome: "waits", block: "gone" };
			typed.push({ session, text, enter });
			if (enter) enters.push(settle);
			return { outcome: "typed" };
		},
		asleep: async () => state.asleep,
		ready: () => state.ready,
		elsewhere: () => state.elsewhere,
		enabled: async () => state.enabled,
		reviewing: async () => true,
		rules: async () => ({ agentSignInKinds: {}, agentFollowUpsOff: state.followUpsOff as never }),
		newId: () => `f${ids += 1}`,
		tell: list => void told.push(list),
		checkLog: async () => null,
		readAgain: () => {},
		backgroundFetches: async () => true,
		tellStuck: () => {},
	};
	let runner = createFollowUpRunner(parts);
	dispatch.parts.sendBacks = repository => runner.look(repository);
	await dispatch.dispatch(issue("12"));
	await settle();

	const views = async () => (await runner.read(REPOSITORY))!.followUps;
	const change = (one: FollowUpChange) => runner.change({ repository: REPOSITORY, change: one });
	return {
		dispatch, running, typed, told, state, views, change, parts,
		get runner() { return runner; },
		write: (text: string, worktree = WORKTREE) => change({ kind: "add", worktree, session: "s1", text }),
		saved: () => dispatch.saved().followUps ?? [],
		worker: () => dispatch.saved().workers.find(worker => worker.worktree === WORKTREE)!,
		/** The Enter after the oldest paste still waiting for one. */
		async enter(outcome: FollowUpSettled = "entered") {
			enters.shift()!(outcome);
			await settle();
		},
		/** The agent's state changes, and the app looks again. */
		async becomes(block: FollowUpSession["block"]) {
			running.set(WORKTREE, [ready({ block })]);
			await runner.look(REPOSITORY);
		},
		restart() {
			enters.length = 0;
			runner = createFollowUpRunner(parts);
		},
	};
}

describe("a follow-up the person writes", () => {
	test("a removed repository is told anew once back (issue 1407)", async () => {
		const at = await scene();
		at.running.set(WORKTREE, [ready({ block: "asking" })]);
		await at.write("Fix the check.");
		await at.runner.look(REPOSITORY);
		const told = at.told.length;
		await at.runner.look(REPOSITORY);
		expect(at.told).toHaveLength(told);
		at.runner.forget(REPOSITORY);
		await settle();
		await at.runner.look(REPOSITORY);
		expect(at.told).toHaveLength(told + 1);
	});

	test("goes once the agent can read it, with Enter, and leaves the card when Enter went", async () => {
		const at = await scene();
		at.running.set(WORKTREE, [ready({ block: "asking" })]);
		expect(await at.write("  Fix the check.  ")).toEqual({ outcome: "done" });
		expect(at.typed).toEqual([]);
		expect(await at.views()).toMatchObject([{ reason: FOLLOW_UP_WAITS.asking, send: null, sending: false }]);
		await at.becomes("busy");
		expect(await at.views()).toMatchObject([{ reason: FOLLOW_UP_WAITS.busy }]);
		await at.becomes(null);
		expect(at.typed).toEqual([{ session: "s1", text: "Fix the check.", enter: true }]);
		// Looked at again before Enter went: typed once.
		await at.runner.look(REPOSITORY);
		expect(await at.views()).toMatchObject([{ reason: FOLLOW_UP_WAITS.sending, sending: true }]);
		expect(await at.change({ kind: "remove", id: "f1" })).toMatchObject({ outcome: "refused" });
		await at.enter();
		expect(at.typed).toHaveLength(1);
		expect(at.saved()).toEqual([]);
		expect(at.told.at(-1)).toEqual({ repository: REPOSITORY, followUps: [], checks: [] });
	});

	test("is refused when 10 wait for the worker", async () => {
		const at = await scene();
		at.running.set(WORKTREE, [ready({ block: "busy" })]);
		for (let count = 0; count < 10; count++) await at.write(`Message ${count}.`);
		expect(await at.write("One more.")).toEqual({ outcome: "refused", message: "10 messages wait for this worker already. Remove one first." });
		expect(at.saved()).toHaveLength(10);
		expect(at.typed).toEqual([]);
	});

	test("that waits for a plan limit's reset replaces the one before it, and is dropped when the worker goes on", async () => {
		const at = await scene();
		at.running.set(WORKTREE, [ready({ block: "busy" })]);
		await at.write("Plain.");
		const wait = (text: string) => at.runner.waitForReset(REPOSITORY, { worktree: WORKTREE, session: "s1", text, notBefore: "2999-01-01T00:00:00Z" });
		expect(await wait("First.")).toBeNull();
		expect(await wait("Second.")).toBeNull();
		expect(at.saved().map(each => each.text)).toEqual(["Plain.", "Second."]);
		await at.runner.dropWaits(REPOSITORY, WORKTREE);
		expect(at.saved().map(each => each.text)).toEqual(["Plain."]);
		// The limit counts the wait it would replace.
		for (let count = 0; count < 8; count++) await at.write(`Message ${count}.`);
		expect(await wait("Tenth.")).toBeNull();
		expect(await wait("Again.")).toBe("10 messages wait for this worker already. Remove one first.");
		expect(at.saved().at(-1)!.text).toBe("Tenth.");
	});

	test("over typed text waits, and Send types it with no Enter for the person to send", async () => {
		const at = await scene();
		at.running.set(WORKTREE, [ready({ block: "typing" })]);
		await at.write("Fix it.");
		expect(await at.views()).toMatchObject([{ reason: FOLLOW_UP_WAITS.typing, send: "paste" }]);
		await at.change({ kind: "send", id: "f1", paste: true });
		expect(at.typed).toEqual([{ session: "s1", text: "Fix it.", enter: false }]);
		expect(await at.views()).toMatchObject([{ reason: FOLLOW_UP_PROBLEMS.pasted, send: null }]);
		await at.becomes(null);
		expect(at.typed).toHaveLength(1);
	});

	test("cut short by a quit is never typed again by itself", async () => {
		const at = await scene();
		await at.write("Fix it.");
		expect(at.typed).toHaveLength(1);
		at.restart();
		await at.runner.look(REPOSITORY);
		expect(at.typed).toHaveLength(1);
		expect(await at.views()).toMatchObject([{ reason: FOLLOW_UP_PROBLEMS.quit, send: "again" }]);
		await at.change({ kind: "send", id: "f1", paste: false, again: true });
		expect(at.typed).toHaveLength(2);
	});

	test("is not typed when that cannot be saved first, and not twice when it cannot be taken out after", async () => {
		const at = await scene();
		at.running.set(WORKTREE, [ready({ block: "busy" })]);
		await at.write("Fix it.");
		at.state.failSave = true;
		await at.becomes(null);
		expect(at.typed).toEqual([]);
		at.state.failSave = false;
		await at.runner.look(REPOSITORY);
		expect(at.typed).toHaveLength(1);
		at.state.failSave = true;
		await at.enter();
		at.state.failSave = false;
		await at.runner.look(REPOSITORY);
		expect(at.typed).toHaveLength(1);
		expect(await at.views()).toEqual([]);
	});

	test("typed with no Enter is left for a press when that cannot be saved, not stuck being sent", async () => {
		const at = await scene();
		at.running.set(WORKTREE, [ready({ block: "typing" })]);
		await at.write("Fix it.");
		// The press saves that it may go, then that it is being typed; the save after it was typed fails.
		at.state.failSaves = 3;
		await at.change({ kind: "send", id: "f1", paste: true });
		expect(at.typed).toHaveLength(1);
		expect(await at.views()).toMatchObject([{ reason: FOLLOW_UP_PROBLEMS.quit, send: "again", sending: false }]);
		expect(await at.change({ kind: "remove", id: "f1" })).toEqual({ outcome: "done" });
	});

	test("written to a session that ended meanwhile is not typed into another beside it", async () => {
		const at = await scene();
		at.running.set(WORKTREE, [ready({ id: "older", conversation: "c0" })]);
		await at.write("Fix it.");
		expect(at.typed).toEqual([]);
		expect(await at.views()).toMatchObject([{ reason: FOLLOW_UP_WAITS.other, send: "send" }]);
	});

	test.each(["asked", "ended"] as const)("whose Enter did not go because it %s says so, and holds back the next", async outcome => {
		const at = await scene();
		await at.write("First.");
		await at.write("Second.");
		await at.enter(outcome);
		expect(await at.views()).toMatchObject([{ reason: FOLLOW_UP_PROBLEMS[outcome], send: "again" }, { reason: FOLLOW_UP_WAITS.queued }]);
		expect(at.typed).toHaveLength(1);
	});

	test("can be held, edited, sent later, or removed, and a held one does not hold back the next", async () => {
		const at = await scene();
		at.running.set(WORKTREE, [ready({ block: "busy" })]);
		await at.write("First.");
		await at.write("Second.");
		await at.change({ kind: "hold", id: "f1", held: true });
		await at.change({ kind: "edit", id: "f1", text: "First, edited." });
		await at.becomes(null);
		expect(at.typed.map(each => each.text)).toEqual(["Second."]);
		await at.enter();
		expect(await at.views()).toMatchObject([{ text: "First, edited.", reason: FOLLOW_UP_WAITS.held, send: "send", held: true }]);
		await at.change({ kind: "send", id: "f1", paste: false });
		expect(at.typed.map(each => each.text)).toEqual(["Second.", "First, edited."]);
		await at.enter();
		at.running.set(WORKTREE, [ready({ block: "busy" })]);
		await at.write("Third.");
		await at.change({ kind: "remove", id: "f3" });
		expect(at.saved()).toEqual([]);
	});

	test("to an agent that ended is kept and says so, and another conversation gets it only on a press", async () => {
		const at = await scene();
		at.running.set(WORKTREE, [ready({ block: "busy" })]);
		await at.write("Fix it.");
		at.running.delete(WORKTREE);
		await at.runner.look(REPOSITORY);
		expect(await at.views()).toMatchObject([{ reason: FOLLOW_UP_WAITS.ended, send: null }]);
		at.state.asleep = true;
		expect(await at.views()).toMatchObject([{ reason: FOLLOW_UP_WAITS.asleep }]);
		at.running.set(WORKTREE, [ready({ id: "s2", conversation: "c2" })]);
		await at.runner.look(REPOSITORY);
		expect(at.typed).toEqual([]);
		expect(await at.views()).toMatchObject([{ reason: FOLLOW_UP_WAITS.other, send: "send" }]);
		await at.change({ kind: "send", id: "f1", paste: false });
		expect(at.typed).toEqual([{ session: "s2", text: "Fix it.", enter: true }]);
	});

	test("goes to the session the card shows, also with a newer one beside it", async () => {
		const at = await scene();
		at.running.set(WORKTREE, [ready({ id: "new", conversation: "c2" }), ready()]);
		await at.write("Fix it.");
		expect(at.typed).toMatchObject([{ session: "s1" }]);
	});

	test("nothing is typed before the sessions are known, with another copy in charge, or with Orchestration off", async () => {
		const at = await scene();
		at.state.ready = false;
		await at.write("Fix it.");
		at.state.ready = true;
		at.state.enabled = false;
		await at.runner.look(REPOSITORY);
		expect(at.typed).toEqual([]);
		at.state.enabled = true;
		at.state.elsewhere = "Another copy has it.";
		await at.runner.look(REPOSITORY);
		expect(await at.views()).toMatchObject([{ reason: "Another copy has it.", send: null }]);
		expect(await at.change({ kind: "remove", id: "f1" })).toEqual({ outcome: "refused", message: "Another copy has it." });
		expect(at.typed).toEqual([]);
	});

	test("that cannot be kept is refused", async () => {
		const at = await scene();
		expect(await at.write("   ")).toMatchObject({ outcome: "refused" });
		expect(await at.write("Fix it.", "/w/nothing")).toMatchObject({ outcome: "refused" });
		at.running.set(WORKTREE, [ready({ block: "busy" })]);
		for (let count = 0; count < 10; count++) await at.write(`Message ${count}.`);
		expect(await at.write("One too many.")).toMatchObject({ outcome: "refused" });
		expect(await at.runner.change({ repository: REPOSITORY })).toMatchObject({ outcome: "refused" });
		expect(await at.runner.read("/elsewhere")).toBeNull();
	});
});

describe("a worker sent back and Workers at once", () => {
	/** Issue 12 gave its place up with a pull request, and another worker has the only one. */
	async function full() {
		const at = await scene({ limit: 1 });
		await at.dispatch.pulls({ "12": "open" });
		await settle();
		await at.dispatch.dispatch(issue("13"));
		await settle();
		return at;
	}

	test("takes a place again, waits while none is free, and gives it up when its turn ends", async () => {
		const at = await full();
		await at.write("Fix the review.");
		expect(at.typed).toEqual([]);
		expect(await at.views()).toMatchObject([{ reason: FOLLOW_UP_WAITS.place }]);
		at.dispatch.endAgent("13");
		await settle();
		expect(at.typed).toHaveLength(1);
		expect(at.worker()).toMatchObject({ place: true, back: "sent" });
		await at.enter();
		at.dispatch.runner.turn(REPOSITORY, WORKTREE, "working");
		await settle();
		// Its pull request, read again, does not free the place of a turn that runs.
		await at.dispatch.pulls({ "12": "open" });
		await settle();
		expect(at.worker()).toMatchObject({ place: true, back: "working" });
		at.dispatch.runner.turn(REPOSITORY, WORKTREE, "ready");
		await settle();
		expect(at.worker().place).toBeUndefined();
		expect(at.worker().back).toBeUndefined();
	});

	test("gets a freed place before a queued issue does", async () => {
		const at = await full();
		await at.dispatch.dispatch(issue("14"));
		await at.write("Fix the review.");
		at.dispatch.endAgent("13");
		await settle();
		expect(at.typed).toHaveLength(1);
		expect(at.dispatch.saved().queue).toMatchObject([{ key: "14" }]);
	});

	test("gets a place freed while a queued issue is being made, before the next one", async () => {
		let finish: () => void = () => {};
		const slow = new Promise<WorktreeCommandResult>(resolve => (finish = () => resolve(made("14"))));
		const at = await scene({ limit: 2, results: { "14": slow } });
		await at.dispatch.pulls({ "12": "open" });
		await settle();
		await at.dispatch.dispatch(issue("13"), issue("14"), issue("15"));
		await settle();
		await at.write("Fix the review.");
		expect(at.typed).toEqual([]);
		await at.dispatch.pulls({ "12": "open", "13": "open" });
		finish();
		await settle();
		expect(at.typed).toHaveLength(1);
		expect(at.dispatch.saved().queue).toMatchObject([{ key: "15" }]);
	});

	test("gives the place back when nothing is typed, and keeps none it did not take", async () => {
		const at = await scene({ limit: 1 });
		await at.dispatch.pulls({ "12": "open" });
		await settle();
		at.state.failSave = true;
		await at.write("Fix it.");
		at.state.failSave = false;
		expect(at.worker().place).toBeUndefined();
		// A worker that still holds its place takes no second one.
		const holding = await scene({ limit: 1 });
		await holding.write("Fix it.");
		expect(holding.typed).toHaveLength(1);
		expect(holding.worker().back).toBeUndefined();
	});

	test("found at its prompt at launch, or with its agent gone, gives the place up", async () => {
		for (const end of ["restored", "agent"] as const) {
			const at = await scene({ limit: 1 });
			await at.dispatch.pulls({ "12": "open" });
			await settle();
			await at.write("Fix it.");
			await at.enter();
			expect(at.worker().back).toBe("sent");
			if (end === "restored") at.dispatch.runner.turn(REPOSITORY, WORKTREE, "restored");
			else at.dispatch.endAgent("12");
			await settle();
			expect(at.worker().back).toBeUndefined();
			expect(at.worker().place).toBeUndefined();
		}
	});

	test("a delegated one is told of to the orchestrator again when it finishes again", async () => {
		const at = await scene();
		await at.dispatch.pulls({ "12": "open" });
		await settle();
		await at.dispatch.parts.saved.change(REPOSITORY, saved => ({
			...saved, workers: saved.workers.map(worker => ({ ...worker, delegated: "GH-12" })),
			crewPlan: { ...noCrewPlan(), reported: ["GH-12", "GH-13"], running: ["GH-12"] },
		}));
		await at.write("Fix it.");
		expect(at.dispatch.saved().crewPlan).toMatchObject({ reported: ["GH-13"], running: [] });
	});
});

describe("a follow-up of the orchestrator's", () => {
	const send = (at: Awaited<ReturnType<typeof scene>>, why: string | null, id = "r1") =>
		at.runner.fromOrchestrator(REPOSITORY, { id, session: "orchestrator", worktree: WORKTREE, agent: "Codex", text: "Fix it.", why });

	/** An approved plan that handed issue 12 to Codex. */
	async function approved() {
		const at = await scene();
		await at.dispatch.parts.saved.change(REPOSITORY, saved => ({
			...saved, workers: saved.workers.map(worker => ({ ...worker, delegated: "GH-12" })),
			crewPlan: { ...noCrewPlan(), approved: { id: "p1", goal: "Ship it", rows: [{ id: "r", task: "Do 12", role: "implementer", agent: "Codex", issue: { tracker: "github", key: "12" }, delegatedBy: "orchestrator" }] } as never },
		}));
		return at;
	}

	test("inside the approved plan is accepted and typed under a line that says whose it is", async () => {
		const at = await approved();
		expect(await send(at, null)).toBeNull();
		expect(at.dispatch.saved().crewPlan!.replies).toEqual([{ id: "r1", session: "orchestrator", text: crewReplyFile("r1", {}) }]);
		expect(at.typed).toEqual([{ session: "s1", text: `${ORCHESTRATOR_FOLLOW_UP}\n\nFix it.`, enter: true }]);
	});

	test("is held while the orchestrator is paused, and while the agent may not be sent to", async () => {
		const at = await approved();
		await at.dispatch.parts.saved.change(REPOSITORY, saved => ({ ...saved, crewPlan: { ...saved.crewPlan!, paused: true } }));
		await send(at, null);
		expect(await at.views()).toMatchObject([{ reason: "The orchestrator is paused.", send: "send" }]);
		at.state.followUpsOff = ["codex"];
		await at.dispatch.parts.saved.change(REPOSITORY, ({ crewPlan, ...saved }) => { const { paused: _paused, ...resumed } = crewPlan!; return { ...saved, crewPlan: resumed }; });
		await at.runner.look(REPOSITORY);
		expect(at.typed).toEqual([]);
		await at.change({ kind: "send", id: "r1", paste: false });
		expect(at.typed).toHaveLength(1);
	});

	test.each(["send", "remove"] as const)("outside the plan waits for the person, and %s answers the orchestrator", async kind => {
		const at = await scene();
		expect(await send(at, "No plan is approved.")).toBeNull();
		expect(at.typed).toEqual([]);
		expect(at.dispatch.saved().crewPlan).toBeUndefined();
		expect(await at.views()).toMatchObject([{ from: "orchestrator", reason: "No plan is approved.", send: "send" }]);
		await at.change(kind === "send" ? { kind, id: "r1", paste: false } : { kind, id: "r1" });
		const text = kind === "send" ? crewReplyFile("r1", {}) : crewRefusalFile("r1", "The person removed it.");
		expect(at.dispatch.saved().crewPlan!.replies).toEqual([{ id: "r1", session: "orchestrator", text }]);
		expect(at.typed).toHaveLength(kind === "send" ? 1 : 0);
	});

	test("is dropped, with its answer, when the person removes the worker from the plan (issue 1341)", async () => {
		const at = await scene();
		await at.write("Mine.");
		await at.enter();
		at.typed.length = 0;
		await send(at, "No plan is approved.", "r1");
		await at.runner.dropFromOrchestrator(REPOSITORY, WORKTREE);
		expect(at.saved()).toEqual([]);
		expect(at.dispatch.saved().crewPlan!.replies).toEqual([{ id: "r1", session: "orchestrator", text: crewRefusalFile("r1", "The person removed the worker from the plan.") }]);
		// The person's own waiting message stays.
		await at.becomes("busy");
		await at.write("Still mine.");
		await at.runner.dropFromOrchestrator(REPOSITORY, WORKTREE);
		expect(at.saved()).toMatchObject([{ from: "person", text: "Still mine." }]);
	});

	test("is refused when too many wait or it cannot be saved", async () => {
		const at = await scene();
		at.state.failSave = true;
		expect(await send(at, null)).toContain("could not be saved");
		at.state.failSave = false;
		for (let count = 0; count < 10; count++) await send(at, "Held.", `r${count}`);
		expect(await send(at, "Held.", "r11")).toContain("10 messages");
		// One that would go by itself is answered the reason, and no reply says it was accepted.
		expect(await send(at, null, "r12")).toBe("10 messages wait for this worker already.");
		expect(at.saved()).toHaveLength(10);
		expect(at.dispatch.saved().crewPlan).toBeUndefined();
	});
});

describe("what a held message's card says, for its waiting note (issue 1555)", () => {
	async function held() {
		const at = await scene();
		await at.runner.fromOrchestrator(REPOSITORY, { id: "r1", session: "orchestrator", worktree: WORKTREE, agent: "Codex", text: "Fix it.", why: "This worker is not in the approved plan." });
		return at;
	}

	test("why it was held, with Send", async () => {
		expect(await (await held()).views()).toMatchObject([{ id: "r1", reason: "This worker is not in the approved plan.", send: "send" }]);
	});

	test("where it stands now: held by the person, the agent ended, or Orchestration off", async () => {
		const at = await held();
		await at.change({ kind: "hold", id: "r1", held: true });
		expect(await at.views()).toMatchObject([{ reason: FOLLOW_UP_WAITS.held, send: "send" }]);
		await at.change({ kind: "hold", id: "r1", held: false });
		at.running.set(WORKTREE, []);
		expect(await at.views()).toMatchObject([{ reason: FOLLOW_UP_WAITS.ended, send: null }]);
		at.state.enabled = false;
		expect(await at.views()).toMatchObject([{ reason: "Orchestration is off.", send: null }]);
	});

	test("no card sentence speaks to the orchestrator as the person", () => {
		for (const reason of [...Object.values(FOLLOW_UP_WAITS), "You approved this worker for Codex."]) {
			expect(reasonForOrchestrator(reason)).not.toMatch(/\b(you|your)\b|Press /i);
		}
		expect(reasonForOrchestrator(FOLLOW_UP_WAITS.held)).toBe("The person is holding it.");
		expect(reasonForOrchestrator(FOLLOW_UP_WAITS.ended)).toBe(FOLLOW_UP_WAITS.ended);
	});
});

describe("follow-ups and places in the settings file", () => {
	test("are read back whole, and one that cannot be read is dropped on its own", () => {
		const waiting: FollowUp = {
			id: "f1", worktree: "/w/a", from: "orchestrator", text: "Fix it.", target: { session: "s1", agent: "codex", conversation: "c1" },
			ask: { session: "o", why: "No plan is approved." }, approved: true, held: true, sending: true, problem: "quit",
		};
		const bare: FollowUp = { id: "f2", worktree: "/w/a", from: "person", text: "Fix it." };
		const odd = { ...bare, id: "f3", target: { session: "s1", agent: "none-such" }, ask: { session: "o" }, problem: "other", held: "yes" };
		const written = JSON.parse(JSON.stringify([waiting, bare, odd, { ...bare, text: "" }, { ...bare, from: "someone" }, null])) as unknown;
		expect(readFollowUps(written)).toEqual([waiting, bare, { ...bare, id: "f3", target: { session: "s1", agent: null, conversation: null } }]);
		expect(readFollowUps("nothing")).toEqual([]);
	});

	test("keep a sent-back worker's mark, only beside a place", () => {
		const worker = { tracker: "github", key: "12", workflow: null, agent: "Codex", worktree: "/w/a" };
		expect(readDispatchedWorkers([{ ...worker, place: true, back: "working" }])).toEqual([{ ...worker, place: true, back: "working" }] as never);
		expect(readDispatchedWorkers([{ ...worker, back: "sent" }])).toEqual([worker] as never);
		expect(readDispatchedWorkers([{ ...worker, place: true, back: "gone" }])).toEqual([{ ...worker, place: true }] as never);
	});
});

describe("a message to a worker approved outside the plan (issue 1529)", () => {
	const fromOrchestrator = async (change: Partial<FollowUpSession> = {}, paused = false) => {
		const at = await scene();
		at.running.set(WORKTREE, [ready(change)]);
		await at.dispatch.parts.saved.change(REPOSITORY, saved => ({
			...saved, ...(paused ? { crewPlan: { ...noCrewPlan(), paused: true as const } } : {}),
			workers: saved.workers.map(worker => ({ ...worker, delegated: "GH-12", agent: "Codex", approvedAlone: true as const })),
		}));
		expect(await at.runner.fromOrchestrator(REPOSITORY, { id: "f1", session: "orchestrator", worktree: WORKTREE, agent: "Codex", text: "Fix it.", why: null })).toBeNull();
		return at;
	};

	test("is typed without a press", async () => {
		const at = await fromOrchestrator();
		expect(at.typed).toHaveLength(1);
		expect(at.typed[0]).toMatchObject({ session: "s1", enter: true });
	});

	test.each([
		["another agent runs there", { name: "Claude Code" }, false, "You approved this worker for Codex."],
		["its session names no saved agent", { name: null }, false, "You approved this worker for Codex."],
		["the orchestrator is paused", {}, true, PAUSED],
	] as const)("waits while %s", async (_why, change, paused, reason) => {
		const at = await fromOrchestrator(change, paused);
		expect(at.typed).toEqual([]);
		expect(await at.views()).toMatchObject([{ reason, send: "send" }]);
	});
});

describe("Send pressed on two devices (issue 1529)", () => {
	const send = (at: Awaited<ReturnType<typeof scene>>, paste: boolean, again?: true) => at.change({ kind: "send", id: "f1", paste, ...(again === undefined ? {} : { again }) });

	test("types it once, and tells the list after Send and after Remove", async () => {
		const at = await scene();
		at.running.set(WORKTREE, [ready({ block: "busy" })]);
		await at.write("Fix it.");
		await at.change({ kind: "hold", id: "f1", held: true });
		at.running.set(WORKTREE, [ready()]);
		const told = at.told.length;
		const answers = await Promise.all([send(at, false), send(at, false)]);
		expect(answers).toEqual([{ outcome: "done" }, { outcome: "refused", message: "It is being typed now." }]);
		expect(at.typed).toHaveLength(1);
		expect(at.told.length).toBeGreaterThan(told);
		expect(at.told.at(-1)!.followUps).toMatchObject([{ sending: true }]);
		await at.enter();
		expect(await send(at, false)).toEqual({ outcome: "refused", message: "That message is gone. It may have been sent." });
		expect(at.told.at(-1)!.followUps).toEqual([]);
		at.running.set(WORKTREE, [ready({ block: "busy" })]);
		await at.write("Second.");
		await at.change({ kind: "remove", id: "f2" });
		expect(at.told.at(-1)!.followUps).toEqual([]);
	});

	test("Type without Enter types it once, also when pressed as Send again", async () => {
		const at = await scene();
		at.running.set(WORKTREE, [ready({ block: "typing" })]);
		await at.write("Fix it.");
		const refused = { outcome: "refused" as const, message: FOLLOW_UP_PROBLEMS.pasted };
		expect(await Promise.all([send(at, true), send(at, true)])).toEqual([{ outcome: "done" }, refused]);
		expect(await send(at, false, true)).toEqual(refused);
		expect(at.typed).toHaveLength(1);
	});

	test("a Send pressed before it was known that the text may be in the input types nothing", async () => {
		const at = await scene();
		await at.write("Fix it.");
		await at.enter("asked");
		expect(await send(at, false)).toEqual({ outcome: "refused", message: FOLLOW_UP_PROBLEMS.asked });
		expect(at.typed).toHaveLength(1);
		expect(await send(at, false, true)).toEqual({ outcome: "done" });
		expect(at.typed).toHaveLength(2);
	});
});

describe("a message about conflicts from merging when ready (issue 1554)", () => {
	const fromMerge = (): FollowUp => ({ id: "m1", worktree: WORKTREE, from: "merge", text: "Resolve them." });

	test("waits while the app brings the pull request up to date, then is noted as a try that runs once entered", async () => {
		const at = await scene();
		let busy = true;
		at.parts.busy = () => busy;
		await at.parts.saved.change(REPOSITORY, saved => ({
			...saved, followUps: [fromMerge()],
			// The app's own message goes by itself only to a worker of the approved plan.
			workers: saved.workers.map(worker => ({ ...worker, delegated: "GH-12" })),
			crewPlan: { ...noCrewPlan(), approved: { id: "p", goal: "", rows: [{ id: 1, title: "T", brief: "B", issue: { kind: "use", tracker: "github", key: "12" }, agent: "Codex", delegatedBy: "request" }], merge: true } },
			merges: { pulls: [{ worktree: WORKTREE, worker: "GH-12", pull: 7, url: "u", since: 0, conflicts: 0, conflict: { head: "h", message: "m1" } }] },
		}));
		await at.runner.look(REPOSITORY);
		expect(at.typed).toEqual([]);
		expect(await at.views()).toMatchObject([{ reason: FOLLOW_UP_WAITS.merging, send: null }]);
		busy = false;
		await at.runner.look(REPOSITORY);
		await at.enter();
		expect(at.saved()).toEqual([]);
		expect(at.dispatch.saved().merges!.pulls[0]!.conflict).toEqual({ head: "h", message: "m1", sent: true });
	});
});
