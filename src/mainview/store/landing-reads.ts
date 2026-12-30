/*
 * The window's Landing reads and changes (issue 1538): each repository's
 * landing, read as its screen opens and at start while Settings shows
 * Landing, and told as it changes. What the person ticked, typed and looks at
 * is kept here too, so leaving the screen and coming back loses nothing.
 */
import type { Engine } from "../../shared/engine";
import { messageOf, notHeard } from "../../shared/error-message";
import type { LandedCloseAnswer, LandedCloseRequest, LandingFinishPlanAnswer, LandingFinishRequest } from "../../shared/landing-finish";
import type { Landing, LandingAnswer, LandingApproveRequest, LandingChangeRequest, LandingMergeAnswer, LandingMergeRequest, LandingPlan, LandingPlanAnswer, LandingPlanRequest, LandingStartRequest } from "../../shared/landing";
import { FINISH_OWN_KEPT, describeClosed, describeNotClosed } from "../landing-finish";
import { describeLandingNotice } from "../landing-format";
import type { CleanUpItem } from "./clean-up-session";
import { readOrTold } from "./orchestration-reads";
import type { AppState } from "./state";

type LandingState = Pick<AppState, "repositories" | "preferences" | "landings" | "landingPlaces">;

type LandingEngine = Pick<Engine,
	"planLanding" | "readLanding" | "startLanding" | "changeLanding" | "approveLanding" | "onLandingChanged" | "readLandingMerge" | "suggestLandingCheck" | "planLandingFinish" | "closeLandedPullRequests">;

/** Which view of a landing that passed the person is in. It is the window's own, and another landing starts over. */
export type LandingPage = "run" | "review" | "approve";

export interface LandingPlace {
	id: string;
	view: LandingPage;
}

/** What the person ticked and typed for a repository's landing, and the plan it was started from. */
export interface LandingDraft {
	ticked: Readonly<Record<string, boolean>>;
	/** The check as typed; absent until it is. */
	check?: string;
	title?: string;
	body?: string;
	/** What the start was asked with, which the landing does not say while it plans. */
	started?: Pick<LandingPlan, "conflicts"> & { branches: string[] };
}

interface Host {
	engine: LandingEngine;
	state: () => LandingState;
	update: (patch: Partial<LandingState>) => void;
	showToast: (text: string, problem: boolean) => void;
	/** The repository whose Landing screen shows, or null. */
	shown: () => string | null;
	/** Clean up merged's removals (./removals.ts), which finishing a landing uses too. */
	cleanUpMerged: (request: { repository: string; items: readonly CleanUpItem[] }) => Promise<void>;
}

const unheard = (what: string) => (error: unknown): LandingAnswer =>
	({ outcome: "refused", message: `${notHeard(`back about ${what}`, messageOf(error))}. Look at the mass-merge before trying again.` });

/** The Landing actions the store gives the window. */
export type LandingActions = ReturnType<typeof createLandingReads>["actions"];

