import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createStatusHookFiles } from "../src/bun/status-hook-files";
import type { AgentId } from "../src/shared/agent-registry";
import { STATUS_HOOK_SCRIPT, type StatusHookView } from "../src/shared/status-hooks";

/**
 * Status hooks in a temporary home folder, as Cursor CLI's `~/.cursor/hooks.json`.
 * Every other key and value must parse the same after a write, and reading
 * never writes. Skipped on Windows, where modes and links differ: not tried there.
 */
const posix = process.platform !== "win32";
const root = () => process.getuid?.() === 0;

/** A shared hooks file shaped as another tool writes one. The commands are made up. */
const SHARED = {
	hooks: {
		beforeSubmitPrompt: [{ command: "/bin/sh -c 'other-tool submit'", timeout: 10 }],
		stop: [{ command: "/bin/sh -c 'other-tool stop'", timeout: 10 }],
		preToolUse: [{ command: "/bin/sh -c 'other-tool tool'", timeout: 10 }],
	},
	version: 1,
	other: { kept: ["as", "is"] },
};

/** Every file in a folder, with its bytes, to check that reading changed nothing. */
const snapshotOf = (folder: string): Record<string, string> => Object.fromEntries(readdirSync(folder, { recursive: true, withFileTypes: true })
	.filter(entry => entry.isFile() || entry.isSymbolicLink())
	.map(entry => {
		const path = join(entry.parentPath, entry.name);
		return [path, entry.isSymbolicLink() ? "link" : `${statSync(path).mode}:${readFileSync(path, "utf8")}`];
	}));

