import { type MouseEvent, useCallback, useEffect, useRef, useState } from "react";
import type { Repository, Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { TerminalSession } from "../../shared/terminal";
import { branchSheetRows } from "../action-plan";
import { useBackCloses } from "../use-back-closes";
import { useShell } from "../use-shell";
import { PullRequestSheet, RebaseSheet } from "./ActionSheets";
import { ActionRows } from "./ActionRows";

/** Which sheet of the Branch actions is open: the list of them, or the one that was chosen from it. */
export type BranchState = "branch" | "rebase" | "pull-request" | null;

/**
 * The Branch sheet's state (issue 807), owned once by the Worktree screen so the sheet is drawn over the Worktree and
 * the Terminal screens alike. Opening it takes the keyboard away, as the terminal's link sheet does. One history entry
 * serves all three sheets, so the phone's back gesture closes whichever is open, unless an action runs in it.
 */
export function useBranchSheet() {
	const [sheet, setSheet] = useState<BranchState>(null);
	const running = useRef(false);
	useBackCloses(sheet !== null, () => {
		if (running.current) return false;
		setSheet(null);
		return true;
	});
	const open = useCallback(() => {
		if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
		setSheet("branch");
	}, []);
	const close = useCallback(() => {
		running.current = false;
		setSheet(null);
	}, []);
	return { sheet, open, close, choose: setSheet, running };
}

export interface BranchSheetProps {
	engine: PhoneEngine;
	repository: Repository;
	worktree: Worktree;
	branch: ReturnType<typeof useBranchSheet>;
	/** A session started from a sheet: the page puts it in its list and opens its terminal. */
	onSession: (session: TerminalSession) => void;
	/** Read the repository again after an action. */
	onReload: () => void;
}

/** The Branch sheet, with Rebase and Open pull request in it, or the sheet of the one chosen, which replaces it. */
export function BranchSheet({ engine, repository, worktree, branch, onSession, onReload }: BranchSheetProps) {
	const { sheet, close, choose, running } = branch;
	if (sheet === null) return null;
	const sheetProps = { engine, repository, worktree, onChanged: onReload, onCancel: close, onRunning: (now: boolean) => { running.current = now; } };
	if (sheet === "rebase") return <RebaseWithShell {...sheetProps} onSession={onSession} onClose={close} />;
	if (sheet === "pull-request") return <PullRequestSheet {...sheetProps} />;
	const tapped = (event: MouseEvent) => {
		if (event.target === event.currentTarget) close();
	};
	return (
		<div className="sheet-backdrop" data-sheet="branch" onClick={tapped}>
			<div className="sheet" role="dialog" aria-label="Branch">
				<h2 className="sheet-title">Branch</h2>
				<div className="sheet-rows">
					<ActionRows rows={branchSheetRows(worktree)} busy={false} onChoose={choose} />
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
