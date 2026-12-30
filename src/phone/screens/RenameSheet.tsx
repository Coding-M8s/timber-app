import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { messageOf } from "../../shared/error-message";
import type { PhoneEngine } from "../../shared/phone/methods";
import { SESSION_NAME_LIMIT, type TerminalSession, cleanSessionName } from "../../shared/terminal";
import { isWriteUnknown } from "../socket-engine";
import { useBackCloses } from "../use-back-closes";
import { useKeyboardInset } from "../use-keyboard-inset";

/** Why Save is off without a name. */
const EMPTY_NAME = "A name cannot be empty.";

/** Why Save is off while the phone has no connection. */
const RENAME_OFF = "Not connected to Timber, so the name cannot be saved.";

/** What the sheet says of a save that failed. One that was sent and got no answer may have run, so it is not said to be lost. */
export function renameProblem(message: string): string {
	return isWriteUnknown(message) ? `The name may not have been saved. ${message}` : `The name was not saved: ${message}`;
}

/** The name Save sends for what was typed, or null when there is nothing to send: nothing is left of it, or it is `opened`, the name the sheet opened with. */
export function nameToSave(draft: string, opened: string | null): string | null {
	const clean = cleanSessionName(draft);
	return clean === opened ? null : clean;
}

interface RenameSheetProps {
	engine: Pick<PhoneEngine, "renameTerminal">;
	session: TerminalSession;
	connected: boolean;
	onClose: () => void;
}

/**
 * The rename sheet of a screen: what opens it for a session, and the sheet, drawn while that session is in `sessions`, so
 * it goes when the session leaves them.
 */
export function useRenameSheet(engine: RenameSheetProps["engine"], sessions: readonly TerminalSession[], connected: boolean): { open: (id: string) => void; sheet: ReactNode } {
	const [renaming, setRenaming] = useState<string | null>(null);
	const session = sessions.find(each => each.id === renaming);
	return {
		open: setRenaming,
		sheet: session === undefined ? null : <RenameSheet engine={engine} session={session} connected={connected} onClose={() => setRenaming(null)} />,
	};
}

/** The sheet's save: the name sent, whether it runs, and why it failed. It closes the sheet once the name is saved, also when only the session's own change says so. */
function useRenameSave({ engine, session, connected, onClose }: RenameSheetProps) {
	// The name the sheet opened with, until a save is sent: after one that may have run, that name is sent as any other.
	const [opened, setOpened] = useState<string | null>(session.name);
	const [draft, setDraft] = useState(session.name);
	const [sent, setSent] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);
	const [problem, setProblem] = useState<string | null>(null);
	const drawn = useRef(true);
	useEffect(() => {
		drawn.current = true;
		return () => void (drawn.current = false);
	}, []);
	// The answer may be lost after the desktop saved it: the session's new name says so.
	useEffect(() => {
		// Not once something else is typed: that stays for the person to save.
		if (sent !== null && session.name === sent && cleanSessionName(draft) === sent) onClose();
	}, [session.name, sent]);
	const save = async (send: string) => {
		setSent(send);
		setOpened(null);
		setSaving(true);
		setProblem(null);
		const failed = await engine.renameTerminal(session.id, send)
			.then(renamed => renamed === null ? "The name was not saved: that session is not there any more." : null, error => renameProblem(messageOf(error)));
		if (!drawn.current) return;
		setSaving(false);
		if (failed === null) onClose();
		else setProblem(failed);
	};
	const why = cleanSessionName(draft) === null ? EMPTY_NAME : connected ? null : RENAME_OFF;
	const submit = (event: FormEvent) => {
		event.preventDefault();
		// Enter submits too, so the button being off is not enough.
		if (saving || why !== null) return;
		const send = nameToSave(draft, opened);
		if (send === null) onClose();
		else void save(send);
	};
	return { draft, setDraft, saving, problem, why, submit };
}

/**
 * A bottom sheet that gives a session another name (issue 1493), over the Sessions tab and the Terminal screen. No
 * Timber command runs, so none is shown. It stays with the reason when the name was not saved.
 */
export function RenameSheet(props: RenameSheetProps) {
	const { onClose } = props;
	const { draft, setDraft, saving, problem, why, submit } = useRenameSave(props);
	const keyboard = useKeyboardInset();
	useBackCloses(true, () => {
		if (saving) return false;
		onClose();
		return true;
	});
	return (
		<div className="sheet-backdrop" data-sheet="rename-session" style={{ paddingBottom: keyboard }} onClick={event => event.target === event.currentTarget && !saving && onClose()}>
			<form className="sheet" role="dialog" aria-label="Rename session" style={keyboard > 0 ? { maxHeight: `calc(100dvh - 12px - ${keyboard}px)` } : undefined} onSubmit={submit}>
				<h2 className="sheet-title">Rename session</h2>
				<input
					className="sheet-input rename-input"
					name="session-name"
					aria-label="Session name"
					autoFocus
					autoCapitalize="off"
					autoCorrect="off"
					autoComplete="off"
					spellCheck={false}
					enterKeyHint="done"
					maxLength={SESSION_NAME_LIMIT}
					value={draft}
					onFocus={event => event.target.select()}
					onChange={event => setDraft(event.target.value)}
				/>
				{why !== null && <p className="commit-blocker" data-blocker="rename">{why}</p>}
				{problem !== null && <p className="repository-problem" role="alert" data-problem="rename">{problem}</p>}
				<button type="submit" className="button-main" data-action="rename" disabled={saving || why !== null}>{saving ? "Saving…" : "Save"}</button>
				<button type="button" className="button-second" data-action="cancel" disabled={saving} onClick={onClose}>Cancel</button>
			</form>
		</div>
	);
}
