import { describe, expect, test } from "bun:test";
import { type ModelFields, modelAsked, modelGroups } from "../src/mainview/dispatch-models";
import type { AgentPlan } from "../src/mainview/components/worktree-modes/agent-choice";
import { applyModelChoice, commandModels, readModelChoice } from "../src/shared/agent-model";
import { AGENTS, type AgentId } from "../src/shared/agent-registry";
import { agentStartArguments } from "../src/shared/agent-resume";

/** The model and effort level chosen for a dispatched agent (issue 1226): what each agent's command gets, and the dialog's two fields. */

const args = (command: string, choice: { model?: string; effort?: string }, chosen?: AgentId) => {
	const [executable, ...rest] = command.split(" ") as [string, ...string[]];
	return applyModelChoice(executable, rest, chosen, choice);
};

describe("what each agent's command gets", () => {
	test("each agent takes the model and level its own way", () => {
		const both = { model: "m", effort: "high" };
		expect(args("claude", both).arguments).toEqual(["--model", "m", "--effort", "high"]);
		expect(args("codex", both).arguments).toEqual(["--model", "m", "--config", 'model_reasoning_effort="high"']);
		expect(args("agy", both).arguments).toEqual(["--model", "m", "--effort", "high"]);
		expect(args("grok", both).arguments).toEqual(["--model", "m", "--reasoning-effort", "high"]);
		for (const command of ["cursor-agent", "copilot", "qwen", "amp", "pi"]) expect(args(command, { model: "m" }).arguments).toEqual(["--model", "m"]);
	});

	test("an agent with no option for a part says so, and adds nothing for it", () => {
		expect(args("cursor-agent", { model: "m", effort: "high" })).toEqual({ arguments: ["--model", "m"], unset: [], problem: "its command takes no effort level from the app" });
		expect(args("opencode", { model: "m" })).toEqual({ arguments: [], unset: [], problem: "its command takes no model from the app" });
		expect(args("aider", { model: "m" })).toEqual({ arguments: [], unset: [], problem: "its command takes no model from the app" });
		expect(args("env -i claude", { model: "m" }).problem).toBe("its command takes no model from the app");
	});

	test("every registry row with a model list has a way to pass a model, or says it has none", () => {
		for (const agent of AGENTS) {
			if (agent.models === null) continue;
			expect(agent.models.flags[0]).toStartWith("-");
			if (agent.models.effort !== null) expect(agent.models.effort.levels.length).toBeGreaterThan(0);
			if (agent.models.effort !== null && "key" in agent.models.effort) expect(agent.models.config).toBeDefined();
		}
	});

	test("nothing chosen leaves the command as it is", () => {
		expect(args("claude --dangerously-skip-permissions", {})).toEqual({ arguments: ["--dangerously-skip-permissions"], unset: [], problem: null });
	});

	test("what is added goes after the typed words and before a prompt after --", () => {
		expect(args("claude /implement -- --model is a word here", { model: "opus" }).arguments).toEqual(["/implement", "--model", "opus", "--", "--model", "is", "a", "word", "here"]);
	});

	test("a command that names its own model never gets a second one", () => {
		for (const command of ["claude --model opus", "claude --model=opus", "codex -m opus", "codex -mopus", "codex -m=opus", 'codex --config model="opus"', "codex -cmodel=opus", "codex -c model=opus", "env A=1 claude --model opus"]) {
			const added = args(command, { model: "sonnet" });
			expect(added.problem).toBe("its command already sets the model opus, not sonnet");
			expect(added.arguments).toEqual(command.slice(command.indexOf(" ") + 1).split(" "));
			// The very model it names needs nothing more.
			expect(args(command, { model: "opus" })).toEqual({ ...added, problem: null });
		}
	});

	test("a level the command or its env names already is fixed too", () => {
		expect(args("claude --effort low", { effort: "max" }).problem).toBe("its command already sets the effort level low, not max");
		expect(args('codex -c model_reasoning_effort="low"', { effort: "high" }).problem).toBe("its command already sets the effort level low, not high");
		expect(args("env CLAUDE_CODE_EFFORT_LEVEL=low claude", { effort: "max" })).toEqual({ arguments: ["CLAUDE_CODE_EFFORT_LEVEL=low", "claude"], unset: [], problem: "its command already sets the effort level low, not max" });
	});

	test("a variable that would win over the added level is cleared, only when a level is added", () => {
		expect(args("claude", { effort: "max" }).unset).toEqual(["CLAUDE_CODE_EFFORT_LEVEL"]);
		expect(args("claude", { model: "opus" }).unset).toEqual([]);
	});

	test("the agent picked for a row in Settings says how its wrapper takes them", () => {
		expect(args("/opt/my-claude", { model: "opus" }, "claude").arguments).toEqual(["--model", "opus"]);
		expect(commandModels("/opt/my-claude", [], undefined)).toBeNull();
	});

	test("a typed prompt still starts as typed, fresh and resumed, with a choice after it", () => {
		const { arguments: chosen } = args("claude /implement", { model: "opus", effort: "high" });
		expect(agentStartArguments("claude", chosen, { fresh: "id" })).toEqual(["--session-id", "id", "/implement", "--model", "opus", "--effort", "high"]);
		// A resume drops the leading prompt, and keeps the options and the choice after it.
		expect(agentStartArguments("claude", chosen, { resume: "id" })).toEqual(["--resume", "id", "--model", "opus", "--effort", "high"]);
		const { arguments: codex } = args("codex --search", { model: "m" });
		expect(agentStartArguments("codex", codex, { resume: "id" })).toEqual(["resume", "id", "--search", "--model", "m"]);
	});

	test("a choice from outside is read whole or not at all", () => {
		expect(readModelChoice({})).toEqual({});
		expect(readModelChoice({ model: "gpt-6.2-sol", effort: "ultra" })).toEqual({ model: "gpt-6.2-sol", effort: "ultra" });
		for (const bad of [{ model: "" }, { model: "-x" }, { model: " m" }, { model: "a\nb" }, { model: 1 }, { model: "m".repeat(257) }, { effort: "High" }, { effort: 'x"' }, { model: "m", effort: null }]) expect(readModelChoice(bad)).toBeNull();
	});
});

