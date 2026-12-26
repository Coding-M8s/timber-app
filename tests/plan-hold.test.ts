import { describe, expect, test } from "bun:test";
import { whyAgentMayNot } from "../src/shared/agent-rules";
import { modelsApart, type UsageWindow } from "../src/shared/agent-usage";
import { type PlanAsk, type PlanReading, judgePlan, windowHoldsFor } from "../src/shared/plan-hold";

const NOW = Date.UTC(2026, 11, 26, 12);
const inHours = (hours: number) => new Date(NOW + hours * 3_600_000).toISOString();
const window = (percentUsed: number, change: Partial<UsageWindow> = {}): UsageWindow => ({ label: "5-hour", percentUsed, resetsAt: inHours(2), model: null, ...change });
const read = (windows: UsageWindow[], change: Partial<PlanReading> = {}): PlanReading => ({ account: "a", name: "Codex", agent: "codex", reading: { state: "read", windows }, readAt: NOW, stale: false, ...change });
const ask = (change: Partial<PlanAsk> = {}): PlanAsk => ({ model: null, apart: false, floor: 10, reserve: 0, ...change });
const judge = (windows: UsageWindow[], change: Partial<PlanAsk> = {}, plan: Partial<PlanReading> = {}) => judgePlan(read(windows, plan), ask(change), NOW);

describe("judging a plan", () => {
	test("holds below the amount kept, and not at it", () => {
		expect(judge([window(90)])).toEqual({ state: "ok" });
		expect(judge([window(90.4)])).toEqual({ state: "low", label: "5-hour", model: null, percentLeft: 9, resetsAt: inHours(2), reserved: false });
	});

	test("the orchestrator's reserve is added, and said only when it is what holds", () => {
		expect(judge([window(85)], { reserve: 10 })).toMatchObject({ state: "low", percentLeft: 15, reserved: true });
		expect(judge([window(95)], { reserve: 10 })).toMatchObject({ state: "low", reserved: false });
		expect(judge([window(80)], { reserve: 10 })).toEqual({ state: "ok" });
	});

	test("of several low windows names the one that resets last", () => {
		expect(judge([window(99), window(95, { label: "Weekly", resetsAt: inHours(80) }), window(99, { label: "Monthly", resetsAt: null })])).toMatchObject({ label: "Weekly", resetsAt: inHours(80) });
	});

	test("is unknown with no numbers, or numbers over an hour old", () => {
		expect(judgePlan(null, ask(), NOW)).toEqual({ state: "unknown" });
		for (const state of ["unavailable", "not-signed-in", "no-key", "key-rejected"] as const) {
			expect(judgePlan(read([], { reading: { state } }), ask(), NOW)).toEqual({ state: "unknown" });
		}
		expect(judge([window(100)], {}, { readAt: NOW - 3_600_000 })).toMatchObject({ state: "low" });
		expect(judge([window(100)], {}, { readAt: NOW - 3_600_001 })).toEqual({ state: "unknown" });
		expect(judge([window(100, { model: "Fable" })])).toEqual({ state: "unknown" });
	});

	test("a window that reset since, or an old one with no reset time, holds nothing", () => {
		expect(judge([window(100, { resetsAt: inHours(0) })])).toEqual({ state: "ok" });
		expect(judge([window(100, { resetsAt: null })])).toMatchObject({ state: "low" });
		expect(judge([window(100, { resetsAt: null })], {}, { stale: true })).toEqual({ state: "ok" });
		expect(judge([window(100)], {}, { stale: true })).toMatchObject({ state: "low" });
	});

	test("a model's window counts for that model, beside the main ones or in their place", () => {
		const windows = [window(95), window(50, { label: "Weekly", model: "Fable" })];
		const full = [window(5), window(95, { label: "Weekly", model: "Fable" })];
		expect(judge(full)).toEqual({ state: "ok" });
		expect(judge(full, { model: "claude-fable-5-2" })).toMatchObject({ state: "low", model: "Fable" });
		expect(judge(windows, { model: "fable" })).toMatchObject({ state: "low", model: null });
		expect(judge(windows, { model: "fable", apart: true })).toEqual({ state: "ok" });
		expect(judge(windows, { model: "opus", apart: true })).toMatchObject({ state: "low", model: null });
	});

	test("knows a window's model by its name", () => {
		expect(windowHoldsFor("GPT-5.3-Codex-Spark", "gpt-5.3-codex-spark")).toBe(true);
		expect(windowHoldsFor("Claude and GPT models", "claude-sonnet-5-6")).toBe(true);
		expect(windowHoldsFor("Claude and GPT models", "gpt-oss-120b")).toBe(true);
		expect(windowHoldsFor("Claude and GPT models", "gemini-3-pro")).toBe(false);
		expect(windowHoldsFor("Fable", "opus")).toBe(false);
	});

	test("Codex's and Antigravity's models have limits of their own", () => {
		expect((["claude", "codex", "antigravity", "cursor", "opencode", "grok"] as const).map(modelsApart)).toEqual([false, true, true, false, false, false]);
	});
});

describe("the check's reason", () => {
	const plan = { label: "Weekly", model: "Fable", percentLeft: 6, resetsAt: null, reserved: false };
	const choices = { agentFollowUpsOff: [], agentSignInKinds: {} };
	const why = (change: object) => whyAgentMayNot({ agent: "claude", name: "Claude Code", act: "start", by: "dispatch", inApprovedPlan: false, plan, ...change }, choices);

	test("names the limit for Dispatch and the app, never for a person", () => {
		expect(why({})).toBe("Claude Code's Weekly limit for Fable has 6% left.");
		expect(why({ by: "app", inApprovedPlan: true })).toBe("Claude Code's Weekly limit for Fable has 6% left.");
		expect(why({ by: "person" })).toBeNull();
		expect(why({ by: "app", act: "follow-up", inApprovedPlan: true })).toBeNull();
		expect(why({ plan: null })).toBeNull();
	});

	test("the provider rule comes first", () => {
		expect(why({ agent: "cursor", name: "Cursor" })).toStartWith("Dispatch does not start Cursor.");
	});
});
