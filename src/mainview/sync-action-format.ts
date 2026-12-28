import { pullsInsteadOfRebase } from "../shared/fallback-base";
import type { OwnCommits } from "../shared/align";
import { type ForcePushRead, listReplaced } from "../shared/force-push";
import { shortCommit } from "../shared/file-changes";
import type { Repository, SyncState, Worktree } from "../shared/model";
import {
	type ActionTarget, type SyncActionKind, type SyncActionResult, actionTargetOf, applicableSyncActions, describeSyncStep, isAlignTarget, isPublishable, suggestsAlign, suggestsForcePush, syncActionSteps,
	syncTargetOf,
} from "../shared/sync-actions";
import type { SkippableSync } from "../shared/sync-confirm-setting";
import { worktreeLabel } from "./format";
import type { SubmissionOutcome } from "./store/submission";

/**
 * Words for sync actions, Pull, Push, Align, and Force push: the control on a worktree's row, its
 * menu entry, the dialog that shows the commands, and how a result is told.
 * Pure, so they can be tested without a window. What runs, and when an
 * action is offered, come from ../shared/sync-actions.ts.
 */

/** The words of one action. */
export interface SyncActionWords {
	/** On the control, the menu entry, and the dialog's button, such as "Pull". */
	label: string;
	/** Beside the progress bar while it runs. */
	running: string;
	/** Above a refusal or a failure. */
	failureTitle: string;
	/** What the dialog shows first, for the palette's hint, such as "the Git commands before they run". */
	shows: string;
	/** More words the palette finds the action by. */
	keywords: string[];
}

export const SYNC_ACTION_WORDS: Readonly<Record<SyncActionKind, SyncActionWords>> = {
	pull: { label: "Pull", running: "Pulling", failureTitle: "Could not pull", shows: "the Git commands before they run", keywords: ["git", "fast-forward", "update"] },
	push: { label: "Push", running: "Pushing", failureTitle: "Could not push", shows: "the Timber command before it runs", keywords: ["git", "publish", "upload"] },
	align: { label: "Align", running: "Aligning", failureTitle: "Could not align", shows: "the Git commands before they run, and the commits it keeps", keywords: ["git", "reset", "rewritten", "force-pushed", "upstream", "diverged"] },
	"force-push": {
		label: "Force push", running: "Force pushing", failureTitle: "Could not force push", shows: "the Timber command before it runs, and the commits it replaces",
		keywords: ["git", "publish", "upload", "rebase", "amend", "rewritten", "lease", "diverged"],
	},
};

const counted = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** The control on a row: the count it shows, or Align's or Force push's word, and what it says to a pointer and to assistive technology. */
export interface SyncControl {
	action: SyncActionKind;
	/** The count beside the arrow, as the marker it replaces showed, or "Align" or "Force push", which replace none. */
	text: string;
	/** The control's name, for assistive technology. */
	label: string;
	/** The tooltip. */
	title: string;
	/** Whether choosing it opens the dialog first. False for a Pull or Push that runs at once. */
	opensDialog: boolean;
	/** The control is off: this action runs for the worktree without a dialog, or, on a phone, nothing can be asked now. */
	busy: boolean;
	/** True only while this action runs for the worktree without a dialog: the working mark takes the arrow's place. */
	running: boolean;
	/** The Timber command that choosing it runs at once, shown wherever it is offered since no dialog shows it, or null. */
	command: string | null;
}

/**
 * How Pull and Push behave for one worktree, from the preferences and what
 * runs: `pullAsks` and `pushAsks` are false when the setting skips that dialog
 * in its repository (`confirmsSync` in ../shared/sync-confirm-setting.ts), and
 * `pulling` and `pushing` are true while one without a dialog runs there.
 */
export interface SyncOptions {
	pullAsks: boolean;
	pulling: boolean;
	pushAsks: boolean;
	pushing: boolean;
}

export const ASKING_SYNC: SyncOptions = { pullAsks: true, pulling: false, pushAsks: true, pushing: false };

