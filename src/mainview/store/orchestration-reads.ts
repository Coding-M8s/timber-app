/*
 * The window's Orchestration reads (see GLOSSARY.md): what the Orchestration
 * board and the cards on it show that the main process keeps. Each of them is
 * read, or told: asked for when something shows it, and told when it changes.
 * A change is newer than any read asked for before it, of the same
 * repository only. The changes a person makes to them are here too, with what
 * to say when nobody heard back, and what is written and not sent.
 */
import type { PickOrchestratorAnswer, PickOrchestratorRequest } from "../../shared/orchestrator-pick";
import type { CrewMergeRequest } from "../../shared/crew-merge";
import type { CrewAnswerRequest, CrewAnswerResult, CrewQuestion } from "../../shared/crew";
import type { CrewWorkersRequest } from "../../shared/crew-added";
import type { CrewAskDecision, CrewDecisionAnswer, CrewPauseRequest, CrewPlanDecision, CrewPlanView } from "../../shared/crew-plan";
import type { DispatchFailure, DispatchRequest, DispatchState } from "../../shared/dispatch";
import type { DispatchQueueChange } from "../../shared/dispatch-queue";
import type { Engine } from "../../shared/engine";
import { messageOf, notHeard } from "../../shared/error-message";
import type { FollowUpAnswer, FollowUpList, FollowUpRequest } from "../../shared/follow-up";
import type { OrchestratorChangeAnswer, OrchestratorChangeRequest, OrchestratorSwitch, OrchestratorSwitchView } from "../../shared/orchestrator-switch";
import type { ReviewLoopAnswer, ReviewLoopList, ReviewLoopRequest } from "../../shared/review-loop";
import type { WorkerLimitAnswer, WorkerLimitList, WorkerLimitRequest } from "../../shared/worker-limit";
import { type AddDraft, type KeptPlanDraft, addDraftKey } from "../crew-plan-format";
import { describeDispatchFailure, sameFailure } from "../dispatch-format";
import { latestReads } from "./latest-read";
import type { AppState } from "./state";

type OrchestrationState = Pick<AppState,
	"repositories" | "preferences" | "dispatches" | "crewQuestions" | "crewPlans" | "followUps" | "checkViews" | "workerLimits" | "orchestratorSwitches" | "reviewLoops">;

type OrchestrationEngine = Pick<Engine,
	| "readDispatches" | "onDispatchesChanged" | "dispatchIssues" | "changeDispatchQueue"
	| "readCrewQuestions" | "onCrewQuestionsChanged" | "answerCrewQuestion"
	| "readCrewPlan" | "onCrewPlanChanged" | "decideCrewPlan" | "decideCrewTask" | "changeCrewWorkers" | "pauseCrew" | "changeCrewMerge"
	| "readFollowUps" | "onFollowUpsChanged" | "changeFollowUp"
	| "readWorkerLimits" | "onWorkerLimitsChanged" | "changeWorkerLimit"
	| "readOrchestratorSwitch" | "onOrchestratorSwitchChanged" | "changeOrchestrator" | "pickOrchestrator"
	| "readReviewLoops" | "onReviewLoopsChanged" | "changeReviewLoop">;

interface Host {
	engine: OrchestrationEngine;
	state: () => OrchestrationState;
	update: (patch: Partial<OrchestrationState>) => void;
	showToast: (text: string, problem: boolean) => void;
	/** The repository whose Orchestration board is on screen, or null. */
	shownBoard: () => string | null;
}

/**
 * Read, or be told, for one kind of answer, as a latest read of its key until
 * a newer answer is shown: a change told counts as one. A read that fails or
 * answers null keeps what was known. Answers what the read got, kept or not.
 */
export function readOrTold<Answer>(keep: (key: string, answer: Answer) => void) {
	const reads = latestReads<string>({ until: "shown" });
	return {
		told(key: string, answer: Answer): void {
			reads.begin(key).show();
			keep(key, answer);
		},
		async read(key: string, ask: () => Promise<Answer | null>): Promise<Answer | null> {
			const ticket = reads.begin(key);
			const answer = await ask().catch(() => null);
			if (answer !== null && ticket.show()) keep(key, answer);
			return answer;
		},
	};
}

