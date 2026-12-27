import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Terminal } from "@xterm/xterm";
import { readAgentQuestion, readsQuestionsOf, screenLooks, screenRows } from "../src/shared/agent-question";
import type { AgentId } from "../src/shared/agent-registry";
import type { StatusKind } from "../src/shared/program-status";

/* The choices read from screens recorded from Claude Code and Codex (issue 1163, docs/verification/1163-phone-answer-buttons.md). */

interface Recorded {
	agent: AgentId;
	kind: StatusKind | "none";
	screen: string[];
	cursor: [number, number];
}

const folder = join(import.meta.dir, "fixtures/agent-questions");
const recorded = (name: string) => JSON.parse(readFileSync(join(folder, `${name}.json`), "utf8")) as Recorded;
const read = (name: string, change: Partial<Recorded> = {}) => {
	const { agent, kind, screen, cursor: [x, y] } = { ...recorded(name), ...change };
	return readAgentQuestion(agent, kind === "none" ? "permission" : kind, { rows: screen, cursor: { x, y } });
};
const labels = (name: string) => read(name)?.choices.map(({ key, label, detail }) => detail === "" ? `${key} ${label}` : `${key} ${label} | ${detail}`) ?? null;

const BASH = [
	"1 Yes",
	"2 Yes, and don't ask again for touch /tmp/orders-export-file and curl http://127.0.0.1:9/x commands in /home/sam/code/shop-worktrees/feat-buttons-blue",
	"3 Yes, and switch to auto mode · auto mode handles these prompts for you",
	"4 No",
];
const CODEX = ["1 Yes, proceed (y)", "2 Yes, and don't ask again for commands that start with `touch` (p)", "3 No, and tell Codex what to do differently (esc)"];

describe("a recorded question's choices, each with the digit that picks it", () => {
	test("Claude Code asks for permission, in both of its renderers", () => {
		expect(labels("claude-permission")).toEqual(BASH);
		expect(labels("claude-permission-classic")).toEqual(BASH);
		expect(labels("claude-edit")).toEqual(["1 Yes", "2 Yes, and switch to accept edits (auto-approve file edits and common file commands) for this session (shift+tab)", "3 No"]);
	});

	test("Claude Code asks about a plan: the choice that opens a text field has no button", () => {
		expect(labels("claude-plan")).toEqual(["1 Yes, and use auto mode", "2 Yes, manually approve edits"]);
	});

	test("Claude Code asks one question, or several one after the other and then whether to submit", () => {
		const color = ["1 Blue | Matches the links", "2 Green | Matches the logo"];
		expect(labels("claude-question")).toEqual(color);
		expect(labels("claude-questions-first")).toEqual(color);
		expect(labels("claude-questions-second")).toEqual(["1 Small | 32px", "2 Large | 48px"]);
		expect(labels("claude-questions-submit")).toEqual(["1 Submit answers", "2 Cancel"]);
	});

	test("a narrow terminal's wrapped rows are read whole, and a label that begins with a number is not another choice", () => {
		expect(labels("claude-question-narrow")).toEqual([
			"1 The one in the home folder, as before | It keeps what people already set there, also on machines with more than one user",
			"2 1. The one in the repository | Shared with the team",
			"3 Neither | Drop the value",
		]);
		expect(labels("codex-permission-narrow")).toEqual(CODEX);
	});

	test("Codex asks for permission, and asks questions", () => {
		const color = ["1 Blue | Matches the links", "2 Green | Matches the logo", "3 None of the above | Optionally, add details in notes (tab)"];
		expect(labels("codex-permission")).toEqual(CODEX);
		expect(labels("codex-question")).toEqual(color);
		expect(labels("codex-question-moved")).toEqual(color);
		expect(labels("codex-questions-first")).toEqual(color);
		expect(labels("codex-questions-second")?.[0]).toBe("1 Small | 32px");
	});
});

describe("a recorded question's words, for a card that shows them without the terminal (issue 1228)", () => {
	const asked = (name: string) => read(name)?.asked.split("\n");

	test("Claude Code: the dialog under its rule, with no rules and no indent of its own", () => {
		expect(asked("claude-permission")).toEqual(["Bash command", "Try a command", "", "touch /tmp/orders-export-file && curl http://127.0.0.1:9/x", "", "Do you want to proceed?"]);
		expect(asked("claude-edit")).toEqual(["Create file", "b.txt", "", " 1 hello", "", "Do you want to create b.txt?"]);
		expect(asked("claude-plan")).toEqual(["Ready to code?", "Here is Claude's plan:", "", "Plan", "", "1. Do this", "", "Would you like to proceed?"]);
		expect(asked("claude-question")).toEqual(["Ask · Color", "", "Which color should the button be?"]);
	});

	test("the bar beside a quoted question is no part of it", () => {
		expect(asked("claude-question-narrow")).toEqual(["Ask · Settings", "", "The settings file has two places for", "this value and they do not agree with", "each other. Which of them should the app", "read from now on?"]);
	});

	test("Codex: from its first line down to the choices", () => {
		expect(asked("codex-permission")).toEqual(["Would you like to run the following command?", "", "Environment: local", "", "Reason: Do you want to make a file outside the folder?", "", "$ touch /tmp/order-export-file"]);
		expect(asked("codex-question")).toEqual(["Question 1/1 (1 unanswered)", "Which color should the button be?"]);
	});
});