/** Why Pull is off while a pull without a dialog runs in the worktree, and Push while a push does. */
export const PULLING_REASON = "Pulling now.";
export const PUSHING_REASON = "Pushing now.";

/** Why a menu or palette entry of this action is off while one without a dialog runs, or null. Align and Force push wait for either. */
function busyReason(action: SyncActionKind, { pulling, pushing }: SyncOptions): string | null {
	if (pulling && action !== "push") return PULLING_REASON;
	return pushing && action !== "pull" ? PUSHING_REASON : null;
}

/** Push's control for a branch that was never published and has commits no remote has (`isPublishable`). It always asks: publishing makes a new branch on the remote Timber picks. */
function publishControl(name: string, unpushed: number): SyncControl {
	return {
		action: "push",
		text: String(unpushed),
		label: `Push ${counted(unpushed, "commit")} from ${name}, publishing it`,
		title: `${counted(unpushed, "commit")} that no remote branch has, as of the last fetch. ${name} has not been published yet. Click to see the Timber command, then publish it and set its upstream.`,
		opensDialog: true,
		busy: false,
		running: false,
		command: null,
	};
}

/** Push's control for a branch ahead of its upstream. One that runs at once has its command in the tooltip. */
function pushControl(worktree: Worktree, { upstream, ahead }: { upstream: string; ahead: number }, { pushAsks, pushing }: SyncOptions): SyncControl {
	const name = worktreeLabel(worktree);
	const target = actionTargetOf("push", worktree.sync);
	const command = pushAsks || target === null ? null : describeSyncCommands("push", target, worktree.path).command;
	const click = command === null ? "Click to see the Timber command, then push." : `Click to push now, without asking first. Runs ${command}`;
	return {
		action: "push",
		text: String(ahead),
		label: `Push ${counted(ahead, "commit")} from ${name} to ${upstream}`,
		title: pushing ? `Pushing ${name} to ${upstream}.` : `${counted(ahead, "commit")} to push to ${upstream}. ${click}`,
		opensDialog: command === null,
		busy: pushing,
		running: pushing,
		command,
	};
}

/**
 * The controls a row shows for its worktree, one per action that applies, in
 * the order of the table. A branch that was never published and has commits
 * no remote has gets Push, which publishes it.
 */
export function describeSyncControls(worktree: Worktree, options: SyncOptions = ASKING_SYNC): SyncControl[] {
	const { sync } = worktree;
	if (worktree.branch === null) return [];
	const name = worktreeLabel(worktree);
	if (isPublishable(sync)) return [publishControl(name, sync.unpushed)];
	if (sync?.kind !== "tracking") return [];
	return applicableSyncActions(sync).map(action => {
		switch (action) {
			case "pull":
				return {
					action,
					text: String(sync.behind),
					label: `Pull ${counted(sync.behind, "commit")} into ${name} from ${sync.upstream}`,
					title: options.pulling
						? `Pulling ${sync.upstream} into ${name}.`
						: `${counted(sync.behind, "commit")} to pull from ${sync.upstream}, as of the last fetch. ${options.pullAsks ? "Click to see the commands, then pull." : "Click to pull now, without asking first."}`,
					opensDialog: options.pullAsks,
					busy: options.pulling,
					running: options.pulling,
					command: null,
				};
			case "push":
				return pushControl(worktree, sync, options);
			case "align":
				return {
					action,
					text: SYNC_ACTION_WORDS.align.label,
					label: `Align ${name} with ${sync.upstream}`,
					title: `${sync.rewrittenBy === "them" ? `${sync.upstream} was rewritten since ${name} matched it. ` : ""}Click to see the commands, then move ${name} to ${sync.upstream}. Commits only ${name} has are kept on a backup branch.`,
					// Align always asks: it takes commits off the branch.
					opensDialog: true,
					busy: busyReason(action, options) !== null,
					running: false,
					command: null,
				};
			case "force-push":
				return forcePushControl(name, sync, busyReason(action, options) !== null);
		}
	});
}

