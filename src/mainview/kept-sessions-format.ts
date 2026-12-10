import type { KeptSessionsPlan } from "../shared/terminal";

/** The Terminal section's group about quitting (issue 171, docs/decision-kept-sessions.md). */
export const QUIT_GROUP_TITLE = "When Timber quits";
export const QUIT_GROUP_TEXT = "Whether terminal and agent sessions go on running in the background when Timber quits.";
export const KEEP_SESSIONS_LABEL = "Keep sessions running when Timber quits";
export const KEEP_SESSIONS_HINT = "Applies to sessions started after it is turned on. Notifications and sounds still come while Timber is closed. A phone cannot see sessions while Timber is closed.";

/** The line that says how many sessions run in the background, or null when none do. */
export function describeBackgroundSessions(count: number): string | null {
	if (count <= 0) return null;
	return count === 1 ? "1 session running in the background" : `${count} sessions running in the background`;
}

/** What the Stop all button answered, as a line to show: how many ended, or why none did. */
export function describeStopResult(result: { outcome: "stopped"; count: number } | { outcome: "failed"; message: string }): string {
	if (result.outcome === "failed") return `Could not stop them: ${result.message}`;
	return result.count === 1 ? "Stopped 1 session." : `Stopped ${result.count} sessions.`;
}

/**
 * How many sessions run in the background: what the host of this version holds
 * and what a host of another version holds, as the main process counted them.
 * Until it did, the ones this window lists as kept.
 */
export function backgroundCount(listed: number, plan: KeptSessionsPlan | null): number {
	return plan === null ? listed : plan.kept + plan.foreign;
}
