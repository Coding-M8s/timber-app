import type { CrewPlanView } from "../shared/crew-plan";
import type { DispatchState } from "../shared/dispatch";
import type { FollowUpList } from "../shared/follow-up";
import type { OrchestratorOffer } from "../shared/orchestrator-start";
import type { Repository, Worktree } from "../shared/model";
import type { PullRequestList } from "../shared/pull-requests";
import type { PhoneEngine } from "../shared/phone/methods";
import type { KeptPlanDraft } from "../mainview/crew-plan-format";
import { checkedLookup } from "../mainview/store/issue-reads";
import type { IssueEntry } from "../mainview/store/state";
import type { Held } from "./use-hold-place";

/**
 * What the Orchestration board of one repository reads beyond the workspace (issue 1093): where Dispatch stands,
 * and the titles of its linked issues. No React here, so it is tested on its own. It is kept while the desktop is
 * the same, so Back from a worker shows the board as it was, where it was scrolled.
 *
 * The titles are read one after another, so a long board cannot fill the page's turns for reads (./read-turns.ts)
 * and hold up the screen just opened. An issue is read once for each time the board opens or connects while it has
 * no title. A card says only its issue's key meanwhile.
 *
 * Issue 1243: it also reads the orchestrator's plan, heard as it changes, and
 * what starting an orchestrator would start, read again when it may differ.
 */

export interface OrchestrationReads {
	/** Undefined until read, and null when it could not be. */
	dispatches: DispatchState | null | undefined;
	/** The repository's pull requests as last read: a new connection empties the workspace's, and a worker must not change its group until they are read again. */
	pullRequests: PullRequestList | undefined;
	/** What Timber answered for each worktree's linked issue, by `Worktree.id`. */
	issues: Readonly<Record<string, IssueEntry>>;
	/** Why the last Dispatch, Start now, Remove (issue 1094), or answer (issue 1236) did nothing, or that nobody said how it ended. Null when there is nothing to say. */
	notice: string | null;
	/** The orchestrator's plan. Undefined until read, and null when there is none to show. */
	plan: CrewPlanView | null | undefined;
	/** What starting an orchestrator would start. Undefined until read, and null when it could not be. */
	offer: OrchestratorOffer | null | undefined;
	/** The messages that wait for its workers (issue 1529), heard as they change. Undefined until read, and null when there are none to show. */
	followUps: FollowUpList | null | undefined;
}

export type OrchestrationEngine = Pick<PhoneEngine, "readDispatches" | "onDispatchesTold" | "readIssue" | "readCrewPlan" | "onCrewPlanChanged" | "readOrchestrator" | "onSleepingSessionsChanged" | "onAgentsChanged" | "readFollowUps" | "onFollowUpsChanged">;

export interface PhoneOrchestration {
	getState: () => OrchestrationReads;
	subscribe: (listener: () => void) => () => void;
	/** Read from this engine and hear its changes until the answer is called. */
	open: (engine: OrchestrationEngine) => () => void;
	/** The repository and its pull requests as they are now: the titles of issues linked meanwhile are read too. */
	listed: (repository: Repository, pullRequests: PullRequestList | undefined) => void;
	/** Say how a Dispatch, a change to the queue, or an answer went, over the cards, or null to take it away. */
	tell: (notice: string | null) => void;
	/** What is written for a crew question and not sent (issue 1236), kept while cards are drawn anew. */
	draft: (question: string) => string;
	keepDraft: (question: string, text: string) => void;
	/** The person's edits to the proposed plan, kept while its screen is left. */
	planDraft: () => KeptPlanDraft | undefined;
	keepPlanDraft: (draft: KeptPlanDraft | undefined) => void;
	/** Read the plan again, as after a decision or one that got no answer. */
	rereadPlan: () => Promise<void>;
	/** Read the waiting messages again, as after a press that got no answer. */
	rereadFollowUps: () => Promise<void>;
	/** Read what would start again. */
	rereadOffer: () => Promise<void>;
	/** Where the board was scrolled, or null for its start. */
	place: { current: CardPlace | null };
}

/** The first card in view, and how far from the start of the view it was along the way the board scrolls. */
export type CardPlace = Extract<Held, { kind: "row" }> & { sideways: boolean };

type Linked = Worktree & { issue: { kind: "linked" } };
const isLinked = (worktree: Worktree): worktree is Linked => worktree.issue?.kind === "linked";

/** Whether the worktree's title was read for the issue it links now. */
function hasTitle(worktree: Linked, entry: IssueEntry | undefined): boolean {
	return entry !== undefined && entry.tracker === worktree.issue.tracker && entry.key === worktree.issue.key && entry.lookup.ok && entry.lookup.outcome === "found";
}

