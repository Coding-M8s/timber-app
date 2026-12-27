import type { TimberFailure } from "./model";

/** Why a Timber command failed, then what it printed, of which only the last `outputLimit` characters. */
export function failureText({ diagnostic, output }: TimberFailure, outputLimit = Number.POSITIVE_INFINITY): string {
	const printed = output?.text ?? "";
	const kept = printed.length > outputLimit ? `\u2026${printed.slice(-outputLimit)}` : printed;
	return [diagnostic, kept].filter(part => part !== "").join("\n");
}

/** How much of what Timber printed goes with each worktree a run did not remove: every phone is told all of them at each change. */
export const REMOVAL_OUTPUT_LIMIT = 1_000;
