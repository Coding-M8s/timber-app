import { type AgentSetting, sameAgentList } from "../shared/agent";
import type { AgentUsage } from "../shared/agent-usage";
import type { AgentId } from "../shared/agent-registry";
import type { PlanLimitsColors } from "../shared/plan-limits-colors";
import { type PlanAccount, type PlanLimitsShown, keptUsage, planAccount } from "../shared/plan-limits-shown";

export interface ShownLimits {
	/** The accounts as a phone gets them, or null before the window was given any. Asks no one. */
	accounts(): PlanAccount[] | null;
	/** Run the window's read of the plan limits, and keep what it is given. */
	heard(read: () => Promise<AgentUsage[]>): Promise<AgentUsage[]>;
	/** The agents were saved: the accounts of rows changed or with their limits off go at once. */
	agentsSaved(before: readonly AgentSetting[], after: readonly AgentSetting[]): void;
	/** The agent's key was saved or removed: its accounts go at once, as they may be another's. */
	keySaved(agent: AgentId): void;
	/** The saved colors of the readout. */
	colorsSaved(colors: PlanLimitsColors): void;
	/** The app quits: a read answered from here on is empty for that reason alone, and is not kept. */
	stop(): void;
}

/**
 * The plan limits the window's readout was last given (issue 1193), which is
 * what a paired phone shows. A phone's read is answered from here and never
 * reaches the usage reader (./agent-usage.ts), so an open phone makes the
 * desktop ask no vendor more often. Only what a person does there, Refresh
 * or a reset, reads anew (`readAnew`). `tell` hears every change.
 */
export function createShownLimits(tell: (state: PlanLimitsShown) => void): ShownLimits {
	let entries: AgentUsage[] | null = null;
	let colors: PlanLimitsColors = {};
	/** How many reads began. Reads up to `settled` no longer count: a newer one was kept, or a save dropped them. */
	let asked = 0;
	let settled = 0;
	let stopped = false;
	let told = JSON.stringify({ accounts: null, colors });
	const accounts = () => entries?.map(planAccount) ?? null;
	const say = () => {
		const state = { accounts: accounts(), colors };
		const text = JSON.stringify(state);
		if (text === told) return;
		told = text;
		tell(state);
	};
	/** Drop what `keep` leaves out, and what reads under way would bring back, as the window does. */
	const drop = (keep: (known: AgentUsage[]) => AgentUsage[]) => {
		settled = asked;
		if (entries === null) return;
		entries = keep(entries);
		say();
	};
	return {
		accounts,
		async heard(read) {
			const mine = ++asked;
			const answer = await read();
			if (!stopped && mine > settled) {
				settled = mine;
				entries = answer;
				say();
			}
			return answer;
		},
		agentsSaved(before, after) {
			// A save that left the agents as they were drops nothing, and no read under way.
			if (!sameAgentList(before, after)) drop(known => keptUsage(known, after));
		},
		keySaved: agent => drop(known => known.filter(entry => entry.agent !== agent)),
		colorsSaved(next) {
			colors = next;
			say();
		},
		stop() {
			stopped = true;
		},
	};
}

/**
 * A phone asked for the limits anew, with Refresh or after using a reset (issue 1357): read them, keep them for the
 * phones, then have the window ask for them, which is answered from this read. The window is told also when the read
 * failed, so it looks for itself; the failure goes on to the caller.
 */
export async function readAnew(shown: Pick<ShownLimits, "heard">, read: () => Promise<AgentUsage[]>, tellWindow: () => void): Promise<void> {
	try {
		await shown.heard(read);
	} finally {
		tellWindow();
	}
}
