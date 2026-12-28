import { type RefObject, useEffect, useRef } from "react";
import { CONFLICT_SIDES, FINISH_ACTIONS } from "../../shared/conflicts";
import { finishSheet, finishState, resolveSheet, sideLabel, type ConflictSheet } from "../../shared/conflict-sheets";
import type { FileChange } from "../../shared/file-changes";
import type { Worktree } from "../../shared/model";
import { describeConflictCommands } from "../changes-format";
import { CHOPS_PANEL_ID } from "../chops-panel-format";
import { useStore } from "../store/react";
import type { ChangesView, DialogRequest } from "../store/state";

/*
 * The Changes view's conflict actions, with Uncommitted only: Ours and Theirs
 * on a conflicted file's row, and Continue and Abort over the list. Each asks
 * first (./ConflictDialog.tsx). The words and commands are the phone's too
 * (../../shared/conflict-sheets.ts).
 */

/** Ours and Theirs, among a conflicted file's row actions. */
export function ConflictSideButtons({ view, path, file, waits, tabIndex, onFocus }: { view: ChangesView; path: string; file: FileChange; waits: boolean; tabIndex: number; onFocus: () => void }) {
	const store = useStore();
	return CONFLICT_SIDES.map(side => {
		const sheet = resolveSheet({ repository: view.repository, worktree: path }, view.operation, file, side);
		return (
			<button
				key={side}
				type="button"
				className="change-file-action"
				data-side={side}
				title={describeConflictCommands(sheet)}
				aria-label={`Keep ${side} in ${file.path}`}
				aria-description={sheet.blocker ?? undefined}
				aria-haspopup="dialog"
				aria-disabled={waits || sheet.blocker !== null || undefined}
				tabIndex={tabIndex}
				onFocus={onFocus}
				onClick={() => {
					if (!waits && sheet.blocker === null) store.openDialog({ kind: "conflict-action", repository: view.repository, worktree: view.worktree, sheet });
				}}
			>
				{sideLabel(side)}
			</button>
		);
	});
}

/** Over the list while a merge or rebase is in progress: where it stands, and Continue and Abort once no file is in conflict. */
export function ConflictBar({ view, worktree, waits }: { view: ChangesView & { files: readonly FileChange[] }; worktree: Worktree; waits: boolean }) {
	const store = useStore();
	// Every listed file, not what the filter shows: a hidden conflict is still one.
	const state = finishState(view, "in a terminal");
	if (state === null) return null;
	const { operation, text, ready } = state;
	const ask = (sheet: ConflictSheet) => {
		if (!waits) store.openDialog({ kind: "conflict-action", repository: view.repository, worktree: view.worktree, sheet });
	};
	return (
		<div className="changes-finish" data-operation={operation}>
			<p className="changes-finish-text" role="status">{text}</p>
			{ready && (
				<div className="changes-finish-actions">
					{FINISH_ACTIONS.map(action => <FinishButton key={action} sheet={finishSheet({ repository: view.repository, worktree: worktree.path }, operation, action)} primary={action === "continue"} waits={waits} onAsk={ask} />)}
				</div>
			)}
		</div>
	);
}

/** Continue or Abort, which asks first. */
function FinishButton({ sheet, primary, waits, onAsk }: { sheet: ConflictSheet; primary: boolean; waits: boolean; onAsk: (sheet: ConflictSheet) => void }) {
	return (
		<button
			type="button"
			className={primary ? "button primary" : "button quiet changes-abort"}
			data-action={sheet.name}
			title={describeConflictCommands(sheet)}
			aria-haspopup="dialog"
			aria-disabled={waits || undefined}
			onClick={() => onAsk(sheet)}
		>
			{primary ? "Continue" : "Abort"}
		</button>
	);
}

/**
 * A conflict action can take away the button that opened its dialog: a row
 * resolved, or the bar of a finished merge. With the keyboard left nowhere,
 * on the page's body, it goes to the list's tab stop, else Continue, else the
 * panel.
 */
export function focusAfterConflict(
	panel: Pick<ParentNode, "querySelector"> | null,
	page: { readonly activeElement: unknown; readonly body: unknown; getElementById(id: string): { focus(): void } | null },
): void {
	if (page.activeElement !== page.body) return;
	const next = panel?.querySelector<HTMLElement>('.change-file[tabindex="0"]')
		?? panel?.querySelector<HTMLElement>('[data-action="continue-operation"]')
		?? page.getElementById(CHOPS_PANEL_ID);
	next?.focus();
}

/** `focusAfterConflict` once a conflict dialog closed. */
export function useConflictFocus(dialog: DialogRequest | null, panel: RefObject<HTMLElement | null>): void {
	const asked = useRef(false);
	useEffect(() => {
		// After the dialog's own return of the keyboard and the list's, which run before this.
		if (asked.current && dialog === null) focusAfterConflict(panel.current, document);
		asked.current = dialog?.kind === "conflict-action";
	});
}
