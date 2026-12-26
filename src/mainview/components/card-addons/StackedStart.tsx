import type { PullRequestEntry } from "../../../shared/pull-requests";
import type { Repository } from "../../../shared/model";
import { type WorkerStack, publishedAs } from "../../../shared/stacked-start";
import { type StackAction, type StackCard, stackCard, stackDialog } from "../../stacked-start-format";
import { useAppState, useStore } from "../../store/react";
import type { CardAddOnProps } from "./card-addon";

/** The blocker's branch on the remote now: as its worktree tracks it, or else, with a pull request and one remote, by its name. */
export function publishedNow({ branch, local }: WorkerStack, own: string, { worktrees, remotes }: Pick<Repository, "worktrees" | "remotes">, entries: readonly PullRequestEntry[]): string | null {
	const tracked = worktrees.filter(worktree => worktree.path !== own)
		.flatMap(worktree => {
			const at = publishedAs(worktree);
			return at !== null && (at.branch === branch || worktree.branch === (local ?? branch)) ? [`refs/remotes/${at.remote}/${at.branch}`] : [];
		});
	if (tracked[0] !== undefined) return tracked[0];
	const proposed = entries.some(entry => entry.path !== own && entry.outcome === "found" && (entry.branch === branch || entry.branch === local));
	return proposed && remotes?.length === 1 ? `refs/remotes/${remotes[0]}/${branch}` : null;
}

/** Where a worker that started from its blocker's branch stands, on its card (issue 1241). */
export function StackedStartAddOn({ repository, worker }: CardAddOnProps) {
	const store = useStore();
	const state = useAppState();
	const { path, issue } = worker.worktree;
	const listed = state.repositories.find(candidate => candidate.path === repository);
	const stack = state.dispatches[repository]?.workers.find(one => one.worktree === path)?.from;
	if (listed === undefined || stack === undefined || issue?.kind !== "linked") return null;
	const read = state.pullRequests[repository];
	const entries = read?.ok ? read.worktrees : [];
	const own = entries.find(entry => entry.path === path);
	const card = stackCard({ issue, stack, worktree: worker.worktree, repository: listed, pull: own?.outcome === "found" ? own.pullRequest : null, published: publishedNow(stack, path, listed, entries) });
	if (card === null) return null;
	return <CardStackedStart card={card} onAction={action => store.openDialog(stackDialog(action, repository, worker.worktree.id))} />;
}

export function CardStackedStart({ card: { lines, action }, onAction }: { card: StackCard; onAction: (action: StackAction) => void }) {
	return (
		<div className="card-stack" role="group" aria-label="Starting branch">
			{lines.map(line => <p key={line}>{line}</p>)}
			{action !== null && <button type="button" className="button quiet" onClick={() => onAction(action)}>{action.label}</button>}
		</div>
	);
}