/** One read of a repository at a time, for those every card asks for as it shows. */
function oneAtATime(read: (repository: string) => Promise<unknown>): (repository: string) => Promise<void> {
	const running = new Map<string, Promise<void>>();
	return repository => {
		const current = running.get(repository) ?? read(repository).then(() => {}).finally(() => running.delete(repository));
		running.set(repository, current);
		return current;
	};
}

/** A change nobody heard back about is refused with why, so the person looks before trying again. */
function orRefused<Answer>(answer: Promise<Answer>, what: string, look: string): Promise<Answer | { outcome: "refused"; message: string }> {
	return answer.catch((error: unknown) => ({ outcome: "refused" as const, message: `${notHeard(`back about ${what}`, messageOf(error))}. ${look}` }));
}

/** Where Dispatch stands, and the failures dismissed in this window. */
function dispatchReads({ engine, state, update, showToast, shownBoard }: Host) {
	// The failures dismissed in this window, until it reloads. One the main process no longer has is forgotten, so it shows when it happens again.
	const dismissedFailures = new Map<string, DispatchFailure[]>();

	const reads = readOrTold<DispatchState>((repository, next) => {
		const dismissed = (dismissedFailures.get(repository) ?? []).filter(failure => next.failures.some(other => sameFailure(failure, other)));
		dismissedFailures.set(repository, dismissed);
		update({ dispatches: { ...state().dispatches, [repository]: { ...next, failures: next.failures.filter(failure => !dismissed.some(other => sameFailure(failure, other))) } } });
	});

	const read = async (repository: string) => void await reads.read(repository, () => engine.readDispatches(repository));

	function changed(next: DispatchState): void {
		const { repository } = next;
		const known = state().dispatches[repository]?.failures ?? [];
		reads.told(repository, next);
		// The board names what failed. With something else on screen, a toast does.
		if (shownBoard() === repository) return;
		const { dispatches, repositories } = state();
		const worktrees = repositories.find(candidate => candidate.path === repository)?.worktrees ?? [];
		const fresh = dispatches[repository]!.failures.find(failure => !known.some(before => sameFailure(before, failure)));
		if (fresh !== undefined) showToast(describeDispatchFailure(fresh, worktrees), true);
	}

	return {
		read,
		changed,
		actions: {
			/** Read where Dispatch stands in every repository. */
			readEveryDispatch: async () => void await Promise.all(state().repositories.map(({ path }) => read(path))),
			dismissDispatchFailure(repository: string, failure: DispatchFailure): void {
				const known = state().dispatches[repository];
				if (known === undefined) return;
				dismissedFailures.set(repository, [...dismissedFailures.get(repository) ?? [], failure]);
				update({ dispatches: { ...state().dispatches, [repository]: { ...known, failures: known.failures.filter(other => !sameFailure(failure, other)) } } });
			},
			async dispatchIssues(request: DispatchRequest): Promise<string | null> {
				const answer = await orRefused(engine.dispatchIssues(request), "the dispatch", "Some of it may have started: look at the board before trying again.");
				return answer.outcome === "refused" ? answer.message : null;
			},
			async changeDispatchQueue(repository: string, change: DispatchQueueChange): Promise<void> {
				const answer = await orRefused(engine.changeDispatchQueue({ repository, change }), "the change to the queue", "Look at the board before trying again.");
				if (answer.outcome === "refused") showToast(answer.message, true);
			},
		},
	};
}

/** The questions workers ask their crew, and what is written for each and not sent. */
function crewQuestionReads({ engine, update }: Host) {
	// What was written for each question and not sent. Not state: nothing but the field it is typed in shows it.
	const drafts = new Map<string, string>();
	// Every repository's questions come in one list, so there is one key.
	const reads = readOrTold<readonly CrewQuestion[]>((_every, crewQuestions) => update({ crewQuestions }));
	return {
		read: async () => void await reads.read("", () => engine.readCrewQuestions()),
		changed: (crewQuestions: readonly CrewQuestion[]) => reads.told("", crewQuestions),
		actions: {
			async answerCrewQuestion(request: CrewAnswerRequest): Promise<CrewAnswerResult> {
				const result = await engine.answerCrewQuestion(request)
					.catch((): CrewAnswerResult => ({ outcome: "refused", message: "Timber did not hear whether the answer arrived." }));
				if (result.outcome === "sent") drafts.delete(request.id);
				return result;
			},
			crewDraft: (question: string) => drafts.get(question) ?? "",
			keepCrewDraft: (question: string, text: string) => void (text === "" ? drafts.delete(question) : drafts.set(question, text)),
		},
	};
}

