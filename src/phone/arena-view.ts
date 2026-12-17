import { type ArenaInspection, type InspectedAttempt, NOTHING_RUN, type PickArenaResult, attemptsGoing, otherKeptRefusal } from "../shared/arenas";
import type { Worktree } from "../shared/model";
import type { TerminalSession } from "../shared/terminal";
import { describePick, describePicked, describePickOutcome, pickFailure, pickTakesArenaName } from "../mainview/arena-format";
import type { ArenaTile } from "../mainview/arena-dashboard-format";
import { describeWorkingFor } from "../mainview/working-agents";
import type { Status } from "./screens/parts";
import { unsavedOnPhone } from "../shared/unsaved-text";
import type { HeldEdits } from "./use-held-edits";

/**
 * What the Arena screen says beyond the desktop's own words (issue 920): how long an attempt's agent worked, whether
 * an attempt offers Keep, and how a Keep ended. Pure, so it is tested without a page.
 */

/** How often the time an agent has worked moves on, while any agent works. */
export const TIME_TICK_MS = 1000;

/** Whether the session is at work now: it reports Working, and the main process has noted since when. */
const isWorking = (session: TerminalSession): boolean => session.workingSince !== undefined;

/**
 * How long an attempt's agent was at work, as "Working, 14m" while it works and "Worked 14m" after, or null when
 * nothing is known: an agent that never reported a status has no time. It counts only time at work, never time waiting for the
 * person. `worked` is the spells that ended; the spell going on counts from `workingSince`.
 */
export function timeTaken(session: TerminalSession | null, now: number): string | null {
	if (session === null) return null;
	const going = session.workingSince === undefined ? 0 : Math.max(0, now - session.workingSince);
	if (session.worked === undefined && session.workingSince === undefined) return null;
	const total = (session.worked ?? 0) + going;
	const words = describeWorkingFor(0, total);
	return isWorking(session) ? `Working, ${words}` : `Worked ${words}`;
}

/** Whether any tile's agent works now, so the time ticks. */
export const anyWorking = (tiles: readonly Pick<ArenaTile, "session">[]): boolean => tiles.some(tile => tile.session !== null && isWorking(tile.session));

/** What the page knows of the way to the desktop that Keep needs: connected, or the demo's pretend one. */
export const canKeep = (status: Status): boolean => status !== "not-connected";

/**
 * Whether an attempt offers Keep: the comparison is read, no winner is kept yet, the attempt's worktree is there, and
 * the desktop can be asked.
 */
export function offersKeep(input: { inspection: ArenaInspection | null; winner: string | null; hasWorktree: boolean; status: Status }): boolean {
	const { inspection, winner, hasWorktree, status } = input;
	return inspection?.state === "inspected" && inspection.winner === null && winner === null && hasWorktree && canKeep(status);
}

/** Why the attempts' changes since the base are not counted, or null when they are or are still being read. */
export function inspectionProblem(inspection: ArenaInspection | null): string | null {
	if (inspection?.state === "failed") return `The changes could not be counted: ${inspection.message}`;
	if (inspection?.state === "unsupported") return "The Timber found cannot compare arena attempts, so only uncommitted files are counted. Install a newer Timber.";
	return null;
}

/** How the Keep sheet's outcome reads: done, failed (it says what did not happen), or unknown (no answer came). */
export interface KeepOutcome {
	tone: "done" | "failed" | "unknown";
	title: string;
	/** Timber's reason, or null. */
	text: string | null;
	/** What was done to each attempt, one line each. */
	lines: string[];
}

const unheardTitle = (winner: string): string => `No answer came about keeping ${winner}`;

/** A Keep that failed: it ran and did not finish, or Timber never ran. Only a diagnostic that says so has changed nothing: sessions may have ended or slept for it. */
function failedTitle(ran: boolean, diagnostic: string, winner: string): string {
	if (ran) return `Keeping ${winner} did not finish`;
	return diagnostic.endsWith(NOTHING_RUN) ? `Nothing was changed: ${winner} was not kept` : `${winner} was not kept`;
}

/** What a Keep that answered says. */
export function keepOutcomeOf(result: PickArenaResult, winner: string): KeepOutcome {
	if (result.outcome === "picked") {
		return { tone: "done", title: describePicked(winner, result.pick.rename), text: null, lines: result.pick.attempts.map(attempt => `${attempt.label}: ${describePickOutcome(attempt)}`) };
	}
	const failure = pickFailure(result);
	// Nobody heard how it ended, as when the window did not answer: with no command and no attempt told of, it may have finished.
	if (result.ran && result.pick === null && failure.command === null) return { tone: "unknown", title: unheardTitle(winner), text: failure.diagnostic, lines: [] };
	return {
		tone: "failed",
		title: failedTitle(result.ran, failure.diagnostic, winner),
		text: failure.diagnostic,
		lines: result.pick === null ? [] : result.pick.attempts.map(attempt => `${attempt.label}: ${describePickOutcome(attempt)}`),
	};
}

