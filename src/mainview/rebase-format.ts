import { agentByExecutable, executableName } from "../shared/agent-registry";
import type { Worktree } from "../shared/model";
import { RESOLVE_HANDOFFS, type TimberSettingsReadResult } from "../shared/timber-config";
import type { BackupCreateResult } from "../shared/backups";
import { RESOLVE_NOTE_LIMIT, type RebaseResult, rebaseResolveArguments, resolveNoteOf, shortBase } from "../shared/timber-rebase";
import { describeTimberCommand } from "../shared/timber-result";
import { PASTE_TEXT_LIMIT } from "../shared/terminal";
import type { SubmissionOutcome } from "./store/submission";
import type { DialogRequest, RebaseWorktreeRequest } from "./store/state";

/**
 * The words of the Rebase dialog. Pure. They say how a rebase ended, as
 * Timber's record does.
 */

/** Under the Onto field. */
export const REBASE_ONTO_HINT =
	"It starts as the base Timber saved for this worktree, when Timber reports one. Leave it empty to pass no base: Timber then chooses, starting with the saved one. A base given here is saved by Timber for next time. A remote branch is fetched first; a local branch, refs/heads/<name>, or a commit, by its full hash, is used as it is.";

/** Timber's own warning, before anything runs. */
export const REBASE_REWRITES = "Rebasing rewrites the branch's commits, including ones already pushed.";

/** Shown when the list knows of files that Timber refuses to rebase with. Timber decides; the dialog does not block. */
export const REBASE_DIRTY_NOTE =
	"The list shows modified or untracked files here. Timber refuses to rebase a worktree that has any, until they are committed or moved away.";

/** The Rebase control's tooltip. */
export const REBASE_CONTROL_TITLE = "Rebase this worktree with Timber";

/** The Rebase control's tooltip when the worktree's folder is missing. */
export const REBASE_FOLDER_MISSING = "The worktree's folder is missing, so a rebase cannot start there.";

/** Whether the list shows files that Timber would refuse to rebase with. Unknown changes say nothing. */
export function hasLocalChanges(worktree: Worktree): boolean {
	const { changes } = worktree;
	return changes.kind === "known" && (changes.modified.length > 0 || changes.untracked.length > 0);
}

/** What the dialog does under its title when Timber reports how the rebase ended. */
export const REBASE_REPORTS_RESULT =
	"Timber rebases this worktree, and this dialog shows how it ended. A rebase that stops on conflicts stays paused for you to resolve in this worktree, in a terminal or with Timber's configured agent.";

/** The conflicts view's agent button, when there is no agent to name. */
export const RESOLVE_WITH_AI = "Resolve with AI";

/** What the conflicts view's agent button does, as its tooltip when it can start. */
export const RESOLVE_WITH_AGENT_TITLE =
	"Run the command shown in a new terminal in this worktree. Timber makes a recovery backup of the worktree first, then starts this agent there to resolve the conflicts, and asks you before it continues the rebase.";

/** The label of the conflicts view's optional note. */
export const RESOLVE_NOTE_LABEL = "Note for the agent";

/** Under the note. */
export const RESOLVE_NOTE_HINT = "Optional. Timber adds it to what it tells the agent, as typed, with spaces at either end trimmed. Leave it empty to add nothing.";

/** The toast when Resolve is asked for again while Timber still resolves the rebase in that worktree. */
export const RESOLVE_ALREADY_RUNNING = "Timber is already resolving this rebase. Its session is shown.";

/** Why the agent button is off. */
export const RESOLVE_BLOCKED = {
	timber: "Timber is not ready, so it cannot resolve the rebase.",
	reading: "Reading Timber's settings for this repository.",
	note: `The note is longer than ${RESOLVE_NOTE_LIMIT} characters, which Timber does not take.`,
} as const;

/** The conflicts view's agent button when Timber cannot resolve: it sends the conflicts to an agent the app picks (issue 779). */
export const SEND_TO_AGENT = "Send to agent\u2026";

/** What Send to agent does, as its tooltip. */
export const SEND_TO_AGENT_TITLE =
	"Pick one of this worktree's agents, or a new one. Timber backs up the worktree first, and nothing is sent if the backup is not made.";

