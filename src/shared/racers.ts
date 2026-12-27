import { type ModelChoice, choiceOf, readModelChoice } from "./agent-model";
import { MAX_ARENA_RUNS } from "./arenas";

/**
 * The agents of a race (issue 1244) as a task names them: two or more, each a
 * saved agent with any model and effort. Pure: a request's shape, checked.
 * Who may race and what a race is run as is ./race.ts.
 */

/** The fewest and most agents one race takes. An arena has at least two attempts. */
export const RACE_LEAST = 2;
export const RACE_MOST = MAX_ARENA_RUNS;

/** One agent of a race: a saved agent's name, with any model and effort. */
export interface Racer extends ModelChoice {
	agent: string;
}

function readRacer(value: unknown): Racer | null {
	if (typeof value !== "object" || value === null) return null;
	const { agent } = value as Record<string, unknown>;
	const choice = readModelChoice(value as Record<string, unknown>);
	return typeof agent === "string" && agent.trim() !== "" && choice !== null ? { agent, ...choice } : null;
}

/** A race's agents from outside, or null when the value is not a whole list of them. */
export function readRacers(value: unknown): Racer[] | null {
	if (!Array.isArray(value) || value.length < RACE_LEAST || value.length > RACE_MOST) return null;
	const racers = value.map(readRacer);
	return racers.every(racer => racer !== null) ? racers : null;
}

/** What a task with racers says of them: nothing for one without. */
export const racersOf = ({ racers }: { racers?: readonly Racer[] | undefined }): { racers?: Racer[] } =>
	racers === undefined ? {} : { racers: racers.map(({ agent, model, effort }) => ({ agent, ...choiceOf({ model, effort }) })) };


/** How many of the workers at once a task takes: one for each racer. */
export const placesOf = ({ racers }: { racers?: readonly Racer[] | undefined }): number => racers?.length ?? 1;

/** Why a race of this many agents never fits in the workers at once, or null. */
export const whyRaceTooWide = (racers: number, limit: number): string | null =>
	racers <= limit ? null : `A race of ${racers} agents needs ${racers} places, and Workers at once is ${limit}.`;
