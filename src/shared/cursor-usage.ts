import { UNAVAILABLE, type UsageReading, type UsageWindow, isRecord, percentOf } from "./agent-usage";

/*
 * Cursor's plan limits (issue 556). Pure: the main process makes the two
 * requests (src/bun/agent-usage.ts), and only the windows read here leave it.
 *
 * Cursor's own client, cursor-agent, shows its usage only in its interactive
 * screen (`/usage`), with no command or headless mode that prints it, so it
 * cannot be asked as Claude Code and Codex are. Cursor's documented Admin API
 * needs a team admin's key. So, as T3 Code does, the person makes a user API
 * key in Cursor's dashboard and pastes it in Settings, Agents; it is
 * exchanged for a short-lived token the way cursor-agent's own `--api-key`
 * does, and the token asks for the current billing period's usage, the
 * request cursor-agent's `/usage` makes. These two endpoints are not
 * documented by Cursor. No Cursor credential file, IDE token, or cookie is
 * ever read: only the key the person gave.
 */

/** Where cursor-agent sends its requests by default. */
export const CURSOR_ENDPOINT = "https://api2.cursor.sh";

/** One request of reading Cursor's usage: where, and what is sent. */
export interface UsageRequest {
	url: string;
	headers: Record<string, string>;
	body: string;
}

/** Exchange the person's API key for a token, as cursor-agent's `--api-key` does. */
export function cursorExchangeRequest(key: string): UsageRequest {
	return { url: `${CURSOR_ENDPOINT}/auth/exchange_user_api_key`, headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` }, body: "{}" };
}

/**
 * Ask for the current billing period's usage, as cursor-agent's `/usage`
 * does, with the headers it sends, so the request names itself as the CLI.
 */
export function cursorUsageRequest(token: string): UsageRequest {
	return {
		url: `${CURSOR_ENDPOINT}/aiserver.v1.DashboardService/GetCurrentPeriodUsage`,
		headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "connect-protocol-version": "1", "x-cursor-client-type": "cli" },
		body: "{}",
	};
}

/**
 * The field of the exchange's answer that holds the token. The only place
 * src names it: tests/no-agent-credentials.test.ts allows it in this file alone.
 */
const TOKEN_FIELD = "accessToken";

/** What exchanging the key came to: the token, the key refused, or nothing usable. */
export type CursorExchange = { token: string } | { state: "key-rejected" } | { state: "unavailable" };

/**
 * Read the exchange's answer. 401 and 403 mean the key was refused. The token
 * is only ever sent back to Cursor, and never kept.
 */
export function readCursorExchange(status: number, body: unknown): CursorExchange {
	if (status === 401 || status === 403) return { state: "key-rejected" };
	const token = status >= 200 && status < 300 && isRecord(body) ? body[TOKEN_FIELD] : null;
	return typeof token === "string" && token !== "" ? { token } : { state: "unavailable" };
}

/** A number of Cursor's answer, which gives 64-bit numbers as strings. */
function cursorNumber(value: unknown): number | null {
	const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
	return typeof number === "number" && Number.isFinite(number) ? number : null;
}

/** The latest time a Date holds, in milliseconds; a later end is not one. */
const MAX_TIME = 8.64e15;

/** The plan's included usage, by what Cursor calls each part, in the order cursor-agent shows them. */
const PARTS = [
	{ field: "totalPercentUsed", label: "Included" },
	{ field: "autoPercentUsed", label: "Auto" },
	{ field: "apiPercentUsed", label: "API" },
] as const;

/**
 * Cursor's answer for the current billing period: the included usage, then
 * its Auto and API parts, then on-demand spend as a percent of its own
 * limit when it has one, all resetting at the end of the period. Its answer
 * leaves out a figure that is zero, so a part missing from the plan's usage
 * is 0%; an answer with no plan usage at all, and no on-demand limit, is
 * unavailable.
 */
export function readCursorUsage(body: unknown): UsageReading {
	if (!isRecord(body)) return UNAVAILABLE;
	const end = cursorNumber(body.billingCycleEnd);
	const resetsAt = end !== null && end > 0 && end <= MAX_TIME ? new Date(end).toISOString() : null;
	const windows: UsageWindow[] = isRecord(body.planUsage)
		? PARTS.map(({ field, label }) => ({ label, percentUsed: percentOf(cursorNumber((body.planUsage as Record<string, unknown>)[field]) ?? 0) ?? 0, resetsAt, model: null }))
		: [];
	const spend = isRecord(body.spendLimitUsage) ? body.spendLimitUsage : {};
	const limit = cursorNumber(spend.individualLimit);
	if (limit !== null && limit > 0) windows.push({ label: "On-demand", percentUsed: percentOf((cursorNumber(spend.individualUsed) ?? 0) / limit * 100) ?? 0, resetsAt, model: null });
	return windows.length === 0 ? UNAVAILABLE : { state: "read", windows };
}
