import { messageOf } from "../shared/error-message";
import type { SyncState, Worktree } from "../shared/model";
import type { PhoneEngine } from "../shared/phone/methods";
import { PERMISSION_REFUSED, type PhonePermissions } from "../shared/phone/settings";
import type { TerminalSession } from "../shared/terminal";
import { type DoneApplyResult, type DoneOptions, type DonePreview, type DoneReviewOutcome, DONE_PREVIEW_MINUTES, describeDoneApply, describeDonePreview, doneRemovedWorktree, doneReviewOption, reviewsNotDone } from "../shared/timber-done";
import { DONE_PREVIEW_COMMAND_LABEL, DONE_REVIEW_STAYS, describeBranchEffect, describeDone, describeIgnoredEffect, describeRemoteEffect, describeReviewsLeft, describeUnpublishedCommits } from "../mainview/done-format";
import { describeDoneSessionsWarning } from "../mainview/terminal-format";
import { failureText } from "../shared/failure-text";
import { worktreeName } from "./phone-format";

/**
 * The words and the plain steps of the phone's Done sheet (issue 458). Pure. The phone only shows what the desktop's
 * preview says and what Timber answered: no rule about what may be removed is decided here.
 */

/** Why the Branch sheet's Done is off, or null. Permissions not known yet do not turn it off: the desktop refuses what is not allowed. */
export const doneOff = (permissions: PhonePermissions | null): string | null => (permissions?.removal === false ? PERMISSION_REFUSED.removal : null);

/** The desktop's warning about the sessions that run in the worktree and end with it, or null when none runs. */
export function doneSessions(sessions: readonly Pick<TerminalSession, "worktree" | "state">[], worktree: string): string | null {
	const running = sessions.filter(session => session.worktree === worktree && session.state.kind === "running").length;
	return running === 0 ? null : describeDoneSessionsWarning(running);
}

/** The sheet's title. */
export const doneTitle = (worktree: Worktree): string => `Done with ${worktreeName(worktree)}`;

/** The choices the sheet's boxes make, as the preview is asked. `deleteReview` is only ever on where the switch is offered. */
export interface DoneChoices {
	keepBranch: boolean;
	keepIgnored: boolean;
	deleteReview: boolean;
}

export const NO_DONE_CHOICES: DoneChoices = { keepBranch: false, keepIgnored: false, deleteReview: false };

/**
 * The preview's options, as it is asked and as its command is shown: the phone's choices, with Timber's own base. The
 * switch is only offered for a merged pull request, so on asks for Timber's own rule, never `--delete-review`.
 */
export const doneOptionsOf = ({ keepBranch, keepIgnored, deleteReview }: DoneChoices): DoneOptions =>
	({ keepBranch, keepIgnored, base: null, review: doneReviewOption(deleteReview, true, keepBranch) });

/** The preview command as it is shown. */
export const donePreviewCommand = (path: string, choices: DoneChoices): string => describeDonePreview(path, doneOptionsOf(choices));

/** The removal command, as it is shown with the preview. */
export const doneApplyCommand = (path: string): string => describeDoneApply(path);

/** What the sheet says will happen. The time is only a hint: Timber alone decides whether a preview still holds. */
export function doneNote(preview: DonePreview): string {
	const branch = preview.worktree.branch !== null && !preview.options.keepBranch ? " and its local branch" : "";
	const until = Number.isFinite(preview.expiresAt) ? `, about ${new Date(preview.expiresAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "";
	return `Timber removes this worktree's folder${branch}. Timber listed what goes below. The preview runs out after ${DONE_PREVIEW_MINUTES} minutes${until}.`;
}

/** The line about the review, as the desktop's dialog says it: what the preview says where the switch is offered, else that it stays. */
export const doneReviewLine = (preview: DonePreview, offered: boolean): string =>
	offered ? describeRemoteEffect(preview, !preview.options.keepReview) : DONE_REVIEW_STAYS;

/** The label over the preview command, as the desktop's dialog words it. */
export const DONE_PREVIEW_LABEL = DONE_PREVIEW_COMMAND_LABEL;

