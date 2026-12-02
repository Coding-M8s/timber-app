import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AGENTS, agentById } from "../src/shared/agent-registry";
import { USAGE_PROTOCOLS, mainWindows, readClaudeUsage, readCodexUsage, windowLabel } from "../src/shared/agent-usage";

/*
 * What Claude Code 2.1.334 and Codex CLI 0.172.0 printed on Linux on
 * 2026-12-02, with ids, paths, and the host's name replaced. The Free, Go,
 * model-scoped, and missing rate limits answers are the recorded ones edited
 * to that shape.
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
		});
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
		});
	});

	test("Free: one monthly window", () => {
		expect(readCodexUsage(fixture("codex-rate-limits-free.jsonl"))).toEqual({
			state: "read",
			windows: [{ label: "Monthly", percentUsed: 96, resetsAt: new Date(1798434000 * 1000).toISOString(), model: null }],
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

	test("its input stays open until the answer is there", () => {
		const { answered } = USAGE_PROTOCOLS["codex-app-server"];
		expect(answered(fixture("codex-rate-limits-plus.jsonl").split("\n").slice(0, 2).join("\n"))).toBe(false);
		expect(answered(fixture("codex-rate-limits-plus.jsonl"))).toBe(true);
		expect(answered(fixture("codex-rate-limits-signed-out.jsonl"))).toBe(true);
	});
});

test("a window's label from its length", () => {
	expect([300, 10080, 43200, 40320, 60, 1440, 2880, 90].map(windowLabel)).toEqual(["5-hour", "Weekly", "Monthly", "Monthly", "1-hour", "1-day", "2-day", "90-minute"]);
});

test("only Claude Code and Codex have a usage recipe, each with a protocol the app reads", () => {
	expect(AGENTS.filter(agent => agent.usage !== null).map(agent => agent.id)).toEqual(["claude", "codex"]);
	expect(agentById("claude").usage?.protocol).toBe("claude-control");
	expect(agentById("codex").usage?.protocol).toBe("codex-app-server");
	for (const agent of AGENTS) if (agent.usage) expect(USAGE_PROTOCOLS[agent.usage.protocol]).toBeDefined();
});
