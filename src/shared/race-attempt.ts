import { isArenaName } from "./arenas";

/**
 * What is kept of a dispatched worker that is an attempt of a race (issue
 * 1244), as the settings file has it. Pure. The race's rules are ./race.ts.
 */

/** What the orchestrator said it would keep. It only says: the person picks. */
export interface Recommendation {
	label: string;
	reason: string;
}

/** What is kept of the attempt a worker is, in a race's arena. */
export interface RaceAttempt {
	arena: string;
	/** The attempt's label, such as `codex-1`. */
	label: string;
	/** The agent was seen to start a turn, so the end of one means it stopped. */
	worked?: true;
	/** Its agent finished a turn or its session ended: it has nothing more to do by itself. */
	stopped?: true;
	/** The person kept this one. */
	kept?: true;
	recommended?: Recommendation;
}

/** The most characters of a recommendation's reason that are kept. */
export const RECOMMENDATION_LIMIT = 300;

const readRecommendation = (value: unknown): Recommendation | null => {
	const { label, reason } = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
	return typeof label === "string" && typeof reason === "string" ? { label, reason: reason.slice(0, RECOMMENDATION_LIMIT) } : null;
};

/** A saved worker's attempt, or null. */
export function readRaceAttempt(value: unknown): RaceAttempt | null {
	if (typeof value !== "object" || value === null) return null;
	const { arena, label, worked, stopped, kept, recommended } = value as Record<string, unknown>;
	if (typeof arena !== "string" || !isArenaName(arena) || typeof label !== "string" || label === "") return null;
	const said = readRecommendation(recommended);
	return {
		arena, label,
		...(worked === true ? { worked } : {}),
		...(stopped === true ? { stopped } : {}),
		...(kept === true ? { kept } : {}),
		...(said === null ? {} : { recommended: said }),
	};
}

/** Whether a worker is an attempt of a race nobody has picked in yet. */
export const isRacing = ({ attempt }: { attempt?: RaceAttempt | undefined }): boolean => attempt !== undefined && attempt.kept !== true;

/** Whether every attempt given has nothing more to do by itself. */
export const allStopped = (racers: readonly { attempt?: RaceAttempt | undefined }[]): boolean => racers.every(racer => racer.attempt?.stopped === true);

/** An attempt whose agent has nothing more to do by itself. */
export const stoppedAttempt = (attempt: RaceAttempt): RaceAttempt => ({ ...attempt, stopped: true });

/** An attempt as it is once its agent started or ended a turn. The end of a first turn is what counts, never a prompt it showed before one. */
export function attemptAfterTurn(attempt: RaceAttempt, turn: "working" | "ready" | "restored"): RaceAttempt {
	if (turn === "working") {
		const { stopped: _stopped, ...going } = attempt;
		return { ...going, worked: true };
	}
	return attempt.worked || turn === "restored" ? stoppedAttempt(attempt) : attempt;
}
