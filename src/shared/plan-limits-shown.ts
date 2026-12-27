import { type AgentSetting, sameAgentSettings } from "./agent";
import { AGENTS, type AgentId } from "./agent-registry";
import { type AgentUsage, type UsageReading, type UsageResets, type UsageWindow, isRecord } from "./agent-usage";
import { type PlanLimitsColors, readPlanLimitsColors } from "./plan-limits-colors";

/**
 * The plan limits as a paired phone gets them (issue 1193): what the window's
 * readout shows, without the saved rows they are of. A row's command and
 * config folder can hold tokens, so only its name leaves. Every part is
 * copied by name, so nothing a later field adds goes to a phone unnoticed.
 */

/** One account's limits, under the name of the first saved row of it. */
export interface PlanAccount {
	name: string;
	agent: AgentId;
	/** As `AgentUsage.readAt`. */
	readAt: number;
	reading: UsageReading;
	/** As `AgentUsage.stale`. */
	stale?: boolean;
}

export interface PlanLimitsShown {
	/** The accounts the window was last given, or null before it was given any: not the same as none. */
	accounts: PlanAccount[] | null;
	/** The desktop's own colors for the readout (`Preferences.planLimitsColors`). */
	colors: PlanLimitsColors;
}

const windowOf = ({ label, percentUsed, resetsAt, model }: UsageWindow): UsageWindow => ({ label, percentUsed, resetsAt, model });

const resetsOf = ({ available, credits }: UsageResets): UsageResets => ({ available, credits: credits.map(({ title, expiresAt }) => ({ title, expiresAt })) });

function readingOf(reading: UsageReading): UsageReading {
	if (reading.state !== "read") return { state: reading.state };
	const windows = reading.windows.map(windowOf);
	return reading.resets === undefined ? { state: "read", windows } : { state: "read", windows, resets: resetsOf(reading.resets) };
}

export function planAccount({ setting, agent, readAt, reading, stale }: Pick<AgentUsage, "setting" | "agent" | "readAt" | "reading" | "stale">): PlanAccount {
	return { name: setting.name, agent, readAt, reading: readingOf(reading), ...(stale === true ? { stale } : {}) };
}

/** The readings of rows still saved as they were, with their limits on: the others go at once, before the next read. */
export function keptUsage<Entry extends Pick<AgentUsage, "setting">>(usage: readonly Entry[], agents: readonly AgentSetting[]): Entry[] {
	const on = agents.filter(agent => agent.planLimits !== false);
	return usage.filter(entry => on.some(agent => sameAgentSettings([agent], [entry.setting])));
}

const isText = (value: unknown): value is string => typeof value === "string";
const isTextOrNull = (value: unknown): value is string | null => value === null || isText(value);

function isWindow(value: unknown): value is UsageWindow {
	return isRecord(value) && isText(value.label) && typeof value.percentUsed === "number" && Number.isFinite(value.percentUsed) && isTextOrNull(value.resetsAt) && isTextOrNull(value.model);
}

const isCredit = (value: unknown): boolean => isRecord(value) && isTextOrNull(value.title) && isTextOrNull(value.expiresAt);

const isResets = (value: unknown): boolean => isRecord(value) && typeof value.available === "number" && Array.isArray(value.credits) && value.credits.every(isCredit);

const BARE_STATES: readonly unknown[] = ["not-signed-in", "no-key", "key-rejected", "unavailable"];

function isReading(value: unknown): value is UsageReading {
	if (!isRecord(value)) return false;
	if (BARE_STATES.includes(value.state)) return true;
	return value.state === "read" && Array.isArray(value.windows) && value.windows.every(isWindow) && (value.resets === undefined || isResets(value.resets));
}

function isAccount(value: unknown): value is PlanAccount {
	return isRecord(value) && isText(value.name) && AGENTS.some(agent => agent.id === value.agent) && typeof value.readAt === "number" && isReading(value.reading) && (value.stale === undefined || typeof value.stale === "boolean");
}

/** What a phone was sent, or null when it is not that. */
export function readPlanLimitsShown(data: unknown): PlanLimitsShown | null {
	if (!isRecord(data)) return null;
	const { accounts } = data;
	const colors = readPlanLimitsColors(data.colors);
	if (colors === undefined || (accounts !== null && !(Array.isArray(accounts) && accounts.every(isAccount)))) return null;
	return { accounts: accounts as PlanAccount[] | null, colors };
}
