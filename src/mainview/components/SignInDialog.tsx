import { createPortal } from "react-dom";
import { type SignInPlace, signInDialogWords } from "../sign-in-format";
import { OperationDialog } from "./OperationDialog";

const IDLE = { running: false, failure: null } as const;

/**
 * Sign in to an agent with its own login (issue 348): the exact command,
 * where it runs, and Run. It runs nothing itself: Run asks for the session,
 * and the main process starts that login only while it is still the one
 * shown. Put over the dialog it was opened from, which Escape leaves open.
 */
export function SignInDialog({ agent, login, place, onRun, onClose }: {
	/** The agent's name in Settings. */
	agent: string;
	/** The login as one line (`AgentSignIn.login`), exactly as it runs. */
	login: string;
	place: SignInPlace;
	onRun: () => void;
	onClose: () => void;
}) {
	const words = signInDialogWords(agent, place);
	return createPortal(
		<OperationDialog kind="sign-in" title={words.title} command={login} submission={IDLE} submitLabel="Run" runningLabel="Starting" failureTitle="The login did not start" onSubmit={onRun} onClose={onClose} className="sign-in-dialog">
			<p className="dialog-note">{words.lead}</p>
			<p className="field-hint">{words.note}</p>
		</OperationDialog>,
		document.body,
	);
}
