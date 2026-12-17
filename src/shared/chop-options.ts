import { type AgentLocation, type RepositoryPick, defaultAgent, describeNoDefaultAgent, whyNoDefaultAgent } from "./agent-lookup";
import type { AgentSetting } from "./agent";
import { chopArrangementOf, sameChopArrangements } from "./chop-order";
import { type ChopOptions, samePersonalChops } from "./chops";
import { type Preferences, defaultPreferences } from "./preferences";
import type { Settings } from "./settings";

/** What the settings say about a repository's chops (`Engine.readChopOptions`), the same in the main process and the mock. Pure. */
export function chopOptionsOf(preferences: Pick<Preferences, "useChops" | "chopOrder">, repository: string, saved: readonly AgentSetting[], locations: readonly AgentLocation[], pick: RepositoryPick): ChopOptions {
	const agent = defaultAgent(saved, locations, pick);
	return {
		use: preferences.useChops,
		arrangement: structuredClone(chopArrangementOf(preferences.chopOrder, repository)),
		newAgent: agent === null ? { name: null, reason: describeNoDefaultAgent(whyNoDefaultAgent(saved, locations, pick)) } : { name: agent.name, reason: null },
	};
}

/**
 * Whether a save changed how a phone lists or runs chops: the person's chops,
 * "Use chops", the order and favorites, or a repository's default agent. The
 * saved agents themselves are told as `agentsChanged`. Pure.
 */
export function chopOptionsDiffer(before: Settings, after: Settings): boolean {
	const one = before.preferences ?? defaultPreferences();
	const other = after.preferences ?? defaultPreferences();
	const picks = (settings: Settings) => JSON.stringify(settings.repositories.map(({ path, agent }) => [path, agent ?? null]));
	return one.useChops !== other.useChops || !samePersonalChops(one.chops, other.chops) || !sameChopArrangements(one.chopOrder, other.chopOrder) || picks(before) !== picks(after);
}