describe("no buttons for what is not read with certainty", () => {
	const none = ["claude-permission-amend", "claude-edit-cut-off", "claude-edit-cut-off-moved", "claude-plan-typing", "claude-trust", "claude-question-typing", "claude-multi-select", "claude-done", "codex-question-notes"];
	for (const name of none) test(name, () => expect(read(name)).toBeNull());

	test("every recording is in one of the two lists", () => {
		const names = readdirSync(folder).map(file => file.replace(/\.json$/, ""));
		expect(names.filter(name => read(name) === null).sort()).toEqual([...none].sort());
	});

	test("another agent, another kind, or none", () => {
		const { screen: rows, cursor: [x, y] } = recorded("claude-permission");
		const screen = { rows, cursor: { x, y } };
		expect(readAgentQuestion("codex", "permission", screen)).toBeNull();
		expect(readAgentQuestion("opencode", "permission", screen)).toBeNull();
		expect(readAgentQuestion("claude", "question", screen)).toBeNull();
		expect(readAgentQuestion("claude", "auth", screen)).toBeNull();
		expect(readAgentQuestion("claude", null, screen)).toBeNull();
		expect(["claude", "codex", "opencode", undefined].map(agent => readsQuestionsOf(agent as AgentId | undefined))).toEqual([true, true, false, false]);
	});

	test("a screen with a row changed: text under the foot, a number missing, two marks, no blank row, or the top gone", () => {
		const { screen } = recorded("claude-permission");
		const at = (text: string) => screen.findIndex(row => row.includes(text));
		const changed = (row: number, text: string) => read("claude-permission", { screen: screen.with(row, text) });
		expect(read("claude-permission", { screen: [...screen, "$ "] })).toBeNull();
		expect(changed(at("3. Yes"), "   5. Yes")).toBeNull();
		expect(changed(at("4. No"), " ❯ 4. No")).toBeNull();
		expect(changed(at("esc to cancel") - 1, " ↓ 2 more")).toBeNull();
		expect(changed(at("Bash command") - 1, "")).toBeNull();
		expect(read("claude-permission", { screen: [] })).toBeNull();
	});
});

test("the same choices under another command are another question; a blinking row over it, another mark, or a narrower terminal is not", () => {
	const { screen, cursor: [x, y] } = recorded("claude-permission");
	const id = read("claude-permission")!.id;
	const idWith = (from: string, to: string) => read("claude-permission", { screen: screen.map(row => row.replace(from, to)) })?.id;
	expect(idWith(" touch /tmp", " rm -rf /tmp")).not.toBe(id);
	expect(idWith("  Trying a command", "● Trying a command")).toBe(id);
	const moved = screen.map((row, at) => at === y ? row.replace("❯", " ") : row.replace("   4. No", " ❯ 4. No"));
	expect(read("claude-permission", { screen: moved })).toBeNull();
	expect(read("claude-permission", { screen: moved, cursor: [x, screen.findIndex(row => row.includes("4. No"))] })!.id).toBe(id);
	// The two Codex recordings ask the same at 80 and 46 columns.
	expect(read("codex-permission-narrow")!.id).toBe(read("codex-permission")!.id);
	expect(read("claude-questions-first")!.id).not.toBe(read("claude-questions-second")!.id);
});

test("each row says how its text is colored, blank cells aside (issue 1209)", async () => {
	const terminal = new Terminal({ cols: 20, rows: 3, allowProposedApi: true });
	await new Promise<void>(done => terminal.write("plain\r\nplain   \r\n\x1b[31mred\x1b[0m and \x1b[2mdim", done));
	const [first, second, third] = screenLooks(terminal);
	expect(second).toBe(first);
	expect(third!.split(",")).toHaveLength(3);
	expect(third!.split(",")[1]).toBe(first);
});

test("the rows are the program's own screen, also while the history is in view", async () => {
	const terminal = new Terminal({ cols: 20, rows: 3, allowProposedApi: true });
	await new Promise<void>(done => terminal.write(["1", "2", "3", "4", "5"].join("\r\n"), done));
	terminal.scrollToTop();
	expect(screenRows(terminal)).toEqual({ rows: ["3", "4", "5"], cursor: { x: 1, y: 2 } });
});
