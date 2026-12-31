import { agentByExecutable, executableName } from "../shared/agent-registry";
import type { SavedBase, Worktree } from "../shared/model";
import { type BaseEntry, type BaseSuggestion, baseArgument, savedBaseArgument } from "../shared/rebase-command";
import { RESOLVE_HANDOFFS, type TimberSettingsReadResult } from "../shared/timber-config";
import { type BackupCreateResult, backupPausedRebaseArguments } from "../shared/backups";
import { RESOLVE_NOTE_LIMIT, type RebaseResult, rebaseResolveArguments, resolveNoteOf, shortBase } from "../shared/timber-rebase";
import { RESULT_FILE_PLACEHOLDER, describeTimberCommand } from "../shared/timber-result";
import { PASTE_TEXT_LIMIT } from "../shared/terminal";
import { isCommitHash, shortCommit } from "../shared/file-changes";
import { describeInvalidBase } from "./base-format";
import type { SubmissionOutcome } from "./store/submission";
import { describeHandoff, handoffMismatch } from "./timber-settings-format";
import type { DialogRequest, RebaseWorktreeRequest } from "./store/state";

/**
 * The words of the Rebase dialog. Pure. They say how a rebase ended, as
 * Timber's record does.
 */

/** The closed "More about rebasing" under the fields. The lines that matter for what is picked show by themselves. */
export const REBASE_MORE_TITLE = "More about rebasing";
export const REBASE_MORE = [
	"Onto takes a listed branch or any typed base. A remote branch is fetched first. A local branch picked from the list is marked local and given to Timber as refs/heads/<name>; typed, a plain name means the remote branch, so type refs/heads/<name> for a local one. A commit, by its full hash, is used as it is.",
	"Left empty, no base is passed: Timber then chooses, starting with the saved one. A base given here is saved by Timber for next time.",
	"A rebase that stops on conflicts stays paused for you to resolve in this worktree, in a terminal or with an agent.",
] as const;

/** Timber's own warning, before anything runs. */
export const REBASE_REWRITES = "Rebasing rewrites the branch's commits, including ones already pushed.";

const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

/**
 * The warning at the top of the dialog when the list knows of files Timber
 * refuses to rebase with, with how many there are, or null when it knows of
 * none. Timber decides; the dialog does not block. Merge in says it with its
 * own verb, since Timber refuses that the same way.
 */
export function describeDirty(worktree: Worktree, verb: "rebase" | "merge" = "rebase"): string | null {
	const { changes } = worktree;
	if (changes.kind !== "known" || !hasLocalChanges(worktree)) return null;
	const { modified, untracked } = changes;
	const files = [modified.length > 0 ? counted(modified.length, "modified file") : null, untracked.length > 0 ? counted(untracked.length, "untracked file") : null];
	return `${files.filter(part => part !== null).join(" and ")} here. Timber refuses to ${verb} until they are committed or moved away.`;
}

/** The warning when the saved base cannot be used, or null: why, and that Timber decides whether one given here can replace it. */
export function describeUnusableBase(base: SavedBase | null): string | null {
	return base?.kind === "invalid" ? `${describeInvalidBase(base.reason)} Timber decides whether a base given here can replace it.` : null;
}

/** What a rebase onto the typed base would do, for the picture and the sentence at the top of the dialog. */
export interface RebasePlan {
	/** The base as a person says it, or null when Timber chooses it. */
	base: string | null;
	/** The branch's commits the base does not have, and the base's the branch does not. Null when the list has no count for this base. */
	counts: { ahead: number; behind: number } | null;
	sentence: string;
}

/**
 * The base in Onto as a person says it: a picked or saved local branch by the
 * name the field shows, and typed text as typed, so a typed `main`, which
 * Timber reads as the remote branch, is never shown as the local one. Only a
 * full commit hash is shortened.
 */
function ontoName(entry: BaseEntry, onto: string): string {
	if (entry.local !== null) return entry.text.trim();
	return isCommitHash(onto) ? shortCommit(onto) : onto;
}

