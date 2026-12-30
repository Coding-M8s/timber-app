/*
 * The words and rules of Finish merged branches (issue 1552): when it is
 * offered, what may be lost with a worktree, the dialog's rows and the
 * commands it shows. Pure. What is removed is still Timber's Done to decide.
 */
import type { Landing } from "../shared/landing";
import { type FinishBranch, FINISH_LEFT, type FinishPullRequest, landedCloseCommand } from "../shared/landing-finish";
import type { Worktree } from "../shared/model";
import { type PullRequestList, pullRequestOf } from "../shared/pull-requests";
import { CLEAN_UP_LIMIT } from "../shared/removals";
import { type DonePreview, describeDoneApply } from "../shared/timber-done";
import { filesLost } from "./done-format";
import { describeBranches } from "./landing-format";
import type { CleanUpRow, CleanUpSessionState } from "./store/clean-up-session";

export const FINISH_LABEL = "Finish merged branches";
export const FINISH_MERGED_LINE = "Its branches still have their worktrees. Finish removes them and closes their own pull requests, after it showed each.";
export const FINISH_MERGED_NOTE = "It is merged. Nothing is removed or closed until you press Finish and confirm.";
export const FINISH_ASKING = "Asking what finishing would do. Nothing is removed or closed by asking.";
export const FINISH_SECTIONS = { finish: "To finish", left: "Left alone" } as const;
export const FINISH_LANDING_OWN = "The mass-merge's own worktree";
export const FINISH_NO_ROWS = "None. Every branch below is left alone.";
export const FINISH_HOW = "Finish closes the pull requests first, then removes the worktrees in the background, one at a time, and closes this dialog. A branch whose pull request could not be closed keeps its worktree.";
export const FINISH_OVER_LIMIT = `Only ${CLEAN_UP_LIMIT} worktrees are previewed at a time. Run ${FINISH_LABEL} again once these are done.`;
export const FINISH_OWN_KEPT = "The mass-merge's own worktree was left too, so that Finish can be pressed again.";
const UNREADABLE_REASON = "Timber could not read its files, so it may hold changes.";
const UNLISTED_REASON = "It is no longer in the list.";

export const describeMerged = (number: number): string => `Pull request #${number} is merged`;
export const describeFinishTitle = (repository: string): string => `Finish the merged branches of ${repository}`;
export const describeFinishSubmit = (ticked: number): string => (ticked === 0 ? "Finish" : `Finish ${describeBranches(ticked)}`);
export const describeClosed = (count: number): string => `Closed ${count === 1 ? "1 pull request" : `${count} pull requests`}.`;

/** Why one pull request stayed open. `kept`: its worktree was left because of that. */
export function describeNotClosed(number: number, branch: string, reason: string, kept: boolean): string {
	return `#${number} of ${branch} was not closed: ${reason.replace(/\.$/, "")}.${kept ? " Its worktree was left." : ""}`;
}

/** Whether the landing's own pull request is merged, as the list says. This alone decides whether finishing is offered. */
export function landingMerged(landing: Landing | null | undefined, pullRequests: PullRequestList | undefined): boolean {
	if (landing?.phase !== "opened" || landing.pullRequest === null || landing.worktree === null) return false;
	const entry = pullRequestOf(pullRequests, landing.worktree);
	return entry?.outcome === "found" && entry.pullRequest.number === landing.pullRequest.number && entry.pullRequest.state === "merged";
}

/**
 * What keeps a landed branch's worktree from being removed, for the removal
 * session. `heads` is the commit the plan gave for each path. A branch that
 * was never published is no loss here: its commits are on main through the
 * landing. Always `unknown`, so such a row is skipped and never removed.
 */
export function finishLossOf(heads: ReadonlyMap<string, string>) {
	return (preview: DonePreview, worktree: Pick<Worktree, "path">): { kind: "unknown"; reason: string } | null => {
		const unknown = (reason: string) => ({ kind: "unknown" as const, reason });
		if (preview.worktree.head !== heads.get(worktree.path)) return unknown(FINISH_LEFT.moved);
		if (preview.worktree.changes.kind !== "known") return unknown(UNREADABLE_REASON);
		return filesLost(preview) > 0 ? unknown(FINISH_LEFT.uncommitted) : null;
	};
}

/** One branch as the dialog shows it. */
export interface FinishRow {
	branch: string;
	kind: FinishBranch["kind"];
	state: "loading" | "ready" | "left";
	ticked: boolean;
	/** Why it is left alone, with Timber's words when its preview failed; null unless `left`. */
	reason: string | null;
	/** The worktree Finish would remove, or that it leaves. */
	worktree: string | null;
	/** Whether Finish removes the worktree. */
	removes: boolean;
	/** The pull request Finish closes. */
	closes: FinishPullRequest | null;
	note: string | null;
}

/** The plan's branches in the order finishing takes them: the landing's own last, since whether it is merged is read through its worktree. */
export function finishOrder(branches: readonly FinishBranch[]): FinishBranch[] {
	return [...branches].sort((one, other) => Number(one.kind === "landing") - Number(other.kind === "landing"));
}

/** Where a branch with a worktree stands, after its session row. */
function removalState(row: CleanUpRow | undefined, session: CleanUpSessionState | null): Pick<FinishRow, "state" | "reason"> {
	if (session === null || row?.kind === "loading") return { state: "loading", reason: null };
	if (row === undefined) return { state: "left", reason: UNLISTED_REASON };
	if (row.kind === "ready") return { state: "ready", reason: null };
	return { state: "left", reason: row.failure ? `${row.reason} Timber says: ${row.failure.diagnostic}` : row.reason };
}

export function finishRows(branches: readonly FinishBranch[], session: CleanUpSessionState | null, unticked: ReadonlySet<string>): FinishRow[] {
	return finishOrder(branches).map(({ branch, kind, worktree, pullRequest, note, left }) => {
		const stands: Pick<FinishRow, "state" | "reason"> = left !== null ? { state: "left", reason: left }
			: worktree === null ? { state: "ready", reason: null }
				: removalState(session?.rows.find(row => row.worktree.path === worktree), session);
		const stays = stands.state === "left";
		return { branch, kind, ...stands, ticked: !stays && !unticked.has(branch), worktree, removes: !stays && worktree !== null, closes: stays ? null : pullRequest, note };
	});
}

/** The rows Finish acts on. */
export const finishing = (rows: readonly FinishRow[]): FinishRow[] => rows.filter(row => row.state === "ready" && row.ticked);

/** What Finish does with a row, in words. */
export function describeFinishEffect(row: Pick<FinishRow, "removes" | "closes">, landing: FinishPullRequest): string {
	return [
		...(row.removes ? ["Removes its worktree with Timber's Done."] : []),
		...(row.closes ? [`Closes its pull request #${row.closes.number} with a comment that links #${landing.number}.`] : []),
	].join(" ");
}

/** The commands Finish runs, in the order they run: every close, then every removal. */
export function finishCommands(rows: readonly FinishRow[], landing: FinishPullRequest): string {
	const ticked = finishing(rows);
	if (ticked.length === 0) return rows.some(row => row.state === "ready") ? "No branch is ticked, so Finish runs nothing." : "Nothing is ready, so Finish runs nothing.";
	return [
		...ticked.flatMap(row => (row.closes ? [landedCloseCommand(row.closes.number, landing)] : [])),
		...ticked.flatMap(row => (row.removes ? [describeDoneApply(row.worktree!)] : [])),
	].join("\n");
}
