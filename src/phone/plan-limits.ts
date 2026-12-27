import { glanceWindow, percentText, waitsForSetup, warns } from "../mainview/agent-usage-format";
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

/** The limit the header's button says: its account and window. */
export interface ButtonLimit {
	account: PlanAccount;
	window: UsageWindow;
}

/**
 * The fullest of the accounts' 5-hour windows (issue 1339), the first account's on a tie, or null while no account has
 * numbers. An account with no 5-hour window, such as a monthly plan, counts by the window the desktop's readout shows
 * for it, its first one, and only while no account has a 5-hour window.
 */
export function buttonLimit(accounts: readonly PlanAccount[]): ButtonLimit | null {
	const glances = accounts.flatMap(account => {
		const window = glanceWindow(account.reading);
		return window === null ? [] : [{ account, window }];
	});
	const fiveHour = glances.filter(each => each.window.label === "5-hour");
	let fullest: ButtonLimit | null = null;
	for (const each of fiveHour.length > 0 ? fiveHour : glances) {
		if (fullest === null || each.window.percentUsed > fullest.window.percentUsed) fullest = each;
	}
	return fullest;
}

/** The accounts the button and its sheet are for, or null when the button is hidden: as the desktop's readout hides. */
export function shownAccounts(shown: PlanLimitsShown | null): PlanAccount[] | null {
	const accounts = shown?.accounts ?? null;
	return accounts !== null && accounts.some(account => !waitsForSetup(account)) ? accounts : null;
}

/** What the button says to assistive technology. */
export function buttonLabel(limit: ButtonLimit | null): string {
	if (limit === null) return "Plan limits. Usage unavailable";
	const { account, window } = limit;
	return `Plan limits. ${account.name}: ${percentText(window.percentUsed)} of the ${window.label.toLowerCase()} limit used${warns(window) ? ", nearly used up" : ""}`;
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
