import type { ReviewDeleteResult } from "../shared/timber-reviews";
import { displayText } from "../shared/timber-record";

/**
 * A run that deletes several of the person's reviews in one repository, one
 * after another (issue 1184), and its words. Pure: ./store/review-runs.ts
 * runs it, and Settings, Repository, Reviews shows it.
 */
export interface ReviewRun {
	running: boolean;
	/** The branches to delete the reviews of, in order, exactly as `review list` printed them. The array is the run's identity. */
	branches: readonly string[];
	/** How each deletion so far ended, in the order of `branches`. */
	ended: readonly ReviewRunEnd[];
}

export interface ReviewRunEnd {
	branch: string;
	result: ReviewDeleteResult;
}

/** The most branches a toast names: it goes away by itself, and Settings lists every one. */
const NAMED_IN_TOAST = 3;

const counted = (count: number) => `${count} ${count === 1 ? "review" : "reviews"}`;
const were = (count: number) => `${count} ${count === 1 ? "was" : "were"}`;

const endedAs = (end: ReviewRunEnd, outcome: "deleted" | "absent"): boolean => end.result.ok && end.result.outcome === outcome;

/** Whether the review is not known to be gone: refused, failed, cancelled, or an answer the app did not hear or could not read. */
const unconfirmed = (end: ReviewRunEnd): boolean => !endedAs(end, "deleted") && !endedAs(end, "absent");

/** The ends that need the person's eye: not known to be gone, or deleted with something left behind on this machine. */
export function runProblems(ended: readonly ReviewRunEnd[]): ReviewRunEnd[] {
	return ended.filter(end => unconfirmed(end) || (endedAs(end, "deleted") && end.result.ok && end.result.diagnostic !== null));
}

/** What a run did, by count: what it deleted, and what was already gone. `where` is " in timber", or nothing where that is plain. */
function describeCounts(run: ReviewRun, where: string): string {
	const deleted = run.ended.filter(end => endedAs(end, "deleted")).length;
	const absent = run.ended.filter(end => endedAs(end, "absent")).length;
	const total = run.branches.length;
	const head = deleted === total ? `Deleted ${counted(total)}${where} for everyone.` : `Deleted ${deleted} of ${counted(total)}${where}.`;
	return absent === 0 ? head : `${head} ${were(absent)} already gone.`;
}

/** The run's end where every problem is listed below it. */
export function describeRunSummary(run: ReviewRun): string {
	const open = run.ended.filter(unconfirmed).length;
	return open === 0 ? describeCounts(run, "") : `${describeCounts(run, "")} ${were(open)} not confirmed deleted.`;
}

/** The run's place, while it runs. */
export function describeRunProgress(run: ReviewRun): string {
	const at = Math.min(run.ended.length, run.branches.length - 1);
	return `Deleting review ${at + 1} of ${run.branches.length}: ${displayText(run.branches[at] ?? "")}`;
}

function namesOf(ends: readonly ReviewRunEnd[]): string {
	const names = ends.slice(0, NAMED_IN_TOAST).map(end => displayText(end.branch)).join(", ");
	return ends.length > NAMED_IN_TOAST ? `${names} and ${ends.length - NAMED_IN_TOAST} more` : names;
}

/**
 * The one toast once a run ended. Branches it did not get to were left
 * because the repository left the list. `kept` is whether Settings still has
 * the run's details, which leave with the repository.
 */
export function describeRunToast(run: ReviewRun, repository: string, kept: boolean): { text: string; problem: boolean } {
	const open = run.ended.filter(unconfirmed);
	const untried = run.branches.length - run.ended.length;
	const problems = runProblems(run.ended).length > 0;
	const parts = [describeCounts(run, ` in ${repository}`)];
	if (open.length > 0) parts.push(`Not confirmed deleted: ${namesOf(open)}.`);
	if (untried > 0) parts.push(`${were(untried)} not tried, because the repository left the list.`);
	if (problems && kept) parts.push("Settings, Repository, Reviews has the details.");
	return { text: parts.join(" "), problem: problems || untried > 0 };
}