/** What the list knows of a base typed or saved: its name as a person says it, and the counts against it. */
export interface PickedBase {
	/** The base as a person says it, or null when Timber chooses it. */
	base: string | null;
	/** The branch's commits the base does not have, and the base's the branch does not. Null when the list has no count for this base. */
	counts: { ahead: number; behind: number } | null;
	/** Said after a count of a saved remote branch, which was made at the last fetch, or empty. */
	counted: string;
}

/** The list counts only against the base Timber saved, so any other base, or none, has no counts, and none are guessed. */
export function pickedBaseCounts(worktree: Pick<Worktree, "base" | "baseCounts">, entry: BaseEntry): PickedBase {
	const onto = baseArgument(entry);
	if (onto === null) return { base: null, counts: null, counted: "" };
	const base = ontoName(entry, onto);
	const saved = onto === savedBaseArgument(worktree.base);
	if (!saved || worktree.baseCounts?.kind !== "counted") return { base, counts: null, counted: "" };
	const { ahead, behind } = worktree.baseCounts;
	const fetched = worktree.base?.kind === "assigned" && worktree.base.ref.startsWith("refs/remotes/") ? " This was counted at the last fetch; Timber fetches it again first." : "";
	return { base, counts: { ahead, behind }, counted: fetched };
}

/** The plan for what is in Onto (`pickedBaseCounts`). */
export function rebasePlan(worktree: Pick<Worktree, "base" | "baseCounts">, entry: BaseEntry): RebasePlan {
	const { base, counts, counted: fetched } = pickedBaseCounts(worktree, entry);
	if (base === null) return { base, counts, sentence: "Moves this branch's commits on top of the base Timber chooses." };
	if (counts === null) return { base, counts, sentence: `Moves this branch's commits on top of ${base}.` };
	return { base, counts, sentence: `${planSentence(base, counts.ahead, counts.behind)}${fetched}` };
}

function planSentence(base: string, ahead: number, behind: number): string {
	if (behind === 0) return `This branch already has every commit of ${base}.`;
	const lacks = `${base}, which has ${counted(behind, "commit")} this branch does not`;
	return ahead === 0 ? `Moves this branch up to ${lacks}.` : `Moves this branch's ${counted(ahead, "commit")} on top of ${lacks}.`;
}

/** The bases Onto lists: not the worktree's own branch, which is no base for itself. It can still be typed. */
export function ontoBases(worktree: Pick<Worktree, "branch">, bases: readonly BaseSuggestion[] | null | undefined): readonly BaseSuggestion[] | null | undefined {
	return bases?.filter(branch => branch.selector !== `refs/heads/${worktree.branch}`) ?? bases;
}

/**
 * Said of a commit base, saved from a commit or a tag (issue 847): it has no
 * upstream to follow, so rebasing onto it again brings in nothing new.
 */
export const COMMIT_BASE_STAYS = "A commit base has no upstream to follow: rebasing onto it again brings in nothing new. To follow a branch, rebase onto that branch, and Timber saves it.";

/**
 * The line under Onto, about what is in the field now: what Timber does when
 * it is empty, that Timber saves it, or that it is the saved base. Null when
 * the list itself names it as the saved base.
 */
export function describeOnto(base: SavedBase | null, entry: BaseEntry, bases: readonly BaseSuggestion[] | null | undefined, remotes?: readonly string[], commitStays: string = COMMIT_BASE_STAYS): string | null {
	const onto = baseArgument(entry);
	const saved = savedBaseArgument(base);
	if (onto === null) return describeEmptyOnto(base, remotes, commitStays);
	if (onto === saved && bases?.some(branch => branch.selector === saved)) return null;
	if (onto === saved) return base?.kind === "commit" ? `Commit ${shortBase(saved)}, the base saved for this worktree, by its full hash. ${commitStays}` : "The base saved for this worktree.";
	const fetched = bases?.some(branch => branch.kind === "remote" && branch.selector === onto) ? "Timber fetches it first, and saves" : "Timber saves";
	return `${fetched} it as this worktree's base for next time.`;
}