/**
 * Why the conflicts view offers Send to agent in place of Timber's resolve,
 * and where to set what Timber's own resolve needs: the resolve handoff in
 * Settings, Agents, or with no `[agent]` at all, a coding assistant first.
 */
export const SEND_TO_AGENT_WHY = {
	"no-handoff": { text: "Timber's own resolve, with its backup and checks, needs a resolve handoff.", link: "Set it in Settings, Agents" },
	"no-agent": { text: "Timber's own resolve needs a coding assistant with a resolve handoff.", link: "Set one in Settings, Coding assistant" },
} as const;

/** Under the note when it goes into the prompt the app sends. */
export const SEND_NOTE_HINT = "Optional. It goes into the prompt as typed. Leave it empty to add nothing.";

/** Why Timber's own resolve cannot run, so the app offers to send the conflicts instead. */
export type SendReason = keyof typeof SEND_TO_AGENT_WHY;

/** The conflicts view's agent button: the agent to name, or why it cannot start, or that it sends to an agent instead. */
export interface ResolveChoice {
	/** "Resolve with <agent>", `RESOLVE_WITH_AI` when there is none, or `SEND_TO_AGENT`. */
	label: string;
	/** Why the button is off, or null when it starts Timber or sends. */
	blocked: string | null;
	/** Set when the button sends the conflicts to an agent instead of Timber resolving, with why. */
	send: SendReason | null;
}

/**
 * The button for Timber's `[agent]` as it applies to the repository
 * (`effective` from `readTimberSettings`; null while it is read), named by
 * the agent its command is, or else by the command's executable. Off, with
 * the reason, while Timber is not ready or the settings are read or cannot
 * be read: an unreadable file may well have a handoff. With no `[agent]`
 * (left out, or turned off), or no `resolve_handoff`, Timber refuses
 * `--resolve`, so the button sends the conflicts to an agent the app picks
 * instead (issue 779). Its `enabled` does not matter to Timber here.
 */
export function resolveChoice(timberReady: boolean, settings: TimberSettingsReadResult | null): ResolveChoice {
	const off = (blocked: string): ResolveChoice => ({ label: RESOLVE_WITH_AI, blocked, send: null });
	const send = (reason: SendReason): ResolveChoice => ({ label: SEND_TO_AGENT, blocked: null, send: reason });
	if (!timberReady) return off(RESOLVE_BLOCKED.timber);
	if (settings === null) return off(RESOLVE_BLOCKED.reading);
	if (settings.outcome !== "read") return off(`Timber's settings for this repository could not be read: ${settings.failure.diagnostic}`);
	const agent: unknown = settings.settings.effective.agent;
	if (typeof agent !== "object" || agent === null) return send("no-agent");
	const { command, resolve_handoff: handoff } = agent as { command?: unknown; resolve_handoff?: unknown };
	if (typeof command !== "string" || command === "") return send("no-agent");
	if (!(RESOLVE_HANDOFFS as readonly unknown[]).includes(handoff)) return send("no-handoff");
	return { label: `Resolve with ${agentByExecutable(command)?.name ?? executableName(command)}`, blocked: null, send: null };
}

/**
 * The prompt Send to agent pastes (issue 779): the paused rebase, each
 * conflicted file on its own line, quoted so a name with spaces, quotes, or
 * a line break stays one line, what to do with them, and what not to do.
 * The note goes in as typed, after it, when it is not blank; only its line
 * endings become plain line breaks, since a paste must not hold a carriage
 * return. Exactly what is pasted: the preview shows this text.
 */
export function rebaseConflictsPrompt(conflicts: readonly string[], note: string): string {
	const lines = [
		"The rebase in this worktree is paused on conflicts. Resolve the conflicts in these files, then stage each resolved file with git add:",
		"",
		...conflicts.map(file => `- ${JSON.stringify(file)}`),
		"",
		"Do not run git rebase --continue, git rebase --abort, or git rebase --skip, and do not commit. I will continue the rebase myself.",
	];
	if (note.trim() !== "") lines.push("", `Note: ${note.replace(/\r\n?/g, "\n")}`);
	return lines.join("\n");
}

/**
 * The Send dialog's words for rebase conflicts (issue 779), where the review
 * dialog's speak of a review. There is no Copy: the conflicts go only after
 * Timber's backup, so the way out with no agent is a terminal.
 */