export function createLandingReads({ engine, state, update, showToast, shown, cleanUpMerged }: Host) {
	const drafts = new Map<string, LandingDraft>();
	const reads = readOrTold<{ landing: Landing | null }>((repository, { landing }) => {
		update({ landings: { ...state().landings, [repository]: landing } });
	});

	const read = async (repository: string) => void await reads.read(repository, async () => ({ landing: await engine.readLanding(repository) }));

	function changed({ repository, landing }: { repository: string; landing: Landing | null }): void {
		const before = state().landings[repository];
		reads.told(repository, { landing });
		if (landing === null || !state().preferences.showLanding || shown() === repository) return;
		const { phase, id } = landing;
		if ((phase !== "ready" && phase !== "failed") || (before?.id === id && before.phase === phase)) return;
		// A refused approval comes back to ready: whoever asked is told there.
		if (before?.id === id && before.phase === "opening") return;
		const name = state().repositories.find(candidate => candidate.path === repository)?.name ?? repository;
		showToast(describeLandingNotice(name, phase, landing.message), phase === "failed");
	}

	const draft = (repository: string): LandingDraft => drafts.get(repository) ?? { ticked: {} };

	/** The answer's own landing is shown at once, though its event may still be on the way. */
	async function answered(repository: string, asked: Promise<LandingAnswer>): Promise<LandingAnswer> {
		const answer = await asked;
		if (answer.outcome === "done") reads.told(repository, { landing: answer.landing });
		return answer;
	}

	/**
	 * Close the landed branches' own pull requests, then remove their
	 * worktrees (issue 1552). A branch whose pull request stayed open keeps
	 * its worktree, so finishing it can be asked again as a whole.
	 */
	async function finishLanding({ repository, id, close, items }: LandedCloseRequest & { items: readonly CleanUpItem[] }): Promise<void> {
		const kept = new Set(close.length === 0 ? [] : await closeAndTell({ repository, id, close }, items));
		// Whether the pull request is merged is read through the landing's own worktree: it stays while a branch is not finished.
		if (kept.size > 0) kept.add(state().landings[repository]?.branch ?? "");
		await cleanUpMerged({ repository, items: items.filter(item => item.worktree.branch === null || !kept.has(item.worktree.branch)) });
	}

	/** Close them and say how it went in one toast. Answers the branches whose pull request stayed open. */
	async function closeAndTell(request: LandedCloseRequest, items: readonly CleanUpItem[]): Promise<string[]> {
		const answer = await Promise.resolve().then(() => engine.closeLandedPullRequests(request))
			.catch((error: unknown): LandedCloseAnswer => ({ outcome: "refused", message: messageOf(error) }));
		const failed = answer.outcome === "done" ? answer.failed : request.close.map(({ branch }) => ({ branch, message: answer.message }));
		const closed = answer.outcome === "done" ? answer.closed.length : 0;
		const problems = failed.map(({ branch, message }) => describeNotClosed(request.close.find(one => one.branch === branch)!.number, branch, message, items.some(item => item.worktree.branch === branch)));
		const own = state().landings[request.repository]?.branch;
		const ownKept = problems.length > 0 && items.some(item => item.worktree.branch === own);
		showToast([...(closed === 0 ? [] : [describeClosed(closed)]), ...problems, ...(ownKept ? [FINISH_OWN_KEPT] : [])].join(" "), problems.length > 0);
		return failed.map(one => one.branch);
	}

	return {
		/** Heard until the returned stop is called. */
		subscribe: () => engine.onLandingChanged(changed),
		/** At start and as repositories are listed: the sidebar's mark needs each landing before its screen opens. */
		catchUp(): void {
			const { preferences, repositories, landings } = state();
			if (!preferences.showLanding) return;
			for (const { path } of repositories) if (landings[path] === undefined) void read(path);
		},
		read,
		actions: {
			readLanding: read,
			planLanding: (request: LandingPlanRequest): Promise<LandingPlanAnswer> => engine.planLanding(request)
				.catch((error: unknown): LandingPlanAnswer => ({ outcome: "failed", message: messageOf(error) })),
			startLanding: (request: LandingStartRequest) => answered(request.repository, engine.startLanding(request).catch(unheard("the start"))),
			async changeLanding(request: LandingChangeRequest): Promise<LandingAnswer> {
				const answer = await answered(request.repository, engine.changeLanding(request).catch(unheard("the change")));
				// A new landing, or none: the text written for the old one is not its.
				if (answer.outcome === "done" && (request.action === "forget" || request.action === "again")) {
					const { title: _title, body: _body, ...kept } = draft(request.repository);
					drafts.set(request.repository, kept);
				}
				return answer;
			},
			approveLanding: (request: LandingApproveRequest) => answered(request.repository, engine.approveLanding(request).catch(unheard("the approval"))),
			readLandingMerge: (request: LandingMergeRequest): Promise<LandingMergeAnswer> => engine.readLandingMerge(request)
				.catch((error: unknown): LandingMergeAnswer => ({ outcome: "failed", message: messageOf(error) })),
			suggestLandingCheck: (repository: string): Promise<string | null> => Promise.resolve().then(() => engine.suggestLandingCheck(repository)).catch(() => null),
			planLandingFinish: (request: LandingFinishRequest): Promise<LandingFinishPlanAnswer> => Promise.resolve().then(() => engine.planLandingFinish(request))
				.catch((error: unknown): LandingFinishPlanAnswer => ({ outcome: "refused", message: messageOf(error) })),
			finishLanding,
			landingDraft: draft,
			keepLandingDraft: (repository: string, change: Partial<LandingDraft>) => void drafts.set(repository, { ...draft(repository), ...change }),
			showLandingView(repository: string, id: string, view: LandingPage): void {
				update({ landingPlaces: { ...state().landingPlaces, [repository]: { id, view } } });
			},
		},
	};
}
