import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AGENTS, agentById } from "../src/shared/agent-registry";
import { USAGE_PROTOCOLS, USAGE_STALE_MILLISECONDS, mainWindows, readAgyUsage, readClaudeUsage, readCodexReset, readCodexUsage, usageTime, windowLabel } from "../src/shared/agent-usage";
import { cursorExchangeRequest, cursorUsageRequest, readCursorExchange, readCursorUsage } from "../src/shared/cursor-usage";
import { openCodeUsageRequest, readOpenCodeUsage } from "../src/shared/opencode-usage";

/*
 * What Claude Code 2.1.334 and Codex CLI 0.172.0 printed on Linux on
 * 2026-12-02, with ids, paths, and the host's name replaced. The Free, Go,
 * model-scoped, and missing rate limits answers are the recorded ones edited
 * to that shape. claude-get-usage-skip-behaviors.jsonl is what Claude Code
 * 2.1.337 answered on Linux on 2026-12-05 to `get_usage` with
 * `skip_behaviors`, as it came, with no ids in it; claude-get-usage-cached.jsonl
 * is the same answer with its `as_of` moved 17 minutes before 21:08:25 UTC,
 * the shape of the last numbers Claude Code answers when its usage request
 * is refused, which could not be made to happen on purpose.
 */
const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "agent-usage", name), "utf8");

describe("Claude Code's get_usage answer", () => {
	test("the 5-hour and weekly windows, then the model's own weekly window", () => {
		expect(readClaudeUsage(fixture("claude-get-usage.jsonl"))).toEqual({
			state: "read",
			windows: [
				{ label: "5-hour", percentUsed: 62, resetsAt: "2026-12-02T21:20:00.629Z", model: null },
				{ label: "Weekly", percentUsed: 52, resetsAt: "2026-12-05T19:00:00.629Z", model: null },
				{ label: "Weekly", percentUsed: 50, resetsAt: "2026-12-05T18:59:59.629Z", model: "Fable" },
			],
			asOf: Date.parse("2026-12-02T21:15:17.651Z"),
		});
	});

	test("when the numbers are from: seven_day_breakdown.as_of, as Claude Code answers its last ones", () => {
		const reading = readClaudeUsage(fixture("claude-get-usage-cached.jsonl"));
		expect(reading).toMatchObject({ state: "read", asOf: Date.parse("2026-12-05T20:51:25Z") });
		expect(reading.state === "read" ? reading.windows.map(window => window.label) : []).toEqual(["5-hour", "Weekly", "Weekly"]);
		// Asked with skip_behaviors, Claude Code 2.1.337 answers no behaviors, and the windows read as before.
		expect(readClaudeUsage(fixture("claude-get-usage-skip-behaviors.jsonl"))).toMatchObject({ state: "read", asOf: Date.parse("2026-12-05T22:54:44.917Z") });
	});

	test("an as_of that is missing or cannot be read gives no time", () => {
		const answer = (breakdown: unknown) => JSON.stringify({ type: "control_response", response: { subtype: "success", request_id: "timber-usage", response: { rate_limits_available: true, rate_limits: { five_hour: { utilization: 5 }, seven_day_breakdown: breakdown } } } });
		for (const breakdown of [undefined, null, "2026-12-05", { as_of: "soon" }, { as_of: "2026" }, { as_of: "1" }, { as_of: "2026-12-05" }, { as_of: 1_765_000_000 }, { as_of: null }, {}]) {
			const reading = readClaudeUsage(answer(breakdown));
			expect(reading).toEqual({ state: "read", windows: [{ label: "5-hour", percentUsed: 5, resetsAt: null, model: null }] });
		}
	});

	test("an older client's answer, recorded from 2.1.334 before skip_behaviors was sent, reads as before", () => {
		expect(readClaudeUsage(fixture("claude-get-usage.jsonl"))).toMatchObject({ state: "read" });
	});

	test("it is sent with skip_behaviors, and its input stays open until the answer is there", () => {
		const protocol = USAGE_PROTOCOLS["claude-control"];
		expect(JSON.parse(protocol.input!)).toEqual({ type: "control_request", request_id: "timber-usage", request: { subtype: "get_usage", skip_behaviors: true } });
		expect(protocol.answered!("")).toBe(false);
		expect(protocol.answered!(fixture("claude-get-usage-skip-behaviors.jsonl"))).toBe(true);
	});

	test("signed out, or with an API key: rate_limits_available is false", () => {
		expect(readClaudeUsage(fixture("claude-get-usage-signed-out.jsonl"))).toEqual({ state: "unavailable" });
	});

	test("rate_limits missing is unavailable, not an error", () => {
		expect(readClaudeUsage(fixture("claude-get-usage-no-rate-limits.jsonl"))).toEqual({ state: "unavailable" });
	});

	test("anything else is unavailable", () => {
		const answer = (response: unknown) => JSON.stringify({ type: "control_response", response });
		for (const out of [
			"",
			"not json\n",
			answer({ subtype: "error", request_id: "timber-usage", error: "Unknown control request" }),
			answer({ subtype: "success", request_id: "another", response: { rate_limits_available: true, rate_limits: { five_hour: { utilization: 1 } } } }),
			answer({ subtype: "success", request_id: "timber-usage", response: { rate_limits_available: true, rate_limits: { five_hour: { utilization: "62" } } } }),
		]) {
			expect(readClaudeUsage(out)).toEqual({ state: "unavailable" });
		}
	});

	test("a percent outside 0 to 100 is held to it, and a reset time that cannot be read is null", () => {
		const out = JSON.stringify({ type: "control_response", response: { subtype: "success", request_id: "timber-usage", response: { rate_limits_available: true, rate_limits: { five_hour: { utilization: 130, resets_at: "soon" }, seven_day: { utilization: -2, resets_at: null } } } } });
		expect(readClaudeUsage(out)).toEqual({ state: "read", windows: [
			{ label: "5-hour", percentUsed: 100, resetsAt: null, model: null },
			{ label: "Weekly", percentUsed: 0, resetsAt: null, model: null },
		] });
	});
});

