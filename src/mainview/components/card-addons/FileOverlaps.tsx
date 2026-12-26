import { type SharedWith, overlapsOf } from "../../../shared/file-overlaps";
import { worktreeLabel } from "../../format";
import { comparedWorktrees } from "../../orchestration-format";
import { orchestratorHolds } from "../../orchestrator-format";
import { useAppState } from "../../store/react";
import type { CardAddOnProps } from "./card-addon";

/** Files of one other worker shown at once; the rest are under a line that opens. */
const FILES_SHOWN = 5;

export const alsoChangedBy = (name: string) => `Also changed by ${name}`;

export const moreFiles = (count: number) => count === 1 ? "1 more file" : `${count} more files`;

/** Shared files that are only counted, past what a card lists (`MAX_OVERLAP_FILES`). */
export const unlistedFiles = (count: number) => `${moreFiles(count)} not listed`;

/** What a worker shares with another, under the other's name. */
export type NamedOverlap = SharedWith & { name: string };

/** The files this worker changes that another worker changes too, on its card (issue 1234): a likely merge conflict. It only warns. */
export function FileOverlapsAddOn({ repository, worker }: CardAddOnProps) {
	const state = useAppState();
	const listed = state.repositories.find(candidate => candidate.path === repository);
	const compared = listed === undefined ? [] : comparedWorktrees(listed, state.arenas[repository], state.pullRequests[repository], orchestratorHolds(state, repository), state.dispatches[repository]);
	// Filtered as drawn, so a worker that was just merged leaves the other cards at once.
	const shared = overlapsOf(worker.worktree.path, state.fileOverlaps[repository] ?? [], compared.map(worktree => worktree.path));
	return <CardFileOverlaps others={shared.map(other => ({ ...other, name: worktreeLabel(compared.find(worktree => worktree.path === other.worktree)!) }))} />;
}

const fileList = (files: readonly string[]) => <ul>{files.map(file => <li key={file}>{file}</li>)}</ul>;

/** The files past the first few, under a line that opens, and how many are only counted. */
function moreOf({ files, total }: NamedOverlap) {
	if (total <= FILES_SHOWN) return null;
	return (
		<details>
			<summary>{moreFiles(total - FILES_SHOWN)}</summary>
			{fileList(files.slice(FILES_SHOWN))}
			{total > files.length && <p className="card-overlap-rest">{unlistedFiles(total - files.length)}</p>}
		</details>
	);
}

export function CardFileOverlaps({ others }: { others: readonly NamedOverlap[] }) {
	if (others.length === 0) return null;
	return (
		<div className="card-overlaps">
			{others.map(other => (
				<div key={other.worktree} className="card-overlap" role="group" aria-label={alsoChangedBy(other.name)}>
					<p className="card-overlap-who">{alsoChangedBy(other.name)}</p>
					{fileList(other.files.slice(0, FILES_SHOWN))}
					{moreOf(other)}
				</div>
			))}
		</div>
	);
}
