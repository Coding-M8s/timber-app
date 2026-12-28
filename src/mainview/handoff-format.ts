import type { AgentSetting } from "../shared/agent";
import { type AgentLocation, type MissingPick, type NoDefaultAgent, type RepositoryPick, defaultAgent, describeMissingPick, whyNoDefaultAgent } from "../shared/agent-lookup";
import { commandStyle } from "../shared/command-style";
import type { WorktreeHandoff } from "../shared/handoff";
import { powershellString } from "../shared/powershell-line";
import { displayText } from "../shared/timber-record";
import type { WorkflowList } from "../shared/workflows";
import type { SessionAgent } from "./store/state";

/**
 * What the window does with a worktree `timber new` handed over from one of
 * its terminals, with or without the setup Timber left to it, and what it
 * says when it cannot. Pure, so it is tested
 * without a window.
 */

/** The session a handoff opens: an agent (the default agent, or the named workflow's own), or a terminal, with the toast that says why when it replaces the agent. */
export type HandoffSession = { kind: "agent"; agent: SessionAgent } | { kind: "terminal"; toast: string | null };

/** What the store starts for a handoff: a plain shell, or the sessions `startSessionsIn` runs in turn. */
export type HandoffOpening = { kind: "shell" } | { kind: "sessions"; sessions: { setup: boolean; workflow?: string; agent: SessionAgent | null; shell: boolean } };

/**
 * The session to open when Timber wanted its agent, else a terminal. The
 * default agent (`defaultAgent`: the one the repository names, `pick`, or the
 * first saved agent found) starts, unless the record names a workflow that
 * `workflows`, Timber's list read beside the handoff, says sets its own
 * agent command: then a workflow session starts, with the default agent as
 * its fallback when there is one, as the New worktree dialog asks. The main
 * process reads the workflow again when it starts. A workflow that sets no
 * agent, turns it off (Timber's `--agent` overrode that), is not listed, or
 * a list that could not be read, leaves the default agent. A terminal that
 * opens in place of the agent Timber wanted comes with the toast that says
 * why; one Timber asked for comes with none.
 */
export function handoffSession(handoff: WorktreeHandoff, agents: readonly AgentSetting[], locations: readonly AgentLocation[] | null, pick: RepositoryPick, workflows: WorkflowList | null = null): HandoffSession {
	if (!handoff.agent) return { kind: "terminal", toast: null };
	const agent = defaultAgent(agents, locations, pick);
	const { workflow } = handoff;
	if (workflow !== undefined && setsAgentCommand(workflows, workflow)) {
		return { kind: "agent", agent: { kind: "workflow", workflow, ...(agent === null ? {} : { agent: agent.name }) } };
	}
	return agent === null ? { kind: "terminal", toast: handoffNoAgent(whyNoDefaultAgent(agents, locations, pick)) } : { kind: "agent", agent: { kind: "saved", name: agent.name } };
}

/** Whether Timber's list says the workflow starts an agent command of its own. */
function setsAgentCommand(workflows: WorkflowList | null, name: string): boolean {
	return workflows?.ok === true && workflows.workflows.some(workflow => workflow.name === name && workflow.agent.kind === "command");
}

/**
 * What opens for a handoff, given its session: with the setup Timber left to
 * the app, the Setup session (with its workflow) first, then the agent or a
 * shell, as `startSessionsIn` runs them in turn; without it, the agent alone
 * through `startSessionsIn`, or a plain shell as before.
 */
export function handoffSessions(handoff: WorktreeHandoff, session: HandoffSession): HandoffOpening {
	const agent: SessionAgent | null = session.kind === "agent" ? session.agent : null;
	if (handoff.setup) {
		const { workflow } = handoff.setup;
		return { kind: "sessions", sessions: { setup: true, ...(workflow === null ? {} : { workflow }), agent, shell: agent === null } };
	}
	return agent === null ? { kind: "shell" } : { kind: "sessions", sessions: { setup: false, agent, shell: false } };
}

/** The toast for a handoff from an agent's session (issue 1475), which left the view where it was: what was made. The agent that starts there is said after it. */
export function describeHandoffInBackground(worktree: string): string {
	return `An agent made ${displayText(worktree)} with timber new. It is in the sidebar.`;
}

/** A path from the record, quoted for the desktop's shell as Timber prints its retry commands. */
function quoted(path: string): string {
	return commandStyle() === "powershell" ? powershellString(path) : `'${path.replaceAll("'", "'\\''")}'`;
}

/** The worktree is not in the list, so there is no pane to open it in, nor to run the setup Timber left to the app: what to run, as Timber words its own retry. */
export function describeHandoffNotListed(handoff: WorktreeHandoff): string {
	const where = displayText(handoff.worktree);
	const path = displayText(quoted(handoff.worktree));
	const setup = handoff.setup ? `--setup${handoff.setup.workflow === null ? "" : ` --workflow ${displayText(handoff.setup.workflow)}`}` : null;
	// Without --setup, `timber open --workflow` runs no setup scripts again: it only starts that workflow's agent.
	const workflow = handoff.workflow === undefined ? "" : `--workflow ${displayText(handoff.workflow)} `;
	let then: string;
	// One command for both, so setup runs before the agent starts.
	if (handoff.agent) then = setup === null
		? ` Add its repository, then start the agent with: timber open ${workflow}--agent --no-editor -- ${path}`
		: ` Setup has not run. Add its repository, then run setup and start the agent with: timber open ${setup} --agent --no-editor -- ${path}`;
	else then = setup === null
		? " Add its repository to open it here."
		: ` Setup has not run. Add its repository, then run it with: timber open ${setup} --no-editor -- ${path}`;
	return `timber new made ${where}, but it is not in the list, so no session opened.${then}`;
}

/** Timber wanted its agent, and there is no default agent to start, so a terminal opened instead: why, by the reason. */
export const HANDOFF_NO_AGENT: Readonly<Record<Exclude<NoDefaultAgent, MissingPick>, string>> = {
	"none-saved": "timber new asked for an agent, but none is saved in Settings, Agents, so a terminal opened instead.",
	"none-found": "timber new asked for an agent, but none of the agents in Settings, Agents was found, so a terminal opened instead. Settings, Agents says why for each.",
	"not-known": "timber new asked for an agent, but the app could not find out which agents are installed, so a terminal opened instead.",
};

/** The toast for a terminal opened in place of the agent: why, and, for a repository's default agent that cannot start, which one it is. */
export function handoffNoAgent(why: NoDefaultAgent): string {
	if (typeof why !== "object") return HANDOFF_NO_AGENT[why];
	return `timber new asked for an agent, but ${describeMissingPick(why)}, so a terminal opened instead.${why.state === "not-saved" ? "" : " Settings, Agents says why."}`;
}
