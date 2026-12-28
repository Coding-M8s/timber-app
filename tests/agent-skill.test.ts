import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAgentSkill } from "../src/bun/agent-skill";
import type { AgentSetting } from "../src/shared/agent";
import { agentSkillCommand, claudeSkillFolders, lacksSkills, readAgentSkillStatus, saidLines } from "../src/shared/agent-skill";
import type { TimberStatus } from "../src/shared/model";
import { REAL_TIMBER_TIMEOUT_MS, realTimber } from "./support/timber";

/** What Timber 0.5.0 printed for `timber skills status --global --json` in an empty home folder, with the home folder written `/home/you`. */
const RECORDED_STATUS = JSON.stringify({
	schemaVersion: 1, timberVersion: "0.5.0", scope: "global", root: "/home/you",
	targets: [
		{ id: "shared", agents: ["codex", "copilot", "grok", "amp", "opencode", "qwen", "pi"], path: "/home/you/.agents/skills/timber/SKILL.md", detected: true, state: "missing", installed: false, current: false },
		{ id: "claude", agents: ["claude"], path: "/home/you/.claude/skills/timber/SKILL.md", detected: false, state: "missing", installed: false, current: false },
	],
});

describe("reading what timber skills status --json says", () => {
	test("reads the documented shape, keeping only what the app uses", () => {
		const reading = readAgentSkillStatus(RECORDED_STATUS);
		expect(reading).toEqual({
			ok: true,
			value: {
				timberVersion: "0.5.0",
				targets: [
					{ id: "shared", agents: ["codex", "copilot", "grok", "amp", "opencode", "qwen", "pi"], path: "/home/you/.agents/skills/timber/SKILL.md", detected: true, state: "missing" },
					{ id: "claude", agents: ["claude"], path: "/home/you/.claude/skills/timber/SKILL.md", detected: false, state: "missing" },
				],
				configFolders: [],
			},
		});
	});

	test("refuses anything else whole", () => {
		const parsed = JSON.parse(RECORDED_STATUS);
		for (const text of [
			"not json",
			"[]",
			JSON.stringify({ ...parsed, schemaVersion: 2 }),
			JSON.stringify({ ...parsed, timberVersion: "" }),
			JSON.stringify({ ...parsed, targets: [{ ...parsed.targets[0], state: "unknown" }] }),
			JSON.stringify({ ...parsed, targets: [{ ...parsed.targets[0], agents: [1] }] }),
			JSON.stringify({ ...parsed, targets: [{ ...parsed.targets[0], detected: "yes" }] }),
		]) {
			expect(readAgentSkillStatus(text).ok).toBe(false);
		}
	});

	test("a Timber without skills is known by its refusal, in either case, and by nothing else", () => {
		// Timber 0.3.0 prints this, exactly.
		expect(lacksSkills("Error: unknown command 'skills'\n")).toBe(true);
		expect(lacksSkills("error: unknown command 'skills'\n")).toBe(true);
		expect(lacksSkills("Error: unknown command 'status'\n")).toBe(false);
		expect(lacksSkills("could not read home folder\n")).toBe(false);
	});

	test("the commands shown are the ones run, never with --force", () => {
		expect(agentSkillCommand("install")).toBe("timber skills install --global");
		expect(agentSkillCommand("remove")).toBe("timber skills remove --global");
		expect(saidLines("Wrote /a\n\n  Up to date: /b  \r\n")).toEqual(["Wrote /a", "Up to date: /b"]);
	});

	test("each Claude Code Config folder adds a line, with CLAUDE_CONFIG_DIR shown before it", () => {
		expect(agentSkillCommand("install", ["/home/you/.claude-personal", "/home/you/my claude"])).toBe([
			"timber skills install --global",
			"CLAUDE_CONFIG_DIR=/home/you/.claude-personal timber skills install --global",
			"CLAUDE_CONFIG_DIR='/home/you/my claude' timber skills install --global",
		].join("\n"));
		expect(agentSkillCommand("remove", [])).toBe("timber skills remove --global");
	});
});