describe("Codex's account/rateLimits/read answer", () => {
	test("a paid plan: the 5-hour and weekly windows, labeled from their length", () => {
		expect(readCodexUsage(fixture("codex-rate-limits-plus.jsonl"))).toEqual({
			state: "read",
			windows: [
				{ label: "5-hour", percentUsed: 9, resetsAt: new Date(1796252839 * 1000).toISOString(), model: null },
				{ label: "Weekly", percentUsed: 1, resetsAt: new Date(1796839639 * 1000).toISOString(), model: null },
			],
			resets: { available: 2, credits: [
				{ title: "Full reset (Weekly + 5 hr)", expiresAt: new Date(1797109570 * 1000).toISOString() },
				{ title: "Full reset (Weekly + 5 hr)", expiresAt: new Date(1798263809 * 1000).toISOString() },
			] },
		});
	});

	test("Free: one monthly window", () => {
		expect(readCodexUsage(fixture("codex-rate-limits-free.jsonl"))).toEqual({
			state: "read",
			windows: [{ label: "Monthly", percentUsed: 96, resetsAt: new Date(1798434000 * 1000).toISOString(), model: null }],
			resets: { available: 2, credits: [
				{ title: "Full reset (Weekly + 5 hr)", expiresAt: new Date(1797109570 * 1000).toISOString() },
				{ title: "Full reset (Weekly + 5 hr)", expiresAt: new Date(1798263809 * 1000).toISOString() },
			] },
		});
	});

	test("Go without a window length: the primary window is monthly", () => {
		const reading = readCodexUsage(fixture("codex-rate-limits-go-no-duration.jsonl"));
		expect(mainWindows(reading).map(window => [window.label, window.percentUsed])).toEqual([["Monthly", 40]]);
	});

	test("a model's own limits are kept apart from the plan's", () => {
		const reading = readCodexUsage(fixture("codex-rate-limits-model-scoped.jsonl"));
		expect(mainWindows(reading).map(window => [window.label, window.percentUsed])).toEqual([["5-hour", 84], ["Weekly", 1]]);
		expect(reading.state === "read" && reading.windows.filter(window => window.model !== null).map(window => [window.model, window.label, window.percentUsed])).toEqual([
			["GPT-5.3-Codex-Spark", "5-hour", 12],
			["GPT-5.3-Codex-Spark", "Weekly", 3],
		]);
	});

	test("signed out: the error says authentication is required", () => {
		expect(readCodexUsage(fixture("codex-rate-limits-signed-out.jsonl"))).toEqual({ state: "not-signed-in" });
	});

	test("an older client with one snapshot and no limit id", () => {
		const out = JSON.stringify({ id: 2, result: { rateLimits: { primary: { usedPercent: 20, windowDurationMins: 300 }, secondary: null } } });
		expect(readCodexUsage(out)).toEqual({ state: "read", windows: [{ label: "5-hour", percentUsed: 20, resetsAt: null, model: null }] });
	});

	test("anything else is unavailable", () => {
		for (const out of ["", JSON.stringify({ id: 1, result: {} }), JSON.stringify({ id: 2, error: { code: -32601, message: "method not found" } }), JSON.stringify({ id: 2, result: { rateLimits: null } })]) {
			expect(readCodexUsage(out)).toEqual({ state: "unavailable" });
		}
	});

	test("its resets: only those available, soonest to expire first, without their ids or descriptions; none gives none", () => {
		const answer = (credits: unknown) => JSON.stringify({ id: 2, result: { rateLimits: { primary: { usedPercent: 20 } }, rateLimitResetCredits: credits } });
		const reading = readCodexUsage(answer({ availableCount: 1, credits: [
			{ id: "late", status: "available", expiresAt: 2_000_000_000, title: "Late", description: "Thanks" },
			{ id: "used", status: "redeemed", expiresAt: 1_000_000_000, title: "Used" },
			{ id: "soon", status: "available", expiresAt: 1_900_000_000, title: " " },
		] }));
		expect(reading).toEqual({ state: "read", windows: [{ label: "5-hour", percentUsed: 20, resetsAt: null, model: null }], resets: { available: 1, credits: [
			{ title: null, expiresAt: new Date(1_900_000_000_000).toISOString() },
			{ title: "Late", expiresAt: new Date(2_000_000_000_000).toISOString() },
		] } });
		expect(JSON.stringify(reading)).not.toContain("Thanks");
		expect(JSON.stringify(reading)).not.toContain("soon");
		for (const none of [{ availableCount: 0, credits: [] }, null, { credits: "no" }]) expect(readCodexUsage(answer(none))).not.toHaveProperty("resets");
		expect(readCodexUsage(answer({ credits: [{ status: "available", expiresAt: null }] }))).toHaveProperty("resets", { available: 1, credits: [{ title: null, expiresAt: null }] });
	});

	test("its input stays open until the answer is there", () => {
		const answered = USAGE_PROTOCOLS["codex-app-server"].answered!;
		expect(answered(fixture("codex-rate-limits-plus.jsonl").split("\n").slice(0, 2).join("\n"))).toBe(false);
		expect(answered(fixture("codex-rate-limits-plus.jsonl"))).toBe(true);
		expect(answered(fixture("codex-rate-limits-signed-out.jsonl"))).toBe(true);
	});
});