/**
 * What the desktop's dialog warns about beyond the list: commits that may exist only on the branch that goes (its own
 * words, from how the branch stood when the list was read), that the worktree is on a detached HEAD, and why Timber could not list the changed files. A list that
 * has another branch checked out by now says nothing of the branch the preview names; Timber refuses that preview.
 */
export function doneCautions(preview: DonePreview, listed: { branch: string | null; sync: SyncState | null }): string[] {
	const { changes } = preview.worktree;
	const commits = describeUnpublishedCommits(preview, listed.branch === preview.worktree.branch ? listed.sync : null);
	const lines: string[] = [];
	if (changes.kind === "unknown") lines.push(`Timber could not list the modified and untracked files: ${changes.reason}`);
	if (preview.worktree.branch === null) lines.push(describeBranchEffect(preview));
	if (commits !== null) lines.push(commits);
	if (preview.options.discardIgnored) lines.push(describeIgnoredEffect(preview));
	return lines;
}

/** One thing the removal deletes. */
export interface Removal {
	name: string;
	kind: "folder" | "local branch" | "modified" | "untracked" | "ignored";
}

/** What the preview says will be removed: the folder, the branch unless it is kept, every modified and untracked file, and the ignored paths unless Timber is to stop on them. */
export function removalList(preview: DonePreview): Removal[] {
	const { branch, changes, path } = preview.worktree;
	const list: Removal[] = [{ name: path, kind: "folder" }];
	if (branch !== null && !preview.options.keepBranch) list.push({ name: branch, kind: "local branch" });
	if (changes.kind === "known") {
		list.push(...changes.modified.map((name): Removal => ({ name, kind: "modified" })), ...changes.untracked.map((name): Removal => ({ name, kind: "untracked" })));
	}
	if (preview.options.discardIgnored) list.push(...preview.ignored.map((name): Removal => ({ name, kind: "ignored" })));
	return list;
}

/** Why a removal did not end, in Timber's words. A worktree that is gone though only its review could not be deleted did end. */
export function applyProblem(result: DoneApplyResult): string | null {
	return result.outcome === "removed" || doneRemovedWorktree(result) ? null : failureText(result.failure);
}

/** What the sheet got for an apply: the worktree is gone, with what became of its review, or the reason it is not. */
export type DoneEnd = { outcome: "removed"; review: DoneReviewOutcome | null } | { outcome: "stopped"; problem: string };

/** Applies the preview once, and tells how it ended. A rejected promise, such as the bridge's refusal, is a stop in its own words. */
export async function runApply(engine: Pick<PhoneEngine, "applyDone">, repository: string, path: string, preview: string): Promise<DoneEnd> {
	try {
		const result = await engine.applyDone({ repository, path, preview });
		const problem = applyProblem(result);
		return problem === null ? { outcome: "removed", review: result.review ?? null } : { outcome: "stopped", problem };
	} catch (error) {
		return { outcome: "stopped", problem: messageOf(error) };
	}
}

/** What is told after a removal whose review was not deleted as asked, or null. The sheet is gone by then, so it names the worktree. */
export function doneNotice(label: string, preview: DonePreview, review: DoneReviewOutcome | null): string | null {
	const left = describeReviewsLeft(reviewsNotDone(label, review, preview.review !== null), false);
	return left === null ? null : `${describeDone(label, preview)}. ${left}`;
}

/** What a preview asked for came to: one to show, or why none was made. */
export type DonePreviewed = { outcome: "previewed"; id: string; preview: DonePreview } | { outcome: "failed"; problem: string };

/** Asks for a preview. A refusal or a failure is the reason, never a preview that could be applied. */
export async function runPreview(engine: Pick<PhoneEngine, "previewDone">, repository: string, path: string, choices: DoneChoices): Promise<DonePreviewed> {
	try {
		const result = await engine.previewDone({ repository, path, options: doneOptionsOf(choices) });
		return result.outcome === "previewed" ? result : { outcome: "failed", problem: failureText(result.failure) };
	} catch (error) {
		return { outcome: "failed", problem: messageOf(error) };
	}
}
