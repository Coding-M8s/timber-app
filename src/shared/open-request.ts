/**
 * The checks of one part of a request to open a terminal session: which
 * requests are turned down before anything is looked up (`checkOpenRequest`),
 * and what is started or refused from what was looked up, such as the arena
 * attempt from Timber's answer or a workflow's agent from Timber's list. Also
 * what a refusal says was not started. The order they are made in, for the
 * main process and the mock engine alike, is in ./session-start-rules.ts.
 * Nothing here starts, reads, or waits for anything.
 */
import { type AgentSetting, findAgent } from "./agent";
import { type AgentDefinition, executableName } from "./agent-registry";
import { loginCommandLine } from "./agent-sign-in";
import { type ArenaLaunch, isArenaName, isAttemptLabel } from "./arenas";
import { describeCommandLine } from "./command-line";
import type { TimberStatus } from "./model";
import { type OpenTerminalRequest, type OpenTerminalResult, type SessionChop, cleanSessionName, pasteProblem, sessionKindName, typedCommandProblem } from "./terminal";
import { hasChoice, readModelChoice } from "./agent-model";
import { readPlan } from "./orchestrator";
import { type WorkflowAgent, type WorkflowList, isWorkflowName, withWorkflowPrompt } from "./workflows";
import { worktreeSetupArguments } from "./worktree-commands";
import { RESOLVE_NOTE_LIMIT, rebaseResolveArguments, resolveNoteOf } from "./timber-rebase";

/** A request `open` turns down, with the answer it gives. */
export type OpenRefusal = { ok: false; result: OpenTerminalResult };

/** A review from the window, as the prompt chop it becomes: pasted with no Enter. */
export type ReviewChop = { kind: "prompt"; text: string; review: true };

/** Whether the request asks for a Timber command in place of the shell: a worktree's setup, or resolving a paused rebase. */
const startsTimber = (request: OpenTerminalRequest) => request.timberWorktreeSetup !== undefined || request.timberRebaseResolve !== undefined;

/** Whether the request also asks for a Timber command, an arena attempt, or a workflow's agent. */
export const startsOther = (request: OpenTerminalRequest) =>
	startsTimber(request) || request.arenaAttempt !== undefined || request.workflowAgent !== undefined;

/**
 * A review from the window goes to a fresh agent from Settings only, as a
 * prompt with no Enter, and never with another chop. Answers the chop to
 * start with.
 */
export function reviewChopOf<Chop>(request: OpenTerminalRequest, chop: Chop | undefined): { ok: true; chop: Chop | ReviewChop | undefined } | OpenRefusal {
	if (request.review === undefined) return { ok: true, chop };
	const fresh = chop === undefined && typeof request.agent === "string" && !startsOther(request) && request.resume === undefined && request.restore === undefined;
	if (!fresh) return { ok: false, result: { outcome: "failed", message: "A review goes to a new agent from Settings only. Nothing was started." } };
	const problem = pasteProblem(request.review);
	if (problem !== null) return { ok: false, result: { outcome: "failed", message: `The review cannot be pasted: ${problem} Nothing was started.` } };
	return { ok: true, chop: { kind: "prompt", text: request.review, review: true } };
}

/** What a request says was shown of a workflow: left out, or a command line or null for none, and then with no override. */
const shownReadable = (shown: unknown, override: unknown): boolean => shown === undefined || (override === undefined && (shown === null || typeof shown === "string"));

/**
 * A prompt goes with an override, as text that is not blank, sent to the
 * picked agent. Without one it replaces the prompt among the workflow's own
 * arguments (issue 1202), so it is any text, empty to take the prompt out,
 * and no picked agent is named beside it.
 */
function promptReadable(prompt: unknown, override: unknown, agent: unknown): boolean {
	if (prompt === undefined) return true;
	if (typeof prompt !== "string") return false;
	return override === true ? prompt.trim() !== "" : agent === undefined;
}

/**
 * Why a prompt cannot take the place of the one among a workflow's agent
 * arguments (issue 1202), or null when it can. It becomes one argument of the
 * command, so it must not read as an option. A blank one takes the prompt
 * out, so it has no problem.
 */