describe("Codex's account/rateLimitResetCredit/consume", () => {
	test("sent after initialize with the attempt's key and no credit id, answered by its own id", () => {
		const reset = USAGE_PROTOCOLS["codex-app-server"].reset!;
		const sent = reset.input("attempt-1").trim().split("\n").map(line => JSON.parse(line));
		expect(sent.map(message => message.method)).toEqual(["initialize", "initialized", "account/rateLimitResetCredit/consume"]);
		expect(sent[2]).toEqual({ id: 2, method: "account/rateLimitResetCredit/consume", params: { idempotencyKey: "attempt-1" } });
		expect(reset.answered(JSON.stringify({ id: 1, result: {} }))).toBe(false);
		expect(reset.answered(JSON.stringify({ id: 2, result: { outcome: "reset" } }))).toBe(true);
		expect(USAGE_PROTOCOLS["claude-control"].reset).toBeUndefined();
	});

	test("each outcome; an error, an unknown outcome, or nothing is a failure", () => {
		const outcome = (value: unknown) => readCodexReset(`{"id":1,"result":{}}\n${JSON.stringify({ id: 2, result: { outcome: value } })}\n`);
		expect(["reset", "nothingToReset", "noCredit", "alreadyRedeemed", "later", null].map(outcome)).toEqual(["reset", "nothing-to-reset", "no-credit", "already-redeemed", "failed", "failed"]);
		expect(readCodexReset(JSON.stringify({ id: 2, error: { code: -32600, message: "authentication required" } }))).toBe("failed");
		expect(readCodexReset("")).toBe("failed");
	});
});

