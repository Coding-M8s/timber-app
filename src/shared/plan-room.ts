import { type AgentSetting, findAgent } from "./agent";
import { commandModels } from "./agent-model";
import type { AgentId } from "./agent-registry";
import { modelsApart } from "./agent-usage";
import { type DispatchCommand, savedCommand } from "./dispatch-offer";
import { type LowPlan, type PlanReading, judgePlan } from "./plan-hold";
import type { Preferences } from "./preferences";

/**
 * Plan room (issue 1574): whether an agent's plan has room, for a named
 * purpose. It reads the plan of the account the agent runs on, and judges it
 * (./plan-hold.ts) for the model asked for, else the one the command sets.
 *
 * - "start": Dispatch starts new work. `planHoldPercent` is kept, and the
 *   reserve on an orchestrator's account. With both at 0 nothing is read.
 * - "take over": an agent joins work already under way, a worker's takeover or
 *   the review loop's reviewer. The same is kept, but one with nothing left
 *   never has room, so the plan is always read.
 * - "used up": whether anything is left at all. Nothing is kept back.
 *
 * What "unknown" means is the caller's to say.
 */
export type PlanRoom =
	| { state: "ok" }
	/** `failed` where the read itself threw, which Dispatch tells from a plan with no numbers. */
	| { state: "unknown"; failed?: true }
	/** `agent` and `name` are the reading's, so the account's and not always the row's. */
	| { state: "low"; limit: LowPlan; agent: AgentId; name: string };

export interface PlanRoomParts {
	/** The plan limits of the account a row runs on, or null when they are not read. */
	planFor(row: AgentSetting): Promise<PlanReading | null>;
	clock?: { now(): number };
}

/** What knowing what is kept back takes besides. */
export interface KeptRoomParts extends PlanRoomParts {
	/** The account a row runs on, or null when it cannot be told. */
	accountFor(row: AgentSetting): string | null;
	/** The saved agents of the orchestrators that run or sleep, in every repository. */
	orchestrators(): readonly string[];
}

interface Asked {
	row: AgentSetting;
	/** The model picked for it, or none for the command's own. */
	model?: string | undefined;
	/** What would start, where the caller has it: by default the row's command. */
	command?: DispatchCommand;
}

export type UsedUpAsk = Asked & { purpose: "used up" };
export type KeptAsk = Asked & {
	purpose: "start" | "take over";
	settings: Pick<Preferences, "agents" | "planHoldPercent" | "orchestratorReservePercent">;
};

/** The limit that holds it back, or null when it has room or that cannot be told. */
export const lowLimit = (room: PlanRoom): LowPlan | null => room.state === "low" ? room.limit : null;

function modelOf({ row, model, command = savedCommand(row) ?? undefined }: Asked): string | null {
	return model ?? (command === undefined ? null : commandModels(command.executable, command.arguments, command.chosen)?.fixedModel ?? null);
}

/** The reserve where one of the orchestrators is on the plan's account, else nothing. */
function reserveOn({ account }: PlanReading, parts: KeptRoomParts, { agents, orchestratorReservePercent }: KeptAsk["settings"]): number {
	const orchestrated = parts.orchestrators().some(name => {
		const orchestrator = findAgent(agents, name);
		return orchestrator !== null && parts.accountFor(orchestrator) === account;
	});
	return orchestrated ? orchestratorReservePercent : 0;
}

/** Whether nothing is kept back for this purpose, so there is no room to judge. */
const keepsNothing = (ask: UsedUpAsk | KeptAsk) => ask.purpose === "start" && ask.settings.planHoldPercent === 0 && ask.settings.orchestratorReservePercent === 0;

export function planRoom(parts: PlanRoomParts, ask: UsedUpAsk): Promise<PlanRoom>;
export function planRoom(parts: KeptRoomParts, ask: KeptAsk): Promise<PlanRoom>;
export async function planRoom(parts: PlanRoomParts, ask: UsedUpAsk | KeptAsk): Promise<PlanRoom> {
	if (keepsNothing(ask)) return { state: "ok" };
	let plan: PlanReading | null;
	try {
		plan = await parts.planFor(ask.row);
	} catch {
		return { state: "unknown", failed: true };
	}
	if (plan === null) return { state: "unknown" };
	// Less than 1% left is none: a percent is what the clients give.
	const amounts = ask.purpose === "used up"
		? { floor: 1, reserve: 0 }
		// The overloads ask these parts of every purpose that keeps something.
		: { floor: ask.purpose === "take over" ? Math.max(ask.settings.planHoldPercent, 1) : ask.settings.planHoldPercent, reserve: reserveOn(plan, parts as KeptRoomParts, ask.settings) };
	const judged = judgePlan(plan, { model: modelOf(ask), apart: modelsApart(plan.agent), ...amounts }, parts.clock?.now() ?? Date.now());
	if (judged.state !== "low") return judged;
	const { state, ...limit } = judged;
	return { state, limit, agent: plan.agent, name: plan.name };
}