describe.skipIf(!posix)("status hooks in a temporary home folder", () => {
	let home: string;
	let settings: string;
	let script: string;
	let file: string;
	let rows: { name: string; agent: AgentId | null }[];

	beforeEach(() => {
		home = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-hooks-")));
		settings = join(home, ".config", "timber-app");
		mkdirSync(settings, { recursive: true });
		script = join(settings, "status-hook");
		file = join(home, ".cursor", "hooks.json");
		mkdirSync(join(home, ".cursor"));
		rows = [{ name: "Claude Code", agent: "claude" }, { name: "Cursor CLI", agent: "cursor" }, { name: "Odd", agent: null }];
	});

	afterEach(() => {
		chmodSync(join(home, ".cursor"), 0o755);
		rmSync(home, { recursive: true, force: true });
	});

	const hooks = () => createStatusHookFiles({ home, scriptPath: script, savedPrograms: async () => rows });
	const cursorOf = (views: StatusHookView[]) => views.find(view => view.agent === "cursor")!.hook!;
	const own = (event: string) => ({ command: `'${script}' cursor ${event}`, timeout: 5 });
	const snapshot = (folder = home) => snapshotOf(folder);

	test("each saved row says how its agent reports; reading writes nothing", async () => {
		writeFileSync(file, JSON.stringify(SHARED));
		const before = snapshot();
		const views = await hooks().list();
		expect(views.map(view => [view.name, view.source, view.reports])).toEqual([
			["Claude Code", "osc-7501", ["working", "blocked", "done"]],
			["Cursor CLI", "hook", ["working", "done"]],
			["Odd", "none", []],
		]);
		expect(views[0]!.hook).toBeNull();
		const hook = cursorOf(views);
		expect(hook).toMatchObject({ agent: "cursor", agentName: "Cursor CLI", file: "~/.cursor/hooks.json", exists: true, state: { kind: "off" }, byHand: null, script: STATUS_HOOK_SCRIPT, scriptPath: "~/.config/timber-app/status-hook" });
		// The rest of the file, which can hold secrets, is never in the answer.
		expect(JSON.stringify(views)).not.toContain("other-tool");
		expect(snapshot()).toEqual(before);
	});

	test("turning on a new file makes it and the script, and removing deletes the file it made", async () => {
		rmSync(join(home, ".cursor"), { recursive: true });
		const files = hooks();
		const off = cursorOf(await files.list());
		expect(off).toMatchObject({ exists: false, state: { kind: "off" }, token: "missing" });
		const result = await files.install({ agent: "cursor", token: off.token });
		expect(result).toMatchObject({ outcome: "done", message: "The Cursor CLI status hook is on, in ~/.cursor/hooks.json." });
		expect(readFileSync(file, "utf8")).toBe(off.entries);
		expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ version: 1, hooks: { sessionStart: [own("sessionStart")], beforeSubmitPrompt: [own("beforeSubmitPrompt")], stop: [own("stop")] } });
		expect(statSync(file).mode & 0o777).toBe(0o644);
		expect(readFileSync(script, "utf8")).toBe(STATUS_HOOK_SCRIPT);
		expect(statSync(script).mode & 0o777).toBe(0o755);
		const on = cursorOf(result.hooks);
		expect(on.state).toEqual({ kind: "on" });
		const removed = await files.remove({ agent: "cursor", token: on.token });
		expect(removed).toMatchObject({ outcome: "done", message: "The Cursor CLI status hook is off, and ~/.cursor/hooks.json, left empty, was deleted." });
		expect(existsSync(file)).toBe(false);
		// The script stays, for another install of the app that may use it.
		expect(existsSync(script)).toBe(true);
		expect(readdirSync(join(home, ".cursor"))).toEqual([]);
	});

	test("in a shared file, only the app's entries come and go; every other key parses the same, and the mode stays", async () => {
		writeFileSync(file, JSON.stringify(SHARED, null, 4), { mode: 0o600 });
		chmodSync(file, 0o600);
		const files = hooks();
		const result = await files.install({ agent: "cursor", token: cursorOf(await files.list()).token });
		expect(result.outcome).toBe("done");
		const on = JSON.parse(readFileSync(file, "utf8"));
		expect(on.other).toEqual(SHARED.other);
		expect(on.version).toBe(1);
		expect(on.hooks.stop).toEqual([...SHARED.hooks.stop, own("stop")]);
		expect(on.hooks.preToolUse).toEqual(SHARED.hooks.preToolUse);
		expect(statSync(file).mode & 0o777).toBe(0o600);
		const removed = await files.remove({ agent: "cursor", token: cursorOf(result.hooks).token });
		expect(removed).toMatchObject({ outcome: "done", message: "The Cursor CLI status hook is off. The app's entries were taken out of ~/.cursor/hooks.json." });
		expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(SHARED);
		expect(statSync(file).mode & 0o777).toBe(0o600);
		// No temporary file or backup copy is left beside it.
		expect(readdirSync(join(home, ".cursor"))).toEqual(["hooks.json"]);
	});

	test("a file that changed after it was shown is not written", async () => {
		writeFileSync(file, JSON.stringify(SHARED));
		const files = hooks();
		const shown = cursorOf(await files.list());
		writeFileSync(file, JSON.stringify({ ...SHARED, added: true }));
		const result = await files.install({ agent: "cursor", token: shown.token });
		expect(result).toMatchObject({ outcome: "changed-since", message: "~/.cursor/hooks.json changed since it was shown. Nothing was written; look at it again." });
		expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ ...SHARED, added: true });
		expect(existsSync(script)).toBe(false);
	});

	test("only an agent a saved row runs, and only one with a hook", async () => {
		const files = hooks();
		const token = cursorOf(await files.list()).token;
		rows = [{ name: "Claude Code", agent: "claude" }];
		expect(await files.install({ agent: "cursor", token })).toMatchObject({ outcome: "refused", message: "No saved agent in Settings, Agents runs that agent. Nothing was written." });
		expect(await files.install({ agent: "claude", token })).toMatchObject({ outcome: "refused", message: "That agent has no status hook. Nothing was written." });
		expect(existsSync(file)).toBe(false);
	});

	test("GitHub Copilot CLI reports itself: no hook is offered, written, or removed, and another tool's hooks in ~/.copilot/hooks stay", async () => {
		mkdirSync(join(home, ".copilot", "hooks"), { recursive: true });
		writeFileSync(join(home, ".copilot", "hooks", "other-tool.json"), JSON.stringify({ version: 1, hooks: { agentStop: [{ type: "command", bash: "other-tool stop" }] } }));
		rows = [{ name: "GitHub Copilot CLI", agent: "copilot" }];
		const before = snapshot();
		const files = hooks();
		expect(await files.list()).toEqual([{ name: "GitHub Copilot CLI", agent: "copilot", source: "osc-7501", reports: ["working", "blocked", "done"], hook: null }]);
		for (const change of [files.install, files.remove]) {
			expect(await change({ agent: "copilot", token: "missing" })).toMatchObject({ outcome: "refused", message: "That agent has no status hook. Nothing was written." });
		}
		expect(snapshot()).toEqual(before);
	});

	test("Grok Build reports itself: its row offers no hook, and nothing of its own is read into the answer, written, or removed", async () => {
		mkdirSync(join(home, ".grok", "hooks"), { recursive: true });
		writeFileSync(join(home, ".grok", "config.toml"), "[ui]\nyolo = false\n");
		writeFileSync(join(home, ".grok", "hooks", "mine.json"), '{ "hooks": { "Stop": [] } }\n');
		rows = [{ name: "Cursor CLI", agent: "cursor" }, { name: "Grok Build", agent: "grok" }];
		const files = hooks();
		const before = snapshot();
		const views = await files.list();
		expect(views[1]).toEqual({ name: "Grok Build", agent: "grok", source: "osc-7501", reports: ["working", "blocked", "done"], hook: null });
		const { token } = cursorOf(views);
		expect(await files.install({ agent: "grok", token })).toMatchObject({ outcome: "refused", message: "That agent has no status hook. Nothing was written." });
		expect(await files.remove({ agent: "grok", token })).toMatchObject({ outcome: "refused", message: "That agent has no status hook. Nothing was written." });
		expect(snapshot()).toEqual(before);
	});

	test("a link is never written: its entries are added by hand, and Turn on only puts the script in place", async () => {
		const target = join(home, "dotfiles", "hooks.json");
		mkdirSync(join(home, "dotfiles"));
		writeFileSync(target, JSON.stringify(SHARED));
		symlinkSync(target, file);
		const files = hooks();
		const off = cursorOf(await files.list());
		expect(off.byHand).toBe(`~/.cursor/hooks.json is a link to ${target}, so the app does not write it: it may be in a repository.`);
		expect(off.state).toEqual({ kind: "off" });
		const result = await files.install({ agent: "cursor", token: off.token });
		expect(result).toMatchObject({ outcome: "done", message: "The script is in place at ~/.config/timber-app/status-hook. Add the entries to ~/.cursor/hooks.json by hand." });
		expect(lstatSync(file).isSymbolicLink()).toBe(true);
		expect(JSON.parse(readFileSync(target, "utf8"))).toEqual(SHARED);
		expect(readFileSync(script, "utf8")).toBe(STATUS_HOOK_SCRIPT);
		// Pasted by hand, it reads as on; Remove is by hand too.
		const pasted = { ...SHARED, hooks: { ...SHARED.hooks, sessionStart: [own("sessionStart")], beforeSubmitPrompt: [...SHARED.hooks.beforeSubmitPrompt, own("beforeSubmitPrompt")], stop: [...SHARED.hooks.stop, own("stop")] } };
		writeFileSync(target, JSON.stringify(pasted));
		const on = cursorOf(await files.list());
		expect(on.state).toEqual({ kind: "on" });
		expect(await files.remove({ agent: "cursor", token: on.token })).toMatchObject({ outcome: "refused" });
		expect(JSON.parse(readFileSync(target, "utf8"))).toEqual(pasted);
	});

	test("a folder on the way that is a link, as stow makes, is never written in", async () => {
		const dotfiles = join(home, "dotfiles", "cursor");
		mkdirSync(dotfiles, { recursive: true });
		rmSync(join(home, ".cursor"), { recursive: true });
		symlinkSync(dotfiles, join(home, ".cursor"));
		const files = hooks();
		const off = cursorOf(await files.list());
		expect(off.byHand).toBe(`~/.cursor is a link to ${dotfiles}, so the app does not write in it: it may be in a repository.`);
		await files.install({ agent: "cursor", token: off.token });
		expect(readdirSync(dotfiles)).toEqual([]);
		writeFileSync(join(dotfiles, "hooks.json"), JSON.stringify(SHARED));
		expect(cursorOf(await files.list()).byHand).toBe(`~/.cursor is a link to ${dotfiles}, so the app does not write in it: it may be in a repository.`);
		rmSync(join(home, ".cursor"));
		mkdirSync(join(home, ".cursor"));
	});

	test("a home folder reached through a link is still the home folder", async () => {
		const linkedHome = join(home, "..", `${home.split("/").at(-1)}-link`);
		symlinkSync(home, linkedHome);
		try {
			const files = createStatusHookFiles({ home: linkedHome, scriptPath: script, savedPrograms: async () => rows });
			expect(cursorOf(await files.list()).byHand).toBeNull();
		} finally {
			rmSync(linkedHome);
		}
	});

	test("a stale view removes nothing", async () => {
		const files = hooks();
		const on = cursorOf((await files.install({ agent: "cursor", token: "missing" })).hooks);
		writeFileSync(file, readFileSync(file, "utf8").replace("\n}", ', "mine": true\n}'));
		const after = readFileSync(file, "utf8");
		expect(await files.remove({ agent: "cursor", token: on.token })).toMatchObject({ outcome: "changed-since" });
		expect(readFileSync(file, "utf8")).toBe(after);
	});

	test("on Windows nothing is offered or written", async () => {
		const files = createStatusHookFiles({ home, scriptPath: script, savedPrograms: async () => rows, platform: "win32" });
		const views = await files.list();
		expect(views.find(view => view.agent === "cursor")).toMatchObject({ source: "hook", hook: null });
		expect(await files.install({ agent: "cursor", token: "missing" })).toMatchObject({ outcome: "refused", message: "Status hooks are not built for Windows yet. Nothing was written." });
		expect(existsSync(file)).toBe(false);
		expect(existsSync(script)).toBe(false);
	});

	test("a file with comments is never written", async () => {
		writeFileSync(file, '{\n  // mine\n  "version": 1,\n  "hooks": {}\n}\n');
		const files = hooks();
		const off = cursorOf(await files.list());
		expect(off.byHand).toBe("~/.cursor/hooks.json holds comments, which the app would drop if it wrote the file.");
		await files.install({ agent: "cursor", token: off.token });
		expect(readFileSync(file, "utf8")).toBe('{\n  // mine\n  "version": 1,\n  "hooks": {}\n}\n');
		// Remove asked for directly writes nothing either.
		expect((await files.remove({ agent: "cursor", token: off.token })).outcome).toBe("refused");
		expect(readFileSync(file, "utf8")).toBe('{\n  // mine\n  "version": 1,\n  "hooks": {}\n}\n');
	});

	test.skipIf(root())("a file or folder that cannot be written is added to by hand", async () => {
		writeFileSync(file, JSON.stringify(SHARED));
		chmodSync(file, 0o444);
		expect(cursorOf(await hooks().list()).byHand).toBe("~/.cursor/hooks.json cannot be written, so the app does not change it.");
		rmSync(file);
		chmodSync(join(home, ".cursor"), 0o555);
		expect(cursorOf(await hooks().list()).byHand).toBe("~/.cursor cannot be written, so the app does not make the file.");
	});

	test("a missing script is broken, a script not as the app writes it is changed, and neither is rewritten", async () => {
		const files = hooks();
		const on = cursorOf((await files.install({ agent: "cursor", token: "missing" })).hooks);
		expect(on.state).toEqual({ kind: "on" });
		rmSync(script);
		expect(cursorOf(await files.list()).state).toEqual({ kind: "broken", reason: "The script its entries run, ~/.config/timber-app/status-hook, is missing." });
		writeFileSync(script, STATUS_HOOK_SCRIPT, { mode: 0o644 });
		chmodSync(script, 0o644);
		expect(cursorOf(await files.list()).state).toEqual({ kind: "broken", reason: "The script its entries run, ~/.config/timber-app/status-hook, cannot be read or run." });
		writeFileSync(script, "#!/bin/sh\necho changed\n");
		const changed = cursorOf(await files.list());
		expect(changed.state).toEqual({ kind: "changed", reason: "The script its entries run, ~/.config/timber-app/status-hook, is not as the app writes it.", script: true });
		expect(readFileSync(script, "utf8")).toBe("#!/bin/sh\necho changed\n");
		// Remove still takes the entries out.
		expect((await files.remove({ agent: "cursor", token: changed.token })).outcome).toBe("done");
		expect(existsSync(file)).toBe(false);
		// And Turn on does not replace the script.
		expect(await files.install({ agent: "cursor", token: "missing" })).toMatchObject({ outcome: "refused", message: "~/.config/timber-app/status-hook is there but not as the app writes it, so the app does not replace it. Nothing was written." });
	});

	test("changed or broken entries are shown, not rewritten", async () => {
		writeFileSync(file, JSON.stringify({ version: 1, hooks: { stop: [{ ...own("stop"), timeout: 30 }] } }));
		writeFileSync(script, STATUS_HOOK_SCRIPT, { mode: 0o755 });
		const files = hooks();
		const changed = cursorOf(await files.list());
		expect(changed.state.kind).toBe("changed");
		expect(changed.present).toEqual([`"stop": ${JSON.stringify({ ...own("stop"), timeout: 30 })}`]);
		expect(await files.install({ agent: "cursor", token: changed.token })).toMatchObject({ outcome: "refused", message: "The Cursor CLI status hook is not off. Nothing was written." });
		writeFileSync(file, "{ not json");
		const broken = cursorOf(await files.list());
		expect(broken.state).toEqual({ kind: "broken", reason: "It is not valid JSON." });
		expect((await files.remove({ agent: "cursor", token: broken.token })).outcome).toBe("refused");
		expect(readFileSync(file, "utf8")).toBe("{ not json");
	});
});

