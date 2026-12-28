import type { RunChopResult } from "../../shared/chops";
import type { Engine } from "../../shared/engine";
import { messageOf, notHeard } from "../../shared/error-message";
import type { Worktree } from "../../shared/model";
import type { OpenTerminalRequest, OpenTerminalResult, PasteResult, PromptDelivery, TerminalSession } from "../../shared/terminal";
import { reviewWaiting } from "../agent-sessions";
import { describePromptSent } from "../chop-format";
import { BEING_REMOVED_REASON } from "../done-format";
import type { PastedWords } from "../rebase-format";
import { describeReviewAgentStarted, describeReviewNotPasted, describeReviewSent, reviewAlreadyWaiting } from "../review-format";
import { chopRunProblem } from "./chop-run";
import { type AppState, type DialogRequest, isBeingRemoved, wakeAwaited, withTerminal } from "./state";

/*
 * The starts that carry words: a chop, run in a new session or sent into an
 * agent, and a new agent that pastes a review or rebase conflicts once it is
 * ready, with what may have been sent when an answer was lost. Part of the
 * terminal sessions module (./terminal-sessions.ts), which makes it and gives
 * it the turns and the late answers.
 */

/** What these starts ask of the engine. */
export type PromptedStartsEngine = Pick<Engine, "runChop" | "openTerminal" | "pasteTerminal">;

/** The parts of the app's state they read. */
export type PromptedStartsState = Pick<AppState, "terminals" | "removals" | "phoneRemovals" | "dialog" | "savedChips" | "settledChips" | "shownSessions" | "unseenSessions" | "waitingWakes">;

/** What the store gives them. */
export interface PromptedStartsHost {
	engine: PromptedStartsEngine;
	state(): PromptedStartsState;
	update(patch: Partial<AppState>): void;
	showToast(text: string, problem?: boolean): void;
	/** Show a session in its worktree, putting any board or dashboard away. */
	revealSession(id: string): void;
}

/** What a start came to: the session it opened, why it did not start, or null when the answer was dealt with. */
export type Started = { session: TerminalSession } | { message: string; command: string | null } | null;

/** The turns and late answers of the sessions module. */
export interface StartTurns {
	/** Whether a start is being answered in a worktree, named by its identity. */
	starting(worktreeId: string): boolean;
	/** Ask in the worktree's turn: it shows as starting meanwhile. */
	askInTurn(worktreeId: string, agent: string | null, ask: () => Promise<void>): Promise<void>;
	/** `askInTurn`, then show the session that started, or why it did not in the pane. */
	startInTurn(request: Pick<OpenTerminalRequest, "repository" | "worktree">, label: string, ask: () => Promise<Started>): Promise<unknown>;
	/** Ask what may start a session, and handle its answer while what went meanwhile is still known. */
	whileStarting<T>(ask: () => Promise<T>, handle: (answer: T) => void): Promise<T>;
	/** The session an answer brought, as heard of since, or null when it was closed or put to sleep before the answer. */
	startedSession(session: TerminalSession): TerminalSession | null;
}

/** A chop to start in a new session of a listed worktree. */
export interface ChopStart {
	repository: string;
	worktreeId: string;
	worktreePath: string;
	name: string;
	size: { cols: number; rows: number };
	approve?: string | undefined;
	text?: string | undefined;
}

/** A prompt chop to send into a running agent. */
export interface ChopSend extends ChopStart {
	session: string;
}

/** What is done with a new agent's paste once it went, or could not. */
interface PasteGiven {
	/** The toasts' words; a review's when not given. */
	words?: PastedWords | undefined;
	/** The agent pasted it: what it held is done with. */
	pasted?: (() => void) | undefined;
}

/** A new agent to start with text it pastes once ready. */
export interface PasteStart extends PasteGiven {
	repository: string;
	worktree: Worktree;
	agent: string;
	message: string;
	size: { cols: number; rows: number };
	/** The dialog that asked, closed once the agent started. */
	dialog: DialogRequest["kind"];
}

/**
 * A review's toasts, the words a new agent's paste has unless it was given
 * others. The main process's words do not say what is kept, which differs
 * by sender: a review's notes stay until it is pasted.
 */
const REVIEW_WORDS: PastedWords = { started: describeReviewAgentStarted, sent: describeReviewSent, notPasted: message => describeReviewNotPasted(`${message} The notes are kept.`) };

