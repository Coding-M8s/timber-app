import { describe, expect, test } from "bun:test";
import type { CrewQuestion } from "../src/shared/crew";
import { isRunning, toldOf, withEventGiven, withEventReceived, withNewsCleared, withPlaceHeld, withPullNews, withQuestionUntold, withWorkerAdded, withWorkerAgain, withWorkerEnded, withWorkerHandedOut, withWorkerTakenOut } from "../src/shared/crew-news";
import { CREW_KEPT, type CrewEvent, type CrewPlanSaved, NO_RESULT, noCrewPlan, readCrewPlanSaved } from "../src/shared/crew-plan";
import type { PullFacts } from "../src/shared/crew-pull";
import type { SavedDispatches } from "../src/shared/dispatch-queue";
import type { PullRequest } from "../src/shared/pull-requests";

/** A plan as it comes back from the settings file, as after a restart. */
const restarted = (plan: CrewPlanSaved) => readCrewPlanSaved(JSON.parse(JSON.stringify(plan))) ?? noCrewPlan();
const planned = (plan: Partial<CrewPlanSaved> = {}): CrewPlanSaved => ({ ...noCrewPlan(), ...plan });

const event = (type: "opened" | "ready" | "stuck" | "finished" | "failed", worker = "GH-1", text: string = type) => ({ type, worker, text });
const saved = (crewPlan: CrewPlanSaved, workers: unknown[] = []) => ({ crewPlan, workers, queue: [], limit: 3 }) as unknown as SavedDispatches;
const question = (id: string) => ({ id, path: "/w/1", text: "Which one?", repository: "/repo" }) as unknown as CrewQuestion;
const asker = { worktree: "/w/1", delegated: "GH-1" };

/** One `wait` of a session, over the saved plan. */
function wait(plan: CrewPlanSaved, id: string, { session = "s", open = [] as CrewQuestion[], pullStates = true, workers = [] as unknown[] } = {}) {
	const given = withEventGiven(saved(plan, workers), { session, id }, open, pullStates);
	return { plan: restarted(given?.plan ?? plan), head: given?.head, changed: given !== null };
}

const pull = (number = 7, checks: "passing" | "failing" | "pending" = "passing") =>
	({ number, url: `https://example.test/${number}`, state: "open", headCommit: "abc1234", checks: { summary: checks }, mergeable: "mergeable" }) as unknown as PullRequest;
const facts = (worker = "GH-1", more: Partial<PullFacts> = {}): PullFacts =>
	({ worker, task: { worktree: "/w/1" }, pull: pull(), readAt: 1000, rounds: 0, idle: false, ended: false, result: NO_RESULT, ...more });
const news = (plan: CrewPlanSaved, about = facts()) => withPullNews(saved(plan), plan, about);
const types = (plan: CrewPlanSaved) => plan.events.map(each => `${each.type} ${each.worker}`);

describe("an event is told once", () => {
	test("it is given to one `wait`, again to that one, and to none once received", () => {
		const ended = restarted(withWorkerEnded(planned(), event("finished")));
		const first = wait(ended, "a");
		expect(first.head).toMatchObject(event("finished"));
		// The same request runs again, as after a restart, and gets the same event.
		expect(wait(first.plan, "a").head).toEqual(first.head);
		// Another `wait` of that session takes nothing while the first may not have read it.
		expect(wait(first.plan, "b")).toMatchObject({ head: undefined, changed: false });
		// The request is still in the folder, and another session's folder says nothing of it.
		expect(withEventReceived(first.plan, "s", new Set(["a"]))).toBe(first.plan);
		expect(withEventReceived(first.plan, "other", new Set())).toBe(first.plan);
		const received = restarted(withEventReceived(first.plan, "s", new Set()));
		expect(wait(received, "b")).toMatchObject({ head: undefined, changed: false });
		expect(toldOf(received, "GH-1")).toBe(true);
	});

	test("one an ended orchestrator never read goes to the next", () => {
		const first = wait(withWorkerEnded(planned(), event("finished")), "a");
		expect(wait(first.plan, "b", { session: "next" }).head).toMatchObject(event("finished"));
	});

	test("a question goes once to a session, and again once it is untold", () => {
		const asked = { open: [question("q")], workers: [asker] };
		const first = wait(planned(), "a", asked);
		expect(first.head).toMatchObject({ type: "question", worker: "GH-1", questionId: "q" });
		const received = withEventReceived(first.plan, "s", new Set());
		expect(wait(received, "b", asked).head).toBeUndefined();
		expect(wait(received, "b", { ...asked, session: "next" }).head).toMatchObject({ questionId: "q" });
		expect(wait(withQuestionUntold(received, "q"), "b", asked).head).toMatchObject({ questionId: "q" });
	});

	test("an answered question is dropped, and that is saved", () => {
		const answered = planned({ events: [{ type: "question", worker: "GH-1", questionId: "q", text: "?" }], sent: { session: "old", id: "a" } });
		const given = withEventGiven(saved(answered), { session: "s", id: "b" }, [], true)!;
		expect(given.head).toBeUndefined();
		expect(given.plan.events).toEqual([]);
		expect(given.plan).not.toHaveProperty("sent");
	});

	test("a Timber that reads no pull request state is not given `ready` or `stuck`", () => {
		const plan = planned({ events: [event("ready"), event("stuck"), event("finished")] });
		const given = wait(plan, "a", { pullStates: false });
		expect(given.head).toMatchObject(event("finished"));
		expect(given.plan.events).toHaveLength(1);
	});

	test("`opened` and `ready` are told once, and the same read again changes nothing", () => {
		const once = news(planned());
		expect(types(once)).toEqual(["opened GH-1", "ready GH-1"]);
		const again = restarted(once);
		expect(news(again)).toEqual(again);
		// The same string is what keeps a read from writing again.
		const twice = news(again);
		expect(JSON.stringify(news(twice))).toBe(JSON.stringify(twice));
	});

	test("past the limit the oldest goes, but not the one on its way", () => {
		const full = planned({ events: Array.from({ length: CREW_KEPT }, (_, at) => event("finished", `GH-${at + 1}`)) });
		const sent = wait(full, "a").plan;
		for (const plan of [withWorkerEnded(sent, event("finished", "GH-99")), news(sent, facts("GH-99"))]) {
			expect(plan.events).toHaveLength(CREW_KEPT);
			expect(plan.events[0]!.worker).toBe("GH-1");
			expect(plan.events[1]!.worker).not.toBe("GH-2");
			expect(withEventReceived(plan, "s", new Set()).events.at(-1)!.worker).toBe("GH-99");
		}
		expect(withWorkerEnded(full, event("finished", "GH-99")).events[0]!.worker).toBe("GH-2");
	});

	test("a plan from before pull requests were seen tells no `opened` of a worker it told of", () => {
		const older = readCrewPlanSaved({ asks: [], replies: [], events: [], running: [], reported: ["GH-1"] })!;
		expect(types(news(older))).toEqual(["ready GH-1"]);
	});
});