/** Each repository's orchestrator plan, the decisions on it, and what is written on it and not sent. */
function crewPlanReads({ engine, state, update }: Host) {
	const drafts = new Map<string, KeptPlanDraft>();
	const addDrafts = new Map<string, AddDraft>();
	const reads = readOrTold<CrewPlanView>((repository, view) => update({ crewPlans: { ...state().crewPlans, [repository]: view } }));
	const decided = (answer: Promise<CrewDecisionAnswer>): Promise<CrewDecisionAnswer> =>
		orRefused(answer, "the decision", "Look at the board before trying again.");
	/** An answered request's drafts go with it. */
	const forget = (id: string) => {
		for (const running of [true, false]) addDrafts.delete(addDraftKey({ id, ...(running ? { running } : {}) }));
	};
	return {
		changed: (view: CrewPlanView) => reads.told(view.repository, view),
		actions: {
			readCrewPlan: async (repository: string) => void await reads.read(repository, () => engine.readCrewPlan(repository)),
			async decideCrewPlan(decision: CrewPlanDecision): Promise<CrewDecisionAnswer> {
				const answer = await decided(engine.decideCrewPlan(decision));
				if (answer.outcome === "done") drafts.delete(decision.repository);
				return answer;
			},
			decideCrewTask: (decision: CrewAskDecision) => decided(engine.decideCrewTask(decision)),
			async changeCrewWorkers(request: CrewWorkersRequest): Promise<CrewDecisionAnswer> {
				const answer = await decided(engine.changeCrewWorkers(request));
				if (answer.outcome === "done" && request.change.kind === "answer-add") forget(request.change.id);
				return answer;
			},
			pauseCrew: (request: CrewPauseRequest) => decided(engine.pauseCrew(request)),
			changeCrewMerge: (request: CrewMergeRequest) => decided(engine.changeCrewMerge(request)),
			crewPlanDraft: (repository: string) => drafts.get(repository),
			keepCrewPlanDraft: (repository: string, kept: KeptPlanDraft) => void drafts.set(repository, kept),
			crewAddDraft: (key: string) => addDrafts.get(key),
			keepCrewAddDraft: (key: string, draft: AddDraft) => void addDrafts.set(key, draft),
		},
	};
}

/** Each repository's follow-ups and what its cards say of failing checks, and what is written for a worker and not sent. */
function followUpReads({ engine, state, update }: Host) {
	const drafts = new Map<string, string>();
	const reads = readOrTold<FollowUpList>((repository, { followUps, checks }) =>
		update({ followUps: { ...state().followUps, [repository]: followUps }, checkViews: { ...state().checkViews, [repository]: checks } }));
	return {
		changed: (list: FollowUpList) => reads.told(list.repository, list),
		actions: {
			readFollowUps: async (repository: string) => void await reads.read(repository, () => engine.readFollowUps(repository)),
			changeFollowUp: (request: FollowUpRequest): Promise<FollowUpAnswer> =>
				orRefused(engine.changeFollowUp(request), "the message", "Look at the card before trying again."),
			followUpDraft: (worktree: string) => drafts.get(worktree) ?? "",
			keepFollowUpDraft: (worktree: string, text: string) => void (text === "" ? drafts.delete(worktree) : drafts.set(worktree, text)),
		},
	};
}

function workerLimitReads({ engine, state, update }: Host) {
	const reads = readOrTold<WorkerLimitList>((repository, { workers }) => update({ workerLimits: { ...state().workerLimits, [repository]: workers } }));
	return {
		changed: (list: WorkerLimitList) => reads.told(list.repository, list),
		actions: {
			readWorkerLimits: oneAtATime(repository => reads.read(repository, () => engine.readWorkerLimits(repository))),
			changeWorkerLimit: (request: WorkerLimitRequest): Promise<WorkerLimitAnswer> =>
				orRefused(engine.changeWorkerLimit(request), "the change", "Look at the card before trying again."),
		},
	};
}

