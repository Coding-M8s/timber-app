import { describe, expect, test } from "bun:test";
import { createOrchestrationReads } from "../src/mainview/store/orchestration-reads";
import { type AppState, initialState } from "../src/mainview/store/state";
import type { Engine } from "../src/shared/engine";
import { defaultPreferences } from "../src/shared/preferences";

const A = "/work/a";
const B = "/work/b";

/** An ask the test answers when it likes. */
interface Asked {
	name: string;
	args: unknown[];
	answer(value: unknown): void;
	fail(error: Error): void;
}

function harness(state: Partial<AppState> = {}) {
	let current: AppState = { ...initialState, ...state };
	const asks: Asked[] = [];
	const listeners = new Map<string, (value: never) => void>();
	const toasts: string[] = [];
	let shown: string | null = null;
	// Every request waits for the test, and every subscription keeps its listener.
	const engine = new Proxy({}, {
		get: (_target, name: string) => name.startsWith("on")
			? (listener: (value: never) => void) => {
				listeners.set(name, listener);
				return () => void listeners.delete(name);
			}
			: (...args: unknown[]) => new Promise((answer, fail) => void asks.push({ name, args, answer, fail })),
	}) as Engine;
	const reads = createOrchestrationReads({
		engine,
		state: () => current,
		update: patch => void (current = { ...current, ...patch }),
		showToast: text => void toasts.push(text),
		shownBoard: () => shown,
	});
	const stops = reads.subscribe();
	return {
		...reads,
		asks,
		toasts,
		stops,
		listeners,
		state: () => current,
		showBoard: (repository: string | null) => void (shown = repository),
		tell: (name: keyof Engine, value: unknown) => listeners.get(name)!(value as never),
	};
}

type Harness = ReturnType<typeof harness>;

const failure = (key: string) => ({ tracker: "github", key, kind: "not-created", message: `No worktree for ${key}.` });
const dispatches = (repository: string, running: string, failures: unknown[] = []) => ({ repository, queued: [], failures, running });

/** The six reads kept by repository: how each is asked, told and kept, and two answers that can be told apart. */
const KINDS: {
	name: string;
	read: (h: Harness, repository: string) => Promise<unknown>;
	event: keyof Engine;
	answer: (repository: string, mark: string) => unknown;
	kept: (state: AppState, repository: string) => unknown;
}[] = [
	{
		name: "crew plan",
		read: (h, repository) => h.actions.readCrewPlan(repository),
		event: "onCrewPlanChanged",
		answer: (repository, mark) => ({ repository, mark }),
		kept: (state, repository) => (state.crewPlans[repository] as unknown as { mark: string } | undefined)?.mark,
	},
	{
		name: "follow-ups",
		read: (h, repository) => h.actions.readFollowUps(repository),
		event: "onFollowUpsChanged",
		answer: (repository, mark) => ({ repository, followUps: [mark], checks: [mark] }),
		kept: (state, repository) => state.followUps[repository]?.[0],
	},
	{
		name: "worker limits",
		read: (h, repository) => h.actions.readWorkerLimits(repository),
		event: "onWorkerLimitsChanged",
		answer: (repository, mark) => ({ repository, workers: [mark] }),
		kept: (state, repository) => state.workerLimits[repository]?.[0],
	},
	{
		name: "orchestrator switch",
		read: (h, repository) => h.actions.readOrchestratorSwitch(repository, false),
		event: "onOrchestratorSwitchChanged",
		answer: (repository, mark) => ({ repository, lead: mark }),
		kept: (state, repository) => state.orchestratorSwitches[repository],
	},
	{
		name: "review loops",
		read: (h, repository) => h.actions.readReviewLoops(repository),
		event: "onReviewLoopsChanged",
		answer: (repository, mark) => ({ repository, workers: [mark] }),
		kept: (state, repository) => state.reviewLoops[repository]?.[0],
	},
	{
		name: "dispatches",
		read: (h, repository) => h.readDispatches(repository),
		event: "onDispatchesChanged",
		answer: (repository, mark) => dispatches(repository, mark),
		kept: (state, repository) => (state.dispatches[repository] as unknown as { running: string } | undefined)?.running,
	},
];

