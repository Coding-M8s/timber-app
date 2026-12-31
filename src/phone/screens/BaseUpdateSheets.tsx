import { type MouseEvent, type ReactNode, useState } from "react";
import type { BranchSuggestion } from "../../shared/model";
import { type BaseEntry, initialOnto, savedBaseArgument } from "../../shared/rebase-command";
import type { RebaseRequest } from "../../shared/timber-rebase";
import { BUILT_ON_HINT, MERGE_BASE_FIELD, type TimberAnswer, builtOnBranch, describeMergeInstead, mergeTimberReason } from "../../mainview/merge-format";
import { BaseField } from "../../mainview/components/BaseField";
import { type ActionOutcome, type BaseUpdateSheet, rebaseSheet, rebaseTitle, runRebase, shownUpdateTitle } from "../action-plan";
import { mergeSheet, mergeTitle, runMerge } from "../merge-plan";
import { useReadOnce } from "../use-start-sources";
import { ActionSheet, type ShellState } from "./ActionSheet";
import { type SheetProps, useRun } from "./ActionSheets";

/**
 * The Rebase and Merge in sheets of the Branch sheet. Apart from ./ActionSheets.tsx, which the start sheet imports, so
 * that they load with the worktree's screen and not with the page's first load.
 */

/** A tap on a listed branch puts the phone's keyboard away: the field keeps it otherwise, over the command and Run. */
function dropKeyboard(event: MouseEvent): void {
	if ((event.target as Element).closest("[role=option]") !== null && document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

/** What the Rebase and Merge in sheets differ in. */
interface BaseUpdate {
	name: "rebase" | "merge";
	/** The base field's label. */
	field: string;
	/** The title for the worktree as it is now. */
	title: string;
	sheet: (onto: BaseEntry, branches: readonly BranchSuggestion[] | null | undefined) => BaseUpdateSheet;
	run: (request: RebaseRequest) => Promise<ActionOutcome>;
}

interface BaseUpdateProps extends SheetProps {
	onShell: () => void;
	shell?: ShellState | undefined;
}

/** The base field of the Rebase and Merge in sheets, over what it says of the base, and `children`, until the action is `done`. */
function BaseFields({ label, entry, onEntry, sheet, savedBase, off, done, children }: {
	label: string;
	entry: BaseEntry;
	onEntry: (entry: BaseEntry) => void;
	sheet: BaseUpdateSheet;
	savedBase: ReturnType<typeof savedBaseArgument>;
	off: boolean;
	done: boolean;
	children: ReactNode;
}) {
	return (
		<fieldset className="sheet-fields" data-field="onto" disabled={off} onClick={dropKeyboard}>
			<BaseField label={label} entry={entry} onEntry={onEntry} bases={sheet.bases} disabled={off} autoFocus={false} browse={{ savedBase }} />
			{!done && sheet.ontoNotes.map(note => <p key={note} className="sheet-note">{note}</p>)}
			{!done && children}
		</fieldset>
	);
}

/**
 * The Rebase and Merge in sheets: the desktop's base field with the same branches, starting as `initial`, and its notes,
 * then how it ended (issue 820). A conflict says what to do next. The worktree is read again under the open sheet: what
 * the field holds stays, and the title follows the branch until Run is pressed (see `shownUpdateTitle`).
 */
function BaseUpdateSheetView({ engine, repository, worktree, onChanged, onCancel, onRunning, onShell, shell, onChanges, update, initial, extra }: BaseUpdateProps & {
	update: BaseUpdate;
	initial: () => BaseEntry;
	onChanges?: (() => void) | undefined;
	/** Under the field's notes, such as the Rebase sheet's hint. Given what the field holds. */
	extra?: ((onto: BaseEntry, running: boolean) => ReactNode) | undefined;
}) {
	const { title: live } = update;
	const [atRun, setAtRun] = useState(live);
	const [onto, setOnto] = useState(initial);
	const branches = useReadOnce(true, () => engine.listBranches(repository.path), () => null);
	const sheet = update.sheet(onto, branches);
	const { running, outcome, run, clear } = useRun(onChanged, onRunning);
	const entered = (next: BaseEntry) => {
		setOnto(next);
		clear();
	};
	const start = () => {
		setAtRun(live);
		void run(() => update.run(sheet.request));
	};
	// Once it worked, the words about what it would do are over.
	const done = outcome?.tone === "done";
	const fields = (
		<BaseFields label={update.field} entry={onto} onEntry={entered} sheet={sheet} savedBase={savedBaseArgument(worktree.base)} off={running || done} done={done}>
			{extra?.(onto, running)}
		</BaseFields>
	);
	return <ActionSheet name={update.name} title={shownUpdateTitle(live, atRun, running, outcome)} notes={done ? [] : sheet.notes} fields={fields} command={sheet.command} blocker={sheet.blocker} outcome={outcome} running={running} onRun={start} onCancel={onCancel} onShell={onShell} shell={shell} onChanges={onChanges} />;
}

/**
 * The Rebase sheet, whose conflict offers a shell. While other worktrees are built on the branch and a merge can run, it
 * hints at Merge in, as the desktop's dialog does (issue 1629).
 */
export function RebaseSheet({ timber, onMergeInstead, ...props }: BaseUpdateProps & { timber: TimberAnswer; onMergeInstead: (entry: BaseEntry) => void }) {
	const { engine, repository, worktree } = props;
	const hinted = mergeTimberReason(timber) === null && builtOnBranch(repository, worktree);
	return (
		<BaseUpdateSheetView
			{...props}
			initial={() => initialOnto(worktree.base, repository.remotes)}
			update={{
				name: "rebase",
				field: "Onto",
				title: rebaseTitle(worktree),
				sheet: (onto, branches) => rebaseSheet(repository.path, worktree, onto, branches, repository.remotes),
				run: request => runRebase(engine, worktree, request, repository.remotes),
			}}
			extra={hinted ? (onto, running) => (
				<p className="sheet-note">
					{BUILT_ON_HINT} <button type="button" className="sync-button" data-action="merge-instead" disabled={running} onClick={() => onMergeInstead(onto)}>{describeMergeInstead(onto, repository.remotes)}</button>
				</p>
			) : undefined}
		/>
	);
}

/** The Merge in sheet (issue 1629). `entry` is what the Rebase sheet's hint gave it. A conflict leads to Changes, or a shell. */
export function MergeSheet({ timber, entry, onChanges, ...props }: BaseUpdateProps & { timber: TimberAnswer; entry: BaseEntry | null; onChanges: () => void }) {
	const { engine, repository, worktree } = props;
	return (
		<BaseUpdateSheetView
			{...props}
			onChanges={onChanges}
			initial={() => entry ?? initialOnto(worktree.base, repository.remotes)}
			update={{
				name: "merge",
				field: MERGE_BASE_FIELD,
				title: mergeTitle(worktree),
				sheet: (onto, branches) => mergeSheet(repository.path, worktree, onto, branches, repository.remotes, timber),
				run: request => runMerge(engine, worktree, request, repository.remotes),
			}}
		/>
	);
}
