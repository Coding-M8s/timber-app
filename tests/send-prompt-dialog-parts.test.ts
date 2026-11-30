import { describe, expect, test } from "bun:test";
import { newPromptAgent } from "../src/mainview/components/send-prompt-dialog-parts";
import type { AgentSetting } from "../src/shared/agent";
import type { AgentLocation } from "../src/shared/agent-lookup";

const claude: AgentSetting = { name: "claude", command: "claude" };
const codex: AgentSetting = { name: "codex", command: "codex" };
const found = (agent: AgentSetting): AgentLocation => ({ name: agent.name, command: agent.command, lookup: { state: "found", path: `/usr/bin/${agent.command}` } });
const missing = (agent: AgentSetting): AgentLocation => ({ name: agent.name, command: agent.command, lookup: { state: "not-found" } });

describe("the Send dialog's new agent choice", () => {
	test("names the chop's agent when it is saved, found or not", () => {
		expect(newPromptAgent([claude, codex], [found(claude), missing(codex)], null, "codex")).toEqual({ name: "codex", reason: null });
	});

	test("a chop's agent that is not saved is named, and cannot be picked", () => {
		expect(newPromptAgent([claude], [found(claude)], null, "gemini")).toEqual({ name: "gemini", reason: "No agent called \"gemini\" is saved in Settings, Agents." });
	});

	test("with no chop agent, names the first saved agent found", () => {
		expect(newPromptAgent([claude, codex], [missing(claude), found(codex)], null, null)).toEqual({ name: "codex", reason: null });
	});

	test("while the app has not looked for agents, the choice stays open", () => {
		expect(newPromptAgent([claude], null, null, undefined)).toEqual({ name: null, reason: null });
	});

	test("names the repository's default agent, and says why it cannot start", () => {
		expect(newPromptAgent([claude], [missing(claude)], "claude", null)).toEqual({ name: "claude", reason: "claude, this repository's default agent, was not found." });
	});

	test("says so when no agent is saved or none was found", () => {
		expect(newPromptAgent([], [], null, null)).toEqual({ name: null, reason: "No agent is saved in Settings, Agents." });
		expect(newPromptAgent([claude], [missing(claude)], null, null)).toEqual({ name: null, reason: "None of the agents in Settings, Agents was found." });
	});
});
