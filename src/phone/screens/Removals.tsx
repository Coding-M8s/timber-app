import { useEffect, useState } from "react";
import { describeCleanUpCount } from "../../mainview/clean-up-format";
import { describeReviewsLeft } from "../../mainview/done-format";
import type { Repository } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { PhonePermissions } from "../../shared/phone/settings";
import type { PullRequestList } from "../../shared/pull-requests";
import { type RemovalRow, removalOf } from "../../shared/removals";
import { cleanUpCandidates, cleanUpOff } from "../clean-up";
import { usePermissions } from "../use-permissions";
import type { PhoneRemovalsView } from "../use-removals";

/*
 * The phone's removals on the Workspace list (issue 1346): the button on a
 * repository's header, what a row says while its worktree goes, how each
 * press of Remove ended, and which reviews were not deleted.
 */

const REMOVAL_WORDS: Record<RemovalRow["status"], string> = { waiting: "Waiting to be removed", removing: "Removing…" };

/** What a worktree's row says while its worktree waits or goes. */
export function RowRemoval({ removals, repository, worktree }: { removals: readonly RemovalRow[]; repository: string; worktree: string }) {
	const status = removalOf(removals, repository, worktree);
	return status === null ? null : <span className="row-removal" role="status" data-removal={status}>{REMOVAL_WORDS[status]}</span>;
}

/** The button's spoken name. */
const describeCleanUpCountButton = (count: number): string => `Clean up ${count} merged worktree${count === 1 ? "" : "s"}`;

export interface CleanUpButtonProps {
	repository: Repository;
	pullRequests: PullRequestList | undefined;
	removals: readonly RemovalRow[];
	permissions: PhonePermissions | null;
	connected: boolean;
	/** The repository whose button was tapped while it was off, so its reason is said. */
	asked: string | null;
	/** A tap: `off` is why nothing opens, or null. */
	onTap: (repository: string, off: string | null) => void;
}

/**
 * The trash button of a repository's header, with how many merged worktrees no removal has, and hidden at none. Off, a
 * tap says why under the header. Answers the button and that line apart, since the header draws them apart. A plain
 * function: the header has no state of its own.
 */
export function cleanUpButton({ repository, pullRequests, removals, permissions, connected, asked, onTap }: CleanUpButtonProps) {
	const held = new Set(removals.filter(row => row.repository === repository.path).map(row => row.path));
	const count = pullRequests?.ok ? cleanUpCandidates(repository, pullRequests, held).length : 0;
	if (count === 0) return { button: null, why: null };
	const off = cleanUpOff(repository, pullRequests, permissions, connected);
	const label = describeCleanUpCountButton(count);
	return {
		button: (
			<button
				type="button"
				className="group-clean-up"
				data-clean-up={repository.path}
				aria-label={label}
				title={off ?? label}
				aria-disabled={off !== null}
				onClick={() => onTap(repository.path, off)}
			>
				<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
					<path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.5 6.5v4.5M9.5 6.5v4.5" />
				</svg>
				<span aria-hidden="true">{count}</span>
			</button>
		),
		why: asked === repository.path && off !== null ? <p className="repository-note" role="status" data-note="clean-up-off">{off}</p> : null,
	};
}

/** How each press of Remove ended, and why one started nothing, each until dismissed. */
export function RemovalNotices({ removals }: { removals: PhoneRemovalsView }) {
	const { ended, problem, notes, dismiss, dismissProblem, dismissNote } = removals;
	return (
		<>
			{problem !== null && (
				<div className="keep-notice" data-removal-notice="problem">
					<p className="commit-problem" role="alert">{problem}</p>
					<button type="button" className="button-second keep-dismiss" data-action="dismiss-removal" onClick={dismissProblem}>Dismiss</button>
				</div>
			)}
			{notes.map((note, at) => (
				<div key={at} className="keep-notice" data-removal-notice="review">
					<p className="sheet-note sheet-warning" role="status">{note}</p>
					<button type="button" className="button-second keep-dismiss" data-action="dismiss-removal" onClick={() => dismissNote(at)}>Dismiss</button>
				</div>
			))}
			{ended.map(run => (
				<div key={run.id} className="keep-notice" data-removal-notice="ended">
					<div role="status">
						<p className="sheet-note">{describeCleanUpCount(run.name, run.removed, run.removed + run.failures.length)}</p>
						{run.failures.length > 0 && (
							<ul className="clean-up-rows" aria-label="Not removed">
								{run.failures.map((failure, at) => (
									<li key={at} className="clean-up-item">
										<span className="clean-up-name">{failure.label}</span>
										<span className="clean-up-error">{failure.problem}</span>
									</li>
								))}
							</ul>
						)}
						{run.reviews.length > 0 && <p className="sheet-note sheet-warning" data-reviews="true">{describeReviewsLeft(run.reviews, false)}</p>}
					</div>
					<button type="button" className="button-second keep-dismiss" data-action="dismiss-removal" onClick={() => dismiss(run.id)}>Dismiss</button>
				</div>
			))}
		</>
	);
}

/**
 * What the header buttons need: what the desktop allows, and which repository's button was tapped, the one whose sheet
 * is open and the one whose reason for being off is said.
 */
export function useHeaderCleanUp(engine: PhoneEngine | null, connected: boolean) {
	const permissions = usePermissions(engine, connected);
	const [opened, setOpened] = useState<string | null>(null);
	const [asked, setAsked] = useState<string | null>(null);
	// A reason asked for is not said again by itself the next time the button goes off.
	useEffect(() => setAsked(null), [connected, permissions?.removal]);
	return { permissions, engine: connected ? engine : null, opened, asked, tap: (path: string, off: string | null) => off === null ? setOpened(path) : setAsked(path), close: () => setOpened(null) };
}