export const CONFLICTS_SEND_TEXT = {
	title: "Send rebase conflicts",
	preview: "The prompt, exactly as it will be pasted",
	waits: "This agent is waiting for you, such as for an approval. The prompt would go into that answer. Answer it first, or pick another agent.",
	paste: "The prompt is pasted into the agent's input as one paste once the backup is made. Nothing is sent until you press Enter there.",
	newAgent: "Starts it here once the backup is made, then pastes the prompt once it is ready. Command:",
	problem: "The rebase conflicts were not sent",
	noAgent: "Set one up in Settings, Agents, or close this and open a terminal in the worktree.",
	insteadOfNew: "Pick a running agent instead",
	backupFirst: "Before anything is sent, Timber backs up the worktree with:",
	sending: "Backing up and sending",
} as const;

/** A conflicts prompt longer than one paste takes: the note is what can be cut. */
export function conflictsTooLong(length: number): string {
	return `The prompt is ${length} characters, more than one paste can take (${PASTE_TEXT_LIMIT}). Shorten the note in the Rebase dialog.`;
}

/** Why the prompt cannot be pasted, from the paste's own rule, such as a control character in the note. */
export function conflictsPromptProblem(problem: string): string {
	return `The prompt cannot be pasted: ${problem} Change the note in the Rebase dialog.`;
}

/** A toast's words for one kind of text a new agent pastes once it is ready, with no Enter. */
export interface PastedWords {
	started: (name: string) => string;
	sent: (name: string) => string;
	notPasted: (message: string) => string;
}

/** The toasts of rebase conflicts sent to an agent, each naming the backup Timber made first. */
export function conflictsWords(backup: string): PastedWords {
	const made = `Recovery backup: ${backup}.`;
	return {
		started: name => `${name} is starting. The rebase conflicts are pasted once it is ready, and nothing is sent until you press Enter there. ${made}`,
		sent: name => `Rebase conflicts pasted into ${name}. Press Enter there to send them. ${made}`,
		notPasted: message => `The rebase conflicts were not pasted: ${message} ${made}`,
	};
}

/** Said with a send that failed after the backup was made: a second try from the dialog makes no second backup. */
export function describeBackupMade(backup: string): string {
	return `Recovery backup ${backup} was made; sending again from here uses it.`;
}

/** The toast when Timber made the backup but exited with 1, because removing expired backups before it did not finish. */
export function describeBackupWarning(backup: string): string {
	return `Recovery backup ${backup} was made, but Timber could not remove every expired backup first. Look at Settings, Backups.`;
}

/** Why nothing was sent: Timber did not make the backup, or it is not known whether it did. */
export function backupNotMade(result: Exclude<BackupCreateResult, { outcome: "created" }>): string {
	switch (result.outcome) {
		case "unsupported":
			return "This Timber has no timber backup create --paused-rebase, so the worktree was not backed up and nothing was sent. Update Timber to a release that has it, or set a resolve handoff in Settings, Agents, to use Timber's own resolve.";
		case "refused":
			return "Timber did not back up the worktree, so nothing was sent.";
		case "failed":
			return result.ran
				? "Whether Timber backed up the worktree is not known, so nothing was sent. Look at Settings, Backups before you send again."
				: "The backup did not start, so nothing was sent.";
	}
}

/**
 * The command the agent button runs, worded from the same arguments the main
 * process runs (`rebaseResolveArguments`), with the note as Timber gets it:
 * left out when blank. A note Timber would refuse is shown left out too; the
 * button is off then (`resolveNoteBlocked`).
 */
export function rebaseResolveCommandFor(worktreePath: string, noteText: string): string {
	return describeTimberCommand(rebaseResolveArguments(worktreePath, resolveNoteOf(noteText) ?? null));
}

/** Why the note keeps the agent button off, or null when it does not. */
export function resolveNoteBlocked(noteText: string): string | null {
	return resolveNoteOf(noteText) === undefined ? RESOLVE_BLOCKED.note : null;
}

/** Above Timber's reason when it refused to start. */
export const REBASE_REFUSED_TITLE = "Timber refused the rebase";

