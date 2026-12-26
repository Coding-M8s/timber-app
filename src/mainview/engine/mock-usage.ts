import { type AgentSetting, agentCommand, rowAgent } from "../../shared/agent";
import { type AgentLocation, lookupOf } from "../../shared/agent-lookup";
import { type AgentDefinition, type AgentId, agentByExecutable, agentById } from "../../shared/agent-registry";
import { type AgentUsage, type AgentUsageKeys, NOT_A_KEY, type UsageReading, cleanAgentKey, usageSetting, usageTime } from "../../shared/agent-usage";
import type { Engine } from "../../shared/engine";
import type { PlanReading } from "../../shared/plan-hold";

export interface MockUsageControls {
	/** Set what an agent's client answers, without telling the interface. The sample readings at first. */
	setUsage(agent: AgentId, reading: UsageReading): void;
	/** How often the interface has asked. */
	usageRequests(): number;
	/** How often it asked with `fresh`, as Refresh does. */
	freshUsageRequests(): number;
	/** The row names it asked `fresh` for alone, as a section's own Refresh does, in order. */
	freshUsageNames(): string[];
	/** The attempt keys the interface sent to use a reset, in order. */
	resetAttempts(): string[];
}



/** What the mock's Dispatch asks of the plan limits, as `UsageReader` answers the main process's. */
export interface MockPlans {
	planFor(row: AgentSetting): Promise<PlanReading | null>;
	accountFor(row: AgentSetting): string | null;
}

const HOUR = 60 * 60_000;

/**
 * Sample readings, with reset times from now: Claude Code with a model's own
 * limit, Codex near its 5-hour limit and with a model's own limits, Cursor's
 * month with its parts and on-demand spend, Antigravity's Gemini windows
 * with its Claude and GPT group, one window of which is not yet used and so
 * has no reset time, and OpenCode Go's 5-hour, weekly, and monthly windows.
 */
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
	], resets: { available: 2, credits: [
		{ title: "Full reset (Weekly + 5 hr)", expiresAt: at(9 * 24) },
		{ title: "Full reset (Weekly + 5 hr)", expiresAt: at(22 * 24) },
	] } };
	if (agent === "cursor") return { state: "read", windows: [
		{ label: "Included", percentUsed: 37, resetsAt: at(12 * 24), model: null },
		{ label: "Auto", percentUsed: 21, resetsAt: at(12 * 24), model: null },
		{ label: "API", percentUsed: 58, resetsAt: at(12 * 24), model: null },
		{ label: "On-demand", percentUsed: 10, resetsAt: at(12 * 24), model: null },
	] };
	if (agent === "antigravity") return { state: "read", windows: [
		{ label: "5-hour", percentUsed: 35, resetsAt: at(3.5), model: null },
		{ label: "Weekly", percentUsed: 12, resetsAt: at(6 * 24 + 4), model: null },
		{ label: "5-hour", percentUsed: 0, resetsAt: null, model: "Claude and GPT models" },
		{ label: "Weekly", percentUsed: 8, resetsAt: at(4 * 24 + 20), model: "Claude and GPT models" },
	] };
	if (agent === "opencode") return { state: "read", windows: [
		{ label: "5-hour", percentUsed: 30, resetsAt: at(2), model: null },
		{ label: "Weekly", percentUsed: 55, resetsAt: at(4 * 24 + 6), model: null },
		{ label: "Monthly", percentUsed: 40, resetsAt: at(17 * 24), model: null },
	] };
	return null;
}

/** A reading once a reset was used: the plan's windows empty, and one reset fewer, the soonest to expire. */
function afterReset(reading: Extract<UsageReading, { state: "read" }>): UsageReading {
	const windows = reading.windows.map(window => window.model === null ? { ...window, percentUsed: 0 } : window);
	const left = (reading.resets?.available ?? 1) - 1;
	return left > 0 ? { state: "read", windows, resets: { available: left, credits: reading.resets!.credits.slice(1) } } : { state: "read", windows };
}

/** The agent and account of a row the main process would ask, or null: found, with its limits on, and an agent that gives them, run as its own executable or through a wrapper with a config folder. */
function askedRow(setting: AgentSetting, locations: readonly AgentLocation[]): { agent: AgentId; key: string } | null {
	const built = agentCommand(setting);
	if (!built.ok || lookupOf(locations, setting)?.state !== "found" || setting.planLimits === false) return null;
	const agent = rowAgent(setting, built.executable);
	const asked = agent === null ? null : usageSetting(setting, agent, agentByExecutable(built.executable)?.id === agent.id);
	if (agent === null || asked === null) return null;
	return { agent: agent.id, key: accountKey(agent, asked === setting ? built.executable : asked.command, asked.configFolder) };
}