describe("the Claude Code folders the skill goes to (issue 776)", () => {
	const home = "/home/you";
	const folders = (agents: AgentSetting[], fallback = "/home/you/.claude") => claudeSkillFolders(agents, home, fallback);

	test("rows without a Config folder, and rows of other agents, add none", () => {
		expect(folders([])).toEqual([]);
		expect(folders([
			{ name: "Claude Code", command: "claude" },
			{ name: "Codex", command: "codex", configFolder: "~/.codex-work" },
			{ name: "Script", command: "my-script", configFolder: "~/.claude-work" },
		])).toEqual([]);
	});

	test("on Windows, ~/.claude is the app's own folder, so it makes no second run (issue 1386)", () => {
		const windowsHome = "C:\\Users\\you";
		expect(claudeSkillFolders([{ name: "Claude Code", command: "claude", configFolder: "~/.claude" }], windowsHome, "C:\\Users\\you\\.claude")).toEqual([]);
	});

	test("a Claude Code row's folder, picked or detected, through env or not, with ~/ as the home folder", () => {
		expect(folders([
			{ name: "Personal", command: "claude-personal", agent: "claude", configFolder: "~/.claude-personal" },
			{ name: "Work", command: "env FOO=1 claude", configFolder: "/srv/claude-work" },
		])).toEqual(["/home/you/.claude-personal", "/srv/claude-work"]);
	});

	test("rows sharing a folder, or using the app's own, add it once or not at all", () => {
		expect(folders([
			{ name: "One", command: "claude", configFolder: "~/.claude-personal" },
			{ name: "Two", command: "claude --verbose", configFolder: "/home/you/.claude-personal/" },
			{ name: "Default", command: "claude", configFolder: "~/.claude" },
			{ name: "Default too", command: "claude", configFolder: "/elsewhere" },
		], "/elsewhere/")).toEqual(["/home/you/.claude-personal", "/home/you/.claude"]);
	});

	test("a command's own CLAUDE_CONFIG_DIR wins over the field, as it does when the agent runs, and only a full path counts", () => {
		expect(folders([{ name: "Env", command: "env CLAUDE_CONFIG_DIR=/srv/claude claude", configFolder: "~/.ignored" }])).toEqual(["/srv/claude"]);
		expect(folders([{ name: "Relative", command: "env CLAUDE_CONFIG_DIR=claude-dir claude", configFolder: "~/.ignored" }])).toEqual([]);
	});
});

