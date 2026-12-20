import { UNAVAILABLE, type UsageReading, type UsageRequest, type UsageWindow, isRecord, percentOf } from "./agent-usage";

/*
 * OpenCode Go's plan limits (issue 1062). Pure: the main process makes the
 * request (src/bun/agent-usage.ts), and only the windows read here leave it.
 *
 * OpenCode's own client prints no plan limits: `opencode stats` of OpenCode
 * 2.4.1 shows usage statistics kept on this computer, not the limits of a
 * plan. OpenCode Go, its subscription, documents a usage endpoint that
 * answers a personal API key made in the OpenCode Console
 * (https://opencode.ai/docs/go/, read on 2026-12-20). So the person pastes
 * such a key in Settings, Agents, and only that key is sent. No OpenCode
 * file or sign-in of its own is ever read.
 */

/** OpenCode Go's documented usage endpoint. */
export const OPENCODE_GO_USAGE_URL = "https://opencode.ai/inference/go/v1/usage";

/** Ask OpenCode Go how much of its limits the key's account used. */
export function openCodeUsageRequest(key: string): UsageRequest {
	return { method: "GET", url: OPENCODE_GO_USAGE_URL, headers: { Authorization: `Bearer ${key}` }, body: null };
}

/** The answer's windows, in the order shown: `rolling` is the 5-hour window. */
const WINDOWS = [
	{ field: "rolling", label: "5-hour" },
	{ field: "weekly", label: "Weekly" },
	{ field: "monthly", label: "Monthly" },
] as const;

/** A reset time, only as an ISO date and time: Date.parse would take "2026" or "1" too. */
function resetTime(value: unknown): string | null {
	if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return null;
	const time = Date.parse(value);
	return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

/**
 * OpenCode Go's answer: the 5-hour, weekly, and monthly windows, each the
 * percent used (0 to 100) and when it resets. A window missing or without a
 * percent is left out, and an answer with none is unavailable. 401 is a key
 * OpenCode does not know, and 403 with an `EntitlementError` one that
 * OpenCode Go does not cover, such as one of an account without the
 * subscription: both are a key not accepted. Another 403, such as a proxy's
 * or a block on the way, says nothing of the key and is unavailable, so a
 * good key is not called refused. Its `status` (`ok`, or `rate-limited`
 * once a limit is used up) says no more than the percent, and is dropped.
 */
export function readOpenCodeUsage(status: number, body: unknown): UsageReading {
	if (status === 401 || (status === 403 && isRecord(body) && isRecord(body.error) && body.error.type === "EntitlementError")) return { state: "key-rejected" };
	if (status < 200 || status >= 300 || !isRecord(body) || !isRecord(body.usage)) return UNAVAILABLE;
	const usage = body.usage;
	const windows = WINDOWS.flatMap(({ field, label }): UsageWindow[] => {
		const window = usage[field];
		const percentUsed = isRecord(window) ? percentOf(window.percent) : null;
		return percentUsed === null ? [] : [{ label, percentUsed, resetsAt: resetTime((window as Record<string, unknown>).resetsAt), model: null }];
	});
	return windows.length === 0 ? UNAVAILABLE : { state: "read", windows };
}
