import { type RefObject, useEffect, useId, useRef, useState } from "react";
import { type ListedChop, findListedChop, listedChops } from "../../shared/chops";
import type { TerminalSession } from "../../shared/terminal";
import { runningAgents, waitsOnPerson } from "../agent-sessions";
import { PROMPT_WAITS_WARNING, describeNewAgentChoice } from "../chop-format";
import { repositoryPick } from "../store/state";
import { useAppState, useStore } from "../store/react";
import type { AppStore } from "../store/store";
import { AgentChoices } from "./AgentChoices";
import { estimateTerminalSize } from "./TerminalPanel";
import { type NewPromptAgent, newPromptAgent } from "./send-prompt-dialog-parts";
import { useDialogDismiss } from "./dialog-dismiss";

/** The radio value of the "new agent" choice; session ids never take this form. */
const NEW_AGENT = "\0new";

/**
 * Where a prompt chop goes, asked when the worktree has several running
 * agents, or only one that waits on the person: one of them, or a new agent,
 * the chop's or the default agent, the repository's or the first saved one found. Nothing is picked at
 * first, so Send needs a choice. The prompt is shown as it is listed, or as the person
 * edited it for this run in the chop search, which is then what is sent;
 * otherwise the main process sends the text it reads, never this one.
 */
export function SendPromptDialog({ request }: { request: SendPromptRequest }) {
	const store = useStore();
	const state = useAppState();
	const dialog = useRef<HTMLDialogElement>(null);
	const titleId = useId();
	const [picked, setPicked] = useState<string | null>(null);
	const sessions = runningAgents(state.terminals, request.worktree);
	const list = state.chops?.repository === request.repository ? state.chops.list : null;
	const chop = findListedChop(listedChops(list), request.chop);
	// The chop's agent, found or not, or the default agent: the repository's, or the first saved one found.
	const newAgent = newPromptAgent(state.preferences.agents, state.agentLocations, repositoryPick(state, request.repository), chop?.agent);
	const chosen = sessions.find(session => session.id === picked) ?? null;

	// A new agent that names none is the default one: look again for which agents are installed.
	useEffect(() => {
		void store.locateAgents();
	}, [store]);

	useShownModal(dialog);

	const send = () => sendPrompt(store, request, picked);

	const dismiss = useDialogDismiss(() => store.closeDialog());
	return (
		<dialog
			ref={dialog}
			className="dialog review-dialog"
			aria-labelledby={titleId}
			{...dismiss}
		>
			<div className="dialog-form">
				<header className="dialog-head">
					<h2 id={titleId} className="dialog-title">Send {request.chop}</h2>
				</header>
				<div className="dialog-fields">
					<AgentChoices sessions={sessions} picked={picked} onPick={setPicked} name="prompt-agent" legend="Send to" disabled={false}>
						{newAgentOption({ picked, setPicked, newAgent })}
					</AgentChoices>
					{promptWarning(chosen)}
					{promptPreview(request.text, chop)}
					<p className="dialog-note">The prompt goes as one paste, then Enter, so its line breaks do not send it early. An agent that is busy gets it as typed input.</p>
				</div>
				<footer className="dialog-foot">
					<div className="dialog-buttons">
						<button type="button" className="button quiet" onClick={() => store.closeDialog()}>Cancel</button>
						<button type="button" className="button primary" disabled={picked === null} onClick={send}>Send</button>
					</div>
				</footer>
			</div>
		</dialog>
	);
}

type SendPromptRequest = { repository: string; worktree: string; chop: string; text?: string };

/** Opens the dialog as a modal, and on closing gives the keyboard back to what opened it, when that is still there. */
function useShownModal(dialog: RefObject<HTMLDialogElement | null>): void {
	useEffect(() => {
		const element = dialog.current;
		const opener = document.activeElement;
		if (element && !element.open) element.showModal();
		return () => {
			element?.close();
			giveFocusBack(opener);
		};
	}, []);
}

/** Whether the keyboard is on nothing: no element, or the page itself. */
function focusLost(): boolean {
	return document.activeElement === null || document.activeElement === document.body;
}

/** Focuses what opened the dialog when the keyboard is on nothing and that is still on the page. */
function giveFocusBack(opener: Element | null): void {
	if (focusLost() && opener instanceof HTMLElement && opener.isConnected) opener.focus();
}

/** Closes the dialog and runs the chop for the picked session or a new agent. Nothing while none is picked. */
function sendPrompt(store: AppStore, request: SendPromptRequest, picked: string | null): void {
	if (picked === null) return;
	store.closeDialog();
	const target = picked === NEW_AGENT ? { session: null } : { session: picked };
	void store.runChop(request.repository, request.worktree, request.chop, estimateTerminalSize(document.getElementById("workspace-panel")), { target, ...(request.text === undefined ? {} : { text: request.text }) });
}

/** The "new agent" choice: disabled, saying why, when no new agent can start. */
function newAgentOption({ picked, setPicked, newAgent }: { picked: string | null; setPicked: (pick: string) => void; newAgent: NewPromptAgent }) {
	return (
		<label className="review-agent" title={newAgent.reason ?? undefined}>
			<input type="radio" name="prompt-agent" checked={picked === NEW_AGENT} disabled={newAgent.reason !== null} onChange={() => setPicked(NEW_AGENT)} />
			<span className="review-agent-name">{describeNewAgentChoice(newAgent.name)}</span>
			<span className="review-agent-state">{newAgent.reason ?? "Starts it here, then sends the prompt once it is ready"}</span>
		</label>
	);
}

function promptWarning(chosen: TerminalSession | null) {
	return chosen !== null && waitsOnPerson(chosen) && <p className="review-warning" role="alert">{PROMPT_WAITS_WARNING}</p>;
}

/** The prompt as the person edited it for this run, or else as listed. */
function promptPreview(text: string | undefined, chop: ListedChop | null) {
	return text !== undefined
		? <pre className="review-preview" tabIndex={0} aria-label="The prompt, as you edited it for this run">{text}</pre>
		: chop !== null && <pre className="review-preview" tabIndex={0} aria-label="The prompt, as listed">{chop.text}</pre>;
}