export function replacementPromptProblem(prompt: string): string | null {
	if (prompt.trim() === "") return null;
	if (prompt.startsWith("-")) return "The prompt cannot start with \"-\", which the agent would read as an option.";
	return pasteProblem(prompt);
}

/**
 * Only names and a prompt are read from a request for a workflow's agent: the
 * command comes from Timber. An override is only ever `true`, and only with a
 * picked agent's name. What was shown goes only without one, since an
 * override does not read the workflow.
 */
export function workflowRequestReadable(request: OpenTerminalRequest): boolean {
	const workflowAgent = request.workflowAgent;
	if (workflowAgent === undefined) return true;
	if (typeof workflowAgent !== "object" || workflowAgent === null) return false;
	const override: unknown = workflowAgent.override;
	return isWorkflowName(workflowAgent.workflow)
		&& (workflowAgent.agent === undefined || typeof workflowAgent.agent === "string")
		&& (override === undefined || (override === true && typeof workflowAgent.agent === "string" && workflowAgent.agent !== ""))
		&& promptReadable(workflowAgent.prompt, override, workflowAgent.agent)
		&& shownReadable(workflowAgent.shown, override)
		&& request.agent === undefined && !startsTimber(request) && request.arenaAttempt === undefined;
}

/**
 * A chop to start a new session with (see `TerminalSessions.open` in
 * ../bun/terminals.ts): a command chop typed into a new shell named after
 * it, or a prompt chop sent to a new agent once it is ready (see
 * ./agent-prompt.ts).
 */
export type ChopInput =
	/** `name` names the session. `text` is as `pasteProblem` accepts it. `chop` is what the session records of the chop (issue 1455). */
	| { kind: "command"; name: string; text: string; chop?: SessionChop }
	/**
	 * `text` is as `pasteProblem` accepts it. The session is named as any
	 * agent's. With `review`, the text is a review from the window
	 * (`OpenTerminalRequest.review`), pasted with no Enter. With `brief`, it is
	 * a quick fix's brief from Dispatch (issue 1233). `chop` is as for a
	 * command, left out for a prompt that is no chop of the person's. With
	 * `takes`, the chat was picked as the orchestrator (issue 1557): it may
	 * start beside the one that leads, which it takes over from. With `silent`,
	 * nothing is sent to it, and `text` is empty.
	 */
	| { kind: "prompt"; text: string; chop?: SessionChop; review?: boolean; orchestrator?: true; brief?: true; takes?: true; silent?: true };

const failed = (message: string): OpenRefusal => ({ ok: false, result: { outcome: "failed", message } });

/** Whether the request asks for anything an editor does not start with. */
function asksMoreThanEditor(request: OpenTerminalRequest, chop: ChopInput | undefined): boolean {
	return chop !== undefined || request.agent !== undefined || startsOther(request)
		|| request.review !== undefined || request.resume !== undefined || request.restore !== undefined || request.name !== undefined;
}

/** Why a command chop cannot start as asked, or null when it can. */
function commandChopProblem(request: OpenTerminalRequest, chop: Extract<ChopInput, { kind: "command" }>): string | null {
	// A command chop runs in the person's shell only.
	if (request.agent !== undefined || startsOther(request)) return "A chop runs in a shell, not with an agent, setup, a workflow, or an arena attempt. Nothing was started.";
	if (cleanSessionName(chop.name) !== chop.name || pasteProblem(chop.text) !== null) return "The chop cannot be typed into a shell. Nothing was started.";
	return null;
}

/** Why a prompt chop cannot start as asked, or null when it can. */
function promptChopProblem(request: OpenTerminalRequest, chop: Extract<ChopInput, { kind: "prompt" }>): string | null {
	// A prompt goes to an agent from Settings only, never to a shell, where Enter would run it.
	if (typeof request.agent !== "string" || startsOther(request)) return "A prompt goes to an agent from Settings only. Nothing was started.";
	if (chop.silent !== true && pasteProblem(chop.text) !== null) return "The prompt cannot be sent to an agent. Nothing was started.";
	return null;
}