/** Force push's control for a diverged branch. It always asks: it takes commits off the remote branch. */
function forcePushControl(name: string, { upstream, rewrittenBy }: { upstream: string; rewrittenBy?: "them" | "you" }, busy: boolean): SyncControl {
	return {
		action: "force-push",
		text: SYNC_ACTION_WORDS["force-push"].label,
		label: `Force push ${name} to ${upstream}`,
		title: `${rewrittenBy === "you" ? `${name} was rebased or amended since it matched ${upstream}. ` : ""}Click to see the Timber command and the commits it replaces, then force push ${name} to ${upstream}.`,
		opensDialog: true,
		busy,
		running: false,
		command: null,
	};
}

/** The row's mark of a running pull or push where no count stands for it: no count, only the turning mark. */
function runningMark(action: SkippableSync, worktree: Worktree): SyncControl {
	const name = worktreeLabel(worktree);
	// The list may be read again while it runs, and no longer name an upstream.
	const upstream = worktree.sync?.kind === "tracking" ? worktree.sync.upstream : null;
	const label = action === "pull"
		? `Pulling ${upstream === null ? "" : `${upstream} `}into ${name}`
		: `Pushing ${name}${upstream === null ? "" : ` to ${upstream}`}`;
	return { action, text: "", label, title: `${label}.`, opensDialog: false, busy: true, running: true, command: null };
}

/** The marks alone of the pull and push that run without a dialog in the worktree, all that a snoozed row shows of them. */
export function runningMarks(worktree: Worktree, { pulling, pushing }: SyncOptions): SyncControl[] {
	return [...(pulling ? [runningMark("pull", worktree)] : []), ...(pushing ? [runningMark("push", worktree)] : [])];
}

/**
 * `describeSyncControls`, plus the mark of a pull or push that runs where no
 * control of it applies: one started from a menu or the palette, or one whose
 * branch caught up before it ended. Only the sidebar's row asks this,
 * so menus and the palette never list it. Align is left out unless Git says
 * someone else rewrote the upstream, Force push unless it says the branch was
 * rewritten here, and both while a pull or push runs.
 */
export function describeRowSyncControls(worktree: Worktree, options: SyncOptions = ASKING_SYNC): SyncControl[] {
	const controls = describeSyncControls(worktree, options).filter(control => suggestedOnRow(control, worktree.sync));
	return [...runningMarks(worktree, options).filter(mark => !controls.some(control => control.action === mark.action)), ...controls];
}

/** Whether the row draws a control that applies: a word only where Git's reflogs suggest it, and not while a pull or push runs. */
function suggestedOnRow({ action, busy }: SyncControl, sync: SyncState | null): boolean {
	if (action === "align") return suggestsAlign(sync) && !busy;
	return action !== "force-push" || (suggestsForcePush(sync) && !busy);
}

/** One sync action offered in a menu or the palette. */
export interface SyncMenuEntry {
	action: SyncActionKind;
	label: string;
	/** What it does, in a sentence or two. */
	title: string;
	opensDialog: boolean;
	/** Why it is off while a pull or push runs without a dialog, or null when it is on. */
	busyReason: string | null;
	/** The Timber command that choosing it runs at once, which the entry shows, or null. */
	command: string | null;
}

/** The menu entries a worktree's sync state offers. Never one that does not apply. */
export function syncMenuEntries(worktree: Worktree, options: SyncOptions = ASKING_SYNC): SyncMenuEntry[] {
	return describeSyncControls(worktree, options).map(control => ({ action: control.action, label: SYNC_ACTION_WORDS[control.action].label, title: control.title, opensDialog: control.opensDialog, busyReason: busyReason(control.action, options), command: control.command }));
}

/**
 * The Pull offered in place of Rebase, or null where Rebase stays. Only a
 * primary checkout whose base is its own upstream gets one
 * (`pullsInsteadOfRebase` in ../shared/fallback-base.ts). It is the row's
 * Pull when that applies, and otherwise the same Pull, also when the branch
 * is not behind, is ahead, or its upstream was rewritten: Pull fetches first
 * and only fast-forwards, so Git refuses whatever cannot be one and nothing
 * is rewritten. The More menu, the row's menu, and the palette all ask this, so they agree.
 */
