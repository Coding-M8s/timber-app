/**
 * What a request to open a terminal session may start, for the main process
 * (../bun/terminals.ts) and the mock engine
 * (../mainview/engine/mock-terminals.ts) alike
 * (docs/decisions/0005-session-start.md), in two steps that wait for nothing:
 *
 * 1. `readSessionStart` refuses what the request alone shows cannot start, or
 *    says which one thing must be looked up.
 * 2. `resolveSessionStart` takes what the engine found and answers a plan or
 *    a refusal.
 *
 * Between them each engine looks the thing up itself. The checks of one part
 * of a request are in ./open-request.ts; their order, and what may start
 * beside what, is here.
 */
import type { AgentSetting } from "./agent";
import type { AgentDefinition } from "./agent-registry";
import type { ArenaLaunch } from "./arenas";
import type { TimberStatus } from "./model";
import { type MultiplexerSetting, findMultiplexer } from "./multiplexer";
import {
	type ChopInput, type OpenRefusal, type RequestedAttempt, attemptLaunchOf, checkOpenRequest, noPausedRebase, notStartedWords, overridesWorkflow, requestedAgentName, requestedAttemptOf, requestedResolveOf, requestedSetupOf, requestedSignInOf, resolveCommandOf, savedAgentCalled, setupCommandOf, signInLaunchOf, workflowAgentOf,
} from "./open-request";
import { type OpenTerminalRequest, type OpenTerminalResult, REBASE_RESOLVE_SESSION_NAME, WORKTREE_SETUP_SESSION_NAME } from "./terminal";
import type { WorkflowAgent, WorkflowList } from "./workflows";

/** Something an engine looked up, or the message of what went wrong. */
export type Fact<Value> = { ok: true; value: Value } | { ok: false; message: string };

/** The one thing to look up before a request can be resolved. */
export type StartWants =
	/** A shell, an editor, or a chop typed into a shell. */
	| { kind: "none" }
	/** What Timber says the arena attempt runs. */
	| ({ kind: "attempt" } & RequestedAttempt)
	/** The agents saved in Settings, for the one called `name`. */
	| { kind: "agent"; name: string }
	/** The multiplexers saved in Settings, for the one called `name`. */
	| { kind: "multiplexer"; name: string }
	/** The agents saved in Settings, and the row of the one called `agent`. */
	| { kind: "sign-in"; agent: string; shown: string }
	/** The Timber found now. */
	| { kind: "setup"; setup: { workflow?: string } }
	/** The Timber found now, and whether Git says a rebase is paused in the worktree. */
	| { kind: "resolve"; note: string | null }
	/**
	 * The repository's workflows, unless the request overrides the workflow's
	 * agent (`overridesWorkflow`), then the agents saved in Settings when it
	 * names a picked one.
	 */
	| { kind: "workflow"; workflowAgent: NonNullable<OpenTerminalRequest["workflowAgent"]> };

/** A saved agent's row as Sign in needs it: see `signInLaunchOf`. Null when the app cannot sign in to it. */
export type SignInRow = { executable: string; agent: AgentDefinition; own: boolean } | null;

/** What the engine found for `StartWants`, of the same kind. */
export type StartFacts =
	| { kind: "none" }
	| { kind: "attempt"; launch: Fact<ArenaLaunch> }
	| { kind: "agent"; agents: Fact<readonly AgentSetting[]> }
	| { kind: "multiplexer"; multiplexers: Fact<readonly MultiplexerSetting[]> }
	/** `row` looks for the saved agent's executable, without waiting. */
	| { kind: "sign-in"; agents: Fact<readonly AgentSetting[]>; row: (agent: AgentSetting) => SignInRow }
	| { kind: "setup"; timber: Fact<TimberStatus> }
	| { kind: "resolve"; timber: Fact<TimberStatus>; paused: boolean }
	/** `list` is null when not read. `agents` may be empty when the request names no picked agent. */
	| { kind: "workflow"; list: WorkflowList | null; agents: Fact<readonly AgentSetting[]> };