/** Whether the request also asks for something an orchestrator does not start with. */
function asksMoreThanAgent(request: OpenTerminalRequest, chop: ChopInput | undefined, editor: unknown): boolean {
	// The app's own prompt, as for one that takes over (issue 1249), is the one chop an orchestrator starts with.
	const other = chop !== undefined && !(chop.kind === "prompt" && chop.orchestrator === true);
	return other || editor !== undefined || startsOther(request) || request.multiplexer !== undefined
		|| request.command !== undefined || request.review !== undefined || request.signIn !== undefined;
}

/** Why a session cannot start as the orchestrator it asks to be (issue 1229), or null when it can or asks for none. */
function orchestratorRequestProblem(request: OpenTerminalRequest, chop: ChopInput | undefined, editor: unknown): string | null {
	const { orchestrator } = request;
	if (orchestrator === undefined) return null;
	if (typeof orchestrator !== "object" || orchestrator === null || typeof request.agent !== "string" || request.worktree !== request.repository || asksMoreThanAgent(request, chop, editor)) {
		return "The orchestrator is an agent from Settings in the main checkout, on its own. Nothing was started.";
	}
	if (orchestrator.plan === undefined) return null;
	const read = readPlan(orchestrator.plan);
	return read.ok ? null : `${read.message} Nothing was started.`;
}

/** Why a session cannot start with this editor or chop, or null when it can. */
export function chopRequestProblem(request: OpenTerminalRequest, chop: ChopInput | undefined, editor: unknown): string | null {
	// An editor starts as itself: no agent, setup, workflow, attempt, chop, review, name, or earlier session goes with it.
	if (editor !== undefined && asksMoreThanEditor(request, chop)) {
		return "The editor starts on its own, not with an agent, setup, a workflow, an arena attempt, or a chop. The editor was not started.";
	}
	if (chop?.kind === "command") return commandChopProblem(request, chop);
	if (chop?.kind === "prompt") return promptChopProblem(request, chop);
	return null;
}

/** A model and an effort level go with an agent only, from Settings or a workflow's, and each as `readModelChoice` takes it. */
function choiceReadable(request: OpenTerminalRequest): boolean {
	const choice = readModelChoice(request);
	return choice !== null && (!hasChoice(choice) || request.agent !== undefined || request.workflowAgent !== undefined);
}

/** The checks of a request made before anything is looked up, in order. Answers the chop to start with, a review becoming a prompt chop. */
export function checkOpenRequest(request: OpenTerminalRequest, chop: ChopInput | undefined, editor: unknown): { ok: true; chop: ChopInput | undefined } | OpenRefusal {
	const problem = chopRequestProblem(request, chop, editor) ?? orchestratorRequestProblem(request, chop, editor);
	if (problem !== null) return failed(problem);
	const reviewed = reviewChopOf(request, chop);
	if (!reviewed.ok) return reviewed;
	const typed = typedCommandChopOf(request, reviewed.chop, editor);
	if (!typed.ok) return typed;
	if (!workflowRequestReadable(request)) return failed("The request for a workflow's agent cannot be read. Nothing was started.");
	if (!choiceReadable(request)) return failed("The request for a model or effort level cannot be read. Nothing was started.");
	const replacement = replacementPromptRefusal(request);
	if (replacement !== null) return replacement;
	const signIn = requestedSignInOf(request, typed.chop, editor);
	if (!signIn.ok) return signIn;
	return workflowPromptChopOf(request, typed.chop);
}

/** The saved agent a request signs in to and the login the person saw (issue 348). */
export interface RequestedSignIn {
	agent: string;
	shown: string;
}

const SIGN_IN_UNREADABLE = "The request to sign in cannot be read. Nothing was started.";

/**
 * The agent a request asks to sign in to, and the login it showed, or null
 * when it asks for none. Only the two texts are read, and only alone: no
 * agent, multiplexer, Timber command, arena attempt, workflow, editor,
 * chop, review, typed command, earlier conversation, name, or saved session
 * goes with it. What runs comes from Settings and the registry, never from
 * the request.
 */