function describeEmptyOnto(base: SavedBase | null, remotes: readonly string[] | undefined, commitStays: string): string {
	if (base?.kind === "unassigned") return "No saved base. Left empty, Timber picks one from its settings.";
	if (base?.kind === "assigned") return `Left empty, Timber chooses, starting with the saved base, ${shortBase(base.ref, remotes)}.`;
	if (base?.kind === "commit") return `Left empty, Timber chooses, starting with the saved base, ${shortCommit(base.commit)}. ${commitStays}`;
	return "Left empty, Timber chooses the base.";
}

/**
 * The warning that a rebase rewrites commits. It names the upstream when the
 * plan's counts say commits will move and some of them are there: the branch
 * then has more commits the base lacks than commits to push. Otherwise, as
 * for a base the list did not count against, it is Timber's general one.
 */
export function describeRewrites(sync: Worktree["sync"], { counts }: Pick<RebasePlan, "counts">): string {
	if (sync?.kind !== "tracking" || counts === null || counts.behind === 0 || counts.ahead <= sync.ahead) return REBASE_REWRITES;
	return `Rebasing rewrites this branch's commits. Some are already on ${sync.upstream}, so updating it afterwards takes a force push: use Force push in the desktop app.`;
}

/** The Rebase control's tooltip. */
export const REBASE_CONTROL_TITLE = "Rebase this worktree with Timber";

/** What Merge in does (issue 1629), here beside Rebase's so that the menus take nothing from ./merge-format.ts into the phone's first load. */
export const MERGE_CONTROL_TITLE = "Merge the base into this branch with Timber. Existing commits are kept.";

/** The Rebase control's tooltip when the worktree's folder is missing. */
export const REBASE_FOLDER_MISSING = "The worktree's folder is missing, so a rebase cannot start there.";

/** Whether the list shows files that Timber would refuse to rebase with. Unknown changes say nothing. */
export function hasLocalChanges(worktree: Worktree): boolean {
	const { changes } = worktree;
	return changes.kind === "known" && (changes.modified.length > 0 || changes.untracked.length > 0);
}

/** The conflicts view's Resolve button, when there is no agent to name. */
export const RESOLVE_WITH_AI = "Resolve with AI";

/** What the conflicts view's Resolve button does, as its tooltip when it can start. */
export const RESOLVE_WITH_AGENT_TITLE =
	"Run the command shown in a new terminal in this worktree. Timber makes a recovery backup of the worktree first, then starts this agent there to resolve the conflicts, and asks you before it continues the rebase.";

/** The conflicts view's two ways on, and what each does. */
export const RESOLVE_YOURSELF_TITLE = "Resolve it yourself";
export const RESOLVE_BY_AGENT_TITLE = "Let an agent resolve it";
export const RESOLVE_OR_SEND_STEPS =
	"Timber makes a recovery backup first either way. Resolve starts Timber's agent in a new terminal here, and Timber asks you before it continues the rebase. Send gives an agent you pick these files and your note, and you continue the rebase yourself.";
export const SEND_TO_AGENT_STEPS = "Pick an agent to get these files and your note. Timber makes a recovery backup first, and you continue the rebase yourself.";

/** Closed at the end of the conflicts view: Timber's own words and what it printed. */
export const CONFLICTS_OUTPUT_TITLE = "What Timber said";

/** The label of the conflicts view's optional note. */
export const RESOLVE_NOTE_LABEL = "Note for the agent";

/** In the empty note while it serves both buttons. */
export const RESOLVE_NOTE_HINT = "Optional. The agent gets it with either button.";

/** The toast when Resolve is asked for again while Timber still resolves the rebase in that worktree. */
export const RESOLVE_ALREADY_RUNNING = "Timber is already resolving this rebase. Its session is shown.";