test("a reading's time: the client's own when before it was read, else when read; stale at 5 minutes old", () => {
	const windows = [{ label: "5-hour", percentUsed: 5, resetsAt: null, model: null }];
	const at = Date.parse("2026-12-05T21:08:25Z");
	const asOf = (time: number | undefined) => ({ state: "read" as const, windows, ...(time === undefined ? {} : { asOf: time }) });
	expect(usageTime(asOf(at - 17 * 60_000), at)).toEqual({ readAt: at - 17 * 60_000, stale: true });
	expect(usageTime(asOf(at - USAGE_STALE_MILLISECONDS), at)).toEqual({ readAt: at - USAGE_STALE_MILLISECONDS, stale: true });
	expect(usageTime(asOf(at - USAGE_STALE_MILLISECONDS + 1), at)).toEqual({ readAt: at - USAGE_STALE_MILLISECONDS + 1, stale: false });
	// None, in the future, or the moment itself: when it was read.
	for (const time of [undefined, at + 60_000, at, Number.NaN]) expect(usageTime(asOf(time), at)).toEqual({ readAt: at, stale: false });
	expect(usageTime({ state: "unavailable" }, at)).toEqual({ readAt: at, stale: false });
});

/*
 * Antigravity CLI's answer. agy-usage.json has the fields `agy usage --json`
 * printed with Antigravity CLI 1.5.28 on Linux on 2026-12-10, one line, with
 * invented numbers, times, model names, and conversation id.
 */
