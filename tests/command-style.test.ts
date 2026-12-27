import { afterEach, describe, expect, test } from "bun:test";
import { describeHandoffNotListed } from "../src/mainview/handoff-format";
import { describeEditorAction } from "../src/mainview/editor-format";
import { describeTypedCommand } from "../src/shared/agent";
import { agentSkillCommand } from "../src/shared/agent-skill";
import { botCommand, issueUpdateCommand } from "../src/shared/bots";
import { checkLogCommand } from "../src/shared/check-log";
import { describeCommandLine, describePlainCommand } from "../src/shared/command-line";
import { type CommandStyle, commandStyle, commandStyleOn, setCommandStyle } from "../src/shared/command-style";
import { COMMIT_COMMAND_LINE } from "../src/shared/commit-staged";
import { issueCreateCommand } from "../src/shared/issue-create";
import { workflowAgentOf } from "../src/shared/open-request";
import { DEFAULT_DONE_OPTIONS, describeDonePreview } from "../src/shared/timber-done";
import { describeTimberCommand } from "../src/shared/timber-result";
import { newWorktreeArguments } from "../src/shared/worktree-commands";

afterEach(() => setCommandStyle("posix"));

/** The same text in both styles. */
function both(describeIt: () => string | null): Record<CommandStyle, string | null> {
	setCommandStyle("powershell");
	const powershell = describeIt();
	setCommandStyle("posix");
	return { posix: describeIt(), powershell };
}

describe("the style commands are shown in", () => {
	test("is POSIX until it is set, and PowerShell on Windows only", () => {
		expect(commandStyle()).toBe("posix");
		expect(["win32", "linux", "darwin"].map(commandStyleOn)).toEqual(["powershell", "posix", "posix"]);
	});

	test("a command and a Timber command", () => {
		expect(both(() => describeCommandLine(["C:\\a b\\x.exe", "it's", "C:\\x"]))).toEqual({
			posix: `'C:\\a b\\x.exe' 'it'\\''s' 'C:\\x'`,
			powershell: "& 'C:\\a b\\x.exe' 'it''s' C:\\x",
		});
		expect(both(() => describeTimberCommand(["new", "--result-file", "<temporary file>", "--", "it's a test"]))).toEqual({
			posix: `timber new --result-file <temporary file> -- 'it'\\''s a test'`,
			powershell: "timber new --result-file <temporary file> -- 'it''s a test'",
		});
	});

	test("the commands the issue names: New worktree, Done, and Open in editor", () => {
		const request = { repository: "C:\\r", name: "feat/lock test", base: null };
		const made = both(() => describeTimberCommand(newWorktreeArguments(request, "<temporary file>")));
		expect(made.powershell).toEndWith("-- 'feat/lock test'");
		expect(made.powershell).toBe(made.posix);
		expect(both(() => describeDonePreview("C:\\w\\it's", DEFAULT_DONE_OPTIONS)).powershell)
			.toEndWith("-- 'C:\\w\\it''s'");
		expect(both(() => describeEditorAction({ command: "code", terminal: false }, { path: "C:\\w\\alpha", pathExists: true }, false).command))
			.toEqual({ posix: "code 'C:\\w\\alpha'", powershell: "code C:\\w\\alpha" });
	});

	test("commands shown with their words as they are get quotes for PowerShell only", () => {
		expect(both(() => describePlainCommand(["timber", "a b", "<name>"], ["<name>"]))).toEqual({ posix: "timber a b <name>", powershell: "timber 'a b' <name>" });
		expect(both(() => issueUpdateCommand("GH-1", { tracker: "github", status: "In Progress", fields: { Points: "3" }, comment: "x" }))).toEqual({
			posix: "timber __app-issue-update --tracker=github --status=In Progress --field=Points=<value> --comment=<comment> -- GH-1",
			powershell: "timber __app-issue-update --tracker=github '--status=In Progress' --field=Points=<value> --comment=<comment> -- GH-1",
		});
		expect(both(() => issueCreateCommand({ tracker: "github", title: "T", body: "B", labels: ["help wanted"] }))).toEqual({
			posix: "timber __app-issue-create --tracker=github --title=<title> --body-file=<body> --label=help wanted",
			powershell: "timber __app-issue-create --tracker=github --title=<title> --body-file=<body> '--label=help wanted'",
		});
		expect(both(() => checkLogCommand("https://x.test/?a=1&b=2"))).toEqual({
			posix: "timber __app-pr log --url https://x.test/?a=1&b=2 --json",
			powershell: "timber __app-pr log --url 'https://x.test/?a=1&b=2' --json",
		});
		expect(both(() => botCommand(["__app-bot", "new", "<name>"])).powershell).toBe("timber __app-bot new <name>");
	});

	test("a Config folder is set as PowerShell sets a variable", () => {
		expect(both(() => agentSkillCommand("install", ["C:\\my claude"]))).toEqual({
			posix: "timber skills install --global\nCLAUDE_CONFIG_DIR='C:\\my claude' timber skills install --global",
			powershell: "timber skills install --global\n$env:CLAUDE_CONFIG_DIR = 'C:\\my claude'; timber skills install --global",
		});
	});

	test("a saved command shown as typed, and the command for a worktree that is not listed", () => {
		expect(both(() => describeTypedCommand({ command: `"C:\\a b\\claude.exe" --x` }))).toEqual({ posix: `"C:\\a b\\claude.exe" --x`, powershell: "& 'C:\\a b\\claude.exe' --x" });
		const text = both(() => describeHandoffNotListed({ repository: "/r", worktree: "/o'ne", agent: true }));
		expect(text.posix).toEndWith(`-- '/o'\\''ne'`);
		expect(text.powershell).toEndWith("-- '/o''ne'");
	});

	test("a constant made before the style is set is the same in both", () => {
		expect(both(() => describeCommandLine(["git", "commit", "-F", "-"]))).toEqual({ posix: "git commit -F -", powershell: "git commit -F -" });
		expect(COMMIT_COMMAND_LINE).toStartWith("git commit -F -,");
	});

	test("the desktop starts a workflow's agent only when both sides wrote its command alike", () => {
		const agent = { kind: "command" as const, command: "C:\\a b\\codex.exe", args: ["it's"] };
		const listing = { ok: true as const, workflows: [{ name: "review", description: null, agent }] };
		const { posix, powershell } = both(() => describeCommandLine([agent.command, ...agent.args]));
		const start = (shown: string | null) => workflowAgentOf({ repository: "/r", workflowAgent: { workflow: "review", shown } }, listing).ok;
		setCommandStyle("powershell");
		expect(start(powershell)).toBe(true);
		expect(start(posix)).toBe(false);
	});
});
