import { type AgentLocation, defaultAgent } from "./agent-lookup";
import { type AutoMergeRunner, type MergeMachine, createAutoMergeRunner } from "./auto-merge-runner";
import { whyNoMerging } from "./crew-merge";
import type { Landing } from "./landing";
import type { ChopInput } from "./open-request";
import type { CrewAnswerer, CrewQuestion } from "./crew";
import type { CrewNoticeItem } from "./crew-notices";
import { type CrewPlanParts, type CrewPlanRunner, createCrewPlanRunner } from "./crew-plan-runner";
import { type CrewWatch, createCrewWatch } from "./crew-watch";
import { roleFor } from "./crews";
import { workerAnswer } from "./dispatch";
import { resumeAfterSave } from "./dispatch-offer";
import { type DispatchParts, type DispatchRunner, SYSTEM_CLOCK, createDispatchRunner } from "./dispatch-runner";
import type { AgentTurn, FollowUpSession } from "./follow-up";
import { createKnownPulls } from "./known-pulls";
import { type FollowUpParts, type FollowUpRunner, createFollowUpRunner } from "./follow-up-runner";
import type { Repository } from "./model";
import { type LeadAnswer, leadsRepository } from "./orchestrator";
import { type OrchestratorSwitchParts, type OrchestratorSwitchRunner, createOrchestratorSwitchRunner } from "./orchestrator-switch-runner";
import type { Preferences } from "./preferences";
import type { PullRequestList } from "./pull-requests";
import { publishesUnasked } from "./review-loop";
import { type ReviewLoopParts, type ReviewLoopRunner, createReviewLoopRunner } from "./review-loop-runner";
import { type ScorecardParts, type ScorecardRunner, createScorecardRunner } from "./scorecard-runner";
import type { OpenTerminalRequest, OpenTerminalResult, TerminalChange, TerminalSession } from "./terminal";
import { typedAgentIn } from "./worker-limit";
import { type WorkerLimitParts, type WorkerLimitRunner, createWorkerLimitRunner } from "./worker-limit-runner";

/*
 * Orchestration wiring (issue 1331): the runners of Orchestration, built and
 * linked in one place for the main process (../bun/engine-parts.ts), its
 * engine contract suites, and the mock engine (../mainview/engine/mock.ts).
 * Who hears which event is written here only. The two sides give the facts of
 * their machine (`OrchestrationMachine`) and pass on each outside event once
 * (`Orchestration`).
 */

/** What says whether this running copy of the app may act. */
export interface CopyFacts {
	/** Whether the sessions the host kept were taken over, at launch. */
	sessionsKnown(): boolean;
	/** Whether the app is quitting. */
	quitting(): boolean;
	/** Whether another window took the kept sessions. */
	hostTaken(): boolean;
	/** Whether another running copy owns the sessions now. */
	sessionsElsewhere(): boolean;
	/**
	 * Whether another copy owned them when this one opened. That does not
	 * change once the other quits: this one read the queues before that copy
	 * changed them.
	 */
	openedElsewhere(): boolean;
}

/**
 * The one "may this copy act". `ready`: the sessions are known and stay, so
 * work may start and places be freed. `elsewhere`: why another copy has the
 * queue, or null.
 */
export function copyChecks(copy: CopyFacts): { ready(): boolean; elsewhere(): string | null } {
	return {
		ready: () => copy.sessionsKnown() && !copy.quitting() && !copy.hostTaken() && !copy.openedElsewhere(),
		elsewhere: () => {
			if (copy.hostTaken() || copy.sessionsElsewhere()) return "Another running copy of the app has the queue. Use that one, or close it and open this one again.";
			return copy.openedElsewhere() ? "This copy of the app opened while another one had the queue. Quit it and open it again to go on with the queue." : null;
		},
	};
}

/** The text sent to an agent as it starts. */
export type StartPrompt = Extract<ChopInput, { kind: "prompt" }>;

