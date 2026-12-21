import { describe, expect, test } from "bun:test";
import { join, resolve } from "node:path";
import { type HookInput, refusal } from "../scripts/guard-app-files";

/** The hook that keeps an agent from reading the person's own app and Timber files (.claude/settings.json). */

const HOME = "/home/person";
const root = resolve(import.meta.dir, "..");

const refused = (tool_name: string, tool_input: HookInput["tool_input"], environment: Record<string, string> = {}) =>
	refusal({ tool_name, tool_input, cwd: "/home/person/repository" }, HOME, environment) !== null;

describe("the guard of the person's app and Timber files", () => {
	test("refuses reading a file of the app or of Timber, wherever each system keeps it", () => {
		for (const file_path of [
			"/home/person/.config/timber-app/phone.json",
			"~/.config/timber-app/agent-keys.json",
			"../.config/timber/config.toml",
			"/home/person/.local/share/timber-app/dev/history",
			"/home/person/Library/Application Support/timber-app/slack-tokens.json",
		]) expect([file_path, refused("Read", { file_path })]).toEqual([file_path, true]);
		expect(refused("Read", { file_path: "/srv/config/timber-app/settings.json" }, { XDG_CONFIG_HOME: "/srv/config" })).toBe(true);
	});

	test("refuses a command that names those folders, however the home folder is written", () => {
		for (const command of [
			"cat ~/.config/timber-app/*.json",
			`cat "$HOME/.config/timber-app/phone.json"`,
			"cat ${XDG_CONFIG_HOME:-$HOME/.config}/timber-app/settings.json",
			"grep -r token $XDG_CONFIG_HOME/timber",
			"head /home/person/.config/timber*",
			`cat "$HOME/Library/Application Support/timber-app/settings.json"`,
			"cd ~/.config && cat timber-app/phone.json",
		]) expect([command, refused("Bash", { command })]).toEqual([command, true]);
	});

	test("refuses a search that starts in those folders or above them", () => {
		for (const path of ["~", "/home/person/.config", "/home/person/.config/timber-app"]) {
			expect([path, refused("Grep", { path })]).toEqual([path, true]);
		}
	});

	test("refuses a recursive search of a command that starts above those folders", () => {
		for (const command of [
			"grep -r token ~/.config",
			`grep -rnE "token|secret" "$HOME"`,
			"cd /tmp; rg key /home/person/.local/share",
			"egrep -R -e token ~/.config | head",
		]) expect([command, refused("Bash", { command })]).toEqual([command, true]);
		for (const command of [
			"grep -r token src",
			`grep -rn "/" src docs`,
			"grep token ~/.config/other/file",
			"rg wheel tests",
			"ls ~/.config | grep -i timber",
		]) expect([command, refused("Bash", { command })]).toEqual([command, false]);
	});

	test("refuses a command that only mentions such a path, a known limit: it matches words and parses no shell", () => {
		expect(refused("Bash", { command: `grep -rn "~/.config/timber-app" docs` })).toBe(true);
		expect(refused("Bash", { command: `git commit -m "Guard ~/.config/timber-app"` })).toBe(true);
	});

	test("lets the repository, a sandbox, and other work through", () => {
		expect(refused("Read", { file_path: "/home/person/timber-app-worktrees/GH-1/src/bun/settings.ts" })).toBe(false);
		expect(refused("Read", { file_path: "/tmp/timber-desktop-x/config/timber-app/settings.json" })).toBe(false);
		expect(refused("Grep", {})).toBe(false);
		expect(refused("Grep", { path: "src" })).toBe(false);
		for (const command of [
			"ls ~/.config",
			"cd ~/timber-app && git log HEAD~1",
			"timber new GH-1-thing",
			"grep -rn '.config/timber' docs",
			"cat ~/.config/timberline/notes",
		]) expect([command, refused("Bash", { command })]).toEqual([command, false]);
	});

	// Skipped on Windows: the hook does not know its places, so nothing below the home folder is refused there.
	test.skipIf(process.platform === "win32")("runs as the hook does: exit 2 with the reason to refuse, exit 0 to let through", () => {
		const run = (command: string) => Bun.spawnSync(["bun", "--no-env-file", join(root, "scripts/guard-app-files.ts")], {
			stdin: new TextEncoder().encode(JSON.stringify({ tool_name: "Bash", tool_input: { command }, cwd: root })),
		});
		const stopped = run("cat ~/.config/timber-app/phone.json");
		expect(stopped.exitCode).toBe(2);
		expect(stopped.stderr.toString()).toContain("Refused");
		expect(run("git status").exitCode).toBe(0);
	});

	test("the repository's settings run it before the tools that read", async () => {
		const settings = await Bun.file(join(root, ".claude/settings.json")).json();
		const [hook] = settings.hooks.PreToolUse;
		expect(hook.matcher).toBe("Read|Grep|Bash");
		expect(hook.hooks[0].command).toContain("scripts/guard-app-files.ts");
	});
});