describe.each(KINDS)("$name", ({ read, event, answer, kept }) => {
	test("keeps what a read answers, and what was known when a read fails or answers null", async () => {
		const h = harness();
		const first = read(h, A);
		h.asks[0]!.answer(answer(A, "read"));
		await first;
		expect(kept(h.state(), A)).toBe("read");

		const failed = read(h, A);
		h.asks[1]!.fail(new Error("gone"));
		await failed;
		const empty = read(h, A);
		h.asks[2]!.answer(null);
		await empty;
		expect(kept(h.state(), A)).toBe("read");
	});

	test("a change told drops a read of the same repository that was on its way", async () => {
		const h = harness();
		const asked = read(h, A);
		h.tell(event, answer(A, "told"));
		h.asks[0]!.answer(answer(A, "read"));
		await asked;
		expect(kept(h.state(), A)).toBe("told");
	});

	test("a change told for another repository does not", async () => {
		const h = harness();
		const asked = read(h, A);
		h.tell(event, answer(B, "told"));
		h.asks[0]!.answer(answer(A, "read"));
		await asked;
		expect(kept(h.state(), A)).toBe("read");
		expect(kept(h.state(), B)).toBe("told");
	});
});

describe("latest read", () => {
	test("an older read that answers after a newer one is dropped", async () => {
		const h = harness();
		const older = h.actions.readCrewPlan(A);
		const newer = h.actions.readCrewPlan(A);
		h.asks[1]!.answer({ repository: A, mark: "newer" });
		await newer;
		h.asks[0]!.answer({ repository: A, mark: "older" });
		await older;
		expect(h.state().crewPlans[A]).toMatchObject({ mark: "newer" });
	});

	test.each([["fails", (ask: Asked) => ask.fail(new Error("gone"))], ["answers null", (ask: Asked) => ask.answer(null)]])(
		"a newer read that %s leaves the older answer free to show", async (_what, end) => {
			const h = harness();
			const older = h.actions.readCrewPlan(A);
			const newer = h.actions.readCrewPlan(A);
			end(h.asks[1]!);
			await newer;
			h.asks[0]!.answer({ repository: A, mark: "older" });
			await older;
			expect(h.state().crewPlans[A]).toMatchObject({ mark: "older" });
		});

	test("one read of a repository's worker limits or review loops runs at a time", async () => {
		for (const read of ["readWorkerLimits", "readReviewLoops"] as const) {
			const h = harness();
			const both = [h.actions[read](A), h.actions[read](A)];
			void h.actions[read](B);
			expect(h.asks.map(ask => ask.args[0])).toEqual([A, B]);
			h.asks[0]!.answer({ repository: A, workers: [] });
			await Promise.all(both);
			await Bun.sleep(0);
			void h.actions[read](A);
			expect(h.asks).toHaveLength(3);
		}
	});

	test("follow-ups keep their checks with them", async () => {
		const h = harness();
		h.tell("onFollowUpsChanged", { repository: A, followUps: ["message"], checks: ["check"] });
		expect(h.state().checkViews[A] as unknown).toEqual(["check"]);
	});

	test("a switch read for its offers is answered and not kept, and drops no other read", async () => {
		const h = harness();
		const plain = h.actions.readOrchestratorSwitch(A, false);
		const offers = h.actions.readOrchestratorSwitch(A, true);
		h.asks[1]!.answer({ repository: A, lead: "offered" });
		expect(await offers as unknown).toBe("offered");
		expect(h.state().orchestratorSwitches).toEqual({});
		h.asks[0]!.answer({ repository: A, lead: "kept" });
		await plain;
		expect(h.state().orchestratorSwitches[A] as unknown).toBe("kept");
	});

	test("a switch read that is out of date still answers its caller", async () => {
		const h = harness();
		const asked = h.actions.readOrchestratorSwitch(A, false);
		h.tell("onOrchestratorSwitchChanged", { repository: A, lead: null });
		h.asks[0]!.answer({ repository: A, lead: "read" });
		expect(await asked as unknown).toBe("read");
		expect(h.state().orchestratorSwitches[A]).toBeNull();
	});
});

