/**
 * The pure decisions of opening a terminal session (see `open` in
 * ./terminals.ts) that only the main process makes: what a session is named
 * after, and when a waiting prompt is looked at again. Which requests are
 * turned down, and what a refusal says was not started, the mock engine
 * decides alike, so they are in ../shared/open-request.ts. Nothing here
 * starts, reads, or waits for anything.
 */
import type { DeliveredText } from "../shared/agent-prompt";
import { describeCommandLine } from "../shared/command-line";
import { type RestoreTag, isConversationId, isRestoreTag } from "../shared/saved-sessions";
import { type OpenTerminalRequest, type OpenTerminalResult, type SessionNaming, cleanSessionName, sessionNameBase } from "../shared/terminal";
import type { ChopInput } from "../shared/open-request";

/** Which text a prompt chop is, for the words when it is not sent. */
export function deliveredTextOf(chop: Extract<ChopInput, { kind: "prompt" }>): DeliveredText {
	if (chop.review === true) return "review";
	return chop.rebase === true ? "rebase" : "prompt";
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
