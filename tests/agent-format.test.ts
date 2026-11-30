import { describe, expect, test } from "bun:test";
import { detectChoiceLabel, rowFolder, rowHint } from "../src/mainview/agent-format";

describe("an agent row's extras", () => {
	test("the first choice names the agent detected, or why there is none", () => {
		expect(detectChoiceLabel("Claude Code", false)).toBe("Detect from command (Claude Code)");
		expect(detectChoiceLabel(null, true)).toBe("Detect from command (known once it starts)");
		expect(detectChoiceLabel(null, false)).toBe("Detect from command (not recognized)");
	});

	test("the Config folder shows only for an agent with a conversations folder", () => {
		expect(rowFolder(null)).toBeNull();
		expect(rowFolder({ folderVariable: "CLAUDE_CONFIG_DIR", folder: ".claude" })).toEqual({ variable: "CLAUDE_CONFIG_DIR", placeholder: "Default: ~/.claude" });
		// OpenCode has no variable the app follows, so it has no folder to offer.
		expect(rowFolder({ folderVariable: null, folder: ".local/share/opencode" })).toBeNull();
	});

	test("the hint says where a typed folder starts the agent, and whether it goes back to its conversation", () => {
		const folder = { variable: "CLAUDE_CONFIG_DIR", placeholder: "Default: ~/.claude" };
		expect(rowHint(folder, true, true, false)).toBe("Starts with CLAUDE_CONFIG_DIR set to this folder, and goes back to its conversation from there after a restart.");
		expect(rowHint(folder, true, false, true)).toBe("Starts with CLAUDE_CONFIG_DIR set to this folder.");
	});

	test("the hint says an unrecognized command starts fresh, and is otherwise empty", () => {
		expect(rowHint(null, true, false, true)).toBe("Not recognized from its command, so it starts fresh after a restart. Pick its agent to go back to its conversation.");
		expect(rowHint({ variable: "V", placeholder: "p" }, false, false, true)).toBe("Not recognized from its command, so it starts fresh after a restart. Pick its agent to go back to its conversation.");
		expect(rowHint(null, false, false, false)).toBeNull();
	});
});