export function pullInsteadOfRebase(repository: Pick<Repository, "fallbackBase">, worktree: Worktree, options: SyncOptions = ASKING_SYNC): SyncMenuEntry | null {
	if (!pullsInsteadOfRebase(repository, worktree)) return null;
	const listed = syncMenuEntries(worktree, options).find(entry => entry.action === "pull");
	if (listed !== undefined) return listed;
	const { sync } = worktree;
	if (worktree.branch === null || sync?.kind !== "tracking" || syncTargetOf(sync) === null) return null;
	const name = worktreeLabel(worktree);
	return {
		action: "pull",
		label: SYNC_ACTION_WORDS.pull.label,
		title: options.pulling
			? `Pulling ${sync.upstream} into ${name}.`
			: `Fetches ${sync.upstream} and fast-forwards ${name} to it, never rewriting its commits. ${options.pullAsks ? "Shows the commands, then pulls." : "Pulls now, without asking first."}`,
		opensDialog: options.pullAsks,
		busyReason: busyReason("pull", options),
		command: null,
	};
}

/** What the dialog shows: the first command, then each that follows, with a note saying when it runs. */
export interface SyncDialogCommands {
	command: string;
	followUps: { note: string; command: string }[];
}

/** `worktree` is the worktree's registered path, which Push names. */
export function describeSyncCommands(action: SyncActionKind, target: ActionTarget, worktree: string): SyncDialogCommands {
	const [first, ...rest] = syncActionSteps(action, target, worktree).map(describeSyncStep);
	switch (action) {
		case "pull":
			return { command: first ?? "", followUps: rest.map(command => ({ note: "Then, even when the fetch fails, on the commits fetched last:", command })) };
		case "push":
		case "force-push":
			return { command: first ?? "", followUps: [] };
		case "align": {
			const keeps = isAlignTarget(target) && target.backup !== null;
			const notes = keeps ? ["Then, only when the fetch worked, to keep the commits only this branch has:", "Then, to move the branch:"] : ["Then, only when the fetch worked:"];
			return { command: first ?? "", followUps: rest.map((command, index) => ({ note: notes[index] ?? "Then:", command })) };
		}
	}
}

/** The dialog's title, for a worktree that is in the list. */
export function describeSyncTitle(action: SyncActionKind, worktree: Worktree): string {
	return `${SYNC_ACTION_WORDS[action].label} ${worktreeLabel(worktree)}`;
}

/** The upstream as the sidebar names it, and how the branch stands against it. */
function standing(sync: SyncState | null): { upstream: string; ahead: number; behind: number } {
	return sync?.kind === "tracking" ? sync : { upstream: "its upstream", ahead: 0, behind: 0 };
}

function pullIntro(worktree: Worktree): string[] {
	const { upstream, behind } = standing(worktree.sync);
	// Pull in place of Rebase is offered also when the branch is not behind: the fetch may bring commits.
	const count = behind > 0 ? `${counted(behind, "commit")} behind ${upstream} as of the last fetch. ` : "";
	return [
		`${count}Pull fetches ${upstream} and fast-forwards ${worktreeLabel(worktree)} to it, as git pull --ff-only does. It never makes a merge commit, never rebases, and never asks for a password.`,
		`Both commands run in ${worktree.path}.`,
	];
}

function pushIntro(worktree: Worktree): string[] {
	const { sync } = worktree;
	const name = worktreeLabel(worktree);
	if (isPublishable(sync)) {
		return [
			`${counted(sync.unpushed, "commit")} that no remote branch has. ${name} has not been published yet.`,
			`Push runs timber publish, which publishes ${name} under its own name and sets its upstream. Timber picks the remote: the one set in its configuration, or the repository's only remote. It never force-pushes, never asks for a password, and refuses when it cannot tell which remote to use.`,
		];
	}
	const { upstream, ahead } = standing(sync);
	const count = sync?.kind === "tracking" ? `${counted(ahead, "commit")} ahead of ${upstream}. ` : "";
	return [
		`${count}Push runs timber publish, which pushes ${name} to ${upstream} under its own name. It never force-pushes, never asks for a password, and refuses when ${upstream} has commits this branch does not.`,
	];
}