describe.skipIf(process.platform === "win32")("the main process side, with a stand-in Timber", () => {
	let root: string;

	beforeEach(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-agent-skill-")));
	});
	afterEach(() => rmSync(root, { recursive: true, force: true }));

	interface Answers { status: string; statusError?: string; statusCode?: number; changeText?: string; changeError?: string; changeCode?: number }

	/**
	 * A Timber that records its arguments, folder, and `CLAUDE_CONFIG_DIR`,
	 * then answers `status` with `status` and anything else with `changeText`
	 * on stdout and `changeError` on stderr. `@CLAUDE@` in either is Claude
	 * Code's folder, as Timber reads it. A run with `CLAUDE_CONFIG_DIR` set
	 * answers with `folder`'s answers where given.
	 */
	function standIn(answers: Answers & { folder?: Partial<Answers> }): TimberStatus {
		const folder = join(root, "bin");
		mkdirSync(folder, { recursive: true });
		const write = (name: string, text: string) => writeFileSync(join(folder, name), text);
		const own = { ...answers, ...answers.folder };
		for (const [suffix, one] of [["", answers], ["-folder", own]] as const) {
			write(`status${suffix}`, one.status);
			write(`status-error${suffix}`, one.statusError ?? "");
			write(`status-code${suffix}`, String(one.statusCode ?? 0));
			write(`change${suffix}`, one.changeText ?? "");
			write(`change-error${suffix}`, one.changeError ?? "");
			write(`change-code${suffix}`, String(one.changeCode ?? 0));
		}
		const path = join(folder, "timber");
		writeFileSync(path, [
			"#!/bin/sh",
			'here="$(dirname "$0")"',
			'printf \'%s\\n\' "$*" >> "$here/arguments"',
			'printf \'%s\\n\' "${CLAUDE_CONFIG_DIR-}" >> "$here/folders"',
			'pwd > "$here/cwd"',
			'claude="${CLAUDE_CONFIG_DIR:-/home/you/.claude}"',
			'if [ -n "${CLAUDE_CONFIG_DIR-}" ]; then s=-folder; else s=; fi',
			'if [ "$2" = status ]; then sed "s#@CLAUDE@#$claude#g" "$here/status$s"; cat "$here/status-error$s" >&2; exit "$(cat "$here/status-code$s")"; fi',
			'sed "s#@CLAUDE@#$claude#g" "$here/change$s"; cat "$here/change-error$s" >&2; exit "$(cat "$here/change-code$s")"',
			"",
		].join("\n"));
		chmodSync(path, 0o755);
		return { state: "ready", source: "bundled", path, version: "0.5.7" };
	}
	const ran = () => readFileSync(join(root, "bin", "arguments"), "utf8").trim().split("\n");
	const ranIn = () => readFileSync(join(root, "bin", "folders"), "utf8").split("\n").slice(0, -1);

	test("reads the status in the home folder it is given, and changes nothing", async () => {
		const timber = standIn({ status: RECORDED_STATUS });
		const view = await createAgentSkill({ timber: async () => timber, folder: root }).read();
		expect(view).toMatchObject({ kind: "status", status: { timberVersion: "0.5.0" } });
		expect(ran()).toEqual(["skills status --global --json"]);
		expect(readFileSync(join(root, "bin", "cwd"), "utf8").trim()).toBe(root);
	});

	test("a Timber without skills, or none ready, is unsupported and says nothing", async () => {
		const old = standIn({ status: "", statusError: "Error: unknown command 'skills'\n", statusCode: 1 });
		expect(await createAgentSkill({ timber: async () => old, folder: root }).read()).toEqual({ kind: "unsupported" });
		expect(await createAgentSkill({ timber: async () => ({ state: "not-found", source: "bundled", path: null }), folder: root }).read()).toEqual({ kind: "unsupported" });
		expect(await createAgentSkill({ timber: async () => Promise.reject(new Error("no")), folder: root }).read()).toEqual({ kind: "unsupported" });
	});

	test("any other refusal, or an answer it cannot read, is shown with the command", async () => {
		const failing = standIn({ status: "", statusError: "Error: could not read the home folder\n", statusCode: 1 });
		expect(await createAgentSkill({ timber: async () => failing, folder: root }).read()).toEqual({
			kind: "failed", failure: { command: "timber skills status --global --json", diagnostic: "could not read the home folder", output: null },
		});
		const garbled = standIn({ status: "{" });
		expect(await createAgentSkill({ timber: async () => garbled, folder: root }).read()).toMatchObject({ kind: "failed", failure: { command: "timber skills status --global --json" } });
	});

	test("install runs the command shown, says what Timber said, and reads the status again", async () => {
		const timber = standIn({ status: RECORDED_STATUS, changeText: "Wrote /home/you/.agents/skills/timber/SKILL.md\n", changeError: "Left alone: /home/you/.claude/skills/timber/SKILL.md was edited.\n" });
		const result = await createAgentSkill({ timber: async () => timber, folder: root }).change("install");
		expect(result).toMatchObject({
			outcome: "done", command: "timber skills install --global", failure: null, view: { kind: "status" },
			said: ["Wrote /home/you/.agents/skills/timber/SKILL.md", "Left alone: /home/you/.claude/skills/timber/SKILL.md was edited."],
		});
		expect(ran()).toEqual(["skills install --global", "skills status --global --json"]);
	});

	test("a remove that fails says why, and the status is still read again", async () => {
		const timber = standIn({ status: RECORDED_STATUS, changeError: "Left alone: /x was edited or is not Timber's stub. Rerun with --force to remove it.\n", changeCode: 1 });
		const result = await createAgentSkill({ timber: async () => timber, folder: root }).change("remove");
		expect(result).toMatchObject({
			outcome: "failed", command: "timber skills remove --global", said: [], view: { kind: "status" },
			failure: { command: "timber skills remove --global", diagnostic: "Left alone: /x was edited or is not Timber's stub. Rerun with --force to remove it." },
		});
		expect(ran()).toEqual(["skills remove --global", "skills status --global --json"]);
	});

	/** What Timber prints for status, with Claude Code's target in the folder it reads. */
	const STATUS = JSON.stringify({ ...JSON.parse(RECORDED_STATUS), targets: JSON.parse(RECORDED_STATUS).targets.map((target: { id: string }) => target.id === "claude" ? { ...target, path: "@CLAUDE@/skills/timber/SKILL.md", detected: true } : target) });
	/** The app's environment, with no Claude Code folder of its own and the home folder `/home/you`. */
	const environment = { ...process.env, HOME: "/home/you", CLAUDE_CONFIG_DIR: undefined, XDG_CONFIG_HOME: undefined };
	const ROWS: AgentSetting[] = [
		{ name: "Claude Code", command: "claude" },
		{ name: "Personal", command: "claude-personal", agent: "claude", configFolder: "~/.claude-personal" },
		{ name: "Personal again", command: "claude --verbose", configFolder: "/home/you/.claude-personal" },
		{ name: "Codex work", command: "codex", configFolder: "~/.codex-work" },
	];
	const skillOf = (timber: TimberStatus, agents: AgentSetting[]) => createAgentSkill({ timber: async () => timber, agents: async () => agents, environment, folder: root });

	test("with no row naming a Config folder, Timber runs once with the app's own environment", async () => {
		const timber = standIn({ status: STATUS });
		const view = await skillOf(timber, [ROWS[0]!, ROWS[3]!]).read();
		expect(ran()).toEqual(["skills status --global --json"]);
		expect(ranIn()).toEqual([""]);
		expect(view).toMatchObject({ kind: "status", status: { configFolders: [], targets: [{ id: "shared" }, { id: "claude", path: "/home/you/.claude/skills/timber/SKILL.md" }] } });
		if (view.kind !== "status") throw new Error("Not read");
		expect(view.status.targets.some(target => target.configFolder !== undefined)).toBe(false);
	});

	test("rows sharing a Config folder make one more run, with CLAUDE_CONFIG_DIR set to it, and its target gets a line", async () => {
		const timber = standIn({ status: STATUS });
		const view = await skillOf(timber, ROWS).read();
		expect(ran()).toEqual(["skills status --global --json", "skills status --global --json"]);
		expect(ranIn()).toEqual(["", "/home/you/.claude-personal"]);
		expect(view).toEqual({
			kind: "status",
			status: {
				timberVersion: "0.5.0",
				configFolders: ["/home/you/.claude-personal"],
				targets: [
					expect.objectContaining({ id: "shared", path: "/home/you/.agents/skills/timber/SKILL.md" }),
					expect.objectContaining({ id: "claude", path: "/home/you/.claude/skills/timber/SKILL.md" }),
					expect.objectContaining({ id: "claude", path: "/home/you/.claude-personal/skills/timber/SKILL.md", configFolder: "/home/you/.claude-personal" }),
				],
			},
		});
	});

	test("a folder's status that cannot be read is the answer, with the folder in its command", async () => {
		const timber = standIn({ status: STATUS, folder: { status: "", statusError: "Error: permission denied\n", statusCode: 1 } });
		expect(await skillOf(timber, ROWS).read()).toEqual({
			kind: "failed", failure: { command: "CLAUDE_CONFIG_DIR=/home/you/.claude-personal timber skills status --global --json", diagnostic: "permission denied", output: null },
		});
	});

	test("install runs once per folder, shows every command, and leaves out a folder run's lines about the shared stub", async () => {
		const timber = standIn({
			status: STATUS,
			changeText: "Wrote /home/you/.agents/skills/timber/SKILL.md\nWrote @CLAUDE@/skills/timber/SKILL.md\n",
			folder: { changeText: "Up to date: /home/you/.agents/skills/timber/SKILL.md\nWrote @CLAUDE@/skills/timber/SKILL.md\n" },
		});
		const result = await skillOf(timber, ROWS).change("install");
		expect(result).toMatchObject({
			outcome: "done", failure: null,
			command: "timber skills install --global\nCLAUDE_CONFIG_DIR=/home/you/.claude-personal timber skills install --global",
			said: ["Wrote /home/you/.agents/skills/timber/SKILL.md", "Wrote /home/you/.claude/skills/timber/SKILL.md", "Wrote /home/you/.claude-personal/skills/timber/SKILL.md"],
		});
		expect(ran()).toEqual(["skills install --global", "skills install --global", "skills status --global --json", "skills status --global --json"]);
		expect(ranIn()).toEqual(["", "/home/you/.claude-personal", "", "/home/you/.claude-personal"]);
	});

	test("a remove that leaves an edited shared stub goes on to every folder, and says the first failure", async () => {
		const edited = "Left alone: /home/you/.agents/skills/timber/SKILL.md was edited or is not Timber's stub. Rerun with --force to remove it.\n";
		const timber = standIn({ status: STATUS, changeText: "Removed @CLAUDE@/skills/timber/SKILL.md\n", changeError: edited, changeCode: 1 });
		const result = await skillOf(timber, ROWS).change("remove");
		expect(result).toMatchObject({
			outcome: "failed",
			said: ["Removed /home/you/.claude/skills/timber/SKILL.md", "Removed /home/you/.claude-personal/skills/timber/SKILL.md"],
			failure: { command: "timber skills remove --global", diagnostic: edited.trim() },
		});
		expect(ran()).toEqual(["skills remove --global", "skills remove --global", "skills status --global --json", "skills status --global --json"]);
	});

	test("Install runs the folders of the reading shown, not rows saved since, and reads again with the rows as saved now", async () => {
		const timber = standIn({ status: STATUS });
		let agents: AgentSetting[] = [ROWS[0]!];
		const skill = createAgentSkill({ timber: async () => timber, agents: async () => agents, environment, folder: root });
		expect(await skill.read()).toMatchObject({ status: { configFolders: [] } });
		agents = ROWS;
		const result = await skill.change("install");
		expect(result.command).toBe("timber skills install --global");
		expect(ranIn()).toEqual(["", "", "", "/home/you/.claude-personal"]);
		expect(result.view).toMatchObject({ status: { configFolders: ["/home/you/.claude-personal"] } });
	});

	test("a folder whose run adds no target of its own is still listed, so its command is shown", async () => {
		const timber = standIn({ status: RECORDED_STATUS });
		expect(await skillOf(timber, ROWS).read()).toMatchObject({ status: { configFolders: ["/home/you/.claude-personal"], targets: [{ id: "shared" }, { id: "claude" }] } });
	});

	test("a folder run's own lines stay when its path only ends with one of the first run's", async () => {
		const timber = standIn({
			status: STATUS,
			changeText: "Wrote @CLAUDE@/skills/timber/SKILL.md\n",
			folder: { changeText: "Up to date: /home/you/.claude/skills/timber/SKILL.md\nWrote /mnt/home/you/.claude/skills/timber/SKILL.md\n" },
		});
		const result = await skillOf(timber, ROWS).change("install");
		expect(result.said).toEqual(["Wrote /home/you/.claude/skills/timber/SKILL.md", "Wrote /mnt/home/you/.claude/skills/timber/SKILL.md"]);
	});

	test("an action it does not know runs nothing", async () => {
		const timber = standIn({ status: RECORDED_STATUS });
		const result = await createAgentSkill({ timber: async () => timber, folder: root }).change("force" as "install");
		expect(result.outcome).toBe("failed");
		expect(ran()).toEqual(["skills status --global --json"]);
	});
});