export function createPromptedStarts(host: PromptedStartsHost, turns: StartTurns) {
	const { engine } = host;
	const state = host.state;

	/**
	 * What each new agent started with a paste was given, by session, until it
	 * pasted it or did not. A reloaded window has none.
	 */
	const given = new Map<string, PasteGiven>();
	/**
	 * The worktrees whose new agent's answer is on its way: what it was given,
	 * and the sessions heard to have pasted or not meanwhile, settled once the
	 * answer comes.
	 */
	const pasting = new Map<string, { given: PasteGiven; heard: Set<string> }>();

	/** Ask whether to run a chop from the repository, never over a dialog the person opened meanwhile. */
	function askApproval(chop: ChopStart & { session?: string }, result: Extract<RunChopResult, { outcome: "needs-approval" }>, again: string): void {
		const dialog = state().dialog;
		if (dialog === null || dialog.kind === "palette") {
			host.update({ dialog: { kind: "approve-chop", repository: chop.repository, worktree: chop.worktreeId, chop: result.chop, path: result.path, ...(chop.session === undefined ? {} : { session: chop.session }), ...(chop.text === undefined ? {} : { text: chop.text }) } });
		} else host.showToast(`${chop.name} comes from the repository and needs your approval. ${again} once this dialog is closed.`, true);
	}

	function runChop(chop: ChopStart, session?: string): Promise<RunChopResult> {
		return engine.runChop({ repository: chop.repository, worktree: chop.worktreePath, chop: chop.name, ...chop.size, ...(session === undefined ? {} : { session }), ...(chop.approve === undefined ? {} : { approve: chop.approve }), ...(chop.text === undefined ? {} : { text: chop.text }) });
	}

	/** Start a chop's session and show it. Why it was not asked, or null: a chop does not wait for another session's turn. */
	async function startChop(chop: ChopStart): Promise<string | null> {
		if (turns.starting(chop.worktreeId)) return "another session is starting there. Run it again in a moment.";
		await turns.startInTurn({ repository: chop.repository, worktree: chop.worktreePath }, chop.name, async () => {
			const result = await runChop(chop);
			if (result.outcome === "opened") return { session: result.session };
			if (result.outcome === "needs-approval") askApproval(chop, result, "Run it again");
			// A run with no session never answers "sent".
			return result.outcome === "needs-approval" || result.outcome === "sent" ? null : chopRunProblem(result);
		});
		return null;
	}

	/** Send a prompt chop to a running agent session, which shows once it went. */
	async function sendChop(chop: ChopSend): Promise<void> {
		const ask = async (): Promise<RunChopResult | { outcome: "unheard"; error: unknown }> => {
			try {
				return await runChop(chop, chop.session);
			} catch (error) {
				return { outcome: "unheard", error };
			}
		};
		await turns.whileStarting(ask, result => {
			if (result.outcome === "unheard") return host.showToast(notHeard("back about the prompt", messageOf(result.error), ". It may have been sent: look at the agent before you send it again."), true);
			if (result.outcome === "sent") {
				const session = turns.startedSession(result.session);
				if (session) host.update({ terminals: withTerminal(state().terminals, session.id, session) });
				host.showToast(describePromptSent(chop.name, result.session.name));
				host.revealSession(result.session.id);
				return;
			}
			if (result.outcome === "needs-approval") return askApproval(chop, result, "Send it again");
			if (result.outcome !== "opened") host.showToast(`${chop.name} was not sent: ${result.message}`, true);
		});
	}

	/** Why no new agent with a paste can start in a worktree now, or null. */
	function whyNoPasteAgentNow(repository: string, worktree: Worktree): string | null {
		if (isBeingRemoved(state(), repository, worktree.path)) return BEING_REMOVED_REASON;
		if (turns.starting(worktree.id)) return "Another session is starting there. Send again in a moment.";
		const waiting = reviewWaiting(state().terminals, worktree.id);
		return waiting === null ? null : reviewAlreadyWaiting(waiting.name);
	}

	/** A new agent's paste went, or did not: do with what it was given what that calls for, and say so. */
	function settled(session: TerminalSession, held: PasteGiven | null): void {
		given.delete(session.id);
		const prompt = session.prompt;
		const words = held?.words ?? REVIEW_WORDS;
		if (prompt?.state === "sent") {
			held?.pasted?.();
			host.showToast(words.sent(session.name));
		} else if (prompt?.state === "not-sent") {
			host.showToast(words.notPasted(prompt.message), true);
		}
	}

	/** Show the new agent that started, and keep what it was given until it pasted or not. */
	function showPasteAgent(start: PasteStart, answered: TerminalSession): void {
		const closeDialog = state().dialog?.kind === start.dialog ? { dialog: null } : {};
		const session = turns.startedSession(answered);
		// One closed meanwhile stays gone, and has nothing left to settle; it did start, so the dialog closes.
		if (session === null) return host.update(closeDialog);
		pasting.get(start.worktree.id)?.heard.delete(session.id);
		// A sleeping chip chosen meanwhile keeps the view while it waits to start (issue 1400).
		const awaited = wakeAwaited(state(), start.worktree.id);
		host.update({
			terminals: withTerminal(state().terminals, session.id, session),
			...(awaited ? {} : { unseenSessions: state().unseenSessions.filter(id => id !== session.id) }),
			...closeDialog,
		});
		if (!awaited) host.revealSession(session.id);
		if (session.prompt?.state !== "pending") return settled(session, start);
		given.set(session.id, start);
		host.showToast((start.words ?? REVIEW_WORDS).started(session.name));
	}

	/** The answer that started an agent with a paste came, or was lost. */
	function pasteStartEnded(worktreeId: string): void {
		const ended = pasting.get(worktreeId);
		pasting.delete(worktreeId);
		// The answer was lost, but the agent was heard: settle what it did with what it was given.
		for (const id of ended?.heard ?? []) {
			const session = state().terminals.find(candidate => candidate.id === id);
			if (session) settled(session, ended!.given);
		}
	}

	/** Start a new agent with text to paste once it is ready, and show it. Why it did not start, or null. */
	async function startPasteAgent(start: PasteStart): Promise<string | null> {
		// Asked again here: a backup may have taken a while since the dialog's check.
		let problem = whyNoPasteAgentNow(start.repository, start.worktree);
		if (problem !== null) return problem;
		const worktreeId = start.worktree.id;
		pasting.set(worktreeId, { given: start, heard: new Set() });
		try {
			await turns.askInTurn(worktreeId, start.agent, async () => {
				let result: OpenTerminalResult;
				try {
					result = await engine.openTerminal({ repository: start.repository, worktree: start.worktree.path, ...start.size, agent: start.agent, review: start.message });
				} catch (error) {
					problem = notHeard("back about the new agent", messageOf(error), ". It may have started: look at the worktree's sessions before you send the review again.");
					return;
				}
				if (result.outcome === "opened") showPasteAgent(start, result.session);
				else problem = result.message;
			});
		} finally {
			pasteStartEnded(worktreeId);
		}
		return problem;
	}

	/** Paste into a running agent, with no Enter. A lost answer says it may have been pasted, so it is not sent twice without a look. */
	async function pasteInto(sessionId: string, message: string): Promise<PasteResult> {
		try {
			return await engine.pasteTerminal(sessionId, message);
		} catch (error) {
			return { outcome: "gone", message: notHeard("back about the paste", messageOf(error), ". It may have been pasted: look at the agent before you send it again.") };
		}
	}

	/** A new agent's prompt went, or could not. */
	function promptWent(session: TerminalSession, prompt: Exclude<PromptDelivery, { state: "pending" }>): void {
		// A new agent's paste: settled here, or, while the answer that started it is on its way, once it comes.
		if (prompt.what === "review") {
			const held = given.get(session.id) ?? null;
			const starting = pasting.get(session.worktree);
			if (held !== null || starting === undefined) settled(session, held);
			else starting.heard.add(session.id);
		} else if (prompt.state === "sent") host.showToast(describePromptSent(null, session.name));
		else host.showToast(`The prompt was not sent: ${prompt.message}`, true);
	}

	/** A session that ended takes what it was given with it. */
	function forget(id: string): void {
		given.delete(id);
		for (const starting of pasting.values()) starting.heard.delete(id);
	}

	return { startChop, sendChop, whyNoPasteAgentNow, startPasteAgent, pasteInto, promptWent, forget };
}