/** Below a refusal. Timber refuses before it changes anything. */
export const REBASE_REFUSED_NOTE = "Nothing was changed.";

/** Above the reason when the rebase failed. */
export const REBASE_FAILED_TITLE = "The rebase failed";

/** Below a failure. A failed rebase can have changed the branch, so it does not say that nothing changed. */
export const REBASE_FAILED_NOTE =
	"The list was read again. Check the branch and the worktree before you try again, because a failed rebase can leave them changed.";

/** Above the reason when the app refused before it ran anything. */
export const REBASE_NOT_RUN_TITLE = "The rebase did not run";

/** The toast when the branch was rebased. */
export function describeRebased(label: string, base: string | null): string {
	return `Rebased ${label} onto ${shortBase(base)}`;
}

/** The toast when there was nothing to rebase. */
export function describeUpToDate(label: string, base: string | null): string {
	return `${label} is already up to date with ${shortBase(base)}`;
}

/** The title of the dialog once the rebase stopped on conflicts. */
export function describeConflictsTitle(label: string): string {
	return `Rebase of ${label} stopped on conflicts`;
}

/** What the conflicts view says about where things stand. What to do next follows it, with the Git commands set as code. */
export function describeConflictsAdvice(base: string | null): string {
	return `Git paused the rebase onto ${shortBase(base)}, and it was left exactly as Git left it: the app ran no Git command.`;
}

/** Why a rebase that ran left the dialog open, to choose the words above its failure. */
export type RebaseFailureKind = "refused" | "failed" | "not-run";

/** A rebase that stopped on conflicts, as `readRebaseResult` reports it. */
export type RebaseConflicts = Extract<RebaseResult, { outcome: "conflicts" }>;

/** What the dialog does with one answer. */
export interface RebaseShown {
	/** What the submission comes to: a toast that closes the dialog, or a failure that keeps it open. */
	outcome: SubmissionOutcome;
	/** Which words go above a failure. Null when the dialog closes or switches to the conflicts view. */
	failureKind: RebaseFailureKind | null;
	/** Set when the dialog switches to the conflicts view. */
	conflicts: RebaseConflicts | null;
}

/**
 * How the dialog shows each way a rebase can end. A rebase or an up to date
 * branch closes the dialog with a toast. Conflicts switch it to the list of
 * files. Everything else stays open with Timber's reason, or the app's own
 * words when it never ran Timber.
 */
export function presentRebase(label: string, result: RebaseResult): RebaseShown {
	switch (result.outcome) {
		case "rebased":
			return { outcome: { ok: true, toast: describeRebased(label, result.base) }, failureKind: null, conflicts: null };
		case "up-to-date":
			return { outcome: { ok: true, toast: describeUpToDate(label, result.base) }, failureKind: null, conflicts: null };
		case "conflicts":
			return { outcome: { ok: false, failure: result.failure }, failureKind: null, conflicts: result };
		case "refused":
			return { outcome: { ok: false, failure: result.failure }, failureKind: "refused", conflicts: null };
		case "failed":
			// A run that never started changed nothing, so the words for a failed rebase do not fit it.
			return { outcome: { ok: false, failure: result.failure }, failureKind: result.ran ? "failed" : "not-run", conflicts: null };
	}
}

/**
 * Where the link under Send to agent opens Settings (issue 779): at the
 * scope whose `[agent]` is in effect for the repository, since Timber takes
 * `[agent]` whole from one scope. A repository with its own table, or with
 * `agent = false`, is set in its own settings; otherwise the machine's.
 * `back` is the paused Rebase dialog, given back when Settings closes.
 */
export function sendSettingsRequest(reason: SendReason, settings: TimberSettingsReadResult | null, repository: string, back: RebaseWorktreeRequest): DialogRequest {
	const own = settings?.outcome === "read" ? settings.settings.values.agent : undefined;
	const repositoryOwn = own === false || (typeof own === "object" && own !== null);
	if (reason === "no-handoff") return { kind: "settings", section: "agents", repository, group: repositoryOwn ? "rebase-conflicts-repository" : "rebase-conflicts", back };
	return repositoryOwn
		? { kind: "settings", section: "repository", repository, group: "agent", back }
		: { kind: "settings", section: "machine", group: "agent", back };
}
