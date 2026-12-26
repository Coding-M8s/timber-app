import type { PullRequest } from "../shared/pull-requests";
import type { Repository, Worktree } from "../shared/model";
import { type WorkerStack, isLocalStart, savedOnBlocker } from "../shared/stacked-start";
import { baseName } from "../shared/base-name";
import { blockerLabel } from "./start-work-format";
import type { DialogRequest } from "./store/state";

/**
 * What the card of a worker that started from its blocker's branch says (issue
 * 1241), and what it offers. Pure. It offers Timber's Rebase or Set base
 * dialog, which show their command and run it only on a press: nothing is
 * rebased by itself.
 */

/** What the card offers, and the full ref the dialog starts with, or none for the saved base. */
export interface StackAction {
	kind: "rebase-worktree" | "set-base";
	label: string;
	ref?: string;
}

export interface StackCard {
	lines: string[];
	action: StackAction | null;
}

export interface StackCardFacts {
	/** The issue of the worker, whose address names the blocker's repository. */
	issue: { tracker: "github" | "jira" | "linear"; url: string };
	stack: WorkerStack;
	worktree: Pick<Worktree, "base" | "baseCounts">;
	repository: Pick<Repository, "remotes" | "fallbackBase">;
	/** The worker's own pull request, or null when it has none or it was not read. */
	pull: Pick<PullRequest, "state" | "baseBranch"> | null;
	/** The blocker's branch on the remote as it is now, as a full ref, or null while it is not known to be there. */
	published: string | null;
}

export const REBASE_ACTION = "Rebase\u2026";
export const SET_BASE_ACTION = "Set base\u2026";
export const CONFLICT_HINT = "If Git stops on one of the blocker's commits, git rebase --skip drops it.";

/** The remote a full ref or a branch name is read on: the one it starts from, or else the repository's only one. */
function remoteOf({ base }: WorkerStack, remotes: readonly string[] | undefined): string | null {
	const named = isLocalStart({ base }) ? undefined : remotes?.find(remote => base.startsWith(`${remote}/`));
	return named ?? (remotes?.length === 1 ? remotes[0]! : null);
}

/** Where a rebase goes once the blocker is over, as a full ref, or null when nothing says. */
export function rebaseTarget({ stack, repository }: Pick<StackCardFacts, "stack" | "repository">): string | null {
	const remote = remoteOf(stack, repository.remotes);
	if (stack.into !== undefined) return remote === null ? `refs/heads/${stack.into}` : `refs/remotes/${remote}/${stack.into}`;
	return repository.fallbackBase ?? stack.onto ?? null;
}

/** A rebase onto the target, or none when nothing says where to. Said before the button that offers it. */
function rebaseOnto(facts: StackCardFacts, said: string[]): StackCard {
	const ref = rebaseTarget(facts);
	if (ref === null) return { lines: said, action: null };
	return { lines: [...said, `Rebase onto ${baseName(ref, facts.repository.remotes)}. ${CONFLICT_HINT}`], action: { kind: "rebase-worktree", label: REBASE_ACTION, ref } };
}

/** The pull request that still goes into the branch of a blocker that is over: merging it there would not reach where the blocker went. */
function strandedPull({ stack, pull }: StackCardFacts): string | null {
	if (stack.state === undefined || !isOpen(pull) || pull.baseBranch !== stack.branch) return null;
	const [change, reach] = stack.into === undefined ? ["Change its base", "the default branch"] : [`Change its base to ${stack.into}`, stack.into];
	return `Its pull request still targets ${stack.branch}. ${change}, or merging it will not reach ${reach}.`;
}

const isOpen = (pull: StackCardFacts["pull"]): pull is NonNullable<StackCardFacts["pull"]> => pull?.state === "open" || pull?.state === "draft";

/** A pull request that goes elsewhere while the blocker is open shows the blocker's changes as its own. */
function mismatchedPull({ stack, pull }: StackCardFacts, name: string): string | null {
	if (stack.state !== undefined || !isOpen(pull) || pull.baseBranch === stack.branch) return null;
	return stack.targeted
		? `Its pull request now targets ${pull.baseBranch}. Until ${name} is merged, it shows ${name}'s changes too.`
		: `Its pull request merges into ${pull.baseBranch}, so it shows ${name}'s changes too. Change its base to ${stack.branch}.`;
}

/** A local start whose branch is on the remote by now: a rebase onto a local branch leaves `timber pr` with no base there. */
function publishedSince({ stack, worktree: { base }, published }: StackCardFacts): StackCard | null {
	if (published === null || base?.kind !== "assigned" || !base.ref.startsWith("refs/heads/")) return null;
	return { lines: [`${stack.branch} is published now. Set it as the base, so timber pr can open against it.`], action: { kind: "set-base", label: SET_BASE_ACTION, ref: published } };
}

/** What to do with the base while the blocker is open. */
function openBase(facts: StackCardFacts): StackCard {
	const { stack, worktree: { baseCounts } } = facts;
	const published = publishedSince(facts);
	if (published !== null) return published;
	if (baseCounts?.kind === "unreadable") return rebaseOnto(facts, [`${stack.branch} cannot be found.`]);
	if (baseCounts?.kind === "counted" && baseCounts.behind > 0) return { lines: [`${stack.branch} has new commits. Rebase onto it. ${CONFLICT_HINT}`], action: { kind: "rebase-worktree", label: REBASE_ACTION } };
	return { lines: [], action: null };
}

/** What to say while the worktree's saved base is still the blocker's branch. */
function onBlocker(facts: StackCardFacts, name: string): StackCard {
	const { state } = facts.stack;
	if (state === "merged") return rebaseOnto(facts, [`${name} was merged.`]);
	if (state === "closed") return rebaseOnto(facts, [`${name} was closed. Timber could not tell whether it was merged.`]);
	if (state === "unmerged") return { lines: [`The pull request of ${name} was closed without merging. Its changes are in this branch.`], action: null };
	const { lines, action } = openBase(facts);
	const mismatch = mismatchedPull(facts, name);
	return { lines: [...(mismatch === null ? [] : [mismatch]), ...lines], action };
}

/** Timber's dialog an action of the card opens, for the worker's worktree. */
export function stackDialog({ kind, ref }: StackAction, repository: string, worktree: string): DialogRequest {
	const request = { repository, worktree };
	if (kind === "set-base") return { kind, ...request, ...(ref === undefined ? {} : { base: ref }) };
	return { kind, ...request, ...(ref === undefined ? {} : { onto: ref }) };
}

/** The card's part, or null once nothing of the start is left to say. */
export function stackCard(facts: StackCardFacts): StackCard | null {
	const { issue, stack, worktree } = facts;
	const name = blockerLabel(issue, stack);
	const from = `Started from ${stack.branch} (${name}).`;
	const stranded = strandedPull(facts);
	const still = savedOnBlocker(worktree.base, stack);
	if (!still && stranded === null) return null;
	const rest = still ? onBlocker(facts, name) : { lines: [], action: null };
	return { lines: [from, ...(stranded === null ? [] : [stranded]), ...rest.lines], action: rest.action };
}