/** Why Resolve is off. `reading` turns Send off too. */
export const RESOLVE_BLOCKED = {
	timber: "Timber is not ready, so it cannot resolve the rebase.",
	reading: "Reading Timber's settings for this repository.",
	note: `The note is longer than ${RESOLVE_NOTE_LIMIT} characters, which Timber does not take. Send to agent takes a longer one.`,
} as const;

/** Why Send to agent is off. */
export const SEND_BLOCKED = {
	timber: "Timber is not ready, so it cannot make the backup that Send to agent needs first.",
} as const;

/** The conflicts view's button that sends the conflicts to an agent the person picks (issue 779), with or without Timber's resolve beside it (issue 1181). */
export const SEND_TO_AGENT = "Send to agent\u2026";

/** What Send to agent does, as its tooltip. */
export const SEND_TO_AGENT_TITLE =
	"Pick one of this worktree's agents, or a new one. Timber backs up the worktree first, and nothing is sent if the backup is not made.";

/**
 * Why the conflicts view offers only Send to agent, without Timber's resolve,
 * and where to set what Timber's own resolve needs: the resolve handoff in
 * Settings, Agents, or with no `[agent]` at all, a coding assistant first.
 */
export const SEND_TO_AGENT_WHY = {
	"no-handoff": { text: "Timber's own resolve, with its backup and checks, needs a resolve handoff.", link: "Set it in Settings, Agents" },
	"no-agent": { text: "Timber's own resolve needs a coding assistant with a resolve handoff.", link: "Set one in Settings, Coding assistant" },
} as const;

/** In the empty note when Send to agent is the only button. */
export const SEND_NOTE_HINT = "Optional. It goes into the prompt as typed.";

/** Why Timber's own resolve is not offered, so Send to agent is the only button. */
export type SendReason = keyof typeof SEND_TO_AGENT_WHY;

/** Timber's own resolve in the conflicts view: its button, on or off, or no button at all. */
export type ResolveOffer =
	| {
		kind: "offered";
		/** "Resolve with <agent>". */
		label: string;
		/** How Timber hands the conflicts over, said under the buttons (issue 1004), such as "Timber hands the conflicts over as Codex." */
		handoff: string;
		/** Why that handoff does not match the coding assistant (`handoffMismatch`), or null. */
		mismatch: string | null;
	}
	/** Shown as `RESOLVE_WITH_AI`, off, with why. */
	| { kind: "off"; blocked: string }
	/** Timber would refuse `--resolve`, so there is no button, with why. */
	| { kind: "missing"; why: SendReason };

/** The conflicts view's two buttons for an agent, each decided on its own (issue 1181). Send to agent is always shown. */
export interface ResolveChoice {
	resolve: ResolveOffer;
	/** Why Send to agent is off, or null when it is on. */
	sendBlocked: string | null;
}

/** Under a mismatch in the Rebase dialog: where the handoff is set. */
export const HANDOFF_SETTINGS_LINK = "Set the handoff in Settings, Agents";

/**
 * The conflicts view's buttons for the repository. Send to agent is on
 * whenever Timber is ready and its settings are no longer being read, also
 * when they could not be read, since it needs nothing from them.
 */
export function resolveChoice(timberReady: boolean, settings: TimberSettingsReadResult | null): ResolveChoice {
	if (!timberReady) return { resolve: { kind: "off", blocked: RESOLVE_BLOCKED.timber }, sendBlocked: SEND_BLOCKED.timber };
	if (settings === null) return { resolve: { kind: "off", blocked: RESOLVE_BLOCKED.reading }, sendBlocked: RESOLVE_BLOCKED.reading };
	return { resolve: resolveOffer(settings), sendBlocked: null };
}

/**
 * Resolve for Timber's `[agent]` as it applies to the repository
 * (`effective` from `readTimberSettings`), named by the agent its command
 * is, or else by the command's executable. Off, with the reason, when the
 * settings cannot be read: an unreadable file may well have a handoff. With
 * no `[agent]` (left out, or turned off), or no `resolve_handoff`, Timber
 * refuses `--resolve`, so it is not offered (issue 779). Its `enabled` does
 * not matter to Timber here.
 */