function alignIntro(worktree: Worktree): string[] {
	const { upstream, ahead, behind } = standing(worktree.sync);
	const count = ahead > 0 ? `${counted(ahead, "commit")} ahead of and ${counted(behind, "commit")} behind ${upstream} as of the last fetch. ` : "";
	return [`${count}Align fetches ${upstream} and moves ${worktreeLabel(worktree)} to it, in ${worktree.path}. Nothing moves when the fetch fails, and Git refuses instead of losing a change that is not committed.`];
}

/** No counts: the dialog reads the branch once, and the list's may have moved on since (see `describeReplacedCommits`). */
function forcePushIntro(worktree: Worktree): string[] {
	const { upstream } = standing(worktree.sync);
	const name = worktreeLabel(worktree);
	return [`Force push runs timber publish, which replaces ${upstream} with ${name}, only while ${upstream} is still at the commit the command names, its commit as of the last fetch. Otherwise nothing is pushed. It never force-pushes a default branch and never asks for a password.`];
}

const INTROS: Readonly<Record<SyncActionKind, (worktree: Worktree) => string[]>> = { pull: pullIntro, push: pushIntro, align: alignIntro, "force-push": forcePushIntro };

/** What the dialog says above the commands. */
export const describeSyncIntro = (action: SyncActionKind, worktree: Worktree): string[] => INTROS[action](worktree);

/** What the Align and Force push dialogs list: a sentence, and a line for each commit that is named. */
export interface OwnCommitsLook {
	text: string;
	lines: CommitLine[];
	/** How many more there are than the lines name, in words, or null. */
	more: string | null;
}

export interface CommitLine {
	commit: string;
	short: string;
	subject: string;
	/** Said before the subject, such as that the commit was never in the branch. */
	mark?: string;
}

/** What the Force push dialog lists, with a warning when some of it was never in the branch. */
export interface ReplacedCommitsLook extends OwnCommitsLook {
	warning: string | null;
}