/** The facts of the machine the runners work on: nothing here links one runner to another. */
export type OrchestrationMachine =
	& Pick<DispatchParts, "saved" | "repositories" | "includes" | "find" | "known" | "programOf" | "workflows" | "setupWait" | "create" | "sleeping" | "setMergeBase" | "changed" | "planFor" | "accountFor" | "arenas" | "updateIssue" | "listIssues" | "readIssueDetails" | "searchIssues" | "clock">
	& Pick<FollowUpParts, "type" | "checkLog" | "readAgain" | "tellStuck">
	& Pick<WorkerLimitParts, "installed" | "changes" | "reportsSaved" | "readPullRequests" | "close">
	& Pick<ReviewLoopParts, "readReview" | "questions" | "newId">
	& Pick<CrewPlanParts, "createIssue" | "trackers" | "has" | "answer">
	& Pick<ScorecardParts, "history">
	& {
		preferences(): Promise<Preferences>;
		/** The sessions there are now. */
		sessions(): readonly TerminalSession[];
		/** The agents running in a worktree, the newest first, reviewers left out. */
		agentsIn(worktree: string): FollowUpSession[];
		/** Open a session, with what its new agent is sent. */
		open(request: OpenTerminalRequest, prompt?: StartPrompt): Promise<OpenTerminalResult>;
		/** Make a running chat the orchestrator, with the message it needs first (issue 1557). */
		lead(session: string, repository: string, message: string | null): Promise<LeadAnswer>;
		/** Start a chat picked as the orchestrator. One that was saved is started as any saved session, once. */
		openPicked(request: OpenTerminalRequest, prompt: StartPrompt): Promise<OpenTerminalResult>;
		/** Take the orchestrator's mark from the sleeping chats of a worktree, by its `Worktree.id`. */
		unleadSleeping(worktree: string): void;
		/** The saved agents of the orchestrators that run. */
		orchestratorAgents(): readonly string[];
		/** The saved agents of the orchestrators that sleep. */
		sleepingOrchestrators(): readonly string[];
		/** The worktrees where an orchestrator sleeps, by `Worktree.id`. */
		sleepingOrchestratorWorktrees(): readonly string[];
		locateAgents(): Promise<readonly AgentLocation[]>;
		/** `gh`, Timber and Git for the plans that merge (issue 1554). */
		merging: MergeMachine;
		/** The repository's landing (issue 1537), or null. */
		landing(repository: string): Promise<Landing | null>;
		/** The default agent picked for a repository, or null. */
		agentPick(repository: string): Promise<string | null>;
		copy: CopyFacts;
		/** Who hears what a runner tells, outside the runners. */
		tell: {
			dispatches: DispatchParts["tell"];
			followUps: FollowUpParts["tell"];
			workerLimits: WorkerLimitParts["tell"];
			reviewLoops: ReviewLoopParts["tell"];
			crewPlan: CrewPlanParts["tell"];
			orchestratorSwitch: OrchestratorSwitchParts["tell"];
			/** Everything in a crew run that waits on the person, after each look (issue 1514). */
			crew(items: CrewNoticeItem[]): void;
		};
	};

/** Where a crew command's session works: its repository and its worktree, each by its path. */
interface Place {
	repository: string;
	path: string;
}

export interface Orchestration {
	dispatches: DispatchRunner;
	followUps: FollowUpRunner;
	workerLimits: WorkerLimitRunner;
	reviewLoops: ReviewLoopRunner;
	crewPlans: CrewPlanRunner;
	orchestratorSwitches: OrchestratorSwitchRunner;
	scorecard: ScorecardRunner;
	/** Merging the plans' pull requests (issue 1554). */
	merges: AutoMergeRunner;
	/** A repository's landing moved on. */
	landingChanged(repository: string): void;
	/** Which alerts are muted, and what waits on the person (issue 1514). */
	watch: CrewWatch;
	/** The questions agents ask changed. */
	questionsChanged(): void;
	/** A terminal session changed. */
	terminalChanged(change: TerminalChange): void;
	/** A session's agent started a turn or ended one. */
	turn(session: Pick<TerminalSession, "repository" | "path" | "reviewer">, turn: AgentTurn): void;
	/** Read a repository's pull requests, telling every runner that needs them. Every read a person or a phone asks for is this one. */
	readPullRequests(repository: string): Promise<PullRequestList>;
	preferencesSaved(before: Preferences, after: Preferences): void;
	/** The kept sessions were taken over at launch. */
	launched(): void;
	/** A sleeping agent was let go, or places freed meanwhile were not heard. */
	placesFreed(): void;
	/** A fetch of the repository ended. */
	fetched(repository: string): void;
	/** A listing worked. `forgotten` are the worktrees whose saved workers it dropped. */
	listed(repositories: readonly Repository[], forgotten?: readonly string[]): void;
	repositoryRemoved(repository: string): void;
	/** What the crew folders hear and ask. */
	crew: {
		command: CrewPlanRunner["command"];
		note: CrewPlanRunner["note"];
		present: CrewPlanRunner["present"];
		judge: CrewPlanRunner["judge"];
		answered(question: CrewQuestion, from: CrewAnswerer, text: string): Promise<void>;
		report(place: Place, report: string): Promise<void>;
	};
}

