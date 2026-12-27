import { percentText, waitsForSetup, warns } from "../mainview/agent-usage-format";
import { agentById } from "../shared/agent-registry";
import type { UsageWindow } from "../shared/agent-usage";
import type { PlanAccount, PlanLimitsShown } from "../shared/plan-limits-shown";

/*
 * What the phone makes of the plan limits the desktop sent (issue 1193).
 * Pure, so it is tested without a page.
 */

/** What was just sent, in place of what was known. A desktop that has read nothing yet, as one just started, takes no numbers away. */
export function heardLimits(before: PlanLimitsShown | null, next: PlanLimitsShown): PlanLimitsShown {
	return { accounts: next.accounts ?? before?.accounts ?? null, colors: next.colors };
}

/** The fullest limit of all: its account and window, or null while no account has numbers. */
export interface Fullest {
	account: PlanAccount;
	window: UsageWindow;
}

export function fullestLimit(accounts: readonly PlanAccount[]): Fullest | null {
	let fullest: Fullest | null = null;
	for (const account of accounts) {
		for (const window of account.reading.state === "read" ? account.reading.windows : []) {
			if (fullest === null || window.percentUsed > fullest.window.percentUsed) fullest = { account, window };
		}
	}
	return fullest;
}

/** The accounts the button and its sheet are for, or null when the button is hidden: as the desktop's readout hides. */
export function shownAccounts(shown: PlanLimitsShown | null): PlanAccount[] | null {
	const accounts = shown?.accounts ?? null;
	return accounts !== null && accounts.some(account => !waitsForSetup(account)) ? accounts : null;
}

/** What the button says to assistive technology. */
export function buttonLabel(fullest: Fullest | null): string {
	if (fullest === null) return "Plan limits. Usage unavailable";
	const { account, window } = fullest;
	const which = window.model === null ? window.label.toLowerCase() : `${window.model} ${window.label.toLowerCase()}`;
	return `Plan limits. ${account.name}: ${percentText(window.percentUsed)} of the ${which} limit used${warns(window) ? ", nearly used up" : ""}`;
}

/** What to do about an account without numbers, which is done at the desktop. */
export function statusHint(account: PlanAccount): string {
	const agent = agentById(account.agent).name;
	switch (account.reading.state) {
		case "not-signed-in": return `Sign in to ${agent} on the desktop.`;
		case "no-key": return `Paste an API key for ${agent} in Settings, Agents, on the desktop.`;
		case "key-rejected": return `The key saved for ${agent} was not accepted. Change it in Settings, Agents, on the desktop.`;
		default: return `${agent} did not give its limits.`;
	}
}

/** Why the switch is on and no button shows, or null when it shows. */
export function hiddenReason(shown: PlanLimitsShown | null): string | null {
	if (shownAccounts(shown) !== null) return null;
	if ((shown?.accounts ?? null) === null) return "No button yet: the desktop has not sent any plan limits.";
	return "No button: no agent on the desktop gives plan limits now. An agent's limits may be off, or it is signed out or has no key.";
}
