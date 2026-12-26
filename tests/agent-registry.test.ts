import { describe, expect, test } from "bun:test";
import { AGENT_PRESETS, DEFAULT_AGENTS } from "../src/shared/agent";
import { AGENTS, agentByExecutable, agentById, executableName } from "../src/shared/agent-registry";
import { agentProgram, resumableAgent } from "../src/shared/agent-resume";
import { agentBrand } from "../src/shared/session-status";
import { LAUNCHER_AGENT_PRESETS as TIMBER_AGENT_PRESETS } from "../src/mainview/timber-settings-format";

const idOf = (executable: string) => agentByExecutable(executable)?.id ?? null;

describe("the agent registry", () => {
	test("finds an agent by its executable's bare name", () => {
		expect(idOf("claude")).toBe("claude");
		expect(idOf("codex")).toBe("codex");
		expect(idOf("cursor-agent")).toBe("cursor");
		// Gemini CLI is deprecated, and no longer in the table (issue 1061): it runs as a custom command, with no mark.
		expect(idOf("gemini")).toBeNull();
		expect(idOf("agy")).toBe("antigravity");
		expect(idOf("grok")).toBe("grok");
		expect(idOf("opencode")).toBe("opencode");
		expect(idOf("copilot")).toBe("copilot");
		expect(idOf("qwen")).toBe("qwen");
		expect(idOf("amp")).toBe("amp");
		expect(idOf("pi")).toBe("pi");
		expect(idOf("C:\\Tools\\pi.exe")).toBe("pi");
		expect(idOf("/usr/bin/PI")).toBeNull();
		for (const other of ["pipx", "ampx", "pine", "qwen-code", "ampere", "antigravity", "agy-wrapper"]) expect(idOf(other)).toBeNull();
	});

	test("finds every agent by each of its executables, as a full path and as a Windows .exe", () => {
		for (const agent of AGENTS) {
			for (const executable of agent.executables) {
				expect(idOf(`/home/me/.local/bin/${executable}`)).toBe(agent.id);
				expect(idOf(`C:\\Tools\\${executable.toUpperCase()}.EXE`)).toBe(agent.id);
			}
		}
	});

	test("a name other programs install too is an agent only by the file it leads to", () => {
		// As Cursor's installer links it, and as Grok Build's does on the same machine.
		const cursor = "/home/me/.local/share/cursor-agent/versions/2026.11.19-f005e9d/cursor-agent";
		const grok = "/home/me/.grok/downloads/grok-1.0.92-linux-x86_64";
		expect(agentByExecutable("/home/me/.local/bin/agent", cursor)?.id).toBe("cursor");
		expect(agentByExecutable("agent", cursor)?.id).toBe("cursor");
		expect(agentByExecutable("C:\\Users\\me\\bin\\agent.exe", "C:\\Users\\me\\cursor-agent\\cursor-agent.exe")?.id).toBe("cursor");
		expect(agentByExecutable("/home/me/.grok/bin/agent", grok)).toBeNull();
		expect(agentByExecutable("/home/me/.local/bin/agent", "/home/me/.local/bin/agent")).toBeNull();
		expect(agentByExecutable("/home/me/.local/bin/agent", null)).toBeNull();
		expect(idOf("agent")).toBeNull();
		// The file it leads to never makes another name an agent.
		expect(agentByExecutable("/usr/bin/tool", cursor)).toBeNull();
		expect(agentProgram("agent", cursor)).toBe("cursor");
		expect(agentProgram("agent", grok)).toBeNull();
		// Cursor goes back to its chats; the same name leading to Grok Build is no agent.
		expect(resumableAgent("agent", [], cursor)).toBe("cursor");
		expect(resumableAgent("agent", [], grok)).toBeNull();
	});

	test("finds an agent by the last part of a full path, on either separator", () => {
		expect(idOf("/home/me/.local/bin/claude")).toBe("claude");
		expect(idOf("/usr/local/bin/codex")).toBe("codex");
		expect(idOf("C:\\Users\\me\\bin\\codex")).toBe("codex");
	});

	test("cuts a Windows .exe in any case, as Windows reads it", () => {
		expect(idOf("C:\\Program Files\\Claude\\claude.exe")).toBe("claude");
		expect(idOf("C:\\tools\\CODEX.EXE")).toBe("codex");
		expect(idOf("CLAUDE.EXE")).toBe("claude");
		expect(executableName("C:\\tools\\Codex.Exe")).toBe("codex");
	});

	test("anything else is no agent of the registry", () => {
		for (const executable of ["", "aider", "Claude", "/usr/bin/Codex", "claude.sh", "claude-wrapper", "mycodex", "/opt/claude/", "claude.exe.bak", "/bin/sh"]) {
			expect(idOf(executable)).toBeNull();
		}
	});

	test("every record names an https source and a real date, and every other agent has none (issue 1227)", () => {
		for (const agent of AGENTS) {
			const { terms } = agent;
			if (terms === null) continue;
			expect(new Date(`${terms.date}T00:00:00Z`).toISOString().slice(0, 10)).toBe(terms.date);
			const rules = [terms, ...terms.signInKinds ?? []];
			for (const rule of rules) {
				expect(new URL(rule.source).protocol).toBe("https:");
				expect(rule.why.trim()).toEndWith(".");
			}
			const kinds = (terms.signInKinds ?? []).map(kind => kind.id);
			expect(new Set(kinds).size).toBe(kinds.length);
		}
		expect(AGENTS.filter(agent => agent.terms === null).map(agent => agent.id)).toEqual(["copilot", "qwen", "amp", "pi"]);
	});

	test("records the rules to start with (issue 1227)", () => {
		expect(Object.fromEntries(AGENTS.flatMap(agent => agent.terms === null ? [] : [[agent.id, agent.terms.allows]]))).toEqual({
			claude: "automatic", codex: "automatic", cursor: "not-offered", antigravity: "automatic", grok: "by-hand", opencode: "by-hand",
		});
		expect(agentById("opencode").terms?.signInKinds?.map(kind => [kind.id, kind.allows])).toEqual([["own", "automatic"], ["chatgpt", "by-hand"], ["copilot", "by-hand"], ["claude", "never"]]);
		// Grok Build's source could not be read.
		expect(AGENTS.filter(agent => agent.terms?.read === false).map(agent => agent.id)).toEqual(["grok"]);
		// The answer for Antigravity as the orchestrator.
		expect(agentById("antigravity").terms?.why).toContain("It may be the orchestrator too.");
	});

	test("ids and executables are unique, and executables are bare lower case names", () => {
		const ids = AGENTS.map(agent => agent.id);
		expect(new Set(ids).size).toBe(ids.length);
		const executables = AGENTS.flatMap(agent => [...agent.executables, ...agent.sharedExecutables]);
		expect(new Set(executables).size).toBe(executables.length);
		for (const executable of executables) {
			expect(executable).toBe(executable.toLowerCase());
			expect(executable).not.toMatch(/[\\/]|\.exe$/);
			expect(executableName(executable)).toBe(executable);
		}
		for (const agent of AGENTS) {
			expect(agentById(agent.id)).toBe(agent);
			if (agent.status.app !== null) expect(agent.status.app).toBe(agent.status.app.toLowerCase());
		}
	});

	test("each agent Timber runs in an arena names its Timber tool, once, and that tool starts the agent's own executable", () => {
		expect(AGENTS.map(agent => [agent.id, agent.arenaTool])).toEqual([
			["claude", "claude"], ["codex", "codex"], ["cursor", "cursor"], ["antigravity", "antigravity"], ["grok", "grok"], ["opencode", "opencode"], ["copilot", "copilot"], ["qwen", "qwen"], ["amp", "amp"], ["pi", "pi"],
		]);
		const tools = AGENTS.flatMap(agent => agent.arenaTool === null ? [] : [agent.arenaTool]);
		expect(new Set(tools).size).toBe(tools.length);
		expect(tools).not.toContain("manual");
		expect(tools).not.toContain("wrapper");
		// The executables Timber's own table starts (`timber __app-arena tools`), each the agent's: Cursor's is cursor-agent, never the shared `agent`.
		const timberExecutables: Record<string, string> = { codex: "codex", claude: "claude", cursor: "cursor-agent", grok: "grok", opencode: "opencode", copilot: "copilot", qwen: "qwen", amp: "amp", pi: "pi", antigravity: "agy" };
		for (const agent of AGENTS) if (agent.arenaTool !== null) expect(idOf(timberExecutables[agent.arenaTool]!)).toBe(agent.id);
	});

	test("only Amp and Pi give an arena model example, provider/model, which Timber requires for Amp only", () => {
		expect(AGENTS.flatMap(agent => agent.arenaModelExample === null ? [] : [[agent.id, agent.arenaModelExample]])).toEqual([
			["amp", { model: "openai/gpt-6-astra", required: true }],
			["pi", { model: "deepseek/deepseek-v4-pro", required: false }],
		]);
		for (const agent of AGENTS) if (agent.arenaModelExample !== null) expect(agent.arenaModelExample.model).toMatch(/^[^/\s]+\/\S+$/);
	});

	test("only Antigravity CLI's arena group says its attempts run on the person's own plan", () => {
		expect(AGENTS.filter(agent => agent.arenaOwnPlan).map(agent => agent.id)).toEqual(["antigravity"]);
	});

	test("its rows, in order, with Claude Code and Codex the default ones", () => {
		expect(AGENTS.map(agent => [agent.id, agent.name, agent.label, agent.command, agent.executables, agent.sharedExecutables, agent.default])).toEqual([
			["claude", "Claude Code", "Claude", "claude", ["claude"], [], true],
			["codex", "Codex", "Codex", "codex", ["codex"], [], true],
			["cursor", "Cursor CLI", "Cursor", "cursor-agent", ["cursor-agent"], ["agent"], false],
			["antigravity", "Antigravity CLI", "Antigravity", "agy", ["agy"], [], false],
			["grok", "Grok Build", "Grok", "grok", ["grok"], [], false],
			["opencode", "OpenCode", "OpenCode", "opencode", ["opencode"], [], false],
			["copilot", "GitHub Copilot CLI", "Copilot", "copilot", ["copilot"], [], false],
			["qwen", "Qwen Code", "Qwen Code", "qwen", ["qwen"], [], false],
			["amp", "Amp", "Amp", "amp", ["amp"], [], false],
			["pi", "Pi", "Pi", "pi", ["pi"], [], false],
		]);
	});

	test("both preset lists are its rows, and the list before anything was saved is the default ones", () => {
		expect(AGENT_PRESETS).toEqual(AGENTS.map(agent => ({ name: agent.name, command: agent.command })));
		expect(TIMBER_AGENT_PRESETS).toEqual(AGENTS.map(agent => ({ label: agent.label, command: agent.command, args: [] })));
		expect(TIMBER_AGENT_PRESETS.map(preset => preset.label)).toEqual(["Claude", "Codex", "Cursor", "Antigravity", "Grok", "OpenCode", "Copilot", "Qwen Code", "Amp", "Pi"]);
		expect(DEFAULT_AGENTS).toEqual([{ name: "Claude Code", command: "claude" }, { name: "Codex", command: "codex" }]);
	});

	test("each preset command is its agent's own executable, so a preset gets its mark", () => {
		for (const agent of AGENTS) expect(agentByExecutable(agent.command)?.id).toBe(agent.id);
	});

	test("each mark says where and when it was taken, and has shapes to draw", () => {
		for (const agent of AGENTS) {
			expect(agent.mark.source).toMatch(/https:\/\/\S+.*taken on \d{4}-\d{2}-\d{2}\./);
			expect(agent.mark.paths.length).toBeGreaterThan(0);
			for (const path of agent.mark.paths) expect(path.d).toMatch(/^M[\d.\s,-]/);
			expect(agent.mark.viewBox.split(" ")).toHaveLength(4);
		}
	});

	test("an agent session's program and mark come from the same lookup", () => {
		const session = (shell: string) => ({ kind: "agent" as const, shell, status: null });
		expect(agentProgram("C:\\tools\\claude.exe")).toBe("claude");
		expect(agentBrand(session("C:\\tools\\claude.exe"))).toBe("claude");
		expect(agentBrand(session("C:\\tools\\CODEX.EXE"))).toBe("codex");
		expect(agentBrand(session("/usr/bin/aider"))).toBeNull();
		for (const agent of AGENTS) for (const executable of agent.executables) expect(agentBrand(session(`/usr/bin/${executable}`))).toBe(agent.id);
	});

	test("an agent session's mark follows the program the main process gave it, which a bare shared name cannot", () => {
		expect(agentBrand({ kind: "agent", shell: "/home/me/.local/bin/agent", status: null })).toBeNull();
		expect(agentBrand({ kind: "agent", shell: "/home/me/.local/bin/agent", status: null, program: "cursor" })).toBe("cursor");
		// Only an agent session runs its program: a shell does not take one.
		expect(agentBrand({ kind: "terminal", shell: "/bin/bash", status: null, program: "cursor" })).toBeNull();
		// A reported app still counts in the registry's order, as before.
		expect(agentBrand({ kind: "agent", shell: "/usr/bin/codex", status: { state: "working", kind: null, progress: null, app: "claude-code", title: null, message: null }, program: "codex" })).toBe("claude");
	});

	test("Grok Build's reports name it grok, which gives its mark to a session the bare shared name could not", () => {
		const grok = { state: "working" as const, kind: null, progress: null, app: "grok", title: null, message: null };
		// Grok Build installs a bare `agent` too, which alone gives no mark.
		expect(agentBrand({ kind: "agent", shell: "/home/me/.grok/bin/agent", status: null })).toBeNull();
		expect(agentBrand({ kind: "agent", shell: "/home/me/.grok/bin/agent", status: grok })).toBe("grok");
		expect(agentBrand({ kind: "terminal", shell: "/bin/bash", status: grok })).toBe("grok");
	});

	test("GitHub Copilot CLI's reports name it copilot, which gives its mark in a shell and under a wrapper, and no other agent's", () => {
		const copilot = { state: "working" as const, kind: null, progress: null, app: "copilot", title: null, message: null };
		expect(agentById("copilot").status).toEqual({ source: "osc-7501", app: "copilot", reports: ["working", "blocked", "done"], idleMayAsk: true });
		expect(agentBrand({ kind: "terminal", shell: "/bin/bash", status: copilot })).toBe("copilot");
		expect(agentBrand({ kind: "agent", shell: "/home/me/bin/copilot-work", status: null })).toBeNull();
		expect(agentBrand({ kind: "agent", shell: "/home/me/bin/copilot-work", status: copilot })).toBe("copilot");
	});

	test("Qwen Code, Amp, and Pi are branded by the app they report, whole or before a dash, and a name that only starts the same is no agent", () => {
		const reporting = (app: string) => ({ kind: "terminal" as const, shell: "/bin/bash", status: { state: "working" as const, kind: null, progress: null, app, title: null, message: null } });
		expect(agentBrand(reporting("qwen-code"))).toBe("qwen");
		expect(agentBrand(reporting("Qwen-Code"))).toBe("qwen");
		expect(agentBrand(reporting("qwen"))).toBe("qwen");
		expect(agentBrand(reporting("amp"))).toBe("amp");
		expect(agentBrand(reporting("pi"))).toBe("pi");
		// The agents that reported before keep their marks with the exact match.
		for (const [app, id] of [["codex", "codex"], ["grok", "grok"], ["copilot", "copilot"], ["opencode", "opencode"], ["cursor", "cursor"], ["claude-code", "claude"]] as const) expect(agentBrand(reporting(app))).toBe(id);
		// Gemini CLI reported as `gemini` through its hook; it is no longer in the table, so a session that says so has no mark.
		expect(agentBrand(reporting("gemini"))).toBeNull();
		expect(agentBrand(reporting("claude-code"))).toBe("claude");
		for (const app of ["pine", "ampere", "pipx", "ampx", "qwenx", "claudette"]) expect(agentBrand(reporting(app))).toBeNull();
	});

	test("Qwen Code and Pi report without a hook, and Amp, which stays silent until its first input, says so", () => {
		expect(agentById("qwen").status).toEqual({ source: "osc-7501", app: "qwen", reports: ["working", "blocked", "done"] });
		expect(agentById("pi").status).toEqual({ source: "osc-7501", app: "pi", reports: ["working", "done"] });
		expect(agentById("amp").status).toEqual({ source: "osc-7501", app: "amp", reports: ["working", "blocked", "done"], silentUntilInput: true });
		for (const agent of AGENTS) if (agent.id !== "amp") expect("silentUntilInput" in agent.status).toBe(false);
		expect(agentById("amp").signIn).toEqual({ status: null, login: null });
	});

	test("Antigravity CLI is its own row: its mark in one color, a sign-in check, an arena tool, its own status, and text written once", () => {
		const antigravity = agentById("antigravity");
		expect(agentByExecutable("/home/me/.local/bin/agy")).toBe(antigravity);
		expect(antigravity.mark.fill).toBe("currentColor");
		expect(antigravity.mark.source).toContain("https://antigravity.google/press/");
		expect(antigravity.mark.source).toMatch(/taken on 2026-12-10\.$/);
		expect(antigravity.signIn).toEqual({
			status: { arguments: ["login", "--status"], answer: "antigravity-text", keysNotCounted: [], checked: "Antigravity CLI 1.5.28 on Linux on 2026-12-10" },
			login: { arguments: ["login"], checked: "Antigravity CLI 1.6.1 on Linux on 2026-12-20" },
		});
		expect(antigravity.usage).toEqual({ source: "client", arguments: ["usage", "--json"], protocol: "agy-usage", checked: "Antigravity CLI 1.5.28 on Linux on 2026-12-10" });
		expect([antigravity.resume, antigravity.answer]).toEqual([null, null]);
		expect(antigravity.generate?.checked).toBe("Antigravity CLI 1.6.1 on 2026-12-21");
		// Timber 0.5.2 runs it in an arena. With no resume, a session of it gets no config folder variable from the app, and no API key stands in for
		// its sign-in, so the app has nothing of its own to pass an attempt (see tests/terminals.test.ts, "an attempt of Antigravity CLI").
		expect(antigravity.arenaTool).toBe("antigravity");
		expect(antigravity.signIn.status?.keysNotCounted).toEqual([]);
		expect(antigravity.status).toEqual({ source: "osc-7501", app: "antigravity", reports: ["working", "blocked", "done"] });
		expect(agentBrand({ kind: "terminal", shell: "/bin/sh", status: { state: "working", kind: null, progress: null, app: "antigravity", title: null, message: null } })).toBe("antigravity");
		const session = (shell: string) => ({ kind: "agent" as const, shell, status: null });
		expect(agentBrand(session("/home/me/.local/bin/agy"))).toBe("antigravity");
		expect(agentProgram("agy")).toBe("antigravity");
		expect(resumableAgent("agy", [])).toBeNull();
	});

	test("every agent that answers from Slack may start by itself, so an answer asks no rule of its own (issue 1254)", () => {
		expect(AGENTS.filter(agent => agent.answer !== null && agent.terms?.allows !== "automatic")).toEqual([]);
	});

	test("only Claude Code answers from Slack, read-only as checked by hand, with the system, version, and date", () => {
		expect(AGENTS.filter(agent => agent.answer !== null).map(agent => agent.id)).toEqual(["claude"]);
		const { arguments: claude, checked } = agentById("claude").answer!;
		expect(checked).toMatch(/^Claude Code \d.* on Linux on \d{4}-\d{2}-\d{2}$/);
		// Only reading tools, kept in the checkout, and no session, settings, hooks, or MCP servers of the user's.
		expect(claude[claude.indexOf("--tools") + 1]).toBe("Read,Grep,Glob");
		for (const word of ["-p", "--restricted", "--strict-mcp-config", "--no-session-persistence"]) expect(claude).toContain(word);
		for (const tool of ["Bash", "Edit", "Write", "WebFetch"]) expect(claude.join(" ")).not.toContain(tool);
		// Codex's shell reads any file, Slack's tokens included, and Cursor's runs commands in ask mode: neither answers.
		for (const id of ["codex", "cursor", "grok", "pi", "opencode", "copilot", "qwen", "amp", "antigravity"] as const) expect(agentById(id).answer).toBeNull();
	});
});
