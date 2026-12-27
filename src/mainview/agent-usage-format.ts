import { type AgentUsage, type UsageReading, type UsageResetOutcome, type UsageResets, type UsageWindow, USAGE_WARNING_PERCENT, mainWindows } from "../shared/agent-usage";

/*
 * How plan limits are said in the readout (issue 555). Pure, so the words
 * can be tested without a window. Times are in the local time zone of the
 * page, as `Intl` gives it.
 */

/** Whether a window is at or past the warning. */
export const warns = (window: Pick<UsageWindow, "percentUsed">): boolean => window.percentUsed >= USAGE_WARNING_PERCENT;

/**
 * The window the button shows, by the owner's choice: the plan's 5-hour
 * window, else its first main window (a Free plan's monthly one), or null
 * when there is none. A model's own window never counts.
 */
export function glanceWindow(reading: UsageReading): UsageWindow | null {
	const main = mainWindows(reading);
	return main.find(window => window.label === "5-hour") ?? main[0] ?? null;
}

/** Whether a reading waits on the person to set something up: signed out, or with no key saved. */
export const waitsForSetup = (entry: Pick<AgentUsage, "reading">): boolean => entry.reading.state === "not-signed-in" || entry.reading.state === "no-key";

/** A percent as shown: a whole number. */
export const percentText = (percent: number): string => `${Math.round(percent)}%`;

const DAY_MILLISECONDS = 24 * 60 * 60_000;

function sameDay(one: Date, other: Date): boolean {
	return one.getFullYear() === other.getFullYear() && one.getMonth() === other.getMonth() && one.getDate() === other.getDate();
}

/**
 * When a window resets, in local time: the time today, the weekday and the
 * time within a week, else the date. Empty when it is not known.
 */
export function resetText(resetsAt: string | null, now: number, locale?: string): string {
	if (resetsAt === null) return "";
	const reset = new Date(resetsAt);
	if (Number.isNaN(reset.getTime())) return "";
	const time = reset.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
	if (sameDay(reset, new Date(now))) return `Resets ${time}`;
	const ahead = reset.getTime() - now;
	if (ahead > 0 && ahead < 7 * DAY_MILLISECONDS) return `Resets ${reset.toLocaleDateString(locale, { weekday: "short" })} ${time}`;
	return `Resets ${reset.toLocaleDateString(locale, { month: "short", day: "numeric" })}`;
}

/**
 * An account's free resets in one line: how many, and when the soonest
 * expires, in local time: the weekday within a week, else the date.
 */
export function resetsText(resets: UsageResets, now: number, locale?: string): string {
	const count = `${resets.available} ${resets.available === 1 ? "reset" : "resets"} available`;
	const soonest = resets.credits[0]?.expiresAt ?? null;
	const expires = soonest === null ? Number.NaN : new Date(soonest).getTime();
	if (Number.isNaN(expires)) return count;
	const ahead = expires - now;
	const when = ahead > 0 && ahead < 7 * DAY_MILLISECONDS ? new Date(expires).toLocaleDateString(locale, { weekday: "short" }) : new Date(expires).toLocaleDateString(locale, { month: "short", day: "numeric" });
	return `${count} · ${resets.available === 1 ? "expires" : "next expires"} ${when}`;
}

/** What the confirmation asks before a reset is used. */
export function resetQuestion(resets: UsageResets, agentName: string): string {
	const title = resets.credits[0]?.title ?? null;
	const which = resets.available === 1 ? `your last ${agentName} reset` : `one of your ${resets.available} ${agentName} resets`;
	return `Use ${which}${title === null ? "" : `, "${title}"`}? It resets the limits now and cannot be undone.`;
}

/** What using a reset came to, in words. */
export function resetOutcomeText(outcome: UsageResetOutcome): string {
	if (outcome === "reset") return "Limits reset.";
	// Also said for a press whose answer was lost long ago, so it does not say this press reset anything.
	if (outcome === "already-redeemed") return "An earlier try already reset the limits, so no second reset was used.";
	if (outcome === "nothing-to-reset") return "Nothing to reset yet, so no reset was used.";
	if (outcome === "no-credit") return "No resets left.";
	return "Could not use a reset. Trying again never uses a second one.";
}

/** How long ago a reading was taken, in words. */
export function readAgo(readAt: number, now: number): string {
	const minutes = Math.floor(Math.max(0, now - readAt) / 60_000);
	if (minutes < 1) return "Read just now";
	if (minutes < 60) return `Read ${minutes} min ago`;
	const hours = Math.floor(minutes / 60);
	return `Read ${hours} ${hours === 1 ? "hour" : "hours"} ago`;
}

/** What a section says when its client answered its last numbers, 5 minutes old or more when read (issue 677). */
export const staleText = (agentName: string): string => `${agentName} could not ask for newer limits; these are its last ones.`;

/** The tooltip of that line. */
export const staleHint = (agentName: string): string => `A running ${agentName} session can show newer numbers.`;

/** The status said for a reading without numbers, with what to do, or null when it has numbers. */
export function readingStatus(reading: UsageReading, agentName: string): { title: string; hint: string } | null {
	if (reading.state === "not-signed-in") return { title: "Not signed in", hint: `Sign in to ${agentName} in a terminal. The app asks again in 5 minutes.` };
	if (reading.state === "unavailable") return { title: "Usage unavailable", hint: `${agentName} did not give its limits. The app asks again in 5 minutes.` };
	if (reading.state === "no-key") return { title: "No API key", hint: `To see ${agentName}'s limits, paste an API key in Settings, Agents, which says where to make one.` };
	if (reading.state === "key-rejected") return { title: "Key not accepted", hint: `The saved key for ${agentName} was not accepted. Check that it is right and that its plan covers it, or remove it and paste a new one in Settings, Agents.` };
	return null;
}

/** What one agent's part of the button says to assistive technology. */
export function glanceDescription(agentName: string, reading: UsageReading): string {
	const top = glanceWindow(reading);
	if (top === null) return `${agentName}: ${readingStatus(reading, agentName)?.title ?? "Usage unavailable"}`;
	return `${agentName}: ${percentText(top.percentUsed)} of the ${top.label.toLowerCase()} limit used${warns(top) ? ", nearly used up" : ""}`;
}

/** The heading of a model's own windows. */
export const modelHeading = (model: string): string => `${model} only`;

/**
 * What the button says beside each mark: nothing while an agent has one
 * account, else the row's name without the agent's own words, such as
 * "Personal" for "Claude Personal". Empty when nothing is left.
 */
export function glanceNames(usage: readonly Pick<AgentUsage, "agent" | "setting">[], agentName: (agent: AgentUsage["agent"]) => string): string[] {
	return usage.map(entry => {
		if (usage.filter(other => other.agent === entry.agent).length < 2) return "";
		const own = new Set(agentName(entry.agent).toLowerCase().split(/\s+/));
		return entry.setting.name.split(/\s+/).filter(word => word !== "" && !own.has(word.toLowerCase())).join(" ");
	});
}
