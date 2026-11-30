/**
 * The pure decisions of opening a terminal session (see `open` in
 * ./terminals.ts): which requests are turned down before anything is looked
 * up, what a refusal says was not started, what a session is named after,
 * and when a waiting prompt is looked at again. Nothing here starts,
 * reads, or waits for anything.
 */
import type { DeliveredText } from "../shared/agent-prompt";
import { describeCommandLine } from "../shared/command-line";
import { type RestoreTag, isConversationId, isRestoreTag } from "../shared/saved-sessions";
import { type OpenTerminalRequest, type OpenTerminalResult, type SessionNaming, cleanSessionName, pasteProblem, sessionNameBase } from "../shared/terminal";
import { type OpenRefusal, reviewChopOf, startsOther, workflowRequestReadable } from "../shared/open-request";
import { isWorkflowName } from "../shared/workflows";

/**
 * A chop to start a new session with (see `TerminalSessions.open`): a
 * command chop typed into a new shell named after it, or a prompt chop sent
 * to a new agent once it is ready (see ../shared/agent-prompt.ts).
 */
export type ChopInput =
	/** `name` names the session. `text` is as `pasteProblem` accepts it. */
	| { kind: "command"; name: string; text: string }
	/**
	 * `text` is as `pasteProblem` accepts it. The session is named as any
	 * agent's. With `review`, the text is a review from the window
	 * (`OpenTerminalRequest.review`), pasted with no Enter. With `rebase`, it
	 * is the prompt to resolve a paused rebase (../shared/rebase-agent.ts),
	 * sent as any prompt is, and only the words for a prompt that was not
	 * sent differ.
	 */
	| { kind: "prompt"; text: string; review?: boolean; rebase?: boolean };

/** Which text a prompt chop is, for the words when it is not sent. */
export function deliveredTextOf(chop: Extract<ChopInput, { kind: "prompt" }>): DeliveredText {
	if (chop.review === true) return "review";
	return chop.rebase === true ? "rebase" : "prompt";
}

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
	if (pasteProblem(chop.text) !== null) return "The prompt cannot be sent to an agent. Nothing was started.";
	return null;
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

/** The checks of a request made before anything is looked up, in order. Answers the chop to start with, a review becoming a prompt chop. */
export function checkOpenRequest(request: OpenTerminalRequest, chop: ChopInput | undefined, editor: unknown): { ok: true; chop: ChopInput | undefined } | OpenRefusal {
	const problem = chopRequestProblem(request, chop, editor);
	if (problem !== null) return failed(problem);
	const reviewed = reviewChopOf(request, chop);
	if (!reviewed.ok) return reviewed;
	if (!workflowRequestReadable(request)) return failed("The request for a workflow's agent cannot be read. Nothing was started.");
	return reviewed;
}

/** Whether a request for a worktree's Timber setup can be read: a workflow is only ever a workflow name, so it can never read as an option. */
export function setupRequestReadable(setup: OpenTerminalRequest["timberWorktreeSetup"], agentFound: boolean): setup is { workflow?: string } {
	return !agentFound && typeof setup === "object" && setup !== null
		&& (setup.workflow === undefined || isWorkflowName(setup.workflow));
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

/**
 * A conversation, a name, and a restore tag from before a restart, read only
 * as a UUID, a clean name, and a tag, only for an agent from Settings or a
 * shell (`own`), and never for a Timber command, an arena attempt, or a
 * workflow's own agent.
 */
export function savedPartsOf(request: OpenTerminalRequest, own: boolean, agentFound: boolean, chop: ChopInput | undefined): { resume: string | null; name: string | null; restored: RestoreTag | null } {
	return {
		resume: own && agentFound && isConversationId(request.resume) ? request.resume : null,
		name: own && chop === undefined ? cleanSessionName(request.name) : null,
		restored: own && isRestoreTag(request.restore) ? { worktree: request.restore.worktree, index: request.restore.index } : null,
	};
}

/**
 * What a new session is named after, before a number makes it unique. An
 * attempt's session is named after its label, which is how the arena names it
 * everywhere. A chop's session is named after the chop, whatever the naming in
 * Settings, as Setup is.
 */
export function sessionBaseOf(options: { chop: ChopInput | undefined; savedName: string | null; timberRun: boolean; launched: boolean; fixedName: boolean; naming: SessionNaming; base: string; branch: string | null }): string {
	if (options.chop?.kind === "command") return options.chop.name;
	if (options.savedName !== null) return options.savedName;
	if (options.timberRun || options.fixedName) return options.base;
	return sessionNameBase(options.naming, options.base, options.branch, options.launched);
}

/** The answer when an agent's executable is not found as given. */
export function lookupRefusal(lookup: { reason: string; message: string }, command: string, executable: string): OpenTerminalResult {
	return lookup.reason === "relative"
		? { outcome: "failed", command, message: lookup.message }
		: { outcome: "not-found", command, executable, message: lookup.message };
}

/** The answer when an agent's executable is a Windows batch file, which the app does not start. */
export function batchRefusal(path: string, argv: string[], name: string, section: string): OpenTerminalResult {
	return {
		outcome: "failed",
		command: describeCommandLine(argv),
		message: `${path} is a batch file, which Windows runs through cmd.exe, so the app does not start ${name} with it. Use ${name}'s own .exe, as a full path if needed, in ${section}. Nothing was started.`,
	};
}

/**
 * The agent's own conversation for an agent from Settings: `resume` when it
 * is still there (`exists` asks the agent's own folder), else a fresh one
 * when its recipe starts one, else none. A new id is made only for a fresh
 * one.
 */
export function conversationPick(options: {
	recipe: { fresh: readonly string[] | null } | null;
	resume: string | null;
	folder: string | null;
	exists: (id: string, folder: string) => boolean;
	newId: () => string;
	/** Whether a fresh conversation may start; false for a typed agent, which comes back in its own or not at all. */
	fresh?: boolean;
}): { resume: string } | { fresh: string } | null {
	const { recipe, resume, folder } = options;
	if (recipe !== null && resume !== null && folder !== null && options.exists(resume, folder)) return { resume };
	if (recipe?.fresh && options.fresh !== false) return { fresh: options.newId() };
	return null;
}

/**
 * How long until a waiting prompt is looked at again: at the deadline, or
 * sooner for an agent that never probed, once it may have gone quiet or been
 * on long enough.
 */
export function nextPromptWait(options: { left: number; waitsForReport: boolean; pasteOn: boolean; quietWait: number; busyWait: number }): number {
	const waits = options.waitsForReport || !options.pasteOn ? [] : [options.quietWait, options.busyWait].filter(wait => wait > 0);
	return Math.min(options.left, ...waits);
}