/** A request that passed the first step. */
export interface ReadStart {
	request: OpenTerminalRequest;
	/** The chop to start with: a review, a typed command, or a workflow's prompt from the request is one. */
	chop: ChopInput | undefined;
	editor: boolean;
	wants: StartWants;
}

/** The Timber command a session runs in place of the shell. */
export interface TimberRun {
	timber: string;
	arguments: string[];
	/** The session's name. */
	name: string;
	what: "Setup" | "Resolve";
}

/** An agent's own login to start (issue 348). */
export interface SignInStart {
	/** The session's name, "Sign in to X". */
	name: string;
	agent: AgentSetting;
	row: NonNullable<SignInRow>;
	executable: string;
	arguments: string[];
}

/** What may start. At most one of the six things from `attempt` to `workflow` is set. */
export interface SessionStartPlan {
	chop: ChopInput | undefined;
	attempt: { label: string; launch: Extract<ArenaLaunch, { outcome: "ready" }> } | null;
	/** The agent from Settings that starts, asked for by name or picked for a workflow. */
	agent: AgentSetting | null;
	multiplexer: MultiplexerSetting | null;
	signIn: SignInStart | null;
	run: TimberRun | null;
	/** The command a workflow sets, as Timber reports it now. */
	workflow: Extract<WorkflowAgent, { kind: "command" }> | null;
	/** Whether this is a shell that may go back to the agent typed into the saved Terminal chip it opens again. */
	typedAgentMayReturn: boolean;
	/** What a refusal from here on says was not started. */
	notStarted: string;
}

const refused = (outcome: "failed" | "not-configured", message: string): OpenRefusal => ({ ok: false, result: { outcome, message } });

/** The multiplexer a request names, or null when it names none. Never together with an agent or a Timber command. */
function requestedMultiplexerName(request: OpenTerminalRequest): { ok: true; name: string | null } | OpenRefusal {
	if (request.multiplexer === undefined) return { ok: true, name: null };
	if (typeof request.multiplexer !== "string" || request.agent !== undefined) return refused("not-configured", "The request names no multiplexer, or an agent as well. Nothing was started.");
	if (request.timberWorktreeSetup !== undefined || request.timberRebaseResolve !== undefined) return refused("failed", "A multiplexer cannot start together with a Timber command. Nothing was started.");
	return { ok: true, name: request.multiplexer };
}

/** Each thing a request asks to start, read from it alone, or why it cannot. In the order the refusals are given. */
function askedOf(request: OpenTerminalRequest, chop: ChopInput | undefined, editor: unknown) {
	const attempt = requestedAttemptOf(request);
	if (!attempt.ok) return attempt;
	const agent = requestedAgentName(request);
	if (!agent.ok) return agent;
	const multiplexer = requestedMultiplexerName(request);
	if (!multiplexer.ok) return multiplexer;
	const resolve = requestedResolveOf(request, chop);
	if (!resolve.ok) return resolve;
	const setup = requestedSetupOf(request, agent.name !== null || multiplexer.name !== null);
	if (!setup.ok) return setup;
	const signIn = requestedSignInOf(request, chop, editor);
	if (!signIn.ok) return signIn;
	const besideMultiplexer = attempt.attempt !== null || editor !== undefined || request.workflowAgent !== undefined || chop !== undefined || signIn.signIn !== null;
	if (multiplexer.name !== null && besideMultiplexer) return refused("failed", "A multiplexer cannot start together with an agent, a workflow, an arena attempt, an editor, or a chop. Nothing was started.");
	return { ok: true as const, attempt: attempt.attempt, agent: agent.name, multiplexer: multiplexer.name, resolve: resolve.resolve, setup: setup.setup, signIn: signIn.signIn, workflowAgent: request.workflowAgent };
}

