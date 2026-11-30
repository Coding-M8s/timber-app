import { type RebaseFailureKind, REBASE_FAILED_NOTE, REBASE_FAILED_TITLE, REBASE_NOT_RUN_TITLE, REBASE_REFUSED_NOTE, REBASE_REFUSED_TITLE } from "../rebase-format";

/**
 * The words above a rebase's failure in the Rebase dialog: its title, and the
 * note under it, or null when there is none (a rebase that did not run, or no
 * failure yet). Pure, so it can be tested without a window.
 */
export function rebaseFailureWords(failureKind: RebaseFailureKind | null): { title: string; note: string | null } {
	const refused = failureKind === "refused";
	const title = refused ? REBASE_REFUSED_TITLE : failureKind === "not-run" ? REBASE_NOT_RUN_TITLE : REBASE_FAILED_TITLE;
	if (failureKind === null || failureKind === "not-run") return { title, note: null };
	return { title, note: refused ? REBASE_REFUSED_NOTE : REBASE_FAILED_NOTE };
}
