import type { AgentSetting } from "../../shared/agent";
import { PASTE_TEXT_LIMIT, type TerminalSession } from "../../shared/terminal";
import { promptTarget } from "../agent-sessions";

/** The radio value of the "new agent" choice; session ids never take this form. */
export const NEW_AGENT = "\0new";

/**
 * What the Send review dialog picks at first, as for a prompt chop
 * (`promptTarget`): the only running agent that does not wait on the person,
 * the new agent when none runs and there is one to start, or nothing.
 */
export function firstReviewPick(sessions: readonly TerminalSession[], worktree: string, newAgent: AgentSetting | null): string | null {
	const target = promptTarget(sessions, worktree);
	return target.kind === "session" ? target.session : target.kind === "new" && newAgent !== null ? NEW_AGENT : null;
}

/** What the Send review dialog can do with what is picked and the message. */
export interface ReviewSendLook {
	/** The running agent picked, or null for none or the new one. */
	chosen: TerminalSession | null;
	/** Send starts the new agent: it is picked, there is one, and no review waits for one already. */
	startsNew: boolean;
	/** There is somewhere to send to at all: a running agent, or a new one. */
	canSend: boolean;
	/** The message is too long to paste. */
	tooLong: boolean;
	/** Send would do something, unless a send is going already. */
	sendable: boolean;
}

/** Pure, so the dialog's choices can be tested without a window. */
export function reviewSendLook({ sessions, picked, newAgent, waiting, message }: {
	sessions: readonly TerminalSession[];
	picked: string | null;
	newAgent: AgentSetting | null;
	waiting: TerminalSession | null;
	message: string | null;
}): ReviewSendLook {
	const chosen = sessions.find(session => session.id === picked) ?? null;
	const startsNew = picked === NEW_AGENT && newAgent !== null && waiting === null;
	const tooLong = message !== null && message.length > PASTE_TEXT_LIMIT;
	return {
		chosen,
		startsNew,
		canSend: sessions.length > 0 || newAgent !== null,
		tooLong,
		sendable: (chosen !== null || startsNew) && message !== null && !tooLong,
	};
}
