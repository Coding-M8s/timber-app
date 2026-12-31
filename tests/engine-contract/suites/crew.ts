import { describe, expect, test } from "bun:test";
import { CREW_OFF } from "../../../src/shared/crew";
import { ADD_REQUEST_TEXT } from "../../../src/shared/crew-add";
import { type EngineFactory, onScene } from "../engines";

/** The messages that wait for a worker, which a phone's engine answers too (issue 1529). */
export function followUpsSuite(engineName: string, factory: EngineFactory): void {
	describe(`${engineName}: messages that wait for workers`, () => {
		const { scene, engine, readOnly } = onScene(factory);

		test("a follow-up for a worker with no agent is kept, says why it waits, and can be edited and removed", async () => {
			const { primary: repository, linked: worktree } = scene();
			const read = async () => (await engine().readFollowUps(repository))!.followUps;
			expect(await readOnly(() => engine().readFollowUps(repository))).toEqual({ repository, followUps: [], checks: [] });
			expect(await engine().readFollowUps("/not/listed")).toBeNull();
			expect(await engine().changeFollowUp({ repository, change: { kind: "add", worktree, session: null, text: "Fix it." } })).toEqual({ outcome: "done" });
			const [waiting] = await read();
			expect(waiting).toMatchObject({ worktree, from: "person", text: "Fix it.", reason: "Its agent has ended. The message is kept.", send: null });
			expect(await engine().changeFollowUp({ repository, change: { kind: "edit", id: waiting!.id, text: "Fix the check." } })).toEqual({ outcome: "done" });
			expect(await read()).toMatchObject([{ text: "Fix the check." }]);
			expect(await engine().changeFollowUp({ repository, change: { kind: "remove", id: waiting!.id } })).toEqual({ outcome: "done" });
			expect(await read()).toEqual([]);
		});

		test("sending failing checks of a pull request that was not read is refused, and says why", async () => {
			const { primary: repository, linked: worktree } = scene();
			const send = { kind: "checks", worktree, session: null } as const;
			expect(await readOnly(() => engine().changeFollowUp({ repository, change: send }))).toEqual({ outcome: "refused", message: "Its pull request is not read yet. Press Fetch now." });
			expect(await readOnly(() => engine().changeFollowUp({ repository: "/not/listed", change: send }))).toEqual({ outcome: "refused", message: "That repository is not in this app's list." });
		});

		test("a follow-up for no worker is refused, and says why", async () => {
			const repository = scene().primary;
			const add = { kind: "add", session: null, text: "Fix it." } as const;
			expect(await readOnly(() => engine().changeFollowUp({ repository, change: { ...add, worktree: repository } })))
				.toEqual({ outcome: "refused", message: "That worker's worktree is not there any more." });
			expect(await readOnly(() => engine().changeFollowUp({ repository: "/not/listed", change: { ...add, worktree: "/w" } })))
				.toEqual({ outcome: "refused", message: "That repository is not in this app's list." });
			expect(await readOnly(() => engine().changeFollowUp({ repository, change: { kind: "remove", id: "gone" } })))
				.toEqual({ outcome: "refused", message: "That message is gone. It may have been sent." });
		});
	});
}

/**
 * The questions agents ask (`readCrewQuestions`, `answerCrewQuestion`), the
 * orchestrator's plan, and the follow-ups for workers. An asked question is
 * tests/crew.test.ts's, a proposed plan tests/crew-plan-runner.test.ts's, and
 * when a follow-up is typed tests/follow-up-runner.test.ts's.
 * `noCrewFolders` skips what a session asks, for an engine whose sessions get no crew folder.
 */