describe.skipIf(!posix)("the entries an earlier version left in Gemini CLI's settings, in a temporary home folder (issue 1061)", () => {
	let home: string;
	let script: string;
	let file: string;
	// A saved row of Gemini CLI is now a custom command, with no agent: the entries are found whatever the rows run.
	const rows = [{ name: "Gemini CLI", agent: null }, { name: "Cursor CLI", agent: "cursor" as const }];

	/** Settings as a person keeps them, with another tool's hooks and Gemini's own hook settings. The commands are made up. */
	const SETTINGS = {
		security: { auth: { selectedType: "oauth-personal" } },
		hooks: {
			disabled: ["other-tool-log"],
			BeforeAgent: [{ hooks: [{ type: "command", name: "other-tool-log", command: "other-tool log" }] }],
			AfterAgent: [{ matcher: "*", hooks: [{ type: "command", command: "other-tool done", timeout: 1000 }] }],
		},
		mcpServers: { tool: { command: "other-tool", args: ["serve"] } },
	};
	/** A definition as an earlier version of the app wrote it. */
	const own = (event: string, matcher?: string) => ({
		...(matcher === undefined ? {} : { matcher }),
		hooks: [{ type: "command", name: "timber-app-status", command: `'${script}' gemini ${event} 2>/dev/null || true`, timeout: 5000 }],
	});
	const withOwn = () => ({
		...SETTINGS,
		hooks: {
			...SETTINGS.hooks,
			SessionStart: [own("SessionStart")], BeforeAgent: [...SETTINGS.hooks.BeforeAgent, own("BeforeAgent")], Notification: [own("Notification", "ToolPermission")],
			AfterTool: [own("AfterTool")], AfterAgent: [...SETTINGS.hooks.AfterAgent, own("AfterAgent")],
		},
	});

	beforeEach(() => {
		home = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-gemini-hooks-")));
		mkdirSync(join(home, ".config", "timber-app"), { recursive: true });
		script = join(home, ".config", "timber-app", "status-hook");
		writeFileSync(script, STATUS_HOOK_SCRIPT, { mode: 0o755 });
		file = join(home, ".gemini", "settings.json");
		mkdirSync(join(home, ".gemini"));
	});
	afterEach(() => rmSync(home, { recursive: true, force: true }));

	const hooks = (platform: NodeJS.Platform = "linux") => createStatusHookFiles({ home, scriptPath: script, savedPrograms: async () => rows, platform });

	test("no row of Gemini CLI offers a hook now, and reading writes nothing", async () => {
		writeFileSync(file, JSON.stringify(withOwn(), null, 2));
		const before = snapshotOf(home);
		const views = await hooks().list();
		expect(views.map(view => [view.name, view.agent, view.source, view.hook])).toEqual([["Gemini CLI", null, "none", null], ["Cursor CLI", "cursor", "hook", expect.anything()]]);
		const retired = await hooks().retired();
		expect(retired).toMatchObject({ file: "~/.gemini/settings.json", byHand: null });
		expect(retired!.present).toHaveLength(5);
		// The rest of the file, which can hold secrets, is never in the answer.
		expect(JSON.stringify(retired)).not.toContain("other-tool");
		expect(JSON.stringify(retired)).not.toContain("oauth-personal");
		expect(snapshotOf(home)).toEqual(before);
	});

	test("Remove takes out only the app's entries, once: every other key parses the same, the mode stays, and the script stays", async () => {
		writeFileSync(file, JSON.stringify(withOwn(), null, 2), { mode: 0o600 });
		chmodSync(file, 0o600);
		const files = hooks();
		const shown = (await files.retired())!;
		const result = await files.removeRetired({ token: shown.token });
		expect(result).toEqual({ outcome: "done", message: "The app's Gemini CLI entries were taken out of ~/.gemini/settings.json.", retired: null });
		expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(SETTINGS);
		expect(statSync(file).mode & 0o777).toBe(0o600);
		expect(readdirSync(join(home, ".gemini"))).toEqual(["settings.json"]);
		// Cursor's hook runs the same script.
		expect(readFileSync(script, "utf8")).toBe(STATUS_HOOK_SCRIPT);
		// Once: nothing is left to offer, and a second Remove writes nothing.
		const after = readFileSync(file, "utf8");
		expect(await files.retired()).toBeNull();
		expect(await files.removeRetired({ token: shown.token })).toMatchObject({ outcome: "refused", retired: null });
		expect(readFileSync(file, "utf8")).toBe(after);
	});

	test("a file that held only the app's entries is deleted; its folder stays", async () => {
		writeFileSync(file, JSON.stringify({ hooks: { SessionStart: [own("SessionStart")], AfterAgent: [own("AfterAgent")] } }));
		const files = hooks();
		const result = await files.removeRetired({ token: (await files.retired())!.token });
		expect(result).toMatchObject({ outcome: "done", message: "The app's Gemini CLI entries were taken out, and ~/.gemini/settings.json, left empty, was deleted." });
		expect(existsSync(file)).toBe(false);
		expect(existsSync(join(home, ".gemini"))).toBe(true);
	});

	test("Antigravity CLI's files under ~/.gemini/antigravity-cli are never read into the answer or changed", async () => {
		const antigravity = join(home, ".gemini", "antigravity-cli");
		mkdirSync(join(antigravity, "conversations"), { recursive: true });
		writeFileSync(join(antigravity, "settings.json"), JSON.stringify({ hooks: { AfterAgent: [own("AfterAgent")] } }));
		writeFileSync(join(antigravity, "conversations", "one.json"), "{\"secret\":\"kept\"}");
		writeFileSync(file, JSON.stringify(withOwn()));
		const before = snapshotOf(antigravity);
		const files = hooks();
		const shown = (await files.retired())!;
		expect(JSON.stringify(shown)).not.toContain("antigravity");
		expect((await files.removeRetired({ token: shown.token })).outcome).toBe("done");
		expect(snapshotOf(antigravity)).toEqual(before);
	});

	test("with no file, or none of the app's entries, nothing is offered", async () => {
		expect(await hooks().retired()).toBeNull();
		writeFileSync(file, JSON.stringify(SETTINGS));
		expect(await hooks().retired()).toBeNull();
		expect(await hooks().removeRetired({ token: "missing" })).toMatchObject({ outcome: "refused", retired: null });
		expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(SETTINGS);
	});

	test("a file that changed after it was shown is not written", async () => {
		writeFileSync(file, JSON.stringify(withOwn()));
		const files = hooks();
		const shown = (await files.retired())!;
		writeFileSync(file, JSON.stringify({ ...withOwn(), added: true }));
		expect(await files.removeRetired({ token: shown.token })).toMatchObject({ outcome: "changed-since", message: "~/.gemini/settings.json changed since it was shown. Nothing was written; look at it again." });
		expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ ...withOwn(), added: true });
	});

	test("settings with comments, or a link, are never written: the entries are shown to take out by hand", async () => {
		const text = `{\n  // mine\n  "hooks": ${JSON.stringify({ AfterAgent: [own("AfterAgent")] })}\n}\n`;
		writeFileSync(file, text);
		const files = hooks();
		const shown = (await files.retired())!;
		expect(shown).toMatchObject({ byHand: "~/.gemini/settings.json holds comments, which the app would drop if it wrote the file." });
		expect(shown.present).toHaveLength(1);
		expect((await files.removeRetired({ token: shown.token })).outcome).toBe("refused");
		expect(readFileSync(file, "utf8")).toBe(text);

		const elsewhere = join(home, "dotfiles-settings.json");
		writeFileSync(elsewhere, JSON.stringify(withOwn()));
		rmSync(file);
		symlinkSync(elsewhere, file);
		const linked = (await files.retired())!;
		expect(linked.byHand).toContain("is a link to");
		expect((await files.removeRetired({ token: linked.token })).outcome).toBe("refused");
		expect(JSON.parse(readFileSync(elsewhere, "utf8"))).toEqual(withOwn());
	});

	test("on Windows nothing is offered or written", async () => {
		writeFileSync(file, JSON.stringify(withOwn()));
		expect(await hooks("win32").retired()).toBeNull();
		expect((await hooks("win32").removeRetired({ token: "x" })).outcome).toBe("refused");
	});
});