describe("Antigravity CLI's usage --json answer", () => {
	const envelope = (groups: unknown, extra: Record<string, unknown> = {}) => JSON.stringify({ status: "SUCCESS", conversation_id: "11111111-2222-4333-8444-555555555555", command: { name: "usage", data: { groups } }, ...extra });
	const bucket = (window: string, remaining: unknown, reset?: string) => ({ id: "gemini-x", name: "Limit Remaining", window, remaining_fraction: remaining, ...(reset === undefined ? {} : { reset_time: reset }) });

	test("Gemini's windows are the plan's, the Claude and GPT group's are for those models; a bucket not yet used has no reset time", () => {
		const reading = readAgyUsage(fixture("agy-usage.json"));
		expect(reading).toEqual({ state: "read", windows: [
			{ label: "5-hour", percentUsed: 60, resetsAt: "2026-12-10T14:30:00.000Z", model: null },
			{ label: "Weekly", percentUsed: 25, resetsAt: "2026-12-16T09:00:00.000Z", model: null },
			{ label: "5-hour", percentUsed: 0, resetsAt: null, model: "Claude and GPT models" },
			{ label: "Weekly", percentUsed: expect.closeTo(10, 6), resetsAt: "2026-12-15T12:00:00.000Z", model: "Claude and GPT models" },
		] });
		expect(mainWindows(reading).map(window => window.label)).toEqual(["5-hour", "Weekly"]);
	});

	test("nothing but the windows is kept: not the conversation id, the descriptions, the ids, or the text answer", () => {
		const kept = JSON.stringify(readAgyUsage(fixture("agy-usage.json")));
		for (const left of ["11111111-2222-4333-8444-555555555555", "Models within this group", "Sample Model", "gemini-weekly", "3p-5h", "Limit Remaining", "refresh in", "tokens"]) expect(kept).not.toContain(left);
	});

	test("the plan's group by its name or, renamed, by its buckets' gemini- ids; a group with no name is skipped", () => {
		const renamed = readAgyUsage(envelope([{ name: "Other", buckets: [{ id: "3p-5h", window: "5h", remaining_fraction: 0.5 }] }, { name: "Renamed", buckets: [bucket("5h", 0.75)] }, { name: " ", buckets: [bucket("weekly", 0)] }]));
		expect(renamed).toEqual({ state: "read", windows: [
			{ label: "5-hour", percentUsed: 25, resetsAt: null, model: null },
			{ label: "5-hour", percentUsed: 50, resetsAt: null, model: "Other" },
		] });
	});

	test("a window of another length or with no remaining fraction is skipped; a fraction outside 0 to 1 is held to it; a reset time that cannot be read is null", () => {
		const reading = readAgyUsage(envelope([{ name: "Gemini Models", buckets: [bucket("daily", 0.5), bucket("5h", "half"), bucket("5h", -0.5, "soon"), bucket("weekly", 2)] }]));
		expect(reading).toEqual({ state: "read", windows: [
			{ label: "5-hour", percentUsed: 100, resetsAt: null, model: null },
			{ label: "Weekly", percentUsed: 0, resetsAt: null, model: null },
		] });
	});

	test("a warning line before the answer is skipped", () => {
		expect(readAgyUsage(`warning: something\n${fixture("agy-usage.json")}`)).toMatchObject({ state: "read" });
	});

	test("anything else is unavailable", () => {
		for (const out of ["", "not json", "Error: not signed in; run 'agy login' to sign in", envelope([]), envelope([{ name: "Gemini Models", buckets: [] }]), envelope([{ name: "Gemini Models", buckets: [bucket("5h", 0.5)] }], { status: "ERROR" }), JSON.stringify({ status: "SUCCESS", command: { name: "other", data: { groups: [{ name: "Gemini Models", buckets: [bucket("5h", 0.5)] }] } } }), JSON.stringify({ status: "SUCCESS", command: { name: "usage", data: {} } })]) {
			expect(readAgyUsage(out)).toEqual({ state: "unavailable" });
		}
	});

	test("it is sent nothing and runs until it ends", () => {
		const protocol = USAGE_PROTOCOLS["agy-usage"];
		expect(protocol.input).toBeNull();
		expect(protocol.answered).toBeUndefined();
		expect(protocol.reset).toBeUndefined();
	});
});

test("a window's label from its length", () => {
	expect([300, 10080, 43200, 40320, 60, 1440, 2880, 90].map(windowLabel)).toEqual(["5-hour", "Weekly", "Monthly", "Monthly", "1-hour", "1-day", "2-day", "90-minute"]);
});

test("Claude Code, Codex, and Antigravity CLI are asked through their clients, Cursor and OpenCode with a key, each with a protocol the app reads", () => {
	expect(AGENTS.filter(agent => agent.usage !== null).map(agent => agent.id)).toEqual(["claude", "codex", "cursor", "antigravity", "opencode"]);
	expect(agentById("claude").usage?.protocol).toBe("claude-control");
	expect(agentById("codex").usage?.protocol).toBe("codex-app-server");
	expect(agentById("antigravity").usage).toMatchObject({ source: "client", arguments: ["usage", "--json"], protocol: "agy-usage" });
	expect(agentById("cursor").usage).toMatchObject({ source: "key", protocol: "cursor-dashboard" });
	expect(agentById("opencode").usage).toMatchObject({ source: "key", protocol: "opencode-go" });
	for (const agent of AGENTS) if (agent.usage?.source === "client") expect(USAGE_PROTOCOLS[agent.usage.protocol]).toBeDefined();
});