const listed = (value: string, level?: string, label = value) => ({ value, label: `${label} (${value})`, ...(level === undefined ? {} : { efforts: [level] }) });

describe("models with the level in their name", () => {
	test("are one entry with its levels, in order", () => {
		const groups = modelGroups([listed("gem-high", "high", "Gem (High)"), listed("gem-low", "low", "Gem (Low)"), listed("orchestrator")]);
		expect(groups.map(({ value, label, variants, plain }) => ({ value, label, variants, plain }))).toEqual([
			{ value: "gem", label: "Gem", variants: { high: "gem-high", low: "gem-low" }, plain: false },
			{ value: "orchestrator", label: "orchestrator (orchestrator)", variants: null, plain: true },
		]);
	});

	test("a name that is a model too is the default level, and -fast stays part of the name", () => {
		const groups = modelGroups([
			{ value: "codex", label: "Codex (codex)", efforts: ["low", "high"] }, listed("codex-high", "high"), listed("codex-high-fast", "high"), listed("codex-fast"),
		]);
		expect(groups.map(({ value, variants, plain }) => ({ value, variants, plain }))).toEqual([
			{ value: "codex", variants: { high: "codex-high" }, plain: true },
			{ value: "codex-fast", variants: { high: "codex-high-fast" }, plain: true },
		]);
	});

	test("a model that only ends like a level, without listing it, is itself", () => {
		expect(modelGroups([listed("qwen-max"), listed("x-high", "low")]).map(group => group.value)).toEqual(["qwen-max", "x-high"]);
	});
});

const row = (name: string, command: string): AgentPlan => ({ source: "pick", agent: { name, command }, workflow: null, unread: false });
const lists = {
	antigravity: { state: "listed" as const, warning: null, models: [listed("gem-high", "high", "Gem (High)"), listed("gem-low", "low", "Gem (Low)")] },
	codex: { state: "listed" as const, warning: "A warning.", models: [{ value: "sol", label: "Sol (sol)", efforts: ["low", "ultra"] }] },
};
const fields = (agent: AgentId, model = "", effort = ""): ModelFields => ({ agent, model, effort });