function resolveOffer(settings: TimberSettingsReadResult): ResolveOffer {
	if (settings.outcome !== "read") return { kind: "off", blocked: `Timber's settings for this repository could not be read: ${settings.failure.diagnostic}` };
	const agent: unknown = settings.settings.effective.agent;
	if (typeof agent !== "object" || agent === null) return { kind: "missing", why: "no-agent" };
	const { command, resolve_handoff: handoff } = agent as { command?: unknown; resolve_handoff?: unknown };
	if (typeof command !== "string" || command === "") return { kind: "missing", why: "no-agent" };
	if (!(RESOLVE_HANDOFFS as readonly unknown[]).includes(handoff)) return { kind: "missing", why: "no-handoff" };
	return {
		kind: "offered", label: `Resolve with ${agentByExecutable(command)?.name ?? executableName(command)}`,
		handoff: `Timber hands the conflicts over as ${describeHandoff(handoff)}.`, mismatch: handoffMismatch(command, handoff),
	};
}

/** One button for an agent in the conflicts view, with the command it runs first. */
export interface AgentWayAction {
	kind: "resolve" | "send";
	label: string;
	/** Its tooltip while it is on. */
	title: string;
	/** Why it is off, or null. */
	blocked: string | null;
	commandLabel: string;
	command: string;
}

/** What the conflicts view's agent section shows. */
export interface AgentWay {
	steps: string;
	/** Why Send to agent is the only button, or null when Resolve is there too. */
	why: SendReason | null;
	/** The empty note's placeholder. */
	hint: string;
	actions: readonly AgentWayAction[];
}

/**
 * The agent section for a choice and the note as typed. The note serves both
 * buttons, but Timber's limit on it blocks only Resolve: Send pastes it as
 * typed, and only the whole prompt's paste limit applies, in the Send dialog.
 */
export function agentWay({ resolve, sendBlocked }: ResolveChoice, path: string, note: string): AgentWay {
	const send: AgentWayAction = {
		kind: "send", label: SEND_TO_AGENT, title: SEND_TO_AGENT_TITLE, blocked: sendBlocked,
		commandLabel: CONFLICTS_SEND_TEXT.backupFirst, command: describeTimberCommand(backupPausedRebaseArguments(path, RESULT_FILE_PLACEHOLDER)),
	};
	if (resolve.kind === "missing") return { steps: SEND_TO_AGENT_STEPS, why: resolve.why, hint: SEND_NOTE_HINT, actions: [send] };
	const label = resolve.kind === "offered" ? resolve.label : RESOLVE_WITH_AI;
	const timber: AgentWayAction = {
		kind: "resolve", label, title: RESOLVE_WITH_AGENT_TITLE, blocked: resolve.kind === "off" ? resolve.blocked : resolveNoteBlocked(note),
		commandLabel: `${label} runs:`, command: rebaseResolveCommandFor(path, note),
	};
	return { steps: RESOLVE_OR_SEND_STEPS, why: null, hint: RESOLVE_NOTE_HINT, actions: [timber, send] };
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
		case "refused":
			return "Timber did not back up the worktree, so nothing was sent.";
		case "failed":
			return result.ran
				? "Whether Timber backed up the worktree is not known, so nothing was sent. Look at Settings, Backups before you send again."
				: "The backup did not start, so nothing was sent.";
	}
}

/**
 * The command Resolve runs, worded from the same arguments the main
 * process runs (`rebaseResolveArguments`), with the note as Timber gets it:
 * left out when blank. A note Timber would refuse is shown left out too; the
 * button is off then (`resolveNoteBlocked`).
 */
export function rebaseResolveCommandFor(worktreePath: string, noteText: string): string {
	return describeTimberCommand(rebaseResolveArguments(worktreePath, resolveNoteOf(noteText) ?? null));
}

/** Why the note keeps Resolve off, or null when it does not. */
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
export function describeRebased(label: string, base: string | null, remotes?: readonly string[]): string {
	return `Rebased ${label} onto ${shortBase(base, remotes)}`;
}

