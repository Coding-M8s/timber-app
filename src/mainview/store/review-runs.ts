import type { ReviewDeleteRequest, ReviewDeleteResult } from "../../shared/timber-reviews";
import { messageOf } from "../../shared/error-message";
import { type ReviewRun, type ReviewRunEnd, describeRunToast } from "../review-run";
import type { AppState } from "./state";

type RunState = Pick<AppState, "reviewRuns" | "repositories">;

export interface ReviewRunsHost {
	state(): RunState;
	update(change: Pick<AppState, "reviewRuns">): void;
	deleteReview(request: ReviewDeleteRequest): Promise<ReviewDeleteResult>;
	showToast(text: string, problem: boolean): void;
}

/**
 * Deleting several reviews of a repository (issue 1184). Timber's command
 * takes one branch, so they run one after another. The run is kept in the
 * store, not in Settings, so closing Settings does not stop it and opening
 * it again shows where it stands.
 */
export function createReviewRuns(host: ReviewRunsHost) {
	const runOf = (repository: string): ReviewRun | undefined => host.state().reviewRuns[repository];

	function put(repository: string, run: ReviewRun): void {
		host.update({ reviewRuns: { ...host.state().reviewRuns, [repository]: run } });
	}

	/** Let a repository's run go, for one that left the list. A run under way stops after the deletion it is at. */
	function forget(repository: string): void {
		if (runOf(repository) === undefined) return;
		const { [repository]: _, ...others } = host.state().reviewRuns;
		host.update({ reviewRuns: others });
	}

	/** Put away how the last run ended. One under way stays. */
	function dismiss(repository: string): void {
		if (runOf(repository)?.running === false) forget(repository);
	}

	async function start(request: { repository: string; branches: readonly string[] }): Promise<void> {
		const { repository } = request;
		const branches = [...new Set(request.branches)];
		const name = host.state().repositories.find(candidate => candidate.path === repository)?.name;
		if (branches.length === 0 || name === undefined || runOf(repository)?.running) return;
		const listed = () => host.state().repositories.some(candidate => candidate.path === repository);
		// The repository may leave the list and come back, with a run of its own, while Timber answers.
		const mine = () => runOf(repository)?.branches === branches;
		const ended: ReviewRunEnd[] = [];
		put(repository, { running: true, branches, ended: [] });
		for (const branch of branches) {
			if (!mine() || !listed()) break;
			const result = await host.deleteReview({ repository, branch }).catch((error: unknown): ReviewDeleteResult => ({ ok: false, message: messageOf(error) }));
			ended.push({ branch, result });
			if (mine()) put(repository, { running: true, branches, ended: [...ended] });
		}
		const run: ReviewRun = { running: false, branches, ended };
		const kept = mine() && listed();
		if (kept) put(repository, run);
		else if (mine()) forget(repository);
		const toast = describeRunToast(run, name, kept);
		host.showToast(toast.text, toast.problem);
	}

	return { start, dismiss, forget };
}
