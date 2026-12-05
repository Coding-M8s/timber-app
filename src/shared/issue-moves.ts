import { FORWARD_ONLY_MESSAGE, type IssueUpdate, type IssueUpdateResult, isAnyDirectionUnknown, issueUpdateCommand, readIssueUpdateRecord } from "./bots";
import type { IssueTracker } from "./model";
import { describeFailedRun, isFields } from "./timber-record";

/**
 * Moving an issue to another status from the issues board (issue 631), with
 * `timber __app-issue-update <key> --status <name> --any-direction`. Pure:
 * the main process runs Timber and hands the output here (see
 * src/bun/issue-moves.ts).
 *
 * The board has no Undo, so a wrong move is corrected by moving the card
 * back, which needs `--any-direction`. Bots never pass it, so their moves
 * still never go backward. A Timber older than the option (0.4.0 and
 * before) moves forward only, and one without `__app-issue-update` (0.2.0)
 * cannot move at all. Which one is found is read once, before any move, by
 * asking for `--any-direction` without `--status`: Timber's contract refuses
 * that with a failed record before any login is read or tracker contacted,
 * and an older Timber rejects the unknown option, or the unknown command,
 * with no record.
 */

/** What the Timber found can do: move both ways, move only forward, or not move at all. */
export type MoveSupport = "any-direction" | "forward-only" | "unsupported";

/** Which moves the Timber found can make, or why that could not be read. */
export type MoveSupportResult = { ok: true; support: MoveSupport } | { ok: false; message: string };

/** What the board says for a Timber without `__app-issue-update`, such as 0.2.0. */
export const UNSUPPORTED_MOVES_MESSAGE = "This Timber has no timber __app-issue-update, so the board cannot move issues. Timber 0.3.0 or newer can.";

export { FORWARD_ONLY_MESSAGE };

/** The command the support is read with, as it is named in a failure. */
export const MOVE_SUPPORT_COMMAND = "timber __app-issue-update --any-direction";

/** A key of the tracker's shape, never looked up: Timber refuses the probe before it reads the key. */
const PROBE_KEYS: Record<IssueTracker, string> = { github: "1", jira: "APP-1", linear: "APP-1" };

/** Everything after `timber` that asks for `--any-direction` without `--status`, which changes nothing. */
export function moveSupportArguments(tracker: IssueTracker): string[] {
	return ["__app-issue-update", `--tracker=${tracker}`, "--any-direction", "--", PROBE_KEYS[tracker]];
}

const COMMAND_UNKNOWN_TO_TIMBER = /^error: unknown command '__app-issue-update'/m;

/**
 * Read what the probe printed. A record of any outcome means the option is
 * known: Timber printed one only after reading its options. Commander's
 * words for an unknown option or command, with nothing on standard output,
 * mean an older Timber. Anything else is a failure, never a guess.
 */
export function readMoveSupport(stdout: string, stderr: string, exitCode: number | null): MoveSupportResult {
	if (exitCode === 1 && stdout.trim() === "" && COMMAND_UNKNOWN_TO_TIMBER.test(stderr)) return { ok: true, support: "unsupported" };
	if (isAnyDirectionUnknown(stdout, stderr, exitCode)) return { ok: true, support: "forward-only" };
	let record: unknown = null;
	try {
		record = JSON.parse(stdout.trim());
	} catch {
		record = null;
	}
	if (isFields(record) && readIssueUpdateRecord(record, MOVE_SUPPORT_COMMAND) !== null) return { ok: true, support: "any-direction" };
	return { ok: false, message: `${describeFailedRun(MOVE_SUPPORT_COMMAND, stderr, exitCode)} The board cannot tell which moves this Timber makes.` };
}

/**
 * The update one move sends: the tracker and the status, and
 * `--any-direction` when the Timber found has it. The board always says
 * which way it moves, so `anyDirection` is false from a Timber without the
 * option, which adds nothing to the command.
 */
export function moveUpdate(tracker: IssueTracker, status: string, support: MoveSupport): IssueUpdate {
	return { tracker, status, anyDirection: support === "any-direction" };
}

/** The command one move runs, as it is shown on the column and in the Move to menu before it runs. */
export function moveCommand(tracker: IssueTracker, key: string, status: string, support: MoveSupport): string {
	return issueUpdateCommand(key, moveUpdate(tracker, status, support));
}

/** How one move went: the issue is in the status now, or why it is not, in words for the board. */
export type MoveOutcome = { moved: true } | { moved: false; message: string };

/**
 * Read what Timber said about one move. `already-there` is a move that
 * needed nothing. `already-further` is not a failure to Timber, but the
 * issue did not move, so the board says why: only a Timber without
 * `--any-direction` answers it. A failure carries Timber's own reason.
 */
export function readMove(result: IssueUpdateResult, shownKey: string, status: string): MoveOutcome {
	if (result.outcome === "failed") return { moved: false, message: `${shownKey} was not moved to ${status}. ${result.message}` };
	if (result.status.outcome === "moved" || result.status.outcome === "already-there") return { moved: true };
	if (result.status.outcome === "already-further") return { moved: false, message: `${shownKey} was not moved to ${status}: it is further along already. ${FORWARD_ONLY_MESSAGE}` };
	return { moved: false, message: `${shownKey} was not moved to ${status}: Timber did not change its status.` };
}
