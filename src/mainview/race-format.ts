import type { AgentSetting } from "../shared/agent";
import type { ModelChoice } from "../shared/agent-model";
import type { AgentSignInKinds } from "../shared/agent-rules";
import { type OfferedArenaTool, MAX_ARENA_RUNS } from "../shared/arenas";
import { programByName } from "../shared/dispatch-offer";
import { type RaceRules, judgeRacer } from "../shared/race";
import { type Racer, RACE_LEAST, whyRaceTooWide } from "../shared/racers";
import type { ModelFields, ModelPick } from "./dispatch-models";

/** The words and the judging of a race (issue 1244) as the Dispatch dialog and the plan card share them. Pure. */

export const RACE_TEXT = {
	race: "Race",
	hint: "Each agent tries it in an attempt of a Timber arena, with its model and effort and nothing else of its command. You pick the winner.",
	add: "Add agent",
	remove: "Remove",
	unsupported: "The Timber found has no arenas, so nothing can race.",
	then: (issues: string) => `Then one agent starts in each attempt of the arena for ${issues}.`,
} as const;

export const RACE_WIDEST = MAX_ARENA_RUNS;

/** One agent of a race as a dialog holds it. */
export interface RacerDraft {
	agent: string;
	/** The Model and Effort fields, once one was touched. */
	fields?: ModelFields | undefined;
}

/** What a race is judged against. */
export interface RaceSources {
	kinds: AgentSignInKinds;
	/** The tools the Timber found runs in an arena, or null until they are read. */
	tools: readonly OfferedArenaTool[] | null;
	/** Workers at once, or null where it is not chosen here. */
	limit: number | null;
	/** The Timber found has no arenas. */
	unsupported: boolean;
	/** `dispatch` for a person's own pick, `app` for a task of a plan the app starts. */
	by: RaceRules["by"];
	/** What else keeps a saved agent out, asked before the race's own rules, as a phone knows it (issue 1324). */
	barred?: (agent: string) => string | null;
}

/** One agent of a race as its fields show it. */
export interface PlannedRacer {
	agent: string;
	model: ModelPick | null;
	choice: ModelChoice;
	problem: string | null;
}

export interface PlannedRace {
	racers: PlannedRacer[];
	/** Why it cannot start, or null. */
	problem: string | null;
}

const rulesOf = ({ kinds, tools, by }: RaceSources): RaceRules => ({ programOf: programByName, kinds, tools, by });

/** Why a saved agent cannot race, or null. */
export function whyCannotRace(name: string, agents: readonly AgentSetting[], sources: RaceSources): string | null {
	const barred = sources.barred?.(name) ?? null;
	if (barred !== null) return barred;
	const judged = judgeRacer({ agent: name }, agents, rulesOf(sources));
	return judged.ok ? null : judged.why;
}

/** The saved agents left out of races, each with its reason. */
export const leftOutOfRaces = (agents: readonly AgentSetting[], sources: RaceSources): string[] =>
	agents.flatMap(({ name }) => whyCannotRace(name, agents, sources) ?? []);

/** The agents a race starts with: the one the task came to, then the next that can, or the same again where only one can. */
export function firstRacers(preferred: string | undefined, agents: readonly AgentSetting[], sources: RaceSources): RacerDraft[] {
	const able = agents.map(agent => agent.name).filter(name => whyCannotRace(name, agents, sources) === null);
	const first = preferred !== undefined && able.includes(preferred) ? preferred : able[0] ?? agents[0]?.name ?? "";
	const second = able.find(name => name !== first) ?? first;
	return [{ agent: first }, { agent: second }];
}

/** Why a race as a whole cannot start, its racers' own reasons last. */
export function raceProblem(racers: readonly PlannedRacer[], { unsupported, limit }: Pick<RaceSources, "unsupported" | "limit">): string | null {
	if (unsupported) return RACE_TEXT.unsupported;
	if (racers.length < RACE_LEAST) return `A race takes at least ${RACE_LEAST} agents.`;
	const wide = limit === null ? null : whyRaceTooWide(racers.length, limit);
	return wide ?? racers.find(racer => racer.problem !== null)?.problem ?? null;
}

/** The racers as a request names them. */
export const racersOfPlan = ({ racers }: PlannedRace): Racer[] => racers.map(({ agent, choice }) => ({ agent, ...choice }));