describe("crew questions", () => {
	test("are read, and a change told drops a read on its way", async () => {
		const h = harness();
		const first = h.readCrewQuestions();
		h.asks[0]!.answer(["read"]);
		await first;
		expect(h.state().crewQuestions as unknown).toEqual(["read"]);

		const asked = h.readCrewQuestions();
		h.tell("onCrewQuestionsChanged", ["told"]);
		h.asks[1]!.answer(["older"]);
		await asked;
		expect(h.state().crewQuestions as unknown).toEqual(["told"]);
	});

	test("a sent answer lets its draft go, and a refused one keeps it", async () => {
		const h = harness();
		h.actions.keepCrewDraft("q", "Yes.");
		const unheard = h.actions.answerCrewQuestion({ id: "q" } as never);
		h.asks[0]!.fail(new Error("gone"));
		expect(await unheard).toEqual({ outcome: "refused", message: "Timber did not hear whether the answer arrived." });
		expect(h.actions.crewDraft("q")).toBe("Yes.");

		const sent = h.actions.answerCrewQuestion({ id: "q" } as never);
		h.asks[1]!.answer({ outcome: "sent" });
		await sent;
		expect(h.actions.crewDraft("q")).toBe("");
	});
});

describe("changes nobody heard back about", () => {
	test.each([
		["decideCrewPlan", "the decision", "Look at the board before trying again."],
		["decideCrewTask", "the decision", "Look at the board before trying again."],
		["pauseCrew", "the decision", "Look at the board before trying again."],
		["changeFollowUp", "the message", "Look at the card before trying again."],
		["changeWorkerLimit", "the change", "Look at the card before trying again."],
		["changeReviewLoop", "the change", "Look at the card before trying again."],
		["changeOrchestrator", "the switch", "Look at the orchestrator before trying again."],
		["pickOrchestrator", "the pick", "Look at who orchestrates before trying again."],
	] as const)("%s is refused with why", async (name, what, look) => {
		const h = harness();
		const change = (h.actions[name] as (request: unknown) => Promise<unknown>)({ repository: A });
		h.asks[0]!.fail(new Error("gone"));
		expect(await change).toEqual({ outcome: "refused", message: `The app did not hear back about ${what}: gone. ${look}` });
	});

	test("dispatching says some of it may have started, and a refusal is answered as said", async () => {
		const h = harness();
		const unheard = h.actions.dispatchIssues({} as never);
		h.asks[0]!.fail(new Error("gone"));
		expect(await unheard).toBe("The app did not hear back about the dispatch: gone. Some of it may have started: look at the board before trying again.");
		const refused = h.actions.dispatchIssues({} as never);
		h.asks[1]!.answer({ outcome: "refused", message: "Not now." });
		expect(await refused).toBe("Not now.");
	});

	test("a queue change that was not heard or was refused is a toast", async () => {
		const h = harness();
		const unheard = h.actions.changeDispatchQueue(A, { kind: "recheck" });
		h.asks[0]!.fail(new Error("gone"));
		await unheard;
		const refused = h.actions.changeDispatchQueue(A, { kind: "recheck" });
		h.asks[1]!.answer({ outcome: "refused", message: "Not queued." });
		await refused;
		expect(h.toasts).toEqual(["The app did not hear back about the change to the queue: gone. Look at the board before trying again.", "Not queued."]);
	});

	test("a plan decision that was done lets its draft go", async () => {
		const h = harness();
		h.actions.keepCrewPlanDraft(A, { note: "Later." } as never);
		const unheard = h.actions.decideCrewPlan({ repository: A } as never);
		h.asks[0]!.fail(new Error("gone"));
		await unheard;
		expect(h.actions.crewPlanDraft(A) as unknown).toEqual({ note: "Later." });
		const done = h.actions.decideCrewPlan({ repository: A } as never);
		h.asks[1]!.answer({ outcome: "done" });
		await done;
		expect(h.actions.crewPlanDraft(A)).toBeUndefined();
	});

	test("a follow-up draft is kept until it is emptied", () => {
		const h = harness();
		h.actions.keepFollowUpDraft("tree", "Also this.");
		expect(h.actions.followUpDraft("tree")).toBe("Also this.");
		h.actions.keepFollowUpDraft("tree", "");
		expect(h.actions.followUpDraft("tree")).toBe("");
	});
});