/** Whether the Timber on this machine has `skills`: 0.5.0 or later. */
function hasSkills(path: string | null): boolean {
	if (path === null) return false;
	const run = Bun.spawnSync([path, "skills", "status", "--global", "--json"], { stdout: "pipe", stderr: "pipe", env: { ...process.env, HOME: tmpdir() } });
	return run.exitCode === 0;
}

describe.skipIf(!hasSkills(realTimber))("with the real Timber", () => {
	let home: string;

	beforeEach(() => {
		home = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-agent-skill-home-")));
		mkdirSync(join(home, ".claude"));
	});
	afterEach(() => rmSync(home, { recursive: true, force: true }));

	test("install writes each stub, status says so, and remove takes them out", async () => {
		const environment = { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: join(home, ".claude"), XDG_CONFIG_HOME: join(home, ".config") };
		const skill = createAgentSkill({ timber: async () => ({ state: "ready", source: "path", path: realTimber!, version: "0.5.7" }), environment, folder: home });
		const before = await skill.read();
		if (before.kind !== "status") throw new Error(`Not read: ${JSON.stringify(before)}`);
		expect(before.status.targets.every(target => target.state === "missing")).toBe(true);

		const installed = await skill.change("install");
		expect(installed.outcome).toBe("done");
		if (installed.view.kind !== "status") throw new Error("Not read after install");
		const written = installed.view.status.targets.filter(target => target.detected);
		expect(written.length).toBeGreaterThan(0);
		for (const target of written) {
			expect(target.state).toBe("current");
			expect(existsSync(target.path)).toBe(true);
		}

		const removed = await skill.change("remove");
		expect(removed.outcome).toBe("done");
		for (const target of written) expect(existsSync(target.path)).toBe(false);
	}, REAL_TIMBER_TIMEOUT_MS * 3);

	test("a Claude Code row's Config folder gets the stub too, and Remove takes it out of both", async () => {
		mkdirSync(join(home, ".claude-personal"));
		const environment = { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: join(home, ".claude"), XDG_CONFIG_HOME: join(home, ".config") };
		const agents: AgentSetting[] = [{ name: "Personal", command: "claude", configFolder: "~/.claude-personal" }];
		const skill = createAgentSkill({ timber: async () => ({ state: "ready", source: "path", path: realTimber!, version: "0.5.7" }), agents: async () => agents, environment, folder: home });
		const stubs = [join(home, ".claude", "skills", "timber", "SKILL.md"), join(home, ".claude-personal", "skills", "timber", "SKILL.md")];

		const installed = await skill.change("install");
		expect(installed.outcome).toBe("done");
		for (const stub of stubs) expect(existsSync(stub)).toBe(true);
		if (installed.view.kind !== "status") throw new Error("Not read after install");
		expect(installed.view.status.configFolders).toEqual([join(home, ".claude-personal")]);
		expect(installed.view.status.targets.filter(target => target.id === "claude").map(target => [target.path, target.state])).toEqual(stubs.map(stub => [stub, "current"]));

		expect((await skill.change("remove")).outcome).toBe("done");
		for (const stub of stubs) expect(existsSync(stub)).toBe(false);
	}, REAL_TIMBER_TIMEOUT_MS * 4);
});