/** The one thing to look up: after `askedOf`, a request asks for at most one of these. */
function wantsOf(asked: Extract<ReturnType<typeof askedOf>, { ok: true }>): StartWants {
	const { attempt, agent, multiplexer, resolve, setup, signIn, workflowAgent } = asked;
	if (attempt !== null) return { kind: "attempt", ...attempt };
	if (agent !== null) return { kind: "agent", name: agent };
	if (multiplexer !== null) return { kind: "multiplexer", name: multiplexer };
	if (resolve !== null) return { kind: "resolve", note: resolve.note };
	if (setup !== null) return { kind: "setup", setup };
	if (signIn !== null) return { kind: "sign-in", ...signIn };
	return workflowAgent === undefined ? { kind: "none" } : { kind: "workflow", workflowAgent };
}

/** The first step: what the request alone shows cannot start, or what to look up. */
export function readSessionStart(request: OpenTerminalRequest, chop: ChopInput | undefined, editor: unknown): { ok: true; read: ReadStart } | OpenRefusal {
	const checked = checkOpenRequest(request, chop, editor);
	if (!checked.ok) return checked;
	const asked = askedOf(request, checked.chop, editor);
	if (!asked.ok) return asked;
	return { ok: true, read: { request, chop: checked.chop, editor: editor !== undefined, wants: wantsOf(asked) } };
}

/** What the facts give the plan. */
type Found = Partial<Pick<SessionStartPlan, "attempt" | "agent" | "multiplexer" | "signIn" | "run" | "workflow">>;
type Resolved = { ok: true; found: Found } | OpenRefusal;
type Wanted<Kind extends StartWants["kind"]> = Extract<StartWants, { kind: Kind }>;
type Facts<Kind extends StartFacts["kind"]> = Extract<StartFacts, { kind: Kind }>;

function attemptStart(wants: Wanted<"attempt">, worktree: string, { launch }: Facts<"attempt">): Resolved {
	if (!launch.ok) return refused("failed", `Could not ask Timber how to start ${wants.attempt}: ${launch.message}. Nothing was started.`);
	const started = attemptLaunchOf(wants.attempt, worktree, launch.value);
	return started.ok ? { ok: true, found: { attempt: { label: wants.attempt, launch: started.launch } } } : started;
}

/** An agent saved in Settings, by name. */
function savedAgent(agents: Fact<readonly AgentSetting[]>, name: string): { ok: true; agent: AgentSetting } | { ok: false; result: OpenTerminalResult } {
	if (!agents.ok) return refused("failed", `Could not read the agents in Settings: ${agents.message}. Nothing was started.`);
	return savedAgentCalled(agents.value, name);
}

function agentStart(wants: Wanted<"agent">, { agents }: Facts<"agent">): Resolved {
	const saved = savedAgent(agents, wants.name);
	return saved.ok ? { ok: true, found: { agent: saved.agent } } : saved;
}

function multiplexerStart(wants: Wanted<"multiplexer">, { multiplexers }: Facts<"multiplexer">): Resolved {
	if (!multiplexers.ok) return refused("failed", `Could not read the multiplexers in Settings: ${multiplexers.message}. Nothing was started.`);
	const found = findMultiplexer(multiplexers.value, wants.name);
	if (found === null) return refused("not-configured", `No multiplexer called "${wants.name}" is set in Settings, Multiplexers. Nothing was started.`);
	return { ok: true, found: { multiplexer: found } };
}

function signInStart(wants: Wanted<"sign-in">, facts: Facts<"sign-in">): Resolved {
	const saved = savedAgent(facts.agents, wants.agent);
	if (!saved.ok) return saved;
	const { agent } = saved;
	const row = facts.row(agent);
	const login = signInLaunchOf(agent.name, row, wants.shown);
	if (!login.ok) return login;
	return { ok: true, found: { signIn: { name: `Sign in to ${agent.name}`, agent, row: row!, executable: login.executable, arguments: login.arguments } } };
}