export function createPhoneOrchestration(repository: string): PhoneOrchestration {
	let state: OrchestrationReads = { dispatches: undefined, pullRequests: undefined, issues: {}, notice: null, plan: undefined, offer: undefined, followUps: undefined };
	/** How many plans were heard: a read begun before the last one is older than it. */
	let plansHeard = 0;
	let followUpsHeard = 0;
	let planDraft: KeptPlanDraft | undefined;
	const listeners = new Set<() => void>();
	const set = (change: Partial<OrchestrationReads>) => {
		state = { ...state, ...change };
		for (const listener of [...listeners]) listener();
	};
	/** The opening that reads now, and the issues it asked for. Null while the board is closed. */
	let opened: { engine: OrchestrationEngine; asked: Set<string>; reading: boolean } | null = null;
	let worktrees: readonly Worktree[] = [];
	const drafts = new Map<string, string>();

	const askKey = ({ id, issue }: Linked) => `${id}\0${issue.tracker}\0${issue.key}`;

	async function readTitles(): Promise<void> {
		const mine = opened;
		if (mine === null || mine.reading) return;
		mine.reading = true;
		for (;;) {
			const next = worktrees.filter(isLinked).find(each => !hasTitle(each, state.issues[each.id]) && !mine.asked.has(askKey(each)));
			if (next === undefined) break;
			mine.asked.add(askKey(next));
			const { tracker, key } = next.issue;
			const lookup = await mine.engine.readIssue({ repository, worktree: next.path }).catch(() => null);
			if (opened !== mine) return;
			if (lookup !== null) set({ issues: { ...state.issues, [next.id]: { tracker, key, lookup: checkedLookup(lookup, tracker, key) } } });
		}
		mine.reading = false;
	}

	async function readDispatches(engine: OrchestrationEngine, heard: () => boolean): Promise<void> {
		const dispatches = await engine.readDispatches(repository).catch(() => null);
		// A state told meanwhile is newer than this answer, and a read that failed keeps what was read before.
		if (opened?.engine === engine && !heard()) set({ dispatches: dispatches ?? state.dispatches ?? null });
	}

	async function rereadPlan(): Promise<void> {
		const mine = opened;
		if (mine === null) return;
		const heard = plansHeard;
		// A read that failed keeps what was read before.
		const plan = await mine.engine.readCrewPlan(repository).catch(() => state.plan);
		if (opened === mine && plansHeard === heard) set({ plan });
	}

	async function rereadFollowUps(): Promise<void> {
		const mine = opened;
		if (mine === null) return;
		const heard = followUpsHeard;
		// A read that failed keeps what was read before.
		const followUps = await mine.engine.readFollowUps(repository).catch(() => state.followUps);
		if (opened === mine && followUpsHeard === heard) set({ followUps });
	}

	async function rereadOffer(): Promise<void> {
		const mine = opened;
		if (mine === null) return;
		const offer = await mine.engine.readOrchestrator(repository).catch(() => null);
		if (opened === mine) set({ offer });
	}

	return {
		rereadPlan,
		rereadOffer,
		rereadFollowUps,
		planDraft: () => planDraft,
		keepPlanDraft: draft => void (planDraft = draft),
		getState: () => state,
		subscribe(listener) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		open(engine) {
			const mine = { engine, asked: new Set<string>(), reading: false };
			opened = mine;
			let told = false;
			const stop = engine.onDispatchesTold(dispatches => {
				if (dispatches.repository !== repository) return;
				told = true;
				set({ dispatches });
			});
			const stops = [
				engine.onCrewPlanChanged(plan => {
					if (plan.repository !== repository) return;
					plansHeard += 1;
					set({ plan });
				}),
				engine.onFollowUpsChanged(followUps => {
					if (followUps.repository !== repository) return;
					followUpsHeard += 1;
					set({ followUps });
				}),
				engine.onSleepingSessionsChanged(() => void rereadOffer()),
				engine.onAgentsChanged(() => void rereadOffer()),
			];
			void readDispatches(engine, () => told);
			void readTitles();
			void rereadPlan();
			void rereadFollowUps();
			void rereadOffer();
			return () => {
				stop();
				for (const each of stops) each();
				if (opened === mine) opened = null;
			};
		},
		listed(repository, pullRequests) {
			worktrees = repository.worktrees;
			if (pullRequests !== undefined && pullRequests !== state.pullRequests) set({ pullRequests });
			void readTitles();
		},
		tell: notice => set({ notice }),
		draft: question => drafts.get(question) ?? "",
		keepDraft: (question, text) => void (text === "" ? drafts.delete(question) : drafts.set(question, text)),
		place: { current: null },
	};
}
