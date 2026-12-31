import { BEING_REMOVED_ALREADY } from "../../shared/removals";
import { type MouseEvent, type ReactNode, useEffect, useRef, useState } from "react";
import type { Repository, Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { PhonePermissions } from "../../shared/phone/settings";
import type { PullRequestList } from "../../shared/pull-requests";
import type { BaseEntry } from "../../shared/rebase-command";
import { type TimberAnswer, mergeEntry } from "../../mainview/merge-format";
import type { TerminalSession } from "../../shared/terminal";
import { type BranchRow, branchSheetRows } from "../action-plan";
import { doneOff } from "../done-format";
import type { FileDrafts } from "../file-drafts";
import { useSheets } from "../use-sheets";
import { useShell } from "../use-shell";
import type { ShellState } from "./ActionSheet";
import { PullRequestSheet } from "./ActionSheets";
import { MergeSheet, RebaseSheet } from "./BaseUpdateSheets";
import { ActionRows } from "./ActionRows";
import { DoneSheet } from "./DoneSheet";

/** Which sheet of the Branch actions is open: the list of them, or the one that was chosen from it. */
export type BranchState = "branch" | "rebase" | "merge" | "pull-request" | "done" | null;

/** Takes the keyboard away, as the terminal's link sheet does. */
const blurField = () => {
	if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
};

/**
 * The Branch sheet's state (issue 807), owned once by the Worktree screen so the sheet is drawn over the Worktree and
 * the Terminal screens alike. Opening it takes the keyboard away. Rebase, Merge in, Open pull request, and Done replace it in place.
 */
export const useBranchSheet = () => useSheets<NonNullable<BranchState>>("branch", blurField);

export interface BranchSheetProps {
	engine: PhoneEngine;
	repository: Repository;
	worktree: Worktree;
	branch: ReturnType<typeof useBranchSheet>;
	/** A session started from a sheet: the page puts it in its list and opens its terminal. */
	onSession: (session: TerminalSession) => void;
	/** Go to New worktree, to start a new branch from this worktree's (issue 820). */
	onNewBranch: () => void;
	/** Read the repository again after an action. */
	onReload: () => void;
	/** Show the worktree's Changes tab, after a merge that stopped. */
	onChanges: () => void;
	/** The page's sessions: Done says how many end with the worktree (issue 458). */
	sessions: readonly TerminalSession[];
	/** What the desktop lets phones do, or null while it is not known. */
	permissions: PhonePermissions | null;
	/** This phone's edits not saved yet: Done waits until those of the worktree are saved or discarded. */
	drafts: FileDrafts;
	/** Whether the desktop can be asked now. */
	connected: boolean;
	/** The worktree waits to be removed or is being removed (issue 1346): Done is off. */
	removing?: boolean;
	/** Done removed the worktree: go to Workspace and read the repository again. */
	onRemoved: (notice: string | null) => void;
	/** The repository's pull requests, for Done's switch that deletes the review. */
	pullRequests: PullRequestList | undefined;
}

/** The Branch sheet, with Rebase, Merge in (issue 1629), New branch, Open pull request, and Done (issue 458) in it, or the sheet of the one chosen, which replaces it. New branch closes it and goes to its own screen. */
export function BranchSheet({ engine, repository, worktree, branch, onSession, onNewBranch, onReload, onChanges, sessions, permissions, drafts, connected, removing = false, onRemoved, pullRequests }: BranchSheetProps) {
	const { sheet, close, choose, running } = branch;
	const merge = useMergeIn(engine, sheet !== null, choose);
	if (sheet === null) return null;
	const sheetProps = { engine, repository, worktree, onChanged: onReload, onCancel: close, onRunning: (now: boolean) => { running.current = now; } };
	if (sheet !== "branch") {
		const toChanges = () => {
			close();
			onChanges();
		};
		return <ChosenSheet sheet={sheet} sheetProps={sheetProps} onSession={onSession} timber={merge.timber} entry={merge.entry} onMergeInstead={merge.instead} onChanges={toChanges} done={{ sessions, drafts, pullRequests, connected, onRemoved }} />;
	}
	const chosen = (id: BranchRow["id"]) => {
		if (id !== "new-branch") {
			merge.forget();
			return choose(id);
		}
		close();
		onNewBranch();
	};
	return <BranchRows rows={branchSheetRows(worktree, removing ? BEING_REMOVED_ALREADY : doneOff(permissions), mergeEntry(worktree, repository.remotes, removing, merge.timber))} onChoose={chosen} onClose={close} />;
}

/**
 * The desktop's Timber, asked each time the Branch sheet opens: one updated on the desktop, or a connection that came
 * back, shows the next time. Null until it answers, and "unread" when it did not.
 */
function useTimberAnswer(engine: PhoneEngine, open: boolean): TimberAnswer {
	const [timber, setTimber] = useState<TimberAnswer>(null);
	useEffect(() => {
		if (!open) return;
		let shown = true;
		engine.timberStatus().then(
			status => shown && setTimber(status),
			() => shown && setTimber("unread"),
		);
		return () => {
			shown = false;
			// The next opening asks again, and says nothing of this failure meanwhile.
			setTimber(last => (last === "unread" ? null : last));
		};
	}, [engine, open]);
	return timber;
}

/** What Merge in needs besides: whether the desktop's Timber can, and what the Rebase sheet's hint gives it to start with. */
function useMergeIn(engine: PhoneEngine, open: boolean, choose: (sheet: BranchState) => void) {
	const timber = useTimberAnswer(engine, open);
	const [entry, setEntry] = useState<BaseEntry | null>(null);
	const instead = (from: BaseEntry) => {
		setEntry(from);
		choose("merge");
	};
	return { timber, entry, instead, forget: () => setEntry(null) };
}

/** The Branch sheet itself: its rows and Cancel. A tap outside closes it. */
function BranchRows({ rows, onChoose, onClose }: { rows: BranchRow[]; onChoose: (id: BranchRow["id"]) => void; onClose: () => void }) {
	const tapped = (event: MouseEvent) => {
		if (event.target === event.currentTarget) onClose();
	};
	return (
		<div className="sheet-backdrop" data-sheet="branch" onClick={tapped}>
			<div className="sheet" role="dialog" aria-label="Branch">
				<h2 className="sheet-title">Branch</h2>
				<div className="sheet-rows">
					<ActionRows rows={rows} busy={false} onChoose={onChoose} />
				</div>
				<button type="button" className="button-second" data-action="cancel" onClick={onClose}>Cancel</button>
			</div>
		</div>
	);
}

/** The sheet of the action chosen. Rebase and Merge in can open a shell for a conflict. */
function ChosenSheet({ sheet, sheetProps, onSession, timber, entry, onMergeInstead, onChanges, done }: {
	sheet: Exclude<NonNullable<BranchState>, "branch">;
	sheetProps: Pick<BranchSheetProps, "engine" | "repository" | "worktree"> & { onChanged: () => void; onCancel: () => void; onRunning: (running: boolean) => void };
	onSession: BranchSheetProps["onSession"];
	timber: TimberAnswer;
	entry: BaseEntry | null;
	onMergeInstead: (entry: BaseEntry) => void;
	onChanges: () => void;
	/** What Done needs besides. */
	done: Pick<BranchSheetProps, "sessions" | "drafts" | "pullRequests" | "connected" | "onRemoved">;
}) {
	const { engine, repository, worktree, onCancel, onRunning } = sheetProps;
	if (sheet === "pull-request") return <PullRequestSheet {...sheetProps} />;
	if (sheet === "done") return <DoneSheet engine={engine} repository={repository} worktree={worktree} {...done} onCancel={onCancel} onRunning={onRunning} />;
	return (
		<WithShell engine={engine} repository={repository} worktree={worktree} onSession={onSession} onClose={onCancel}>
			{shell => sheet === "rebase"
				? <RebaseSheet {...sheetProps} {...shell} timber={timber} onMergeInstead={onMergeInstead} />
				: <MergeSheet {...sheetProps} {...shell} timber={timber} entry={entry} onChanges={onChanges} />}
		</WithShell>
	);
}

/** A Rebase or Merge in sheet whose conflict can open a shell: one that opened ends the sheet, and one that did not says why in it. */
function WithShell({ engine, repository, worktree, onSession, onClose, children }: Pick<BranchSheetProps, "engine" | "repository" | "worktree" | "onSession"> & {
	onClose: () => void;
	children: (shell: { onShell: () => void; shell: ShellState }) => ReactNode;
}) {
	const mounted = useRef(true);
	useEffect(() => () => {
		mounted.current = false;
	}, []);
	// A shell that arrives after this sheet was cancelled is still handed over, but it must not close the sheet that is shown now.
	const shell = useShell(engine, repository.path, worktree.path, session => {
		if (mounted.current) onClose();
		onSession(session);
	});
	return children({ onShell: shell.open, shell: { opening: shell.opening, problem: shell.problem } });
}
