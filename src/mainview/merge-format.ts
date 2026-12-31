import { baseName } from "../shared/base-name";
import { shortCommit } from "../shared/file-changes";
import type { Repository, SavedBase, TimberStatus, Worktree } from "../shared/model";
import { type BaseEntry, baseArgument } from "../shared/rebase-command";
import { syncTargetOf } from "../shared/sync-actions";
import { type MergeResult, whyNoMerge } from "../shared/timber-merge";
import { shortBase } from "../shared/timber-rebase";
import { BEING_REMOVED_REASON } from "./done-format";
import { pickedBaseCounts, presentUnfinished, type RebaseFailureKind, type RebasePlan, type RebaseShown } from "./rebase-format";

/**
 * The words of Merge in, which merges a worktree's base into its branch with
 * `timber merge`: its menu entry, its dialog, how it ended, and the Rebase
 * dialog's hint. Pure. The window and the phone say the same.
 */

/** The saved base as Merge in's label names it, or "base" without one that can be used. */
export function mergeBaseName(base: SavedBase | null, remotes?: readonly string[]): string {
	if (base?.kind === "assigned") return baseName(base.ref, remotes);
	return base?.kind === "commit" ? shortCommit(base.commit) : "base";
}

/** The action's name, such as "Merge in origin/main\u2026". */
export const mergeLabel = (base: SavedBase | null, remotes?: readonly string[]) => `Merge in ${mergeBaseName(base, remotes)}\u2026`;

export const MERGE_FOLDER_MISSING = "The worktree's folder is missing, so a merge cannot start there.";

/** Merge in as a menu or the palette lists it: off with `reason` when there is one. */
export interface MergeEntry {
	label: string;
	reason: string | null;
}

/** The desktop's Timber as the phone knows it: null until it answers, "unread" when it did not. */
export type TimberAnswer = TimberStatus | "unread" | null;

export const MERGE_TIMBER_UNREAD = "The desktop did not say which Timber it has. Open Branch again to ask it.";

/** Why this Timber, or no answer about it, keeps Merge in off, or null. */
export const mergeTimberReason = (timber: TimberAnswer): string | null => (timber === "unread" ? MERGE_TIMBER_UNREAD : whyNoMerge(timber));

/** Off whenever Rebase is (`rebaseReason` in ./workspace-actions-format.ts), and with a Timber that has no `merge`. */
export function mergeEntry(worktree: Worktree, remotes: readonly string[] | undefined, removing: boolean, timber: TimberAnswer): MergeEntry {
	const reason = removing ? BEING_REMOVED_REASON : worktree.pathExists ? mergeTimberReason(timber) : MERGE_FOLDER_MISSING;
	return { label: mergeLabel(worktree.base, remotes), reason };
}

/** The base field's label in the dialog and on the phone. */
export const MERGE_BASE_FIELD = "Merge in";

/** Said of a commit base (see `COMMIT_BASE_STAYS` in ./rebase-format.ts). */
export const MERGE_COMMIT_BASE_STAYS = "A commit base has no upstream to follow: merging it again brings in nothing new. To follow a branch, merge that branch in, and Timber saves it.";

/** What a merge of what is in the base field would do, for the picture and the sentence at the top of the dialog. */
export function mergePlan(worktree: Pick<Worktree, "base" | "baseCounts">, entry: BaseEntry): RebasePlan {
	const { base, counts, counted } = pickedBaseCounts(worktree, entry);
	if (base === null) return { base, counts, sentence: "Merges the base Timber chooses into this branch." };
	if (counts === null) return { base, counts, sentence: `Merges ${base} into this branch.` };
	return { base, counts, sentence: `${planSentence(base, counts.ahead, counts.behind)}${counted}` };
}

function planSentence(base: string, ahead: number, behind: number): string {
	if (behind === 0) return `This branch already has every commit of ${base}.`;
	const lacks = `${base}, which has ${behind} ${behind === 1 ? "commit" : "commits"} this branch does not`;
	return ahead === 0 ? `This branch has no commits of its own, so it moves forward to ${lacks}.` : `Merges ${lacks}, into this branch.`;
}

const KEEPS_IDS = "Your existing commits keep their IDs";

/**
 * What the merge adds to the branch, or null when the plan's sentence says it
 * all: nothing to merge, or a branch that only moves forward. A branch that
 * has already diverged from its upstream is not told it needs no force push.
 */