function orchestratorSwitchReads({ engine, state, update }: Host) {
	const reads = readOrTold<OrchestratorSwitchView>((repository, { lead }) => update({ orchestratorSwitches: { ...state().orchestratorSwitches, [repository]: lead } }));
	return {
		changed: (view: OrchestratorSwitchView) => reads.told(view.repository, view),
		actions: {
			/** With `offers`, the answer is for whoever asked and is not kept, so it takes no place in line. */
			async readOrchestratorSwitch(repository: string, offers: boolean): Promise<OrchestratorSwitch | null> {
				const ask = () => engine.readOrchestratorSwitch(repository, offers);
				const view = offers ? await ask().catch(() => null) : await reads.read(repository, ask);
				return view?.lead ?? null;
			},
			changeOrchestrator: (request: OrchestratorChangeRequest): Promise<OrchestratorChangeAnswer> =>
				orRefused(engine.changeOrchestrator(request), "the switch", "Look at the orchestrator before trying again."),
			pickOrchestrator: (request: PickOrchestratorRequest): Promise<PickOrchestratorAnswer> =>
				orRefused(engine.pickOrchestrator(request), "the pick", "Look at who orchestrates before trying again."),
		},
	};
}

function reviewLoopReads({ engine, state, update }: Host) {
	const reads = readOrTold<ReviewLoopList>((repository, { workers }) => update({ reviewLoops: { ...state().reviewLoops, [repository]: workers } }));
	return {
		changed: (list: ReviewLoopList) => reads.told(list.repository, list),
		actions: {
			readReviewLoops: oneAtATime(repository => reads.read(repository, () => engine.readReviewLoops(repository))),
			changeReviewLoop: (request: ReviewLoopRequest): Promise<ReviewLoopAnswer> =>
				orRefused(engine.changeReviewLoop(request), "the change", "Look at the card before trying again."),
		},
	};
}

/** The reads composed: what the store spreads into its actions, and what it calls as it starts and lists. */
export function createOrchestrationReads(host: Host) {
	const dispatches = dispatchReads(host);
	const questions = crewQuestionReads(host);
	const plans = crewPlanReads(host);
	const followUps = followUpReads(host);
	const workerLimits = workerLimitReads(host);
	const switches = orchestratorSwitchReads(host);
	const reviewLoops = reviewLoopReads(host);
	return {
		actions: {
			...dispatches.actions, ...questions.actions, ...plans.actions, ...followUps.actions,
			...workerLimits.actions, ...switches.actions, ...reviewLoops.actions,
		},
		/** Hear every change the main process tells, until each of the returned stops is called. */
		subscribe: (): (() => void)[] => [
			host.engine.onDispatchesChanged(dispatches.changed),
			host.engine.onCrewQuestionsChanged(questions.changed),
			host.engine.onCrewPlanChanged(plans.changed),
			host.engine.onFollowUpsChanged(followUps.changed),
			host.engine.onWorkerLimitsChanged(workerLimits.changed),
			host.engine.onOrchestratorSwitchChanged(switches.changed),
			host.engine.onReviewLoopsChanged(reviewLoops.changed),
		],
		readCrewQuestions: questions.read,
		readDispatches: dispatches.read,
		/**
		 * What the sidebar's count and the dashboard read of every repository
		 * before any board opens (issue 1654): where Dispatch stands, the plan,
		 * the follow-ups, and the review loops. Each is read where the window has
		 * none, as what the main process told before the window heard it is, and
		 * with `again` for every repository.
		 */
		catchUp(again = false): void {
			const { preferences, repositories, ...known } = host.state();
			if (!preferences.showOrchestration) return;
			const kinds = [
				[known.dispatches, dispatches.read],
				[known.crewPlans, plans.actions.readCrewPlan],
				[known.followUps, followUps.actions.readFollowUps],
				[known.reviewLoops, reviewLoops.actions.readReviewLoops],
			] as const;
			for (const { path } of repositories) for (const [read, ask] of kinds) if (again || read[path] === undefined) void ask(path);
		},
	};
}
