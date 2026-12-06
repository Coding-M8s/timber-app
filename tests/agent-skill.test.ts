import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAgentSkill } from "../src/bun/agent-skill";
import { agentSkillCommand, lacksSkills, readAgentSkillStatus, saidLines } from "../src/shared/agent-skill";
import type { TimberStatus } from "../src/shared/model";
import { REAL_TIMBER_TIMEOUT_MS, realTimber } from "./support/timber";

/** What Timber 0.5.0 printed for `timber skills status --global --json` in an empty home folder, with the home folder written `/home/you`. */
const RECORDED_STATUS = JSON.stringify({
	schemaVersion: 1, timberVersion: "0.5.0", scope: "global", root: "/home/you",
	targets: [
		{ id: "shared", agents: ["codex", "copilot", "gemini", "grok", "amp", "opencode", "qwen", "pi"], path: "/home/you/.agents/skills/timber/SKILL.md", detected: true, state: "missing", installed: false, current: false },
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
					{ id: "shared", agents: ["codex", "copilot", "gemini", "grok", "amp", "opencode", "qwen", "pi"], path: "/home/you/.agents/skills/timber/SKILL.md", detected: true, state: "missing" },
					{ id: "claude", agents: ["claude"], path: "/home/you/.claude/skills/timber/SKILL.md", detected: false, state: "missing" },
				],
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
});

describe.skipIf(process.platform === "win32")("the main process side, with a stand-in Timber", () => {
	let root: string;

	beforeEach(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-agent-skill-")));
	});
	afterEach(() => rmSync(root, { recursive: true, force: true }));

	/** A Timber that records its arguments and folder, then answers `status` with `statusText` and anything else with `changeText` on stdout and `changeError` on stderr. */
	function standIn(answers: { status: string; statusError?: string; statusCode?: number; changeText?: string; changeError?: string; changeCode?: number }): TimberStatus {
		const folder = join(root, "bin");
		mkdirSync(folder, { recursive: true });
		const write = (name: string, text: string) => writeFileSync(join(folder, name), text);
		write("status", answers.status);
		write("status-error", answers.statusError ?? "");
		write("change", answers.changeText ?? "");
		write("change-error", answers.changeError ?? "");
		const path = join(folder, "timber");
		writeFileSync(path, [
			"#!/bin/sh",
			'here="$(dirname "$0")"',
			'printf \'%s\\n\' "$*" >> "$here/arguments"',
			'pwd > "$here/cwd"',
			`if [ "$2" = status ]; then cat "$here/status"; cat "$here/status-error" >&2; exit ${answers.statusCode ?? 0}; fi`,
			`cat "$here/change"; cat "$here/change-error" >&2; exit ${answers.changeCode ?? 0}`,
			"",
		].join("\n"));
		chmodSync(path, 0o755);
		return { state: "ready", source: "bundled", path, version: "0.5.0" };
	}
	const ran = () => readFileSync(join(root, "bin", "arguments"), "utf8").trim().split("\n");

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
		const skill = createAgentSkill({ timber: async () => ({ state: "ready", source: "path", path: realTimber!, version: "0.5.0" }), environment, folder: home });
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
});