export function describeMergeAdds(sync: Worktree["sync"], { counts }: Pick<RebasePlan, "counts">): string | null {
	if (counts !== null && (counts.behind === 0 || counts.ahead === 0)) return null;
	const adds = counts === null ? "Adds a merge commit, or moves a branch with no commits of its own forward to the base." : "Adds a merge commit.";
	const diverged = sync?.kind === "tracking" && sync.ahead > 0 && sync.behind > 0;
	return diverged
		? `${adds} ${KEEPS_IDS}. The branch has already diverged from ${sync.upstream}, which a merge does not change.`
		: `${adds} ${KEEPS_IDS}, so this needs no force push.`;
}

/**
 * Whether another worktree of the repository has this worktree's branch as its
 * saved base, as a local branch or as its upstream: rewriting it would leave
 * that one on the old commits. A branch of the same name on another remote,
 * such as a fork's, is not this one.
 */
export function builtOnBranch(repository: Pick<Repository, "worktrees">, worktree: Pick<Worktree, "path" | "branch" | "sync">): boolean {
	if (worktree.branch === null) return false;
	const refs = [`refs/heads/${worktree.branch}`, syncTargetOf(worktree.sync)?.upstreamRef];
	return repository.worktrees.some(other => other.path !== worktree.path && other.base?.kind === "assigned" && refs.includes(other.base.ref));
}

/** The Rebase dialog's hint, before its link. */
export const BUILT_ON_HINT = "Other worktrees are built on this branch.";

/** The hint's link, which names what it opens the merge with: what the Onto field holds. */
export function describeMergeInstead(entry: BaseEntry, remotes?: readonly string[]): string {
	const onto = baseArgument(entry);
	const name = onto === null ? "the base" : entry.local !== null ? entry.text.trim() : baseName(onto, remotes);
	return `Merge in ${name} instead?`;
}

/** Above Timber's reason when it refused to start. */
export const MERGE_REFUSED_TITLE = "Timber refused the merge";

/** Below a refusal. Timber refuses before it changes anything. */
export const MERGE_REFUSED_NOTE = "Nothing was changed.";

export const MERGE_FAILED_TITLE = "The merge failed";

/** Below a failure that ran. A hook that rejects the merge commit leaves the merge in progress. */
export const MERGE_FAILED_NOTE =
	"The list was read again. A merge can still be in progress, such as when a hook rejects the merge commit: Changes can continue or abort it. Check the worktree before you try again.";

/** Above the reason when the app refused before it ran anything. */
export const MERGE_NOT_RUN_TITLE = "The merge did not run";

/** The words above a merge's failure, as `rebaseFailureWords` gives a rebase's. */
export function mergeFailureWords(failureKind: RebaseFailureKind | null): { title: string; note: string | null } {
	const refused = failureKind === "refused";
	const title = refused ? MERGE_REFUSED_TITLE : failureKind === "not-run" ? MERGE_NOT_RUN_TITLE : MERGE_FAILED_TITLE;
	if (failureKind === null || failureKind === "not-run") return { title, note: null };
	return { title, note: refused ? MERGE_REFUSED_NOTE : MERGE_FAILED_NOTE };
}

/** The title of the dialog once the merge stopped on conflicts. */
export const describeMergeConflictsTitle = (label: string) => `Merge into ${label} stopped on conflicts`;

/** Under the conflicts view's title: where things stand. */
export const describeMergeConflictsLead = (base: string | null, remotes?: readonly string[]) =>
	`Git paused the merge of ${shortBase(base, remotes)} and is waiting for these files to be resolved.`;

/** How to resolve a paused merge, in the dialog and on the phone. */
export const MERGE_RESOLVE_STEPS =
	"Resolve each file in Changes, then press Continue there, or Abort to go back. In a terminal: git merge --continue or git merge --abort.";

/** The button that leads to the Changes view. */
export const OPEN_CHANGES = "Open Changes";

/** A merge that stopped on conflicts, as `readMergeResult` reports it. */
export type MergeConflicts = Extract<MergeResult, { outcome: "conflicts" }>;

/** How each way a merge can end shows: a toast that closes the dialog, or, as for a rebase (`presentUnfinished`), the conflicted files or Timber's reason. */
export function presentMerge(label: string, result: MergeResult, remotes?: readonly string[]): RebaseShown {
	const done = (toast: string): RebaseShown => ({ outcome: { ok: true, toast }, failureKind: null, conflicts: null });
	switch (result.outcome) {
		case "merged":
			return done(result.fastForward ? `Moved ${label} forward to ${shortBase(result.base, remotes)}` : `Merged ${shortBase(result.base, remotes)} into ${label}`);
		case "up-to-date":
			return done(`${label} is already up to date with ${shortBase(result.base, remotes)}`);
		default:
			return presentUnfinished(result);
	}
}