export function crewSuite(engineName: string, factory: EngineFactory, { noCrewFolders = false }: { noCrewFolders?: boolean } = {}): void {
	followUpsSuite(engineName, factory);
	describe(`${engineName}: questions agents ask`, () => {
		const { scene, engine, readOnly, crewAdd } = onScene(factory);

		test("readCrewQuestions with nothing asked is empty", async () => {
			expect(await readOnly(() => engine().readCrewQuestions())).toEqual([]);
		});

		test("answerCrewQuestion for a session that does not run is refused, and says why", async () => {
			const answered = await readOnly(() => engine().answerCrewQuestion({ session: "nobody", id: "0".repeat(32), text: "8080" }));
			expect(answered).toEqual({ outcome: "refused", message: "The session has ended, so nobody waits for this answer." });
		});

		test("a repository has no plan at first, one not in the list has no answer, and Pause is kept", async () => {
			const repository = scene().primary;
			const empty = { repository, paused: false, deciding: false, proposed: null, approved: null, asks: [] };
			expect(await readOnly(() => engine().readCrewPlan(repository))).toEqual(empty);
			expect(await engine().readCrewPlan("/not/listed")).toBeNull();
			expect(await engine().pauseCrew({ repository, paused: true })).toEqual({ outcome: "done" });
			expect(await engine().readCrewPlan(repository)).toEqual({ ...empty, paused: true });
			expect(await engine().pauseCrew({ repository, paused: false })).toEqual({ outcome: "done" });
		});

		test("readOrchestrator says whether it sleeps and what Start would start, and nothing for a repository not in the list", async () => {
			const offer = await readOnly(() => engine().readOrchestrator(scene().primary));
			expect(offer?.asleep).toBe(false);
			// With one of the saved agents installed it names what would start, else why nothing can.
			expect(offer?.start === null ? typeof offer.why : typeof offer?.start.command).toBe("string");
			expect(await engine().readOrchestrator("/not/listed")).toBeNull();
		});

		test("a decision on a plan or a task that is not there is refused, and says why", async () => {
			const repository = scene().primary;
			expect(await readOnly(() => engine().decideCrewPlan({ repository, planId: "gone", decision: "send-back", revision: 0, comment: "" })))
				.toEqual({ outcome: "refused", message: "The plan changed. Look at it again before you decide." });
			expect(await readOnly(() => engine().decideCrewPlan({ repository, planId: "gone", decision: "clear" })))
				.toEqual({ outcome: "refused", message: "The plan changed. Look at it again before you decide." });
			expect(await readOnly(() => engine().decideCrewTask({ repository, id: "gone", approve: true }))).toEqual({ outcome: "refused", message: "This request is gone." });
			expect(await readOnly(() => engine().changeCrewMerge({ repository, planId: "gone", change: { kind: "plan", on: true } })))
				.toEqual({ outcome: "refused", message: "The plan changed. Look at it again before you decide." });
			expect(await readOnly(() => engine().pauseCrew({ repository: "/not/listed", paused: true }))).toEqual({ outcome: "refused", message: "That repository is not in this app's list." });
		});

		test("a worktree with no agent is not added to the plan, and nothing is removed that was not added", async () => {
			const { primary: repository, linked: worktree } = scene();
			const add = (path: string) => readOnly(() => engine().changeCrewWorkers({ repository, change: { kind: "add", worktrees: [path] } }));
			expect(await add(worktree)).toMatchObject({ outcome: "refused" });
			expect(await add(repository)).toMatchObject({ outcome: "refused", message: expect.stringContaining("It is the orchestrator's own checkout.") });
			expect(await readOnly(() => engine().changeCrewWorkers({ repository, change: { kind: "remove", worker: "GH-12" } }))).toEqual({ outcome: "refused", message: "GH-12 was not added to the plan." });
			expect(await readOnly(() => engine().changeCrewWorkers({ repository: "/not/listed", change: { kind: "remove", worker: "GH-12" } })))
				.toEqual({ outcome: "refused", message: "That repository is not in this app's list." });
			expect((await engine().readCrewPlan(repository))!.approved).toBeNull();
		});

		test("a worktree with no agent has no plan limit to act on, and a change there is refused", async () => {
			const { primary: repository, linked: worktree } = scene();
			expect(await readOnly(() => engine().readWorkerLimits(repository))).toEqual({ repository, workers: [] });
			expect(await engine().readWorkerLimits("/not/listed")).toBeNull();
			expect(await readOnly(() => engine().changeWorkerLimit({ repository, worktree, change: { kind: "switch", agent: "Codex" } }))).toMatchObject({ outcome: "refused" });
			expect(await readOnly(() => engine().changeWorkerLimit({ repository: "/not/listed", worktree, change: { kind: "wait" } })))
				.toEqual({ outcome: "refused", message: "That repository is not in this app's list." });
		});

		test("with no orchestrator there is none to switch, and a change is refused", async () => {
			const repository = scene().primary;
			expect(await readOnly(() => engine().readOrchestratorSwitch(repository, true))).toEqual({ repository, lead: null });
			expect(await engine().readOrchestratorSwitch("/not/listed", false)).toBeNull();
			expect(await readOnly(() => engine().changeOrchestrator({ repository, session: null, change: { kind: "switch", agent: "Codex" } }))).toMatchObject({ outcome: "refused" });
			expect(await readOnly(() => engine().pickOrchestrator({ repository, chat: { session: "no-such-session" }, message: null }))).toMatchObject({ outcome: "refused" });
			expect(await readOnly(() => engine().pickOrchestrator({ repository: "/not/listed", chat: { session: "no-such-session" }, message: null }))).toMatchObject({ outcome: "refused" });
			expect(await readOnly(() => engine().changeOrchestrator({ repository: "/not/listed", session: null, change: { kind: "dismiss" } })))
				.toEqual({ outcome: "refused", message: "That repository is not in this app's list." });
		});

		// Last: it leaves an approved plan behind.
		test.skipIf(noCrewFolders)("any session asks to add a task, the person approves it, and the session hears (issue 1343)", async () => {
			const repository = scene().primary;
			const open = async (more: object) => {
				const opened = await engine().openTerminal({ repository, worktree: scene().linked, cols: 80, rows: 24, ...more });
				if (opened.outcome !== "opened") throw new Error(`Nothing was opened: ${JSON.stringify(opened)}`);
				return opened.session.id;
			};
			const asker = await open({});
			expect(await (await crewAdd(asker, "worker:contract-task", "Do it.")).reply()).toMatchObject({ outcome: "refused", reason: ADD_REQUEST_TEXT.noOrchestrator });
			const lead = await open({ worktree: repository, agent: "Plain", orchestrator: {} });
			// Paused, so nothing is made for the approved task.
			await engine().pauseCrew({ repository, paused: true });
			const run = await crewAdd(asker, "worker:contract-task", "Do it.");
			expect(await run.reply()).toBeNull();
			expect((await engine().readCrewPlan(repository))!.adds).toMatchObject([{ id: run.id, session: asker, worker: "worker:contract-task", brief: "Do it.", heard: true }]);
			const answer = { approve: true, running: false, brief: "Do it.", agent: "Codex" } as const;
			expect(await engine().changeCrewWorkers({ repository, change: { kind: "answer-add", id: run.id, answer } })).toEqual({ outcome: "done" });
			expect(await run.reply()).toMatchObject({ outcome: "answered", decision: expect.stringMatching(/approved|changed/) });
			const plan = (await engine().readCrewPlan(repository))!;
			expect(plan.adds).toBeUndefined();
			expect(plan.approved!.rows).toMatchObject([{ title: "Do it.", agent: "Codex", delegatedBy: run.id }]);
			expect((await engine().readDispatches(repository))!.queue).toMatchObject([{ branch: "contract-task" }]);
			expect(await (await crewAdd(asker, "worker:contract-task", "Do it.")).reply()).toMatchObject({ outcome: "refused", reason: "worker:contract-task is queued already." });
			await engine().savePreferences({ showOrchestration: false });
			expect(await (await crewAdd(asker, "worker:another", "Do it.")).reply()).toMatchObject({ outcome: "refused", reason: CREW_OFF });
			await engine().savePreferences({ showOrchestration: true });
			for (const id of [asker, lead]) await engine().closeTerminal(id);
			await engine().pauseCrew({ repository, paused: false });
		});
	});
}
