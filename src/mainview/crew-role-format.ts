import type { AgentSetting } from "../shared/agent";
import { type AgentLocation, lookupOf } from "../shared/agent-lookup";
import type { RoleName } from "../shared/crews";

/**
 * What Dispatch and the orchestrator's tile say of a crew role whose saved
 * agent cannot start as the crew has it (issue 1231). Pure.
 */

export const deletedRole = (role: RoleName, agent: string) => `The crew's ${role}, ${agent}, is not saved in Settings, Agents`;

/** Why a role's saved agent is not there to start, as a sentence, or null. Another agent never takes its place by itself. */
export function whyRoleAgentMissing(role: RoleName, setting: AgentSetting, locations: readonly AgentLocation[] | null): string | null {
	const lookup = lookupOf(locations, setting);
	if (lookup === null) return `The app has not found out yet whether ${setting.name}, the crew's ${role}, is installed.`;
	if (lookup.state === "found") return null;
	return `${setting.name}, the crew's ${role}, ${lookup.state === "not-found" ? "was not found" : "cannot start"}.`;
}
