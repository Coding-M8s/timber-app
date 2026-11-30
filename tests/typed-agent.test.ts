import { describe, expect, test } from "bun:test";
import type { AgentSetting } from "../src/shared/agent";
import { type ForegroundProcess, typedAgent } from "../src/shared/typed-agent";

/** One program of a terminal's foreground, with only what a test names. */
function program(pid: number, parent: number, argv: string[], realPath: string | null, more: Partial<ForegroundProcess> = {}): ForegroundProcess {
	return { pid, parent, argv, realPath, cwd: "/work", environment: {}, startedAt: 1000, startTicks: "5000", ...more };
}

const SHELL = 1;

describe("the agent typed into a terminal", () => {
	test("plain claude is Claude Code, typed as claude", () => {
		const found = typedAgent([program(10, SHELL, ["claude"], "/usr/bin/claude")], []);
		expect(found).toMatchObject({ program: "claude", row: null, executable: "claude" });
		expect(found?.process.pid).toBe(10);
	});

	test("a node shim with a native child is the child's agent, typed as the child's name", () => {
		const found = typedAgent([
			program(10, SHELL, ["node", "/x/bin/codex.js"], "/usr/bin/node"),
			program(11, 10, ["/x/vendor/codex"], "/x/vendor/codex"),
		], []);
		expect(found).toMatchObject({ program: "codex", row: null, executable: "codex" });
		expect(found?.process.pid).toBe(11);
	});

	test("a script run by an interpreter is known by the script's name when a row says so", () => {
		const rows: AgentSetting[] = [{ name: "Claude work", command: "claude-work", agent: "claude" }];
		const found = typedAgent([program(10, SHELL, ["bash", "/home/a/bin/claude-work", "--model", "opus"], "/usr/bin/bash")], rows);
		expect(found).toMatchObject({ program: "claude", row: "Claude work", executable: "claude-work" });
	});

	test("an interpreter's own options before the script are passed over", () => {
		const rows: AgentSetting[] = [{ name: "Qwen", command: "qwen", agent: "claude" }];
		expect(typedAgent([program(10, SHELL, ["node", "--no-warnings", "/x/bin/qwen"], "/usr/bin/node")], rows)).toMatchObject({ row: "Qwen", executable: "qwen" });
	});

	test("a wrapper's child of the same agent gives the process, the wrapper the name and row", () => {
		const rows: AgentSetting[] = [{ name: "Claude work", command: "claude-work", agent: "claude" }];
		const found = typedAgent([program(10, SHELL, ["bash", "/home/a/bin/claude-work"], "/usr/bin/bash"), program(11, 10, ["claude"], "/usr/bin/claude")], rows);
		expect(found).toMatchObject({ program: "claude", row: "Claude work", executable: "claude-work" });
		expect(found?.process.pid).toBe(11);
	});

	test("a row with arguments is not the row", () => {
		const rows: AgentSetting[] = [{ name: "Claude YOLO", command: "claude --dangerously-skip-permissions" }, { name: "Claude Code", command: "claude" }];
		expect(typedAgent([program(10, SHELL, ["claude"], "/usr/bin/claude")], rows)).toMatchObject({ row: "Claude Code" });
		expect(typedAgent([program(10, SHELL, ["claude"], "/usr/bin/claude")], rows.slice(0, 1))).toMatchObject({ row: null });
	});

	test("a script no row names is no agent", () => {
		expect(typedAgent([program(10, SHELL, ["bash", "/home/a/bin/claude-work"], "/usr/bin/bash")], [])).toBeNull();
	});

	test("the shared name agent is Cursor CLI only when the file it runs is cursor-agent", () => {
		expect(typedAgent([program(10, SHELL, ["agent"], "/opt/cursor-agent/versions/1/cursor-agent")], [])).toMatchObject({ program: "cursor" });
		expect(typedAgent([program(10, SHELL, ["agent"], "/usr/bin/some-other-agent")], [])).toBeNull();
		expect(typedAgent([program(10, SHELL, ["agent"], null)], [])).toBeNull();
	});

	test("an agent under another agent is ignored, even through a program between them", () => {
		const found = typedAgent([
			program(10, SHELL, ["claude"], "/usr/bin/claude"),
			program(11, 10, ["codex"], "/usr/bin/codex"),
		], []);
		expect(found).toMatchObject({ program: "claude", executable: "claude" });
		const deep = typedAgent([
			program(10, SHELL, ["claude"], "/usr/bin/claude"),
			program(11, 10, ["sh", "-c", "x"], "/usr/bin/sh"),
			program(12, 11, ["codex"], "/usr/bin/codex"),
		], []);
		expect(deep).toMatchObject({ program: "claude" });
	});

	test("two agents side by side, neither started by the other, are null", () => {
		expect(typedAgent([
			program(10, SHELL, ["claude"], "/usr/bin/claude"),
			program(11, SHELL, ["codex"], "/usr/bin/codex"),
		], [])).toBeNull();
	});

	test("a program that is no agent, and nothing at all, are null", () => {
		expect(typedAgent([program(10, SHELL, ["vim", "a.txt"], "/usr/bin/vim")], [])).toBeNull();
		expect(typedAgent([], [])).toBeNull();
	});

	describe("with the folder each program and row keeps its conversations in", () => {
		const script = program(10, SHELL, ["bash", "/home/a/bin/claude-work"], "/usr/bin/bash");
		const rows: AgentSetting[] = [
			{ name: "Work one", command: "claude-work", agent: "claude", configFolder: "/one" },
			{ name: "Work two", command: "claude-work", agent: "claude", configFolder: "/two" },
		];
		const folders = (processFolder: string | null) => ({
			process: () => processFolder,
			row: (row: AgentSetting) => row.configFolder ?? null,
		});

		test("the row with the matching folder is the one", () => {
			expect(typedAgent([script], rows, folders("/two"))).toMatchObject({ program: "claude", row: "Work two", executable: "claude-work" });
			expect(typedAgent([script], rows, folders("/one"))).toMatchObject({ row: "Work one" });
		});

		test("no row has the folder, or the folder is not known, so no row", () => {
			expect(typedAgent([script], rows, folders("/elsewhere"))).toMatchObject({ program: "claude", row: null });
			expect(typedAgent([script], rows, folders(null))).toMatchObject({ program: "claude", row: null });
		});

		test("a wrapper that replaced itself with the agent is found by the folder alone", () => {
			const replaced = program(10, SHELL, ["claude"], "/usr/bin/claude");
			const wrapper: AgentSetting[] = [{ name: "Claude work", command: "claude-work", agent: "claude", configFolder: "/w" }];
			expect(typedAgent([replaced], wrapper, folders("/w"))).toMatchObject({ program: "claude", row: "Claude work", executable: "claude" });
			expect(typedAgent([replaced], wrapper, folders("/other"))).toMatchObject({ program: "claude", row: null });
			// Without folders the trace is not there.
			expect(typedAgent([replaced], wrapper)).toMatchObject({ program: "claude", row: null });
		});
	});
});
