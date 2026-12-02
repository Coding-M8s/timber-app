import { type AgentSetting, agentCommand, rowAgent } from "../../shared/agent";
import { type AgentLocation, lookupOf } from "../../shared/agent-lookup";
import { type AgentId, agentByExecutable } from "../../shared/agent-registry";
import { type AgentUsage, type UsageReading, usageSetting } from "../../shared/agent-usage";
import type { Engine } from "../../shared/engine";

export interface MockUsageControls {
	/** Set what an agent's client answers, without telling the interface. The sample readings at first. */
	setUsage(agent: AgentId, reading: UsageReading): void;
	/** How often the interface has asked. */
	usageRequests(): number;
}

const HOUR = 60 * 60_000;

/** Sample readings, with reset times from now: Claude Code with a model's own limit, Codex near its 5-hour limit and with a model's own limits. */
function sampleReading(agent: AgentId, now: number): UsageReading | null {
	const at = (hours: number) => new Date(now + hours * HOUR).toISOString();
	if (agent === "claude") return { state: "read", windows: [
		{ label: "5-hour", percentUsed: 42, resetsAt: at(2.5), model: null },
		{ label: "Weekly", percentUsed: 18, resetsAt: at(3 * 24 + 5), model: null },
		{ label: "Weekly", percentUsed: 63, resetsAt: at(3 * 24 + 5), model: "Fable" },
	] };
	if (agent === "codex") return { state: "read", windows: [
		{ label: "5-hour", percentUsed: 84, resetsAt: at(1.2), model: null },
		{ label: "Weekly", percentUsed: 31, resetsAt: at(5 * 24 + 2), model: null },
		{ label: "5-hour", percentUsed: 12, resetsAt: at(3), model: "GPT-5.3-Codex-Spark" },
	] };
	return null;
}

/** The agent and account of a row the main process would ask, or null: found, with its limits on, and an agent that gives them, run as its own executable or through a wrapper with a config folder. */
function askedRow(setting: AgentSetting, locations: readonly AgentLocation[]): { agent: AgentId; key: string } | null {
	const built = agentCommand(setting);
	if (!built.ok || lookupOf(locations, setting)?.state !== "found" || setting.planLimits === false) return null;
	const agent = rowAgent(setting, built.executable);
	const asked = agent === null ? null : usageSetting(setting, agent, agentByExecutable(built.executable)?.id === agent.id);
	if (agent === null || asked === null) return null;
	return { agent: agent.id, key: JSON.stringify([asked === setting ? built.executable : asked.command, asked.configFolder ?? ""]) };
}

/**
 * The plan limits of the mock engine: the rows the main process would ask
 * (src/bun/agent-usage.ts), one for each executable and config folder, with
 * sample readings, so the readout shows with no agent installed. Nothing
 * runs, and there is no 5-minute wait.
 */
export function createMockUsage(agents: () => readonly AgentSetting[], locate: () => Promise<readonly AgentLocation[]>): Pick<Engine, "agentUsage"> & MockUsageControls {
	const set = new Map<AgentId, UsageReading>();
	let requests = 0;
	return {
		async agentUsage() {
			requests += 1;
			const locations = await locate();
			const now = Date.now();
			const seen = new Set<string>();
			return agents().flatMap((setting): AgentUsage[] => {
				const asked = askedRow(setting, locations);
				if (asked === null) return [];
				const reading = set.get(asked.agent) ?? sampleReading(asked.agent, now);
				if (seen.has(asked.key) || reading === null) return [];
				seen.add(asked.key);
				return [{ setting: { ...setting }, agent: asked.agent, readAt: now, reading }];
			});
		},
		setUsage: (agent, reading) => void set.set(agent, reading),
		usageRequests: () => requests,
	};
}
