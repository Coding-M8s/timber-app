import { describe, expect, test } from "bun:test";
import { agentWordsOf, readEnvCommand, startsWithEnv } from "../src/shared/env-command";

describe("a command that starts with env", () => {
	test("its variables, then the program and the program's own words", () => {
		expect(readEnvCommand("env", ["CLAUDE_CONFIG_DIR=/home/me/.claude-personal", "claude", "--model", "opus"])).toEqual({
			assignments: ["CLAUDE_CONFIG_DIR=/home/me/.claude-personal"],
			variables: { CLAUDE_CONFIG_DIR: "/home/me/.claude-personal" },
			program: "claude",
			arguments: ["--model", "opus"],
		});
	});

	test("env by its full path, several variables, and none", () => {
		expect(readEnvCommand("/usr/bin/env", ["A=1", "_B2=two words", "codex"])).toMatchObject({ assignments: ["A=1", "_B2=two words"], program: "codex", arguments: [] });
		expect(readEnvCommand("env", ["claude"])).toMatchObject({ assignments: [], variables: {}, program: "claude", arguments: [] });
		expect(readEnvCommand("/usr/bin/env", ["claude", "-c"])).toMatchObject({ assignments: [], program: "claude", arguments: ["-c"] });
		expect(readEnvCommand("C:\\tools\\ENV.EXE", ["A=1", "claude"])).toMatchObject({ program: "claude" });
	});

	test("a later word for the same name wins, and a value keeps its own = and may be empty", () => {
		const read = readEnvCommand("env", ["A=1", "B=x=y", "A=2", "C=", "claude"]);
		expect(read?.variables).toEqual({ A: "2", B: "x=y", C: "" });
		expect(read?.assignments).toEqual(["A=1", "B=x=y", "A=2", "C="]);
	});

	test("a variable called __proto__ is kept as a variable", () => {
		const read = readEnvCommand("env", ["__proto__=x", "claude"]);
		expect(Object.hasOwn(read!.variables, "__proto__")).toBe(true);
		expect(read!.variables.__proto__).toBe("x");
	});

	test("an option of env before the program, or no program, is not read, so it runs as typed", () => {
		for (const args of [["-i", "claude"], ["-u", "HOME", "claude"], ["A=1", "-S", "claude"], ["--", "claude"], ["-C", "/tmp", "claude"], ["--ignore-environment", "claude"], [], ["A=1"], ["A=1", ""], ["A=1", "=x", "claude"], ["1A=x", "claude"]]) {
			expect(readEnvCommand("env", args)).toBeNull();
		}
	});

	test("any other executable is not env", () => {
		for (const executable of ["claude", "envy", "/usr/bin/printenv", "my-env", ""]) expect(readEnvCommand(executable, ["A=1", "claude"])).toBeNull();
		expect(startsWithEnv("/usr/bin/env")).toBe(true);
		expect(startsWithEnv("printenv")).toBe(false);
	});

	test("the agent's own words: read through env only when the caller takes the program for an agent", () => {
		const isClaude = (program: string) => program === "claude";
		expect(agentWordsOf("env", ["A=1", "claude", "-c"], isClaude)).toMatchObject({ executable: "claude", arguments: ["-c"], env: { program: "claude" } });
		expect(agentWordsOf("env", ["A=1", "/bin/sh", "-c", "x"], isClaude)).toEqual({ executable: "env", arguments: ["A=1", "/bin/sh", "-c", "x"], env: null });
		expect(agentWordsOf("claude", ["--model", "x"], isClaude)).toEqual({ executable: "claude", arguments: ["--model", "x"], env: null });
	});
});