const timberUnread = (message: string) => refused("failed", `Could not find Timber: ${message}. Nothing was started.`);

function setupStart(wants: Wanted<"setup">, worktree: string, { timber }: Facts<"setup">): Resolved {
	if (!timber.ok) return timberUnread(timber.message);
	const command = setupCommandOf(timber.value, worktree, wants.setup);
	if (!command.ok) return command;
	return { ok: true, found: { run: { timber: command.timber, arguments: command.arguments, name: WORKTREE_SETUP_SESSION_NAME, what: "Setup" } } };
}

function resolveStart(wants: Wanted<"resolve">, worktree: string, { timber, paused }: Facts<"resolve">): Resolved {
	if (!timber.ok) return timberUnread(timber.message);
	const command = resolveCommandOf(timber.value, worktree, { note: wants.note });
	if (!command.ok) return command;
	if (!paused) return noPausedRebase(worktree);
	return { ok: true, found: { run: { timber: command.timber, arguments: command.arguments, name: REBASE_RESOLVE_SESSION_NAME, what: "Resolve" } } };
}

/**
 * A workflow's agent is what Timber reports now, never what the window saw
 * when it was picked: the command Timber gives, else the agent the person
 * picked. An override (issue 769) starts the picked agent and reads no
 * workflow.
 */
function workflowStart({ workflowAgent }: Wanted<"workflow">, repository: string, { list, agents }: Facts<"workflow">): Resolved {
	const chosen = workflowAgentOf({ repository, workflowAgent }, overridesWorkflow(workflowAgent) ? null : list);
	if (!chosen.ok) return chosen;
	if (chosen.command !== null) return { ok: true, found: { workflow: chosen.command } };
	const saved = savedAgent(agents, chosen.picked);
	return saved.ok ? { ok: true, found: { agent: saved.agent } } : saved;
}

function foundStart({ request, wants }: ReadStart, facts: StartFacts): Resolved {
	// An engine that looked up something else must start nothing, least of all a shell in place of what was asked for.
	if (facts.kind !== wants.kind) throw new Error(`Facts of kind ${facts.kind} given for a start of kind ${wants.kind}.`);
	switch (facts.kind) {
		case "none": return { ok: true, found: {} };
		case "attempt": return attemptStart(wants as Wanted<"attempt">, request.worktree, facts);
		case "agent": return agentStart(wants as Wanted<"agent">, facts);
		case "multiplexer": return multiplexerStart(wants as Wanted<"multiplexer">, facts);
		case "sign-in": return signInStart(wants as Wanted<"sign-in">, facts);
		case "setup": return setupStart(wants as Wanted<"setup">, request.worktree, facts);
		case "resolve": return resolveStart(wants as Wanted<"resolve">, request.worktree, facts);
		case "workflow": return workflowStart(wants as Wanted<"workflow">, request.repository, facts);
	}
}

/** The second step: the plan, or why nothing may start, from what the engine found. */
export function resolveSessionStart(read: ReadStart, facts: StartFacts): { ok: true; plan: SessionStartPlan } | OpenRefusal {
	const resolved = foundStart(read, facts);
	if (!resolved.ok) return resolved;
	const { request, chop, editor } = read;
	const { attempt = null, agent = null, multiplexer = null, signIn = null, run = null, workflow = null } = resolved.found;
	const notStarted = notStartedWords({
		attempt: attempt?.label ?? null, agent: (agent ?? multiplexer ?? signIn)?.name ?? null, workflow: request.workflowAgent?.workflow ?? null, editor, setup: run?.what ?? null, chop,
	});
	const typedAgentMayReturn = read.wants.kind === "none" && !editor && chop === undefined && request.resume === undefined;
	return { ok: true, plan: { chop, attempt, agent, multiplexer, signIn, run, workflow, typedAgentMayReturn, notStarted } };
}