describe("what a worker does", () => {
	test("handed out anew, it loses its record and what was not read of it", () => {
		const events: CrewEvent[] = [event("opened"), event("ready"), event("ready", "GH-2")];
		const plan = planned({ reported: ["GH-1"], pulls: [{ worker: "GH-1" }], events });
		expect(withWorkerHandedOut(plan, "GH-1")).toMatchObject({ events: [event("ready", "GH-2")], pulls: [], reported: [] });
		// The one on its way to a `wait` is kept, as it is dropped once that was read.
		expect(withWorkerHandedOut({ ...plan, sent: { session: "s", id: "a" } }, "GH-1").events).toEqual([event("opened"), event("ready", "GH-2")]);
	});

	test("a `ready` that no longer holds is taken back, unless it is on its way", () => {
		const told = news(planned());
		const failing = facts("GH-1", { pull: pull(7, "failing"), readAt: 2000 });
		expect(types(news(told, failing))).toEqual(["opened GH-1"]);
		const onItsWay = { ...told, events: told.events.slice(1), sent: { session: "s", id: "a" } };
		expect(types(news(onItsWay, failing))).toEqual(["ready GH-1"]);
	});

	test("added, it counts as seen, and starts fresh unless it was handed out itself", () => {
		const plan = planned({ reported: ["GH-1"], pulls: [{ worker: "GH-1" }] });
		expect(withWorkerAdded(plan, "GH-1", false)).toMatchObject({ running: ["GH-1"], reported: [], pulls: [] });
		expect(withWorkerAdded(plan, "GH-1", true)).toMatchObject({ running: ["GH-1"], reported: ["GH-1"], pulls: [{ worker: "GH-1" }] });
	});

	test("taken out, nothing of it is left", () => {
		const events: CrewEvent[] = [event("finished"), event("finished", "GH-2")];
		const plan = planned({ events, running: ["GH-1", "GH-2"], reported: ["GH-1"], pulls: [{ worker: "GH-1" }], asked: [{ id: "q", session: "s" }], sent: { session: "s", id: "a" } });
		const out = withWorkerTakenOut(plan, "GH-1", new Set(["q"]));
		expect(out).toMatchObject({ events: [events[1]], running: ["GH-2"], reported: [], pulls: [], asked: [] });
		// The one on its way went with it, so its `wait` cannot take the next one.
		expect(out).not.toHaveProperty("sent");
		expect(withWorkerTakenOut(plan, "GH-2", new Set()).sent).toEqual({ session: "s", id: "a" });
	});

	test("cleared, what waited to be told goes, and what is known of the workers stays", () => {
		const plan = planned({ events: [event("finished")], sent: { session: "s", id: "a" }, running: ["GH-2"], reported: ["GH-1"], pulls: [{ worker: "GH-1" }], asked: [{ id: "q", session: "s" }] });
		const cleared = withNewsCleared(plan);
		const { sent: _sent, ...rest } = plan;
		expect(cleared).toEqual({ ...rest, events: [] });
		expect(cleared).not.toHaveProperty("sent");
	});
});

describe("two spellings of one issue are one worker", () => {
	test.each([["GH-1", "github:1"], ["linear:ENG-1", "ENG-1"]])("%s and %s", (one, other) => {
		const held = withPlaceHeld(planned(), one);
		expect(isRunning(held, other)).toBe(true);
		expect(withPlaceHeld(held, other)).toBe(held);

		const ended = withWorkerEnded(held, event("finished", other));
		expect(ended.running).toEqual([]);
		expect(toldOf(ended, one)).toBe(true);
		expect(withPlaceHeld(ended, one)).toBe(ended);

		expect(withWorkerAgain(ended, one).reported).toEqual([]);
		expect(withWorkerHandedOut(ended, one)).toMatchObject({ reported: [], running: [] });
		expect(withWorkerAdded(ended, one, false)).toMatchObject({ reported: [], running: [one] });
		expect(withWorkerTakenOut(ended, one, new Set())).toMatchObject({ reported: [], events: [] });

		const pulled = news(withPlaceHeld(planned(), one), facts(other));
		expect(pulled.running).toEqual([]);
		expect(pulled.pulls).toHaveLength(1);
		const again = news(pulled, facts(one));
		expect(again.pulls).toHaveLength(1);
		expect(again.events).toEqual(pulled.events);
	});
});