export function requestedSignInOf(request: OpenTerminalRequest, chop: ChopInput | undefined, editor: unknown): { ok: true; signIn: RequestedSignIn | null } | OpenRefusal {
	const asked: unknown = request.signIn;
	if (asked === undefined) return { ok: true, signIn: null };
	const { agent, shown } = (typeof asked === "object" && asked !== null ? asked : {}) as { agent?: unknown; shown?: unknown };
	if (typeof agent !== "string" || agent === "" || typeof shown !== "string" || shown === "") return failed(SIGN_IN_UNREADABLE);
	const alone = chop === undefined && editor === undefined && request.agent === undefined && request.multiplexer === undefined && !startsOther(request) && request.command === undefined
		&& request.review === undefined && request.resume === undefined && request.restore === undefined && request.name === undefined;
	if (!alone) return failed("Sign in runs the agent's login in a session of its own, not with an agent, a multiplexer, setup, a workflow, an arena attempt, an editor, a chop, or an earlier session. Nothing was started.");
	return { ok: true, signIn: { agent, shown } };
}

/**
 * The login a saved row signs in with, from the registry only, as Sign in
 * starts it: the executable found for the row, which must be named as the
 * agent's own, and the registry's arguments. `row` is what the engine found
 * for the row, or null when its command cannot be read, its executable was
 * not found, or its agent is not known. Nothing starts when the login
 * differs from the one the person saw.
 */
export function signInLaunchOf(name: string, row: { executable: string; agent: AgentDefinition; own: boolean } | null, shown: string): { ok: true; executable: string; arguments: string[] } | OpenRefusal {
	const notConfigured = (message: string): OpenRefusal => ({ ok: false, result: { outcome: "not-configured", message: `${message} Nothing was started.` } });
	if (row === null) return notConfigured(`${name} in Settings, Agents is not an agent the app can sign in to, or its executable was not found.`);
	const { login } = row.agent.signIn;
	if (login === null) return notConfigured(`The app knows no login command of ${row.agent.name}.`);
	if (!row.own) return notConfigured(`The app does not run ${executableName(row.executable)} to sign in, as it is not named ${row.agent.executables.join(" or ")}.`);
	if (loginCommandLine(row.executable, login) !== shown) return notConfigured(`The login of ${name} changed after it was shown.`);
	return { ok: true, executable: row.executable, arguments: [...login.arguments] };
}

/**
 * A command the person typed (`OpenTerminalRequest.command`, issue 950), as
 * the command chop it becomes: typed into a new shell of theirs, named after
 * the command, or "Terminal" when nothing of it is left as a name. Only into
 * a plain new shell: never beside an agent, a multiplexer, a Timber command,
 * an arena attempt, a workflow, an editor, a chop, a review, or an earlier
 * session or its name. A request with no command keeps `chop` as it was.
 */
export function typedCommandChopOf(request: OpenTerminalRequest, chop: ChopInput | undefined, editor: unknown): { ok: true; chop: ChopInput | undefined } | OpenRefusal {
	const command: unknown = request.command;
	if (command === undefined) return { ok: true, chop };
	const alone = chop === undefined && editor === undefined && request.agent === undefined && request.multiplexer === undefined && !startsOther(request)
		&& request.review === undefined && request.resume === undefined && request.restore === undefined && request.name === undefined;
	if (!alone) return failed("A typed command runs in a new shell of its own, not with an agent, a multiplexer, setup, a workflow, an arena attempt, an editor, a chop, or an earlier session. Nothing was started.");
	const problem = typedCommandProblem(command);
	if (problem !== null) return failed(`${problem} Nothing was started.`);
	const text = (command as string).trim();
	return { ok: true, chop: { kind: "command", name: cleanSessionName(text) ?? sessionKindName("terminal"), text } };
}

/** Why the prompt that replaces a workflow's own cannot be given to its agent, checked before Timber is asked, or null. */
function replacementPromptRefusal(request: OpenTerminalRequest): OpenRefusal | null {
	const workflowAgent = request.workflowAgent;
	if (workflowAgent?.prompt === undefined || workflowAgent.override === true) return null;
	const problem = replacementPromptProblem(workflowAgent.prompt);
	return problem === null ? null : failed(`The workflow's prompt cannot be used: ${problem} Nothing was started.`);
}

