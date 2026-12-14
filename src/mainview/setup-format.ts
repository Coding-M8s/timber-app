import { requestedWorkflowAgentLabel } from "./agent-format";
import type { TerminalSession } from "../shared/terminal";
import type { SessionAgent } from "./store/state";

/**
 * Words about a worktree's setup session and an agent that waits for it
 * (`wait_for_setup`, issue 527), and about Run setup. Pure, so they can be
 * tested without a window.
 */

/** What an agent session is called in a sentence: a saved agent by its name, also one picked over a workflow's, and a workflow's agent by its workflow. */
export function sessionAgentLabel(agent: SessionAgent): string {
	if (agent.kind === "saved") return agent.name;
	return requestedWorkflowAgentLabel(agent);
}

/**
 * Why an agent that waits for setup does not start, as the end of a
 * sentence, or null when setup succeeded. `ended` is the setup session's exit
 * code, null when it was closed or a signal stopped it, and undefined when it
 * did not start.
 */
export function setupWaitReason(ended: number | null | undefined): string | null {
	if (ended === 0) return null;
	if (ended === undefined) return "setup did not start";
	if (ended === null) return "setup was closed or stopped before it finished";
	return `setup ended with exit code ${ended}`;
}

/**
 * How a setup session stands, as `setupWaitReason` reads it: its exit code
 * once setup ended, null when a signal stopped it, and undefined while setup
 * runs. Setup that went on as a shell (`endedSetup`, issue 885) ended, and
 * how it did wins over how that shell later exits. A session that is gone
 * is each caller's to read.
 */
export function setupExitOf(session: Pick<TerminalSession, "state"> & Partial<Pick<TerminalSession, "endedSetup">>): number | null | undefined {
	if (session.endedSetup !== undefined) return session.endedSetup.exitCode;
	return session.state.kind === "exited" ? session.state.exitCode : undefined;
}

/** The toast while an agent waits for setup, so a setup that takes long, or waits for input, does not leave the person guessing. */
export function describeAgentWaiting(agent: string, worktree: string): string {
	const name = `${agent.charAt(0).toUpperCase()}${agent.slice(1)}`;
	return `${name} starts in ${worktree} once setup succeeds, as Timber's wait_for_setup asks. Setup runs in the Setup terminal.`;
}

/** The toast when an agent that waits for setup does not start, with what to do next. */
export function describeAgentHeldBack(agent: string, worktree: string, reason: string): string {
	const name = `${agent.charAt(0).toUpperCase()}${agent.slice(1)}`;
	return `${name} did not start in ${worktree}: ${reason}, and Timber's agent settings say wait_for_setup. Fix setup and choose Run setup in the worktree's menu, then start the agent from the + menu.`;
}

/**
 * The toast when a session Start work started in the background, with the
 * board left open (issue 701), did not start: its pane, which says why, is
 * not on screen.
 */
export function describeNotStartedInBackground(session: string, worktree: string): string {
	const name = `${session.charAt(0).toUpperCase()}${session.slice(1)}`;
	return `${name} did not start in ${worktree}. Open the worktree to see why.`;
}

/**
 * The footer line for an agent that starts with setup in a new worktree.
 * `where` is "in the new worktree" or "in it, if this creates a worktree".
 * `waits` is what Timber's settings say (`waitsForSetup`), or null while
 * they are not read, and then both ways are said.
 */
export function agentAfterSetupNote(agent: string, where: string, waits: boolean | null): string {
	if (waits === true) return `And starts ${agent} ${where} once setup succeeds, as wait_for_setup asks:`;
	if (waits === false) return `And starts ${agent} ${where}, without waiting for setup:`;
	return `And starts ${agent} ${where}, beside setup, or once setup succeeds if Timber's agent settings say wait_for_setup:`;
}

/** Run setup's label, in a worktree's menu and the palette. */
export const RUN_SETUP_LABEL = "Run setup";

/** Why Run setup is off for a worktree whose folder is missing. */
export const RUN_SETUP_FOLDER_MISSING = "The worktree's folder is missing.";

/** The Run setup dialog's title. */
export function describeRunSetupTitle(worktree: string): string {
	return `Run setup in ${worktree}`;
}

/** What Run setup does, above its command. */
export const RUN_SETUP_NOTE = "Runs this worktree's setup scripts (the post_create hooks of Timber's settings) again, in a terminal of its own in the worktree. Nothing else starts. Scripts that are not safe to run twice may fail or change files.";

/** The palette entry's hint. */
export function runSetupHint(worktree: string): string {
	return `Opens Run setup for ${worktree}, which shows the Timber command before it runs.`;
}
