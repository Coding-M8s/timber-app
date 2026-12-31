import { useEffect, useRef, useState } from "react";
import type { Repository } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { TerminalSession } from "../../shared/terminal";
import { REMOVE_NOTE, removeProblem, removeTitle, removeWarning, runningCount } from "../repository-words";
import { runTooSoon } from "../run-guard";
import { useBackCloses } from "../use-back-closes";

/** Remove the repository once: whether it runs, why it did not remove, and the press that starts it. Removed closes the sheet. */
function useRemove(engine: PhoneEngine, path: string, onClose: () => void) {
	const [busy, setBusy] = useState(false);
	const [problem, setProblem] = useState<string | null>(null);
	// The repository may leave the list, which takes this sheet away, before the answer comes: by then `onClose` would close another thing's sheet.
	const shown = useRef(true);
	useEffect(() => {
		shown.current = true;
		return () => {
			shown.current = false;
		};
	}, []);
	const remove = async () => {
		if (busy) return;
		setBusy(true);
		setProblem(null);
		const words = await engine.removeRepository(path).then(removeProblem, (error: unknown) => error instanceof Error ? error.message : String(error));
		if (!shown.current) return;
		if (words === null) return onClose();
		setProblem(words);
		setBusy(false);
	};
	return { busy, problem, remove };
}

export interface RemoveRepositoryHostProps {
	engine: PhoneEngine;
	/** The repository whose sheet is open, as the list has it now. The sheet goes away with it when it leaves the list (see ../use-list-press.ts). */
	repository: Repository;
	sessions: readonly TerminalSession[];
	onClose: () => void;
}

/** The confirm sheet in place of a repository's sheet (issue 914). The back gesture closes it unless the removal runs. */
export function RemoveRepositoryHost({ engine, repository, sessions, onClose }: RemoveRepositoryHostProps) {
	const { busy, problem, remove } = useRemove(engine, repository.path, onClose);
	useBackCloses(true, () => {
		if (busy) return false;
		onClose();
		return true;
	});
	return <RemoveConfirmSheet repository={repository} count={runningCount(sessions, repository.path)} running={busy} problem={problem} onRemove={() => void remove()} onCancel={onClose} />;
}

export interface RemoveConfirmSheetProps {
	repository: Repository;
	/** How many sessions run in the repository. */
	count: number;
	/** The removal is running: both buttons wait. */
	running: boolean;
	/** Why the last removal did not remove, or null. The sheet stays so the person reads it. */
	problem: string | null;
	onRemove: () => void;
	onCancel: () => void;
}

/**
 * Asks before a repository is forgotten (issue 914), as CloseSheet does for a session: a press of Remove right after the
 * sheet drew does nothing, and a tap on the backdrop cancels unless the removal runs. No Timber command runs, so none is shown.
 */
export function RemoveConfirmSheet({ repository, count, running, problem, onRemove, onCancel }: RemoveConfirmSheetProps) {
	const [drawnAt] = useState(() => performance.now());
	const sheet = useRef<HTMLDivElement>(null);
	// The focus goes in, to the sheet itself, as it did for the sheet this one takes the place of.
	useEffect(() => sheet.current?.focus(), []);
	const title = removeTitle(repository.name);
	const warning = removeWarning(count);
	const remove = () => {
		if (!runTooSoon(drawnAt, performance.now())) onRemove();
	};
	return (
		<div className="sheet-backdrop" data-sheet="remove-repository" onClick={event => event.target === event.currentTarget && !running && onCancel()}>
			<div ref={sheet} className="sheet" role="dialog" aria-modal="true" tabIndex={-1} aria-label={title}>
				<h2 className="sheet-title">{title}</h2>
				<p className="sheet-note mono host-path" data-repository-path="true">{repository.path}</p>
				<p className="sheet-note">{REMOVE_NOTE}</p>
				{warning !== null && <p className="sheet-note sheet-warning" role="alert" data-warning="sessions">{warning}</p>}
				{problem !== null && <p className="repository-problem" role="alert" data-problem="remove-repository">{problem}</p>}
				<button type="button" className="button-second button-danger" data-action="remove" disabled={running} onClick={remove}>{running ? "Removing…" : "Remove repository"}</button>
				<button type="button" className="button-second" data-action="cancel" disabled={running} onClick={onCancel}>Cancel</button>
			</div>
		</div>
	);
}