/**
 * The workflow's prompt an override asks to send to the picked agent
 * (issue 769), as the prompt chop to start with: sent with Enter once the
 * agent is ready. Never beside another chop or a review. A request that
 * sends none keeps `chop` as it was.
 */
export function workflowPromptChopOf(request: OpenTerminalRequest, chop: ChopInput | undefined): { ok: true; chop: ChopInput | undefined } | OpenRefusal {
	const prompt = request.workflowAgent?.override === true ? request.workflowAgent.prompt : undefined;
	if (prompt === undefined) return { ok: true, chop };
	if (chop !== undefined) return failed("The workflow's prompt goes to a new agent on its own, never with a chop or a review. Nothing was started.");
	const problem = pasteProblem(prompt);
	if (problem !== null) return failed(`The workflow's prompt cannot be sent: ${problem} Nothing was started.`);
	return { ok: true, chop: { kind: "prompt", text: prompt } };
}

/** What a refusal says was not started, for the first of these the request starts. */
export function notStartedWords(started: { attempt: string | null; agent: string | null; workflow: string | null; editor: boolean; setup: string | null; chop: ChopInput | undefined }): string {
	if (started.attempt !== null) return `${started.attempt} was not started.`;
	if (started.agent !== null) return `${started.agent} was not started.`;
	if (started.workflow !== null) return `The agent of the ${started.workflow} workflow was not started.`;
	if (started.editor) return "The editor was not started.";
	if (started.setup !== null) return `${started.setup} was not started.`;
	return started.chop?.kind === "command" ? `${started.chop.name} was not started.` : "No terminal was started.";
}

/** The arena attempt a request names, by names Timber is asked about. */
export interface RequestedAttempt {
	arena: string;
	attempt: string;
}

/**
 * The arena attempt a request asks for, or null when it asks for none. Only
 * the two names are read, and only with no agent, setup, or workflow beside
 * them: Timber says what an attempt runs, and the request never does.
 */
export function requestedAttemptOf(request: OpenTerminalRequest): { ok: true; attempt: RequestedAttempt | null } | OpenRefusal {
	const wanted: unknown = request.arenaAttempt;
	if (wanted === undefined) return { ok: true, attempt: null };
	const { arena, attempt } = (typeof wanted === "object" && wanted !== null ? wanted : {}) as { arena?: unknown; attempt?: unknown };
	if (!isArenaName(arena) || !isAttemptLabel(attempt) || request.agent !== undefined || startsTimber(request) || request.workflowAgent !== undefined) {
		return failed("The request for an arena attempt cannot be read. Nothing was started.");
	}
	return { ok: true, attempt: { arena, attempt } };
}

/**
 * What may start from Timber's answer about an attempt in `worktree`: its
 * argv when Timber gives one for that very folder, or why nothing starts. A
 * manual attempt has no agent, and an agent in another folder would work
 * somewhere else.
 */
export function attemptLaunchOf(attempt: string, worktree: string, launch: ArenaLaunch): { ok: true; launch: Extract<ArenaLaunch, { outcome: "ready" }> } | OpenRefusal {
	if (launch.outcome === "failed") return failed(launch.message);
	if (launch.outcome === "no-agent") return { ok: false, result: { outcome: "not-configured", message: `${attempt} is a manual attempt, so it has no agent to start. Open a terminal in it instead. Nothing was started.` } };
	if (launch.cwd !== worktree) return failed(`Timber gives ${launch.cwd} as the folder of ${attempt}, not ${worktree}. Nothing was started.`);
	return { ok: true, launch };
}

/** The agent from Settings a request names, or null when it names none. A name that is not text is no agent. */
export function requestedAgentName(request: OpenTerminalRequest): { ok: true; name: string | null } | OpenRefusal {
	if (request.agent === undefined) return { ok: true, name: null };
	if (typeof request.agent !== "string") return { ok: false, result: { outcome: "not-configured", message: "The request names no agent. Nothing was started." } };
	return { ok: true, name: request.agent };
}

