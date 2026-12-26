import { describe, expect, test } from "bun:test";
import { agentRuleCards, withFollowUps, withSignInKind } from "../src/mainview/agent-rules-format";
import { AGENTS, type AgentId } from "../src/shared/agent-registry";
import { type AgentAsk, type AgentRuleChoices, ruleInForce, whyAgentMayNot } from "../src/shared/agent-rules";

/** The check that says why an agent may not be started or sent a follow-up (issue 1227). */

const chosen: AgentRuleChoices = { agentFollowUpsOff: [], agentSignInKinds: {} };
const ask = (agent: AgentId | null, over: Partial<AgentAsk> = {}): AgentAsk => ({ agent, name: "It", act: "start", by: "app", inApprovedPlan: true, ...over });
const ids = AGENTS.map(agent => agent.id);
const signedIn = (kind: string): AgentRuleChoices => ({ agentFollowUpsOff: [], agentSignInKinds: { opencode: kind } });

describe("why an agent may not", () => {
	test("a person starts and messages any agent, whatever its rule or switch says", () => {
		const off: AgentRuleChoices = { agentFollowUpsOff: ids, agentSignInKinds: { opencode: "claude" } };
		for (const agent of [...ids, null]) {
			for (const act of ["start", "follow-up"] as const) expect(whyAgentMayNot(ask(agent, { act, by: "person", inApprovedPlan: false }), off)).toBeNull();
		}
	});

	test("by itself, only Claude Code, Codex and Antigravity may be started and followed up before OpenCode's sign-in is said", () => {
		for (const act of ["start", "follow-up"] as const) {
			expect(ids.filter(agent => whyAgentMayNot(ask(agent, { act }), chosen) === null)).toEqual(["claude", "codex", "antigravity"]);
		}
	});

	test("says why in plain words", () => {
		expect(whyAgentMayNot(ask("grok", { name: "Grok Build" }), chosen)).toBe("Timber cannot start Grok Build by itself. xAI's terms are not read, and no full run is tested.");
		expect(whyAgentMayNot(ask("cursor", { name: "Cursor CLI", act: "follow-up" }), chosen)).toBe('Timber cannot send Cursor CLI a follow-up by itself. Cursor\'s policy bars access "through automated or non-human means", so it gets no role and no place in Dispatch.');
		expect(whyAgentMayNot(ask("qwen", { name: "Qwen Code" }), chosen)).toBe("Timber cannot start Qwen Code by itself. No terms are recorded for it.");
		expect(whyAgentMayNot(ask(null, { name: "My wrapper" }), chosen)).toBe("Timber cannot start My wrapper by itself. No terms are recorded for it.");
	});

	test("by itself means inside an approved plan", () => {
		expect(whyAgentMayNot(ask("claude", { name: "Claude Code", inApprovedPlan: false }), chosen)).toBe("Timber can start Claude Code by itself only inside a plan you approve.");
		expect(whyAgentMayNot(ask("codex", { name: "Codex", act: "follow-up", inApprovedPlan: false }), chosen)).toBe("Timber can send Codex a follow-up by itself only inside a plan you approve.");
	});

	test("follow-ups turned off stop follow-ups for that agent alone, and no start", () => {
		const off: AgentRuleChoices = { agentFollowUpsOff: ["codex"], agentSignInKinds: {} };
		expect(whyAgentMayNot(ask("codex", { name: "Codex", act: "follow-up" }), off)).toBe("Automatic follow-ups for Codex are off in Settings, Orchestration.");
		expect(whyAgentMayNot(ask("codex"), off)).toBeNull();
		expect(whyAgentMayNot(ask("claude", { act: "follow-up" }), off)).toBeNull();
	});

	test("OpenCode's rule is the one of how the person says it signs in", () => {
		expect(whyAgentMayNot(ask("opencode", { name: "OpenCode" }), chosen)).toBe("Timber cannot start OpenCode by itself. Timber cannot tell how it signs in.");
		expect(whyAgentMayNot(ask("opencode"), signedIn("own"))).toBeNull();
		expect(whyAgentMayNot(ask("opencode", { act: "follow-up" }), signedIn("own"))).toBeNull();
		for (const kind of ["chatgpt", "copilot", "claude"]) expect(whyAgentMayNot(ask("opencode"), signedIn(kind))).not.toBeNull();
		expect(ruleInForce("opencode", { opencode: "claude" })?.allows).toBe("never");
		expect(ruleInForce("opencode", { opencode: "copilot" })?.allows).toBe("by-hand");
		expect(ruleInForce("opencode", {})?.allows).toBe("by-hand");
		expect(ruleInForce("pi", {})).toBeNull();
		expect(ruleInForce(null, {})).toBeNull();
	});
});

describe("the choices Settings changes", () => {
	test("turning a switch off names its agent once, and on again takes it out", () => {
		expect(withFollowUps([], "codex", false)).toEqual(["codex"]);
		expect(withFollowUps(["codex"], "codex", false)).toEqual(["codex"]);
		expect(withFollowUps(["codex", "claude"], "codex", true)).toEqual(["claude"]);
	});

	test("unsaying a sign-in takes it out", () => {
		expect(withSignInKind({}, "opencode", "own")).toEqual({ opencode: "own" });
		expect(withSignInKind({ opencode: "own" }, "opencode", "")).toEqual({});
	});

	test("an agent kept off the list stays off after its switch is shown disabled", () => {
		const off: AgentRuleChoices = { agentFollowUpsOff: ["opencode"], agentSignInKinds: {} };
		expect(agentRuleCards(off).find(card => card.agent === "opencode")).toMatchObject({ mayStart: false, followUps: false });
		expect(agentRuleCards({ ...off, agentSignInKinds: { opencode: "own" } }).find(card => card.agent === "opencode")).toMatchObject({ mayStart: true, followUps: false });
	});
});

describe("a pick in Dispatch (issue 1232)", () => {
	test("is refused for an agent that is not offered, with its provider's reason", () => {
		expect(whyAgentMayNot(ask("cursor", { name: "Cursor", by: "dispatch" }), chosen)).toBe('Dispatch does not start Cursor. Cursor\'s policy bars access "through automated or non-human means", so it gets no role and no place in Dispatch.');
	});

	test("works for every other agent, by hand only too, and for a command no row knows", () => {
		for (const agent of [...AGENTS.filter(({ id }) => id !== "cursor").map(({ id }) => id), null]) expect(whyAgentMayNot(ask(agent, { by: "dispatch" }), chosen)).toBeNull();
	});

	test("opening it by hand is never refused", () => {
		expect(whyAgentMayNot(ask("cursor", { by: "person" }), chosen)).toBeNull();
	});
});
