/*
 * The window's Landing reads and changes (issue 1538): each repository's
 * landing, read as its screen opens and at start while Settings shows
 * Landing, and told as it changes. What the person ticked, typed and looks at
 * is kept here too, so leaving the screen and coming back loses nothing.
 */
import type { Engine } from "../../shared/engine";
import { messageOf, notHeard } from "../../shared/error-message";
import type { Landing, LandingAnswer, LandingApproveRequest, LandingChangeRequest, LandingMergeAnswer, LandingMergeRequest, LandingPlan, LandingPlanAnswer, LandingPlanRequest, LandingStartRequest } from "../../shared/landing";
import { describeLandingNotice } from "../landing-format";
import { readOrTold } from "./orchestration-reads";
import type { AppState } from "./state";

type LandingState = Pick<AppState, "repositories" | "preferences" | "landings" | "landingPlaces">;

type LandingEngine = Pick<Engine,
	"planLanding" | "readLanding" | "startLanding" | "changeLanding" | "approveLanding" | "onLandingChanged" | "readLandingMerge" | "suggestLandingCheck">;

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
}

const unheard = (what: string) => (error: unknown): LandingAnswer =>
	({ outcome: "refused", message: `${notHeard(`back about ${what}`, messageOf(error))}. Look at the mass-merge before trying again.` });

/** The Landing actions the store gives the window. */
export type LandingActions = ReturnType<typeof createLandingReads>["actions"];

export function createLandingReads({ engine, state, update, showToast, shown }: Host) {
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
			landingDraft: draft,
			keepLandingDraft: (repository: string, change: Partial<LandingDraft>) => void drafts.set(repository, { ...draft(repository), ...change }),
			showLandingView(repository: string, id: string, view: LandingPage): void {
				update({ landingPlaces: { ...state().landingPlaces, [repository]: { id, view } } });
			},
		},
	};
}