/** What a Keep that got no answer says: it may have run, so it is never said to have failed or to have run. */
export function keepUnknownOf(winner: string, reason: string): KeepOutcome {
	return {
		tone: "unknown",
		title: unheardTitle(winner),
		text: `What it did is unknown: ${reason} Look at the arena's list to see which attempts are left.`,
		lines: [],
	};
}

/** The attempts that still have a worktree, as the comparison says: none when it was not read. */
const attemptsThere = (inspection: ArenaInspection | null): InspectedAttempt[] => (inspection?.state === "inspected" ? inspection.attempts.filter(attempt => !attempt.removed) : []);

/** Why Keep is off while the desktop cannot be asked. */
export const KEEP_OFF = "Not connected to Timber, so no attempt can be kept.";

/** What the Keep sheet says before it runs. */
export interface KeepText {
	command: string;
	notes: string[];
	/** The attempts it says are removed. */
	removed: string[];
}

/**
 * What the Keep sheet says: the desktop's own command and sentences, and besides them the attempts that are removed with an
 * agent asleep in them (`sleeping` are worktree ids), which the desktop's dialog does not name: nothing can wake it after.
 */
export function keepText(input: Parameters<typeof describePick>[0] & { worktrees: readonly Pick<Worktree, "id" | "path">[]; sleeping: readonly string[] }): KeepText {
	const { winner, inspection, worktrees, sleeping } = input;
	const { command, notes } = describePick(input);
	const going = attemptsThere(inspection).filter(attempt => attempt.label !== winner);
	const asleep = going.filter(attempt => worktrees.some(worktree => worktree.path === attempt.path && sleeping.includes(worktree.id))).map(attempt => attempt.label);
	const note = asleep.length === 0 ? [] : [asleep.length === 1 ? `An agent sleeps in ${asleep[0]}. It goes with the worktree, so it cannot be woken again.` : `Agents sleep in ${asleep.join(", ")}. They go with the worktrees, so they cannot be woken again.`];
	return { command, notes: [...notes, ...note], removed: going.map(attempt => attempt.label) };
}

/** Tells one text of the sheet from another where it counts: which attempt is kept, the command that runs, what is removed, and which of this phone's edits are in the way. A change of it is a new sheet to the finger over Keep. */
export const keepTextKey = (winner: string, { command, removed }: Pick<KeepText, "command" | "removed">, held: readonly HeldEdits[]): string => JSON.stringify([winner, command, removed, held]);

/** The attempts whose folder goes when `winner` is kept, as the comparison says: none when it was not read. */
const goingWith = (inspection: ArenaInspection | null, winner: string): InspectedAttempt[] => attemptsGoing(attemptsThere(inspection), { winner, takeName: pickTakesArenaName(inspection) });

/** Their folders, where this phone's edits that are not saved keep Keep off. */
export const foldersGoing = (inspection: ArenaInspection | null, winner: string): string[] => goingWith(inspection, winner).map(attempt => attempt.path);

/**
 * Why Keep cannot run yet, or null when it can: the comparison is read again each time the sheet opens and each time the
 * phone is connected again, and Keep waits for that answer, since what it removes follows from it. `held` are this
 * phone's edits that are not saved (issue 823): each attempt that goes is named with its files.
 */
export function keepBlocker(inspection: ArenaInspection | null, winner: string, fresh: boolean, held: readonly HeldEdits[]): string | null {
	if (!fresh || inspection === null) return "Reading the attempts again before keeping one.";
	if (inspection.state === "failed") return inspection.message;
	if (inspection.state === "unsupported") return "The Timber found cannot compare arena attempts, so none can be kept from here.";
	const named = goingWith(inspection, winner).flatMap(attempt => held.filter(edits => edits.worktree === attempt.path).map(edits => `${attempt.label} (${edits.files.join(", ")})`));
	return goneBlocker(inspection, winner) ?? unsavedOnPhone(named);
}

/** Why the comparison that was read says this attempt cannot be kept: one was kept already, or it is gone. */
function goneBlocker(inspection: Extract<ArenaInspection, { state: "inspected" }>, winner: string): string | null {
	if (inspection.winner !== null) return otherKeptRefusal(inspection.winner, winner) ?? `${winner} was already kept in this arena.`;
	return attemptsThere(inspection).some(attempt => attempt.label === winner) ? null : `${winner} is no longer there.`;
}