/** The toast when there was nothing to rebase. */
export function describeUpToDate(label: string, base: string | null, remotes?: readonly string[]): string {
	return `${label} is already up to date with ${shortBase(base, remotes)}`;
}

/** The title of the dialog once the rebase stopped on conflicts. */
export function describeConflictsTitle(label: string): string {
	return `Rebase of ${label} stopped on conflicts`;
}

/** Under the conflicts view's title: where things stand, in one line. */
export function describeConflictsLead(base: string | null, remotes?: readonly string[]): string {
	return `Git paused the rebase onto ${shortBase(base, remotes)} and is waiting for these files to be resolved.`;
}

/** Over the conflicts view's list. */
export function describeConflictCount(count: number): string {
	return counted(count, "conflicted file");
}

/** What the phone says about where a rebase stopped on conflicts stands. */
export function describeConflictsAdvice(base: string | null, remotes?: readonly string[]): string {
	return `Git paused the rebase onto ${shortBase(base, remotes)}, and it was left exactly as Git left it: the app ran no Git command.`;
}

/** What to do next about the conflicts, as the dialog's "Resolve it yourself" says it, for the phone, which draws no code in a sentence. */
export const RESOLVE_YOURSELF_STEPS = "Fix and stage the files, then run git rebase --continue. To go back to before the rebase, run git rebase --abort.";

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
export function presentRebase(label: string, result: RebaseResult, remotes?: readonly string[]): RebaseShown {
	switch (result.outcome) {
		case "rebased":
			return { outcome: { ok: true, toast: describeRebased(label, result.base, remotes) }, failureKind: null, conflicts: null };
		case "up-to-date":
			return { outcome: { ok: true, toast: describeUpToDate(label, result.base, remotes) }, failureKind: null, conflicts: null };
		default:
			return presentUnfinished(result);
	}
}

/** The ways a rebase can end that keep its dialog, which a merge ends in too. */
export function presentUnfinished(result: Exclude<RebaseResult, { outcome: "rebased" | "up-to-date" }>): RebaseShown {
	const shown = (failureKind: RebaseFailureKind | null, conflicts: RebaseConflicts | null = null): RebaseShown => ({ outcome: { ok: false, failure: result.failure }, failureKind, conflicts });
	if (result.outcome === "conflicts") return shown(null, result);
	if (result.outcome === "refused") return shown("refused");
	// A run that never started changed nothing, so the words for a failed run do not fit it.
	return shown(result.ran ? "failed" : "not-run");
}

/**
 * Where the link under Send to agent opens Settings (issue 779): at the
 * scope whose `[agent]` is in effect for the repository, since Timber takes
 * `[agent]` whole from one scope. A repository with its own table, or with
 * `agent = false`, is set in its own settings; otherwise the machine's.
 * `back` is the paused Rebase dialog, given back when Settings closes.
 */
export function sendSettingsRequest(reason: SendReason, settings: TimberSettingsReadResult | null, repository: string, back: RebaseWorktreeRequest): DialogRequest {
	if (reason === "no-handoff") return handoffSettingsRequest(settings, repository, back);
	return ownsAgent(settings)
		? { kind: "settings", section: "repository", repository, group: "agent", back }
		: { kind: "settings", section: "machine", group: "agent", back };
}

/** Whether the repository has an `[agent]` of its own, turned off included, which takes the machine's place. */
function ownsAgent(settings: TimberSettingsReadResult | null): boolean {
	const own = settings?.outcome === "read" ? settings.settings.values.agent : undefined;
	return own === false || (typeof own === "object" && own !== null);
}

/** Settings, Agents, at the Rebase conflicts group of the scope whose `[agent]` is in effect for the repository: where its handoff is set. */
export function handoffSettingsRequest(settings: TimberSettingsReadResult | null, repository: string, back: RebaseWorktreeRequest): DialogRequest {
	return { kind: "settings", section: "agents", repository, group: ownsAgent(settings) ? "rebase-conflicts-repository" : "rebase-conflicts", back };
}