/** An account as the main process tells them apart: the executable and its config folder, or the agent alone when it is read with a key. */
function accountKey(agent: AgentDefinition & { id: AgentId }, executable: string, configFolder: string | undefined): string {
	return agent.usage?.source === "key" ? JSON.stringify(["key", agent.id]) : JSON.stringify([executable, configFolder ?? ""]);
}

/**
 * The plan limits of the mock engine: the rows the main process would ask
 * (src/bun/agent-usage.ts), one for each executable and config folder, or
 * one for an agent read with a key, with sample readings, so the readout
 * shows with no agent installed. Cursor starts with a key saved, so its
 * sample shows once a Cursor row is added; without its key it reads
 * "no-key". OpenCode starts without one, as most of its users have no
 * OpenCode Go plan, and shows its sample once a key is saved. Nothing runs,
 * and there is no 5-minute wait.
 */
export function createMockUsage(agents: () => readonly AgentSetting[], locate: () => Promise<readonly AgentLocation[]>): Pick<Engine, "agentUsage" | "useUsageReset" | "agentUsageKeys" | "setAgentUsageKey"> & MockUsageControls & { plans: MockPlans } {
	const set = new Map<AgentId, UsageReading>();
	const keys = new Set<AgentId>(["cursor"]);
	const keysNow = (problem: string | null = null): AgentUsageKeys => ({ agents: [...keys], problem });
	let requests = 0;
	let freshRequests = 0;
	const freshNames: string[] = [];
	const attempts: string[] = [];
	/** What an account's client answers now. */
	const readingOf = (agent: AgentId, now: number): UsageReading | null => agentById(agent).usage?.source === "key" && !keys.has(agent) ? { state: "no-key" } : set.get(agent) ?? sampleReading(agent, now);
	/** The locations last found, for `accountFor`, which answers at once. */
	let located: readonly AgentLocation[] = [];
	const plans: MockPlans = {
		async planFor(row) {
			const saved = await locate();
			const command = agentCommand(row);
			// A workflow's own command was not looked for with the saved rows: the mock finds it as typed.
			located = command.ok && lookupOf(saved, row) === null ? [...saved, { name: row.name, command: row.command, lookup: { state: "found", path: command.executable } }] : saved;
			const asked = askedRow(row, located);
			const first = asked === null ? undefined : agents().find(setting => askedRow(setting, located)?.key === asked.key);
			const now = Date.now();
			const reading = asked === null || first === undefined ? null : readingOf(asked.agent, now);
			return reading === null ? null : { account: asked!.key, name: first!.name, agent: asked!.agent, reading, ...usageTime(reading, now) };
		},
		accountFor({ planLimits: _off, ...row }) {
			return askedRow(row, located)?.key ?? null;
		},
	};
	return {
		plans,
		async agentUsage(request) {
			requests += 1;
			if (request?.fresh === true) freshRequests += 1;
			if (request?.fresh === true && request.name !== undefined) freshNames.push(request.name);
			const locations = await locate();
			const now = Date.now();
			const seen = new Set<string>();
			return agents().flatMap((setting): AgentUsage[] => {
				const asked = askedRow(setting, locations);
				if (asked === null) return [];
				const reading = readingOf(asked.agent, now);
				if (seen.has(asked.key) || reading === null) return [];
				seen.add(asked.key);
				// A reading set with `asOf` reads as the main process reads it: from then, and stale when 5 minutes old.
				const { readAt, stale } = usageTime(reading, now);
				return [{ setting: { ...setting }, agent: asked.agent, readAt, reading, ...(stale ? { stale } : {}) }];
			});
		},
		/** As Codex: a reset empties the plan's windows and takes the soonest to expire; the same attempt again uses none. */
		async useUsageReset({ name, attempt }) {
			const repeated = attempts.includes(attempt);
			attempts.push(attempt);
			const setting = agents().find(row => row.name === name);
			const asked = setting === undefined ? null : askedRow(setting, await locate());
			if (asked === null || asked.agent !== "codex") return "failed";
			if (repeated) return "already-redeemed";
			const now = set.get("codex") ?? sampleReading("codex", Date.now());
			if (now?.state !== "read") return "failed";
			if (now.resets === undefined) return "no-credit";
			set.set("codex", afterReset(now));
			return "reset";
		},
		agentUsageKeys: async () => keysNow(),
		async setAgentUsageKey({ agent, key }) {
			const problem = key !== null && cleanAgentKey(key) === null ? NOT_A_KEY : null;
			if (problem !== null) return keysNow(problem);
			if (key === null) keys.delete(agent);
			else keys.add(agent);
			return keysNow();
		},
		setUsage: (agent, reading) => void set.set(agent, reading),
		usageRequests: () => requests,
		freshUsageRequests: () => freshRequests,
		freshUsageNames: () => [...freshNames],
		resetAttempts: () => [...attempts],
	};
}