/** The agent called `name` among those saved in Settings, or the answer that there is none. */
export function savedAgentCalled(saved: readonly AgentSetting[], name: string): { ok: true; agent: AgentSetting } | OpenRefusal {
	const agent = findAgent(saved, name);
	if (agent === null) return { ok: false, result: { outcome: "not-configured", message: `No agent called "${name}" is set in Settings, Agents. Nothing was started.` } };
	return { ok: true, agent };
}

/**
 * The worktree setup a request asks for, or null when it asks for none. It
 * is readable only with no agent from Settings, and a workflow is only ever
 * a workflow name, so it can never read as an option. Whether it exists is
 * Timber's to say.
 */
export function requestedSetupOf(request: OpenTerminalRequest, agentFound: boolean): { ok: true; setup: { workflow?: string } | null } | OpenRefusal {
	const setup: unknown = request.timberWorktreeSetup;
	if (setup === undefined) return { ok: true, setup: null };
	const workflow = typeof setup === "object" && setup !== null ? (setup as { workflow?: unknown }).workflow : undefined;
	if (agentFound || request.timberRebaseResolve !== undefined || typeof setup !== "object" || setup === null || (workflow !== undefined && !isWorkflowName(workflow))) {
		return failed("The request for Timber setup cannot be read. Nothing was started.");
	}
	return { ok: true, setup: workflow === undefined ? {} : { workflow } };
}

const RESOLVE_UNREADABLE = "The request to resolve the rebase with Timber cannot be read. Nothing was started.";

/**
 * The note a request to resolve a paused rebase with Timber asks for (null
 * for none), or null for `resolve` when it asks for no such thing. It starts
 * on its own: no agent, multiplexer, setup, arena attempt, workflow, chop,
 * review, earlier conversation, name, or saved session goes with it. A note
 * Timber would refuse is refused here (`resolveNoteOf`).
 */
export function requestedResolveOf(request: OpenTerminalRequest, chop: ChopInput | undefined): { ok: true; resolve: { note: string | null } | null } | OpenRefusal {
	const asked: unknown = request.timberRebaseResolve;
	if (asked === undefined) return { ok: true, resolve: null };
	if (typeof asked !== "object" || asked === null) return failed(RESOLVE_UNREADABLE);
	const others = request.agent !== undefined || request.multiplexer !== undefined || request.timberWorktreeSetup !== undefined || request.arenaAttempt !== undefined
		|| request.workflowAgent !== undefined || chop !== undefined || request.review !== undefined || request.resume !== undefined || request.name !== undefined || request.restore !== undefined;
	if (others) return failed(RESOLVE_UNREADABLE);
	const text: unknown = (asked as { note?: unknown }).note;
	if (text === undefined) return { ok: true, resolve: { note: null } };
	const note = typeof text === "string" ? resolveNoteOf(text) : undefined;
	if (note === undefined) return failed(`The note for the agent cannot be passed to Timber: it must be text of at most ${RESOLVE_NOTE_LIMIT} characters. Nothing was started.`);
	return { ok: true, resolve: { note } };
}

/** The Timber that resolves a paused rebase, and its arguments: only the Timber found now, when it is ready. */
export function resolveCommandOf(status: TimberStatus, worktree: string, resolve: { note: string | null }): { ok: true; timber: string; arguments: string[] } | OpenRefusal {
	if (status.state !== "ready") return { ok: false, result: { outcome: "not-configured", message: "No usable Timber was found, so the rebase cannot be handed to its agent. Nothing was started." } };
	return { ok: true, timber: status.path, arguments: rebaseResolveArguments(worktree, resolve.note) };
}

/** Why Timber is not started to resolve a rebase in a worktree where Git says none is paused now: Timber would start a new rebase there. */
export function noPausedRebase(worktree: string): OpenRefusal {
	return failed(`No rebase is paused in ${worktree} now, so Timber was not asked to resolve one. Nothing was started.`);
}

/** The Timber that runs a worktree's setup, and its arguments: only the Timber found now, when it is ready. */
export function setupCommandOf(status: TimberStatus, worktree: string, setup: { workflow?: string }): { ok: true; timber: string; arguments: string[] } | OpenRefusal {
	if (status.state !== "ready") return { ok: false, result: { outcome: "not-configured", message: "No usable Timber was found, so setup cannot start. Nothing was started." } };
	return { ok: true, timber: status.path, arguments: worktreeSetupArguments(worktree, setup.workflow) };
}

