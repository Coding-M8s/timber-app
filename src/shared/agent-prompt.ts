import type { ProgramStatus } from "./program-status";

/**
 * When an agent started for a prompt chop, or with a review to paste, is
 * ready for that text. Pure, so
 * the rule can be tested without a pseudo terminal; the main process acts on
 * it in ../bun/terminals.ts.
 *
 * - An agent that asked whether the terminal reads the Program Status
 *   Protocol (it probed, see ./program-status.ts) says when it is ready: it
 *   gets the prompt once its root record is `idle`. While it is `blocked`,
 *   such as on Claude Code's "trust this folder" question, or `working`, it
 *   waits, so an Enter never answers a question meant for the person.
 *   OpenCode's `done` counts as `idle`: it is its own `idle` after a turn.
 *   An agent that probes but reports nothing until its first input (Amp,
 *   `silentUntilInput` in the registry) is treated as one that never
 *   probed until it has reported once, so a first-run or sign-in screen
 *   with bracketed paste on gets the prompt, as for one that never probed.
 * - An agent that never probed gets it once it turned bracketed paste on,
 *   which is when it draws its input, and its output then stayed quiet for
 *   `PROMPT_QUIET_MILLISECONDS`, or, for one that keeps redrawing, such as
 *   a spinner or a clock, once bracketed paste was on for
 *   `PROMPT_BUSY_MILLISECONDS`. The app never reads what an agent prints,
 *   so it cannot tell that first prompt from a first-run screen that also
 *   takes Enter, such as a sign-in or GitHub Copilot CLI's question whether
 *   to trust the folder, where it reports `idle`.
 */

/** How long an agent that never probed must stay quiet, with bracketed paste on, before it gets the prompt. */
export const PROMPT_QUIET_MILLISECONDS = 500;
/** How long bracketed paste must be on, for an agent that never probed and never goes quiet, before it gets the prompt anyway. */
export const PROMPT_BUSY_MILLISECONDS = 5000;
/**
 * The longest a new agent gets to be ready before its prompt is dropped. Long
 * enough for the person to answer a first-run question, such as whether to
 * trust the folder.
 */
export const PROMPT_WAIT_MILLISECONDS = 120_000;
/** The pause between the paste and the Enter that submits it, so the agent reads the paste whole first. */
export const PROMPT_ENTER_MILLISECONDS = 100;

export interface PromptReadiness {
	/** Whether the agent probed for the Program Status Protocol. */
	probed: boolean;
	/** Its root record now, or null. */
	status: ProgramStatus | null;
	/** Whether the agent probes but reports nothing until its first input (`silentUntilInput`). Absent for any other. */
	silentUntilInput?: boolean;
	/** Whether it asked for bracketed paste. */
	pasteOn: boolean;
	/** How long its output has been quiet. */
	quietMilliseconds: number;
	/** How long bracketed paste has been on, 0 while it is off. */
	pasteOnMilliseconds: number;
}

/**
 * Whether the agent is ready only by what it reports: it probed, and it is not
 * a `silentUntilInput` agent that has reported nothing yet. Otherwise its
 * bracketed paste and quiet decide.
 */
export function waitsForReport(agent: Pick<PromptReadiness, "probed" | "silentUntilInput" | "status">): boolean {
	return agent.probed && !(agent.silentUntilInput === true && agent.status === null);
}

/** Whether a new agent is ready for its prompt (see above). */
export function isReadyForPrompt(agent: PromptReadiness, quietNeeded = PROMPT_QUIET_MILLISECONDS, busyNeeded = PROMPT_BUSY_MILLISECONDS): boolean {
	if (waitsForReport(agent)) return agent.status?.state === "idle" || (agent.status?.state === "done" && agent.status.app === "opencode");
	return agent.pasteOn && (agent.quietMilliseconds >= quietNeeded || agent.pasteOnMilliseconds >= busyNeeded);
}

/** Why text does not go to an agent still waiting to be ready for the prompt or review it was started with. */
export const PROMPT_STILL_STARTING = "The agent is still starting, and has not had the text it was started with yet. Wait until it is ready, then send this again.";

/**
 * Which text a new agent waits for: a prompt chop's or a bot's, or a review,
 * decisions, or rebase conflicts, which are pasted with no Enter, or the
 * orchestrator's prompt (issue 1229) or a quick fix's brief (issue 1233),
 * sent as a chop's is.
 */
export type DeliveredText = "prompt" | "review" | "orchestrator" | "brief";

/** Why a new agent's prompt or review was not sent: it was not ready in time. */
export function promptNotReadyMessage(agent: string, milliseconds: number, what: DeliveredText = "prompt"): string {
	const seconds = Math.round(milliseconds / 1000);
	// A review, decisions, or rebase conflicts (issue 779), pasted with no Enter: what is kept is the sender's to say.
	if (what === "review") return `${agent} was not ready for the text within ${seconds} seconds, so it was not pasted. Send it again.`;
	if (what === "brief") return `${agent} was not ready for the brief within ${seconds} seconds, so it was not sent. Copy it from the worker's card on the Orchestration board and paste it.`;
	if (what === "orchestrator") return `${agent} was not ready for the prompt within ${seconds} seconds, so it was not sent. Press Plan on the Orchestration board to send it.`;
	return `${agent} was not ready for the prompt within ${seconds} seconds, so it was not sent. Run the chop again, or copy the prompt from Settings, Chops.`;
}

/** Why a new agent's prompt or review was not sent: it ended first. */
export function promptEndedMessage(agent: string, what: DeliveredText = "prompt"): string {
	return what === "review"
		? `${agent} ended before it was ready for the text, so it was not pasted.`
		: `${agent} ended before it was ready for the prompt, so it was not sent.`;
}

/** Why a new agent's prompt was typed and not sent: it asked something before Enter. */
export function promptAskedMessage(agent: string): string {
	return `${agent} asked a question before Timber pressed Enter, so the text is in its input and not sent.`;
}

/** Why it was not sent to an agent the session host kept: the app quit before the agent was ready. */
export function promptQuitMessage(agent: string): string {
	return `Timber closed before ${agent} was ready for its text, so it was not sent.`;
}