export function createOrchestration(machine: OrchestrationMachine): Orchestration {
	const { saved, repositories, includes, find, workflows, programOf, installed, planFor, accountFor, questions, close, newId, clock } = machine;
	const { ready, elsewhere } = copyChecks(machine.copy);
	const preferences = () => machine.preferences();
	const enabled = async () => (await preferences()).showOrchestration;
	const knownOrRead = async (repository: string) => await machine.known(repository) ?? find(repository);
	const orchestrators = () => [...machine.orchestratorAgents(), ...machine.sleepingOrchestrators()];
	const sessions = (worktree: string) => machine.agentsIn(worktree);
	const pulls = createKnownPulls();
	const now = () => clock?.now() ?? Date.now();
	/** The reads the worker limit made that no runner was told of, by repository: the newest taken, until another is told. */
	const unheard = new Map<string, Extract<PullRequestList, { ok: true }>>();
	/** The host of each repository's pull requests, as last read. */
	const hosts = new Map<string, "github" | "bitbucket">();
	/** The session of a repository's running orchestrator, or null. */
	const leadOf = (repository: string) => machine.sessions().find(session => session.repository === repository && leadsRepository(session))?.id ?? null;
	/** Whether one of the worktrees named asleep, by `Worktree.id`, is the one at `path`. */
	const asleepAmong = (sleeping: () => readonly string[]) => async (repository: string, path: string) => {
		const worktree = (await machine.known(repository))?.worktrees.find(each => each.path === path);
		return worktree !== undefined && sleeping().includes(worktree.id);
	};
	const asleep = asleepAmong(() => machine.sleeping());
	const orchestratorAsleep = asleepAmong(() => machine.sleepingOrchestratorWorktrees());
	/** The last report written in each worktree, for a worker added to the plan after it wrote one (issue 1341). */
	const reports = new Map<string, { repository: string; report: string }>();
	/** The repositories removed since this run began, until one is listed again. */
	const removed = new Set<string>();
	const openBriefed = (request: OpenTerminalRequest, brief: string) => machine.open(request, { kind: "prompt", text: brief, brief: true });

	const dispatches: DispatchRunner = createDispatchRunner({
		saved, repositories, includes, find, programOf, workflows, planFor, accountFor, ready, elsewhere, orchestrators, pulls,
		known: repository => machine.known(repository),
		preferences,
		setupWait: repository => machine.setupWait(repository),
		create: request => machine.create(request),
		open: (request, brief) => brief === undefined ? machine.open(request) : openBriefed(request, brief),
		sessions: () => machine.sessions(),
		sleeping: () => machine.sleeping(),
		setMergeBase: (...args) => machine.setMergeBase(...args),
		changed: repository => machine.changed(repository),
		arenas: machine.arenas,
		updateIssue: (...args) => machine.updateIssue(...args),
		listIssues: request => machine.listIssues(request),
		readIssueDetails: request => machine.readIssueDetails(request),
		searchIssues: request => machine.searchIssues(request),
		...clock && { clock },
		tell(state) {
			crewPlans.dispatchTold(state);
			void followUps.look(state.repository);
			void workerLimits.look(state.repository);
			void reviewLoops.look(state.repository);
			void merges.look(state.repository);
			void watch.look();
			machine.tell.dispatches(state);
		},
		sendBacks: repository => followUps.look(repository),
		reviews: repository => reviewLoops.look(repository),
	});

	const followUps: FollowUpRunner = createFollowUpRunner({
		saved, repositories, includes, find, sessions, asleep, ready, elsewhere, enabled, newId, pulls,
		dispatch: dispatches,
		type: (...args) => machine.type(...args),
		reviewing: async () => (await preferences()).reviewRounds > 0,
		async rules() {
			const { agentSignInKinds, agentFollowUpsOff } = await preferences();
			return { agentSignInKinds, agentFollowUpsOff };
		},
		backgroundFetches: async () => (await preferences()).fetch.background,
		checkLog: (...args) => machine.checkLog(...args),
		readAgain: repository => machine.readAgain(repository),
		tellStuck: (...args) => machine.tellStuck(...args),
		...clock && { clock },
		tell(list) {
			machine.tell.followUps(list);
			void watch.look();
			// A message removed or typed moves a review loop on.
			void reviewLoops.look(list.repository);
			void merges.look(list.repository);
		},
		busy: worktree => merges.busy(worktree),
	});

	const workerLimits: WorkerLimitRunner = createWorkerLimitRunner({
		saved, repositories, includes, find, workflows, programOf, installed, planFor, accountFor, orchestrators, sessions, asleep, close, questions, ready, elsewhere, preferences, pulls,
		dispatch: dispatches,
		followUps,
		known: knownOrRead,
		// Its own read tells nobody, or a look would set off another.
		async readPullRequests(repository) {
			const { list, taken } = await takeRead(repository);
			if (taken && list.ok) unheard.set(repository, list);
			return list;
		},
		typedAgent: worktree => machine.sessions().some(session => typedAgentIn(session, worktree)),
		reviewerIn: worktree => machine.sessions().some(session => session.path === worktree && session.reviewer === true && session.state.kind === "running" && session.endedAgent === undefined),
		open: openBriefed,
		changes: (...args) => machine.changes(...args),
		reportsSaved: () => machine.reportsSaved(),
		...clock && { clock },
		tell: list => machine.tell.workerLimits(list),
	});

	const reviewLoops: ReviewLoopRunner = createReviewLoopRunner({
		saved, repositories, includes, find, programOf, installed, planFor, accountFor, orchestrators, sessions, close, questions, ready, elsewhere, preferences, newId, pulls,
		dispatch: dispatches,
		followUps,
		workerLimits,
		known: knownOrRead,
		readPullRequests: repository => readPullRequests(repository),
		reviewers: () => machine.sessions().filter(session => session.reviewer === true),
		open: openBriefed,
		readReview: request => machine.readReview(request),
		...clock && { clock },
		tell(list) {
			// A review that passed or stopped makes a pull request ready or stuck.
			crewPlans.reviewsChanged(list.repository);
			void merges.look(list.repository);
			void watch.look();
			machine.tell.reviewLoops(list);
		},
	});

	const crewPlans: CrewPlanRunner = createCrewPlanRunner({
		saved, includes, find, elsewhere, programOf, planFor, questions, sessions, asleep, newId, enabled, pulls,
		dispatch: dispatches,
		followUps,
		arenas: repository => machine.arenas.list(repository),
		terminals: () => machine.sessions(),
		readPullRequests: repository => readPullRequests(repository),
		reportOf: worktree => reports.get(worktree)?.report,
		followUpsOff: async () => (await preferences()).agentFollowUpsOff,
		agents: async () => (await preferences()).agents,
		signInKinds: async () => (await preferences()).agentSignInKinds,
		implementer: async repository => roleFor((await preferences()).crews, repository, "implementer"),
		reviewer: async repository => roleFor((await preferences()).crews, repository, "reviewer"),
		async reviewing() {
			const { reviewRounds, agentReviews } = await preferences();
			return { rounds: reviewRounds, unasked: publishesUnasked(agentReviews) };
		},
		async defaultAgent(repository) {
			const [{ agents }, locations, pick] = await Promise.all([preferences(), machine.locateAgents(), machine.agentPick(repository)]);
			return defaultAgent(agents, locations, pick)?.name ?? null;
		},
		createIssue: (...args) => machine.createIssue(...args),
		trackers: repository => machine.trackers(repository),
		answerers: async () => (await preferences()).crewAnswerers,
		orchestrator: async repository => leadOf(repository),
		has: session => machine.has(session),
		answer: (...args) => machine.answer(...args),
		mergeUnavailable: async repository => whyNoMerging(hosts.get(repository)) ?? machine.merging.unavailable(),
		mergeDecided: repository => void merges.look(repository),
		...clock && { clock },
		tell(view) {
			void workerLimits.look(view.repository);
			void orchestratorSwitches.look(view.repository);
			void reviewLoops.look(view.repository);
			// An approval or Pause decides which of the orchestrator's messages, and which failing checks, go.
			void followUps.look(view.repository);
			void watch.look();
			machine.tell.crewPlan(view);
		},
	});

	const orchestratorSwitches: OrchestratorSwitchRunner = createOrchestratorSwitchRunner({
		saved, repositories, includes, programOf, installed, planFor, accountFor, close, questions, ready, elsewhere, preferences,
		crewPlans,
		async orchestrator(repository) {
			const id = leadOf(repository);
			return id === null ? null : sessions(repository).find(session => session.id === id) ?? null;
		},
		asleep: repository => orchestratorAsleep(repository, repository),
		open: (request, brief) => machine.open(request, { kind: "prompt", text: brief, orchestrator: true }),
		chat: id => machine.sessions().find(session => session.id === id) ?? null,
		lead: (session, repository, message) => machine.lead(session, repository, message),
		openPicked: (request, message) => machine.openPicked(request, { kind: "prompt", text: message ?? "", orchestrator: true, takes: true, ...(message === null ? { silent: true as const } : {}) }),
		async unleadSleeping(repository) {
			const primary = (await machine.known(repository))?.worktrees.find(each => each.path === repository);
			if (primary !== undefined) machine.unleadSleeping(primary.id);
		},
		leftSaved: () => machine.reportsSaved(),
		...clock && { clock },
		tell(view) {
			void watch.look();
			machine.tell.orchestratorSwitch(view);
		},
	});

	const scorecard: ScorecardRunner = createScorecardRunner({
		saved, includes, preferences, workflows, elsewhere,
		history: (...args) => machine.history(...args),
	});

	const watch: CrewWatch = createCrewWatch({
		repositories, saved, preferences, questions, pulls, ready: () => ready() && elsewhere() === null, asleep,
		sessions: () => machine.sessions(),
		leads: repository => leadOf(repository) !== null || orchestratorSwitches.switching(repository),
		has: session => machine.has(session),
		sessionsKnown: () => machine.copy.sessionsKnown(),
		// One being switched is on its way, so what only waits for an orchestrator to be at work goes on waiting.
		async personsQuestion(question) {
			const whose = await crewPlans.personsQuestion(question);
			return whose === "unled" && orchestratorSwitches.switching(question.repository) ? null : whose;
		},
		readPullRequests: repository => readPullRequests(repository),
		tell: items => machine.tell.crew(items),
		clock: clock ?? SYSTEM_CLOCK,
	});

	const merges: AutoMergeRunner = createAutoMergeRunner({
		saved, repositories, includes, find, sessions, pulls, ready, elsewhere, preferences, newId,
		machine: machine.merging,
		landing: repository => machine.landing(repository),
		readPullRequests: repository => readPullRequests(repository),
		changed(repository) {
			crewPlans.mergesChanged(repository);
			// What waits for the person, and a message queued for a worker.
			void followUps.look(repository);
			void watch.look();
		},
		...clock && { clock },
	});

	/** Read a repository's pull requests and take them as the last known. */
	async function takeRead(repository: string) {
		const startedAt = now();
		const list = await machine.readPullRequests(repository);
		return { list, taken: pulls.take(repository, list, startedAt) };
	}

	async function lookAgain(repository: string): Promise<void> {
		// A listing from before the removal may still come in.
		if (!await includes(repository) || !removed.delete(repository)) return;
		void followUps.look(repository);
		void workerLimits.look(repository);
		void orchestratorSwitches.look(repository);
		void reviewLoops.look(repository);
		void merges.look(repository);
	}

	async function readPullRequests(repository: string): Promise<PullRequestList> {
		const { list, taken } = await takeRead(repository);
		// First, so a worker's rounds are noted before anything this read sets off (issue 1248).
		void scorecard.pullRequestsRead(repository, list).catch(() => {});
		// One not taken, as older than a read of the worker limit's or failed, tells what that read found and nobody was told yet.
		if (list.ok && list.host !== undefined) hosts.set(repository, list.host);
		const news = taken && list.ok ? list : unheard.get(repository);
		if (news === undefined) return list;
		unheard.delete(repository);
		// A failing check goes back to its worker (issue 1246), beside the answer.
		void followUps.checksRead(repository).catch(() => {});
		// Once the plan knows what the read says of each worker, what is ready can be merged.
		void crewPlans.pullRequestsRead(repository).then(() => merges.look(repository)).catch(() => {});
		dispatches.pullRequestsRead(repository, news);
		workerLimits.pullRequestsRead(repository);
		reviewLoops.pullRequestsRead(repository);
		void watch.look();
		return list;
	}

	return {
		dispatches,
		followUps,
		workerLimits,
		reviewLoops,
		crewPlans,
		orchestratorSwitches,
		scorecard,
		merges,
		watch,
		landingChanged: repository => void merges.look(repository),
		questionsChanged: () => void watch.look(),
		readPullRequests,
		terminalChanged(change) {
			void watch.look();
			// Setup that ended lets a dispatched agent that waits for it start.
			dispatches.terminalChanged(change);
			crewPlans.terminalChanged(change);
			// What an agent reports, or its end, decides when a follow-up goes.
			if (change.session === null) {
				followUps.lookAll();
				workerLimits.lookAll();
				orchestratorSwitches.lookAll();
				reviewLoops.lookAll();
				merges.lookAll();
				return;
			}
			const { repository } = change.session;
			void followUps.look(repository);
			void workerLimits.look(repository);
			void orchestratorSwitches.look(repository);
			void reviewLoops.look(repository);
			void merges.look(repository);
		},
		// A worker sent back gives its place up with its turn, and what waits for it goes (issue 1239).
		turn({ repository, path, reviewer }, turn) {
			void watch.look();
			// A reviewer's turn is not its worker's (issue 1245).
			if (reviewer === true) return reviewLoops.reviewerTurn(repository, path, turn);
			dispatches.turn(repository, path, turn);
			workerLimits.turn(repository, path, turn);
			if (turn !== "working") followUps.ready(repository, path);
			void orchestratorSwitches.look(repository);
			reviewLoops.turn(repository, path, turn);
			void followUps.look(repository);
			void merges.look(repository);
		},
		preferencesSaved(before, after) {
			watch.saved(after);
			// Turned on again, Orchestration lets the queues go on; the saved agents and their sign-ins decide what Dispatch holds back.
			const resumed = resumeAfterSave(before, after);
			if (resumed !== null) dispatches.resume(resumed.reread);
			// The provider rules and Orchestration's switch decide what may be typed.
			followUps.lookAll();
			workerLimits.lookAll();
			orchestratorSwitches.lookAll();
			reviewLoops.lookAll();
			merges.lookAll();
		},
		launched() {
			// The follow-ups are not looked at here: each queue's look tells them.
			void watch.look();
			// A plan read before its session was taken over says no decision reaches it.
			void repositories().then(paths => paths.forEach(path => crewPlans.retell(path))).catch(() => {});
			dispatches.resume(true);
			workerLimits.lookAll();
			orchestratorSwitches.lookAll();
			reviewLoops.lookAll();
			merges.lookAll();
		},
		placesFreed: () => void dispatches.resume(false),
		fetched: repository => dispatches.fetched(repository),
		listed(listedNow, forgotten = []) {
			for (const path of forgotten) dispatches.workersChanged(path);
			dispatches.listed(listedNow);
			void watch.look();
			// A worktree made again at a path gone before is another worker's.
			for (const { path, failure, worktrees } of listedNow) {
				if (failure !== null) continue;
				// One added again is looked at: what waited for a time or a limit has no timer since it was removed.
				if (removed.has(path)) void lookAgain(path).catch(() => {});
				for (const [worktree, said] of reports) if (said.repository === path && !worktrees.some(each => each.path === worktree)) reports.delete(worktree);
			}
		},
		repositoryRemoved(repository) {
			removed.add(repository);
			pulls.forget(repository, now());
			unheard.delete(repository);
			for (const [worktree, said] of reports) if (said.repository === repository) reports.delete(worktree);
			dispatches.forget(repository);
			followUps.forget(repository);
			workerLimits.forget(repository);
			orchestratorSwitches.forget(repository);
			reviewLoops.forget(repository);
			merges.forget(repository);
			hosts.delete(repository);
			void watch.look();
		},
		crew: {
			command: (caller, request) => crewPlans.command(caller, request),
			note: (caller, request) => crewPlans.note(caller, request),
			present: (caller, ids) => crewPlans.present(caller, ids),
			judge: question => crewPlans.judge(question),
			answered: ({ repository, path, id, text: question }, by, text) => dispatches.said(repository, path, { lastAnswer: workerAnswer({ id, by, question, text }) }),
			report({ repository, path }, report) {
				reports.set(path, { repository, report });
				return dispatches.said(repository, path, { report });
			},
		},
	};
}