/** The commits Force push replaces on the upstream, as read. */
export function describeReplacedCommits(read: Extract<ForcePushRead, { outcome: "read" }>): ReplacedCommitsLook {
	const { replaced, unseen, branch } = read;
	const upstream = read.upstreamRef.replace(/^refs\/remotes\//, "");
	if (replaced.count === 0) return { text: `${upstream} has no commits that ${branch} lacks, so nothing is replaced.`, lines: [], more: null, warning: null };
	const lines = listReplaced(read).map(each => ({ commit: each.commit, short: shortCommit(each.commit), subject: each.subject, ...(each.unseen ? { mark: `Never in ${branch}` } : {}) }));
	const rest = replaced.count - lines.length;
	const one = unseen.count === 1;
	return {
		text: `${counted(replaced.count, "commit")} on ${upstream} will be replaced:`,
		lines,
		more: rest > 0 ? `and ${rest} more` : null,
		warning: unseen.count === 0 ? null : `Warning: ${counted(unseen.count, "commit")} on ${upstream} ${one ? "was" : "were"} never in ${branch}, as far as Git's reflog says. Force push removes ${one ? "it" : "them"} from ${upstream}.`,
	};
}

/** The commits Align keeps on `backup`, or that there are none. */
export function describeOwnCommits(own: OwnCommits, name: string, upstream: string, backup: string | null): OwnCommitsLook {
	if (own.count === 0 || backup === null) return { text: `Every commit of ${name} was on ${upstream} before, so there is nothing to keep.`, lines: [], more: null };
	const rest = own.count - own.listed.length;
	return {
		text: `${counted(own.count, "commit")} ${own.count === 1 ? "was" : "were"} never on ${upstream}, as far as Git's reflog says. Align keeps ${own.count === 1 ? "it" : "them"} on ${backup} first, and Undo puts ${name} back:`,
		lines: own.listed.map(({ commit, subject }) => ({ commit, short: shortCommit(commit), subject })),
		more: rest > 0 ? `and ${rest} more` : null,
	};
}

/**
 * The note under a refusal. For a branch that diverged, the way on is Rebase,
 * unless Rebase is not offered there (`rebaseOffered` false, for a primary
 * checkout whose base is its own upstream, where Pull takes its place): then
 * it is to be sorted out in a terminal. Timber's own words say why it refused a push.
 */
export function describeSyncRefusalNote(result: SyncActionResult, rebaseOffered = true): string | null {
	if (result.outcome !== "refused") return null;
	// Timber refuses a force push for several reasons, so this does not say which: its own words do.
	if (result.action === "force-push") return "Timber refused, so nothing was pushed. If the remote branch moved, fetch, then open Force push again to see its commits.";
	switch (result.reason) {
		case "diverged":
			return rebaseOffered
				? "The branch has commits its upstream does not, so it cannot be fast-forwarded. Rebase it onto its upstream instead, from Rebase in the worktree's header or the command palette. Nothing was changed."
				: "The branch has commits its upstream does not, so it cannot be fast-forwarded. Its upstream is its base, so the app does not rebase it: decide in a terminal whether to keep, move, or drop those commits. Nothing was changed.";
		case "local-changes":
			if (result.action === "align") return "Commit, stash, or move the files in the way, then align again. The branch did not move, and your files are as they were.";
			return "Commit or put away the changes Git names, then pull again. Nothing was changed, and your files are as they were.";
		case "timber-refused":
			return "Timber refused, so nothing was pushed and no branch changed.";
	}
}

/**
 * How a Push that published a branch with no upstream is told. `upstream` is
 * the branch's upstream as the list read it again afterwards, or null when
 * the list does not say.
 */
export function presentPublishResult(label: string, upstream: string | null, result: SyncActionResult): SubmissionOutcome {
	if (result.outcome !== "done") return { ok: false, failure: result.failure };
	const where = upstream === null ? "" : ` to ${upstream}`;
	return { ok: true, toast: result.moved ? `Published ${label}${where} and set its upstream.` : `${label} was already published${where}.`, problem: false };
}

/** What a force push that worked came to. It says commits were replaced only when Timber's record did. */
function forcePushToast(label: string, upstream: string, { moved, replaced }: Extract<SyncActionResult, { outcome: "done" }>): string {
	if (!moved) return `${upstream} is already at the commit of ${label}.`;
	return replaced ? `Force pushed ${label} to ${upstream}, replacing commits there.` : `Pushed ${label} to ${upstream}.`;
}

/** How a result is told: a toast when it worked, Git's words in the dialog otherwise. */
export function presentSyncResult(action: SyncActionKind, label: string, upstream: string, result: SyncActionResult): SubmissionOutcome {
	if (result.outcome !== "done") return { ok: false, failure: result.failure };
	switch (action) {
		case "pull": {
			const fetched = result.fetchFailure === null
				? ""
				: ` The fetch failed, so these are the commits fetched last. Git said: ${result.fetchFailure.message}`;
			const moved = result.moved ? `Pulled ${upstream} into ${label}.` : `${label} already has every commit of ${upstream}.`;
			return { ok: true, toast: `${moved}${fetched}`, problem: result.fetchFailure !== null };
		}
		case "push":
			return { ok: true, toast: result.moved ? `Pushed ${label} to ${upstream}.` : `${upstream} already has every commit of ${label}.`, problem: false };
		case "force-push":
			return { ok: true, toast: forcePushToast(label, upstream, result), problem: false };
		case "align": {
			const backup = result.aligned?.backup ?? null;
			const kept = backup === null ? "" : ` The commits only it had are on ${backup.branch}.`;
			return { ok: true, toast: result.moved ? `Aligned ${label} with ${upstream}.${kept}` : `${label} is already at ${upstream}.`, problem: false };
		}
	}
}

/** The target a dialog shows and sends for an action, read from the worktree as the list has it. */
export const actionTargetOfWorktree = (action: SyncActionKind, worktree: Worktree | null): ActionTarget | null => worktree === null ? null : actionTargetOf(action, worktree.sync);