describe("dispatches", () => {
	const listed = [{ path: A, worktrees: [] }, { path: B, worktrees: [] }] as unknown as AppState["repositories"];
	const failures = (h: Harness) => h.state().dispatches[A]?.failures;

	test("a new failure is a toast only with its board off screen", () => {
		const h = harness({ repositories: listed });
		h.tell("onDispatchesChanged", dispatches(A, "", [failure("GH-1")]));
		h.tell("onDispatchesChanged", dispatches(A, "", [failure("GH-1")]));
		expect(h.toasts).toHaveLength(1);
		h.showBoard(A);
		h.tell("onDispatchesChanged", dispatches(A, "", [failure("GH-2")]));
		expect(h.toasts).toHaveLength(1);
	});

	test("a dismissed failure stays away until it happens again", () => {
		const h = harness({ repositories: listed });
		h.showBoard(A);
		h.tell("onDispatchesChanged", dispatches(A, "", [failure("GH-1")]));
		h.actions.dismissDispatchFailure(A, failure("GH-1") as never);
		h.actions.dismissDispatchFailure(B, failure("GH-1") as never);
		expect(failures(h)).toEqual([]);
		h.tell("onDispatchesChanged", dispatches(A, "", [failure("GH-1")]));
		expect(failures(h)).toEqual([]);
		h.tell("onDispatchesChanged", dispatches(A, ""));
		h.tell("onDispatchesChanged", dispatches(A, "", [failure("GH-1")]));
		expect(failures(h)).toHaveLength(1);
	});

	test("catching up reads what the count needs of the repositories not read yet, only with Orchestration shown (issue 1654)", () => {
		const off = harness({ repositories: listed, preferences: { ...defaultPreferences(), showOrchestration: false } });
		off.catchUp(true);
		expect(off.asks).toEqual([]);

		const h = harness({ repositories: listed, preferences: { ...defaultPreferences(), showOrchestration: true } });
		const asked = () => h.asks.splice(0).map(ask => `${ask.name} ${ask.args[0]}`).sort();
		const every = (repositories: string[]) => ["readCrewPlan", "readDispatches", "readFollowUps", "readReviewLoops"].flatMap(name => repositories.map(repository => `${name} ${repository}`));
		h.tell("onDispatchesChanged", dispatches(A, ""));
		h.catchUp();
		expect(asked()).toEqual(every([A, B]).filter(ask => ask !== `readDispatches ${A}`));
		void h.actions.readEveryDispatch();
		expect(asked()).toEqual([`readDispatches ${A}`, `readDispatches ${B}`]);

		// Turned on again, everything is read though the window has it all.
		const read = { [A]: {}, [B]: {} } as never;
		const had = harness({ repositories: listed, preferences: { ...defaultPreferences(), showOrchestration: true }, dispatches: read, crewPlans: read, followUps: read, reviewLoops: read });
		had.catchUp();
		expect(had.asks).toEqual([]);
		had.catchUp(true);
		expect(had.asks.map(ask => `${ask.name} ${ask.args[0]}`).sort()).toEqual(every([A, B]));
	});
});

test("each of the seven changes is heard, until its stop is called", () => {
	const h = harness();
	expect([...h.listeners.keys()].sort()).toEqual([
		"onCrewPlanChanged", "onCrewQuestionsChanged", "onDispatchesChanged", "onFollowUpsChanged",
		"onOrchestratorSwitchChanged", "onReviewLoopsChanged", "onWorkerLimitsChanged",
	]);
	for (const stop of h.stops) stop();
	expect(h.listeners.size).toBe(0);
});
