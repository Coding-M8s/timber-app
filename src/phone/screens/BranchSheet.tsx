import { type MouseEvent, useEffect, useRef } from "react";
import type { Repository, Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { TerminalSession } from "../../shared/terminal";
import { type BranchRow, branchSheetRows } from "../action-plan";
import { useSheets } from "../use-sheets";
import { useShell } from "../use-shell";
import { PullRequestSheet, RebaseSheet } from "./ActionSheets";
import { ActionRows } from "./ActionRows";

/** Which sheet of the Branch actions is open: the list of them, or the one that was chosen from it. */
export type BranchState = "branch" | "rebase" | "pull-request" | null;

/** Takes the keyboard away, as the terminal's link sheet does. */
const blurField = () => {
	if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
};

/**
 * The Branch sheet's state (issue 807), owned once by the Worktree screen so the sheet is drawn over the Worktree and
 * the Terminal screens alike. Opening it takes the keyboard away. Rebase and Open pull request replace it in place.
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
}

/** The Branch sheet, with Rebase, New branch, and Open pull request in it, or the sheet of the one chosen, which replaces it. New branch closes it and goes to its own screen. */
export function BranchSheet({ engine, repository, worktree, branch, onSession, onNewBranch, onReload }: BranchSheetProps) {
	const { sheet, close, choose, running } = branch;
	if (sheet === null) return null;
	const sheetProps = { engine, repository, worktree, onChanged: onReload, onCancel: close, onRunning: (now: boolean) => { running.current = now; } };
	if (sheet === "rebase") return <RebaseWithShell {...sheetProps} onSession={onSession} onClose={close} />;
	if (sheet === "pull-request") return <PullRequestSheet {...sheetProps} />;
	const tapped = (event: MouseEvent) => {
		if (event.target === event.currentTarget) close();
	};
	const chosen = (id: BranchRow["id"]) => {
		if (id !== "new-branch") return choose(id);
		close();
		onNewBranch();
	};
	return (
		<div className="sheet-backdrop" data-sheet="branch" onClick={tapped}>
			<div className="sheet" role="dialog" aria-label="Branch">
				<h2 className="sheet-title">Branch</h2>
				<div className="sheet-rows">
					<ActionRows rows={branchSheetRows(worktree)} busy={false} onChoose={chosen} />
				</div>
				<button type="button" className="button-second" data-action="cancel" onClick={close}>Cancel</button>
			</div>
		</div>
	);
}

/** The Rebase sheet, whose conflict can open a shell: one that opened ends the sheet, and one that did not says why in it. */
function RebaseWithShell({ onSession, onClose, ...props }: Omit<Parameters<typeof RebaseSheet>[0], "onShell" | "shell"> & { onSession: (session: TerminalSession) => void; onClose: () => void }) {
	const mounted = useRef(true);
	useEffect(() => () => {
		mounted.current = false;
	}, []);
	// A shell that arrives after this sheet was cancelled is still handed over, but it must not close the sheet that is shown now.
	const shell = useShell(props.engine, props.repository.path, props.worktree.path, session => {
		if (mounted.current) onClose();
		onSession(session);
	});
	return <RebaseSheet {...props} onShell={shell.open} shell={{ opening: shell.opening, problem: shell.problem }} />;
}
