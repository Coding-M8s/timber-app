import { messageOf } from "../shared/error-message";
import type { BranchSuggestion, Worktree } from "../shared/model";
import type { PhoneEngine } from "../shared/phone/methods";
import { type BaseEntry, baseArgument, rebaseBases } from "../shared/rebase-command";
import { type MergeRequest, mergeResultArguments } from "../shared/timber-merge";
import { RESULT_FILE_PLACEHOLDER, describeTimberCommand } from "../shared/timber-result";
import { failureText } from "../shared/failure-text";
import { worktreeLabel } from "../mainview/format";
import {
	MERGE_COMMIT_BASE_STAYS, MERGE_FAILED_NOTE, MERGE_FAILED_TITLE, MERGE_FOLDER_MISSING, MERGE_NOT_RUN_TITLE, MERGE_REFUSED_NOTE, MERGE_REFUSED_TITLE, MERGE_RESOLVE_STEPS, OPEN_CHANGES,
	type TimberAnswer, describeMergeAdds, describeMergeConflictsLead, describeMergeConflictsTitle, mergePlan, mergeTimberReason, presentMerge,
} from "../mainview/merge-format";
import { describeDirty, describeOnto, describeUnusableBase, ontoBases } from "../mainview/rebase-format";
import { type ActionOutcome, type BaseUpdateSheet, outcome } from "./action-plan";

/**
 * The phone's Merge in (issue 1629): what its sheet shows and how a run ended.
 * Apart from ./action-plan.ts so that it loads with the worktree's screen, not
 * with the page's first load.
 */

/** The Merge in sheet's title. */
export const mergeTitle = (worktree: Worktree): string => `Merge into ${worktreeLabel(worktree)}`;

/**
 * The Merge in sheet of a worktree for what its base field holds, with the words and the choices of the desktop's
 * dialog. `timber` says whether the desktop's Timber can merge.
 */
export function mergeSheet(repository: string, worktree: Worktree, entry: BaseEntry, branches: readonly BranchSuggestion[] | null | undefined, remotes: readonly string[] | undefined, timber: TimberAnswer): BaseUpdateSheet {
	const { base } = worktree;
	const request: MergeRequest = { repository, worktree: worktree.path, onto: baseArgument(entry) };
	const bases = ontoBases(worktree, branches && rebaseBases(branches, remotes));
	const plan = mergePlan(worktree, entry);
	return {
		notes: [describeDirty(worktree, "merge"), describeUnusableBase(base), plan.sentence].filter(note => note !== null),
		bases,
		ontoNotes: [describeOnto(base, entry, bases, remotes, MERGE_COMMIT_BASE_STAYS), describeMergeAdds(worktree.sync, plan)].filter(note => note !== null),
		command: describeTimberCommand(mergeResultArguments(request, RESULT_FILE_PLACEHOLDER)),
		blocker: worktree.pathExists ? mergeTimberReason(timber) : MERGE_FOLDER_MISSING,
		request,
	};
}

/** Runs a merge and tells how it ended, in the desktop's words. An error, such as no answer, is a failure in its own words. */
export async function runMerge(engine: Pick<PhoneEngine, "mergeInBase">, worktree: Worktree, request: MergeRequest, remotes?: readonly string[]): Promise<ActionOutcome> {
	const label = worktreeLabel(worktree);
	try {
		const shown = presentMerge(label, await engine.mergeInBase(request), remotes);
		if (shown.outcome.ok) return outcome("done", shown.outcome.toast);
		const said = failureText(shown.outcome.failure);
		if (shown.conflicts !== null) {
			const lead = describeMergeConflictsLead(shown.conflicts.base, remotes);
			// A shell too: a phone not allowed to resolve conflicts has one way left.
			return outcome("failed", [lead, MERGE_RESOLVE_STEPS, said].filter(part => part !== "").join("\n"), { title: describeMergeConflictsTitle(label), files: shown.conflicts.conflicts, shell: true, changes: OPEN_CHANGES });
		}
		if (shown.failureKind === "refused") return outcome("refused", `${said}\n${MERGE_REFUSED_NOTE}`, { title: MERGE_REFUSED_TITLE });
		if (shown.failureKind === "not-run") return outcome("failed", said, { title: MERGE_NOT_RUN_TITLE });
		return outcome("failed", `${said}\n${MERGE_FAILED_NOTE}`, { title: MERGE_FAILED_TITLE, changes: OPEN_CHANGES });
	} catch (error) {
		return outcome("failed", messageOf(error), { title: MERGE_FAILED_TITLE });
	}
}