/*
 * Cursor's answers. cursor-usage-recorded.json is what Cursor answered a
 * Team plan's user API key on Linux on 2026-12-02, as it came, with no ids
 * in it. The others are written to the shape cursor-agent 2026.12.02-5c6ebdc
 * reads (its GetCurrentPeriodUsageResponse and exchange_user_api_key): 64-bit
 * numbers as strings, and a figure that is zero left out. The token is fake.
 */
const json = (name: string) => JSON.parse(fixture(name)) as unknown;

describe("Cursor's usage answer", () => {
	const resetsAt = "2026-12-31T00:00:00.000Z";

	test("as recorded on a Team plan: included, Auto, and API, and no on-demand window, since the team's pool has no limit of its own", () => {
		const at = "2026-12-15T19:53:24.000Z";
		expect(readCursorUsage(json("cursor-usage-recorded.json"))).toEqual({ state: "read", windows: [
			{ label: "Included", percentUsed: 22.136, resetsAt: at, model: null },
			{ label: "Auto", percentUsed: 7.280952380952381, resetsAt: at, model: null },
			{ label: "API", percentUsed: 100, resetsAt: at, model: null },
		] });
	});

	test("the included usage, its Auto and API parts, and on-demand spend against its limit, all resetting at the end of the period", () => {
		expect(readCursorUsage(json("cursor-usage.json"))).toEqual({ state: "read", windows: [
			{ label: "Included", percentUsed: 41.3, resetsAt, model: null },
			{ label: "Auto", percentUsed: 22.5, resetsAt, model: null },
			{ label: "API", percentUsed: 61.75, resetsAt, model: null },
			{ label: "On-demand", percentUsed: 25, resetsAt, model: null },
		] });
	});

	test("at the start of a period the figures are left out: each part is 0%, and no on-demand limit shows none", () => {
		expect(readCursorUsage(json("cursor-usage-start-of-cycle.json"))).toEqual({ state: "read", windows: [
			{ label: "Included", percentUsed: 0, resetsAt, model: null },
			{ label: "Auto", percentUsed: 0, resetsAt, model: null },
			{ label: "API", percentUsed: 0, resetsAt, model: null },
		] });
	});

	test("an answer with no usage figures is unavailable", () => {
		expect(readCursorUsage(json("cursor-usage-no-figures.json"))).toEqual({ state: "unavailable" });
		for (const body of [null, "text", [], {}]) expect(readCursorUsage(body)).toEqual({ state: "unavailable" });
	});

	test("a percent outside 0 to 100 is held to it, and an end that cannot be read is null", () => {
		expect(readCursorUsage({ billingCycleEnd: "1e20", planUsage: {} })).toMatchObject({ state: "read", windows: [{ label: "Included", resetsAt: null }, {}, {}] });
		expect(readCursorUsage({ billingCycleEnd: "soon", planUsage: { totalPercentUsed: 130, autoPercentUsed: "-4", apiPercentUsed: "x" } })).toEqual({ state: "read", windows: [
			{ label: "Included", percentUsed: 100, resetsAt: null, model: null },
			{ label: "Auto", percentUsed: 0, resetsAt: null, model: null },
			{ label: "API", percentUsed: 0, resetsAt: null, model: null },
		] });
	});
});

