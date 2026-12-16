import { useState } from "react";
import type { TerminalSession } from "../../shared/terminal";
import { closeSessionNote, closeSessionTitle } from "../phone-format";
import { runTooSoon } from "../run-guard";

export interface CloseSheetProps {
	session: TerminalSession;
	/** The close is running: both buttons wait. */
	running: boolean;
	/** Why the last close failed, or null. The sheet stays so the person reads it. */
	problem: string | null;
	onClose: () => void;
	onCancel: () => void;
}

/**
 * A bottom sheet over the Sessions tab that asks before a running session is closed (issue 813). It is not an action
 * sheet: no Timber command runs, so none is shown. A press of Close session right after the sheet drew, such as the
 * rest of the tap on the x, does nothing, and a tap on the backdrop cancels unless the close is running.
 */
export function CloseSheet({ session, running, problem, onClose, onCancel }: CloseSheetProps) {
	const [drawnAt] = useState(() => performance.now());
	const title = closeSessionTitle(session);
	const close = () => {
		if (!runTooSoon(drawnAt, performance.now())) onClose();
	};
	return (
		<div className="sheet-backdrop" data-sheet="close-session" onClick={event => event.target === event.currentTarget && !running && onCancel()}>
			<div className="sheet" role="dialog" aria-label={title}>
				<h2 className="sheet-title">{title}</h2>
				<p className="sheet-note">{closeSessionNote(session)}</p>
				{problem !== null && <p className="repository-problem" role="alert" data-problem="close-session">{problem}</p>}
				<button type="button" className="button-second button-danger" data-action="close-session" disabled={running} onClick={close}>{running ? "Closing…" : "Close session"}</button>
				<button type="button" className="button-second" data-action="cancel" disabled={running} onClick={onCancel}>Cancel</button>
			</div>
		</div>
	);
}
