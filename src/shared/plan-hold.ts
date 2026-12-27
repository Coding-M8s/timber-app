import { type AgentSetting, findAgent } from "./agent";
import type { AgentId } from "./agent-registry";
import type { UsageReading, UsageWindow } from "./agent-usage";

/**
 * Whether a plan has too little left for Dispatch to start a worker on it
 * (issue 1230), from the plan limits the app already reads (./agent-usage.ts).
 * Pure. Numbers that are missing or old never hold anything.
 */

/** Numbers older than this say nothing: the limit is then unknown. */
export const PLAN_AGE_MILLISECONDS = 60 * 60_000;
/** The percents that can be chosen to be kept. 0 keeps nothing. */
export const PLAN_AMOUNT_CHOICES: readonly number[] = [0, 5, 10, 15, 20, 30];
/** What is kept of a plan, and more of an orchestrator's, until the person changes it. */
export const PLAN_AMOUNT = 10;

/** What is kept, in percent of a plan: no worker starts with less than `floor` left, or `floor` and `reserve` on an orchestrator's account. */
export interface PlanAmounts {
	floor: number;
	reserve: number;
}

/** The plan limits of one account, as last read. */
export interface PlanReading {
	/** Which account, as the reader tells them apart. */
	account: string;
	/** The name of the account's first saved agent. */
	name: string;
	agent: AgentId;
	reading: UsageReading;
	/** When its numbers are from, in milliseconds since the epoch. */
	readAt: number;
	/** True when they are not the newest its client could have given. */
	stale: boolean;
}

/** The limit that holds a worker back. */
export interface LowPlan {
	/** What its window is called, such as "5-hour". */
	label: string;
	/** The model the window holds for alone, or null. */
	model: string | null;
	/** Rounded down, so it never reads as more than it is. */
	percentLeft: number;
	resetsAt: string | null;
	/** Only what is kept for the orchestrator holds it: a worker on another account would start. */
	reserved: boolean;
}

export type PlanJudgement = { state: "ok" } | { state: "unknown" } | ({ state: "low" } & LowPlan);

/** What a worker would run with. */
export interface PlanAsk extends PlanAmounts {
	/** The model asked for, or null for the agent's own. */
	model: string | null;
	/** Whether a model with windows of its own is not held to the plan's main ones, as with Codex and Antigravity. */
	apart: boolean;
}

const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Whether a model's window holds for the model asked for: "Fable" for claude-fable-5-2, "Claude and GPT models" for any Claude or GPT model. */
export function windowHoldsFor(window: string, model: string): boolean {
	const asked = plain(model);
	return window.replace(/\s+models?$/i, "").split(/\s+and\s+/i).map(plain).some(part => part !== "" && asked.includes(part));
}

function windowsFor(windows: readonly UsageWindow[], { model, apart }: PlanAsk): UsageWindow[] {
	const own = model === null ? [] : windows.filter(window => window.model !== null && windowHoldsFor(window.model, model));
	return apart && own.length > 0 ? own : [...windows.filter(window => window.model === null), ...own];
}

const resetTime = ({ resetsAt }: Pick<UsageWindow, "resetsAt">) => resetsAt === null ? 0 : Date.parse(resetsAt);

/** A window that has reset since says nothing, and neither does an old one that does not say when it resets. */
const stillHolds = (window: UsageWindow, stale: boolean, now: number) => window.resetsAt === null ? !stale : resetTime(window) > now;

/** What the account's limits say of a worker now. Of several low windows, the one that resets last: the worker waits for all of them. */
export function judgePlan(plan: PlanReading | null, ask: PlanAsk, now: number): PlanJudgement {
	if (plan === null || plan.reading.state !== "read" || now - plan.readAt > PLAN_AGE_MILLISECONDS) return { state: "unknown" };
	const windows = windowsFor(plan.reading.windows, ask);
	if (windows.length === 0) return { state: "unknown" };
	const [low] = windows
		.filter(window => stillHolds(window, plan.stale, now) && 100 - window.percentUsed < ask.floor + ask.reserve)
		.sort((one, other) => resetTime(other) - resetTime(one));
	if (low === undefined) return { state: "ok" };
	const left = 100 - low.percentUsed;
	return { state: "low", label: low.label, model: low.model, percentLeft: Math.floor(left), resetsAt: low.resetsAt, reserved: left >= ask.floor };
}

/** How much more is kept of a plan's account: the reserve where one of the orchestrators, by their saved agents' names, is on it, else nothing. */
export function reserveOn({ account }: Pick<PlanReading, "account">, orchestrators: readonly string[], agents: readonly AgentSetting[], accountFor: (row: AgentSetting) => string | null, reserve: number): number {
	const orchestrated = orchestrators.some(name => {
		const orchestrator = findAgent(agents, name);
		return orchestrator !== null && accountFor(orchestrator) === account;
	});
	return orchestrated ? reserve : 0;
}