describe("the dialog's model and effort", () => {
	test("nothing filled in dispatches nothing and keeps the agent's command", () => {
		const asked = modelAsked(row("Codex", "codex"), undefined, lists);
		expect(asked).toMatchObject({ choice: {}, command: null, problem: null, pick: { placeholder: "Default model", levels: ["low", "medium", "high", "xhigh"], level: "" } });
	});

	test("a listed model offers its own levels, and the command is what runs", () => {
		const asked = modelAsked(row("Codex", "codex --search"), fields("codex", "sol", "ultra"), lists);
		expect(asked.pick).toMatchObject({ levels: ["low", "ultra"], level: "ultra" });
		expect(asked.choice).toEqual({ model: "sol", effort: "ultra" });
		expect(asked.command).toBe(`codex --search --model sol --config 'model_reasoning_effort="ultra"'`);
	});

	test("a model that is its levels resolves to the one picked, as one model name", () => {
		const asked = modelAsked(row("Antigravity", "agy"), fields("antigravity", "gem"), lists);
		expect(asked.pick).toMatchObject({ levels: ["low", "high"], level: "low", defaultLevel: false });
		expect(asked.choice).toEqual({ model: "gem-low" });
		expect(modelAsked(row("Antigravity", "agy"), fields("antigravity", "gem", "high"), lists).command).toBe("agy --model gem-high");
	});

	test("the very id of a variant typed in the field is that model, before and after the list is read", () => {
		const typed = fields("antigravity", "gem-high");
		for (const read of [{}, lists]) expect(modelAsked(row("Antigravity", "agy"), typed, read).command).toBe("agy --model gem-high");
		expect(modelAsked(row("Antigravity", "agy"), typed, lists).pick).toMatchObject({ level: "high", defaultLevel: false });
		// A level picked afterwards wins.
		expect(modelAsked(row("Antigravity", "agy"), fields("antigravity", "gem-high", "low"), lists).choice).toEqual({ model: "gem-low" });
		const cursor = { cursor: { state: "listed" as const, warning: null, models: [listed("gpt"), listed("gpt-high", "high")] } };
		const asked = modelAsked(row("Cursor", "cursor-agent"), fields("cursor", "gpt-high"), cursor);
		expect(asked.choice).toEqual({ model: "gpt-high" });
		expect(asked.pick).toMatchObject({ level: "high", defaultLevel: false });
		expect(modelAsked(row("Cursor", "cursor-agent"), fields("cursor", "gpt"), cursor)).toMatchObject({ choice: { model: "gpt" }, pick: { level: "", defaultLevel: true } });
	});

	test("a level the command fixes picks that variant, and leaves no level to pick", () => {
		const asked = modelAsked(row("Antigravity", "agy --effort high"), fields("antigravity", "gem", "low"), lists);
		expect(asked.pick).toMatchObject({ fixedEffort: "high", levels: [] });
		expect(asked.choice).toEqual({ model: "gem-high" });
	});

	test("fields filled in for another agent are left aside", () => {
		expect(modelAsked(row("Claude Code", "claude"), fields("codex", "sol", "high"), lists)).toMatchObject({ choice: {}, pick: { fields: { model: "", effort: "" } } });
	});

	test("a command with its own model shows it, and only a level can be picked", () => {
		const asked = modelAsked(row("Codex", "codex -m sol"), fields("codex", "other", "low"), lists);
		expect(asked.pick).toMatchObject({ fixedModel: "sol", levels: ["low", "ultra"] });
		expect(asked.choice).toEqual({ effort: "low" });
		expect(asked.command).toBe(`codex -m sol --config 'model_reasoning_effort="low"'`);
	});

	test("a typed name that cannot be a model stops the row", () => {
		expect(modelAsked(row("Qwen Code", "qwen"), fields("qwen", "--yolo"), {})).toMatchObject({ choice: {}, command: null, problem: 'A model name is one line of at most 256 characters that does not start with "-".' });
	});

	test("an agent that takes no model, or a command not known, has no fields", () => {
		for (const command of ["opencode", "aider"]) expect(modelAsked(row(command, command), undefined, lists).pick).toBeNull();
		// A phone has no saved command.
		expect(modelAsked(row("Codex", ""), undefined, lists).pick).toBeNull();
	});

	test("a workflow's own command takes a choice too", () => {
		const plan: AgentPlan = { source: "workflow", workflow: "implement", prompt: "", kind: "command", command: "claude /implement", executable: "claude", args: ["/implement"] };
		expect(modelAsked(plan, fields("claude", "haiku"), {}).command).toBe("claude /implement --model haiku");
	});
});