/**
 * Whether a workflow's agent request overrides the workflow's agent with the
 * one the person picked (issue 769): then Timber's list is not read at all.
 */
export function overridesWorkflow(workflowAgent: { agent?: string; override?: true }): workflowAgent is { agent: string; override: true } {
	return workflowAgent.override === true && typeof workflowAgent.agent === "string";
}

/** Whether a workflow still sets the agent command a person was shown, or still none. */
const stillShown = (agent: WorkflowAgent, shown: string | null): boolean => shown === (agent.kind === "command" ? describeCommandLine([agent.command, ...agent.args]) : null);

/**
 * The command a workflow sets, with `prompt`, when the request has one, in
 * place of the prompt among its arguments (issue 1202). A blank one takes it
 * out. Refused when it is not blank and the arguments hold no prompt now, as
 * there is nothing to say where it goes.
 */
function commandWithPrompt(name: string, agent: Extract<WorkflowAgent, { kind: "command" }>, prompt: string | undefined): { ok: true; command: Extract<WorkflowAgent, { kind: "command" }>; picked: null } | OpenRefusal {
	if (prompt === undefined) return { ok: true, command: agent, picked: null };
	const text = prompt.trim() === "" ? "" : prompt;
	const args = withWorkflowPrompt(agent.args, text);
	if (args !== null) return { ok: true, command: { ...agent, args }, picked: null };
	if (text !== "") return failed(`The ${name} workflow's agent command has no prompt to replace now. Nothing was started.`);
	return { ok: true, command: agent, picked: null };
}

/**
 * What a workflow's agent request starts, from Timber's list now, never from
 * what the window saw: the command the workflow sets, else the agent the
 * person picked (`picked`), which the caller finds in Settings, or why
 * nothing starts. An override starts the picked agent whatever the
 * workflow sets; its caller does not read the list, and passes null. A
 * request that says what was `shown` starts nothing once the workflow sets
 * something else, or when the list cannot say.
 */
export function workflowAgentOf(
	request: { repository: string; workflowAgent: NonNullable<OpenTerminalRequest["workflowAgent"]> },
	list: WorkflowList | null,
): { ok: true; command: Extract<WorkflowAgent, { kind: "command" }>; picked: null } | { ok: true; command: null; picked: string } | OpenRefusal {
	if (overridesWorkflow(request.workflowAgent)) return { ok: true, command: null, picked: request.workflowAgent.agent };
	const name = request.workflowAgent.workflow;
	if (list === null) return failed(`The ${name} workflow was not read. Nothing was started.`);
	const notConfigured = (message: string): OpenRefusal => ({ ok: false, result: { outcome: "not-configured", message } });
	const workflow = list.ok ? list.workflows.find(candidate => candidate.name === name) : undefined;
	if (workflow?.agent.kind === "none") return notConfigured(`The ${name} workflow now starts no agent (agent = false). Nothing was started.`);
	if (request.workflowAgent.shown !== undefined && workflow !== undefined && !stillShown(workflow.agent, request.workflowAgent.shown)) return notConfigured(`The agent of the ${name} workflow changed after it was shown. Nothing was started.`);
	if (workflow?.agent.kind === "command") return commandWithPrompt(name, workflow.agent, request.workflowAgent.prompt);
	// Timber does not say the workflow sets an agent: the one the person picked starts, as the dialog showed it.
	const unknown = workflow === undefined && request.workflowAgent.shown !== undefined;
	if (request.workflowAgent.agent !== undefined && !unknown) return { ok: true, command: null, picked: request.workflowAgent.agent };
	if (!list.ok) return failed(`Could not read the agent of the ${name} workflow: ${list.message} Nothing was started.`);
	if (workflow === undefined) return notConfigured(`Timber lists no workflow called "${name}" for ${request.repository} now. Nothing was started.`);
	return notConfigured(`The ${name} workflow no longer sets an agent. Nothing was started. Start one from the "+" menu.`);
}
