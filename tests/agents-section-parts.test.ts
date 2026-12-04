import { describe, expect, test } from "bun:test";
import { agentsSavable, firstFoundLabel, generatePick, shownGenerateOption } from "../src/mainview/components/settings/agents-section-parts";
import type { AgentDraft, GenerateOption } from "../src/mainview/agent-format";
import type { AgentSetting } from "../src/shared/agent";

const draft = (key: string, name: string): AgentDraft => ({ key, name, command: name, agent: "", configFolder: "", planLimits: true });
const agent = (name: string): AgentSetting => ({ name, command: name });
const fine = { problem: null } as never;
const wrong = { problem: "Type a command." } as never;

describe("whether the Agents section can save", () => {
	test("rows that changed and can be saved", () => {
		expect(agentsSavable({ canSave: true, rows: [], error: null }, false)).toBe(true);
	});

	test("a changed choice alone, while every row is fine", () => {
		expect(agentsSavable({ canSave: false, rows: [fine], error: null }, true)).toBe(true);
		expect(agentsSavable({ canSave: false, rows: [fine], error: null }, false)).toBe(false);
	});

	test("never a changed choice while a row is wrong or the list is too long", () => {
		expect(agentsSavable({ canSave: false, rows: [fine, wrong], error: null }, true)).toBe(false);
		expect(agentsSavable({ canSave: false, rows: [fine], error: "Too many." }, true)).toBe(false);
	});
});

describe("the option Generate text with shows", () => {
	const options: GenerateOption[] = [
		{ key: "a", name: "claude", caveat: null, command: "claude -p" },
		{ key: "b", name: "codex", caveat: "Keeps its model.", command: "codex exec" },
	];

	test("the picked row, or the first found for the first that can", () => {
		expect(shownGenerateOption(options, "b")).toBe(options[1]);
		expect(shownGenerateOption(options, "")).toBe(options[0]);
		expect(shownGenerateOption([], "")).toBeUndefined();
	});

	test("none for a picked agent that cannot write text", () => {
		expect(shownGenerateOption(options, "c")).toBeUndefined();
	});
});

describe("which row writes text", () => {
	const rows = [draft("a", "claude"), draft("b", "codex")];
	const agents = [agent("claude"), agent("codex")];

	test("the saved name's row, unchanged, until the person picks another", () => {
		expect(generatePick("codex", rows, rows, agents, null)).toEqual({ key: "b", name: "codex", changed: false });
		expect(generatePick("codex", rows, rows, agents, "a")).toEqual({ key: "a", name: "claude", changed: true });
	});

	test("the first found that can, when none is saved or picked", () => {
		expect(generatePick("", rows, rows, agents, null)).toEqual({ key: "", name: "", changed: false });
		expect(generatePick("codex", rows, rows, agents, "")).toEqual({ key: "", name: "", changed: true });
	});

	test("a rename keeps the pick, under its new name", () => {
		const renamed = [draft("a", "claude"), draft("b", "codex-work")];
		expect(generatePick("codex", rows, renamed, [agent("claude"), agent("codex-work")], null)).toEqual({ key: "b", name: "codex-work", changed: true });
	});

	test("a saved name no row has stays as it is", () => {
		expect(generatePick("gemini", rows, rows, agents, null)).toEqual({ key: "gone", name: "gemini", changed: false });
	});

	test("a removed row's pick goes back to the first found", () => {
		expect(generatePick("codex", rows, [draft("a", "claude")], [agent("claude")], null)).toEqual({ key: "", name: "", changed: true });
		expect(generatePick("", rows, [draft("a", "claude")], [agent("claude")], "b")).toEqual({ key: "", name: "", changed: false });
	});
});

describe("the choice of no repository default agent", () => {
	const saved = [agent("Claude Code"), agent("Codex")];
	const at = (states: ("found" | "not-found")[]) => saved.map(({ name, command }, index) => ({ name, command, lookup: states[index] === "found" ? { state: "found" as const, path: `/bin/${command}` } : { state: "not-found" as const } }));

	test("names the first saved agent found", () => {
		expect(firstFoundLabel(saved, at(["found", "found"]))).toBe("First found (Claude Code)");
		expect(firstFoundLabel(saved, at(["not-found", "found"]))).toBe("First found (Codex)");
	});

	test("names none while none is found or nothing was looked for", () => {
		expect(firstFoundLabel(saved, at(["not-found", "not-found"]))).toBe("First agent found");
		expect(firstFoundLabel(saved, null)).toBe("First agent found");
		expect(firstFoundLabel([], [])).toBe("First agent found");
	});
});
