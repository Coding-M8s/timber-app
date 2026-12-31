import { describeGitCommand } from "../../shared/index-writes";
import { type StashAction, type StashActionResult, applyCommand, stashName } from "../../shared/stash-actions";
import type { SubmissionOutcome } from "../store/submission";
import type { MenuEntry } from "./WorktreeMenu";

/** The words of the Pop, Apply, and Drop dialog of a stash (issue 1608). Pure, so it is tested without a window. */

/** Said of Pop and the menu while another write runs, or before the list of changes was read. */
export const STASH_WAITS = "Wait until the list of changes is read and any other write has finished.";

/** A stash row's menu. Pop has the row's own button. */
export function stashMenuEntries(waiting: string | null): MenuEntry<string>[] {
	const entry = (id: StashAction, label: string, description: string): MenuEntry<string> => ({ id, label, disabled: waiting !== null, note: waiting, description });
	return [
		entry("apply", "Apply…", "Puts the stash's changes into this worktree and keeps the stash. You confirm first."),
		entry("drop", "Drop…", "Removes the stash from the list. You confirm first."),
	];
}

export const STASH_VERBS: Record<StashAction, { submit: string; running: string; done: string }> = {
	pop: { submit: "Pop", running: "Popping", done: "Popped the stash" },
	apply: { submit: "Apply", running: "Applying", done: "Applied the stash" },
	drop: { submit: "Drop", running: "Dropping", done: "Dropped the stash" },
};

/** What the action does, in the worktree named `worktree`. */
export function describeStashEffect(action: StashAction, worktree: string, index: number): string {
	const name = stashName(index);
	if (action === "drop") return `Run in ${worktree}. Removes ${name} from the list. No file of any worktree changes, and the app cannot bring the stash back.`;
	const kept = action === "apply" ? `${name} stays in the list.` : `${name} is dropped only once everything came back. On a conflict, or when not all staged changes come back staged, it is kept.`;
	return `Puts the changes of ${name} into ${worktree}. ${kept}`;
}

/** Said of the command that may run in place of the first one, or null for Drop. */
export const describeInstead = (action: StashAction, hash: string): string | null => action === "drop" ? null
	: `When what was staged cannot come back staged, because something is staged there already or it no longer fits, ${describeGitCommand(applyCommand(hash, false))} runs in place of the first command.`;

/** Above what did not go as asked. */
export function stashFailureTitle(action: StashAction, result: StashActionResult | null): string {
	const outcome = result?.outcome;
	if (result?.outcome === "failed" && result.unsure) return "The stash may not be finished";
	if (outcome === "conflicts") return "The stash conflicts";
	if (outcome === "done") return action === "pop" ? "Applied, and not popped as asked" : "Applied, not all as it was";
	return `Could not ${action} the stash`;
}

/** Said when the dialog's worktree is no longer the one the Changes view shows, or another write runs. */
export const STASH_NOT_SENT = "Nothing was run. Close this and try again.";

/**
 * How the dialog takes an action's end. `over` says it ran and is not offered
 * again from this dialog.
 */
export function stashActionOutcome(action: StashAction, result: StashActionResult | null): { outcome: SubmissionOutcome; over: boolean } {
	const failed = (command: string | null, diagnostic: string, over: boolean) => ({ outcome: { ok: false as const, failure: { command, diagnostic, output: null } }, over });
	if (result === null) return failed(null, STASH_NOT_SENT, false);
	if (result.outcome === "refused") return failed(null, result.message, false);
	if (result.outcome === "conflicts") return failed(result.command, result.message, true);
	if (result.outcome === "failed") return failed(result.command, result.message, result.unsure === true);
	if (result.note === null) return { outcome: { ok: true, toast: STASH_VERBS[action].done }, over: false };
	return failed(result.command, result.note, true);
}
