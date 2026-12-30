import type { Landing, LandingPlan } from "../shared/landing";
import type { LandingView } from "../shared/preferences";
import { LANDING_LABEL, LANDING_TEXT, describeBase, describePickSummary, describeSeen, type PickChoices } from "../mainview/landing-format";
import type { LandingPage } from "../mainview/store/landing-reads";
import type { Action } from "../mainview/landing-pages";
import { describeLimit, describeSummary } from "../mainview/landing-states";
import { isWriteUnknown } from "./socket-engine";

/*
 * The phone's Landing screen (issue 1549) as plain decisions, so they are
 * tested without a page. States, words, and buttons are the window's own
 * (src/mainview/landing-*.ts); only what the phone says differently is here.
 */

export const LANDING_PHONE_TEXT = {
	checkHint: "Runs in the mass-merge worktree on the combined branches.",
	runsOnDesktop: "Runs on the desktop",
	lookAtLanding: "Look at the mass-merge before trying again.",
	notConnected: "Not connected to Timber, so nothing was sent.",
	rowOff: "Not connected to Timber, so the mass-merge cannot be shown.",
	rules: "Rule: ",
} as const;

/** What a write that was not answered, or not sent, is told as. */
export const describeWriteProblem = (message: string): string => isWriteUnknown(message) ? `${message} ${LANDING_PHONE_TEXT.lookAtLanding}` : message;

/** The choice of List or Cards as it is kept on this phone. */
export const readLandingView = (value: string | null): LandingView => value === "cards" ? "cards" : "list";

/** When the mass-merge wants the person, in the desktop row's words, else "". */
export function landingRowWords(landing: Landing | null | undefined): string {
	const phase = landing?.phase;
	if (phase === "stopped") return "is stopped";
	return phase === "ready" || phase === "failed" ? describeSeen(phase) : "";
}

export const describeLandingRow = (name: string, words: string): string => `${LANDING_LABEL} of ${name}${words === "" ? "" : `, ${words}`}`;

export interface HeaderWords {
	summary: string;
	/** The lines under the summary, or the phases line in their place on Run. */
	lines: string[];
	phases: boolean;
}

/** The words at the top, as the window's header has them (../mainview/components/Landing.tsx). */
export function headerWords(landing: Landing | null | undefined, page: LandingPage | "pick" | "reading", pick: { ticked: number; choices: PickChoices; plan: LandingPlan | null }, actions: readonly Action[]): HeaderWords {
	if (page === "pick") return { summary: describePickSummary(pick.ticked, pick.choices), lines: pick.plan ? [describeBase(pick.plan.main)] : [], phases: false };
	if (!landing || page === "reading") return { summary: LANDING_TEXT.reading, lines: [], phases: false };
	const lines = page === "run" ? [] : [describeLimit(landing, page)];
	if (page === "review" && landing.check === "") lines.push(LANDING_TEXT.notApprovable);
	if (landing.worktree !== null && actions.some(action => action.label === LANDING_TEXT.forget)) lines.push(LANDING_TEXT.keeps);
	return { summary: describeSummary(landing, page), lines, phases: page === "run" };
}

/** The buttons a phone that may not start or approve still has: the ones that only move between pages. */
export const movesOnly = (actions: readonly Action[]): Action[] => actions.filter(action => action.name === "review" || action.name === "back");

export const MERGE_SIDES = ["ours", "theirs", "result"] as const;
export type MergeSideName = typeof MERGE_SIDES[number];
export const MERGE_SIDE_LABELS: Record<MergeSideName, string> = { ours: "Ours", theirs: "Theirs", result: "Result" };