describe("exchanging the Cursor key", () => {
	test("the token, from a good answer", () => {
		expect(readCursorExchange(200, json("cursor-exchange.json"))).toEqual({ token: "fake-token-for-tests" });
	});

	test("401 and 403 mean the key was refused", () => {
		expect(readCursorExchange(401, null)).toEqual({ state: "key-rejected" });
		expect(readCursorExchange(403, { error: "invalid" })).toEqual({ state: "key-rejected" });
	});

	test("anything else is unavailable", () => {
		for (const [status, body] of [[500, json("cursor-exchange.json")], [200, null], [200, {}], [200, { accessToken: "" }], [200, { accessToken: 4 }]] as const) {
			expect(readCursorExchange(status, body)).toEqual({ state: "unavailable" });
		}
	});

	test("the requests: the key only to the exchange, the token only to the usage, both to Cursor's own host", () => {
		const exchange = cursorExchangeRequest("key_abc");
		expect(exchange).toEqual({ method: "POST", url: "https://api2.cursor.sh/auth/exchange_user_api_key", headers: { "Content-Type": "application/json", Authorization: "Bearer key_abc" }, body: "{}" });
		const usage = cursorUsageRequest("token_xyz");
		expect(usage.method).toBe("POST");
		expect(usage.url).toBe("https://api2.cursor.sh/aiserver.v1.DashboardService/GetCurrentPeriodUsage");
		expect(usage.headers.Authorization).toBe("Bearer token_xyz");
		expect(usage.body).toBe("{}");
	});
});

/*
 * OpenCode Go's answers (issue 1062). opencode-go-usage.json and
 * opencode-go-entitlement-error.json are the examples of its documentation
 * (https://opencode.ai/docs/go/, read on 2026-12-20), as given: no key was
 * run against it. Without a key it answered 401 that day.
 */
describe("OpenCode Go's usage answer", () => {
	test("the 5-hour, weekly, and monthly windows, each the percent used and when it resets", () => {
		expect(readOpenCodeUsage(200, json("opencode-go-usage.json"))).toEqual({ state: "read", windows: [
			{ label: "5-hour", percentUsed: 30, resetsAt: "2026-11-21T15:00:00.000Z", model: null },
			{ label: "Weekly", percentUsed: 100, resetsAt: "2026-11-23T00:00:00.000Z", model: null },
			{ label: "Monthly", percentUsed: 50, resetsAt: "2026-12-01T00:00:00.000Z", model: null },
		] });
	});

	test("401, and 403 with an EntitlementError (a key without OpenCode Go), are a key not accepted; another 403 says nothing of the key", () => {
		expect(readOpenCodeUsage(401, { type: "error", error: { type: "AuthError", message: "Unauthorized" } })).toEqual({ state: "key-rejected" });
		expect(readOpenCodeUsage(401, null)).toEqual({ state: "key-rejected" });
		expect(readOpenCodeUsage(403, json("opencode-go-entitlement-error.json"))).toEqual({ state: "key-rejected" });
		for (const body of [null, "Forbidden", { type: "error", error: { type: "Blocked" } }]) expect(readOpenCodeUsage(403, body)).toEqual({ state: "unavailable" });
	});

	test("another failure, or an answer with no window, is unavailable", () => {
		expect(readOpenCodeUsage(500, json("opencode-go-usage.json"))).toEqual({ state: "unavailable" });
		expect(readOpenCodeUsage(429, null)).toEqual({ state: "unavailable" });
		for (const body of [null, "text", [], {}, { usage: null }, { usage: {} }, { usage: { rolling: { percent: "30" } } }]) expect(readOpenCodeUsage(200, body)).toEqual({ state: "unavailable" });
	});

	test("a window without a percent is left out, a percent is held to 0 to 100, and a reset time that is not an ISO time is null", () => {
		expect(readOpenCodeUsage(200, { usage: { rolling: { status: "ok" }, weekly: { percent: 130, resetsAt: "2026" }, monthly: { percent: -4, resetsAt: 1 } } })).toEqual({ state: "read", windows: [
			{ label: "Weekly", percentUsed: 100, resetsAt: null, model: null },
			{ label: "Monthly", percentUsed: 0, resetsAt: null, model: null },
		] });
	});

	test("the request: GET with the key as a bearer token, to OpenCode Go's documented endpoint, sending nothing", () => {
		expect(openCodeUsageRequest("key_abc")).toEqual({ method: "GET", url: "https://opencode.ai/inference/go/v1/usage", headers: { Authorization: "Bearer key_abc" }, body: null });
	});
});
