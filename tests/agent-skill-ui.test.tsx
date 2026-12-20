import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { agentDraftsOf } from "../src/mainview/agent-format";
import { describeAgentSkill } from "../src/mainview/agent-skill-format";
import { AgentSkillGroup } from "../src/mainview/components/settings/AgentSkillGroup";
import { AgentsSectionView } from "../src/mainview/components/settings/AgentsSection";
import { createMockAgentSkill } from "../src/mainview/engine/mock-agent-skill";
import { createMockEngine } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";
import type { AgentSetting } from "../src/shared/agent";
import { type AgentSkillResult, type AgentSkillTarget, type AgentSkillView, agentSkillCommand } from "../src/shared/agent-skill";

const shared = (more: Partial<AgentSkillTarget> = {}): AgentSkillTarget => ({ id: "shared", agents: ["codex", "copilot"], path: "/home/you/.agents/skills/timber/SKILL.md", detected: true, state: "missing", ...more });
const claude = (more: Partial<AgentSkillTarget> = {}): AgentSkillTarget => ({ id: "claude", agents: ["claude"], path: "/home/you/.claude/skills/timber/SKILL.md", detected: true, state: "missing", ...more });
const status = (...targets: AgentSkillTarget[]): AgentSkillView => ({ kind: "status", status: { timberVersion: "0.5.0", targets, configFolders: targets.flatMap(target => target.configFolder === undefined ? [] : [target.configFolder]) } });
const personal = (more: Partial<AgentSkillTarget> = {}): AgentSkillTarget => claude({ path: "/home/you/.claude-personal/skills/timber/SKILL.md", configFolder: "/home/you/.claude-personal", ...more });
const never = async (): Promise<AgentSkillResult> => {
	throw new Error("not run");
};

describe("the Agent skill group's words", () => {
	test("is not shown before the first answer, or for a Timber without skills", () => {
		expect(describeAgentSkill(null)).toBeNull();
		expect(describeAgentSkill({ kind: "unsupported" })).toBeNull();
	});

	test("each target says how it stands, with its path, and Install runs the command shown", () => {
		const model = describeAgentSkill(status(shared(), claude({ detected: false })))!;
		expect(model.lines).toEqual([
			{ id: "shared", label: "Shared folder", text: "Not installed. Read by Codex and GitHub Copilot CLI.", path: "/home/you/.agents/skills/timber/SKILL.md", tone: "hint" },
			{ id: "claude", label: "Claude Code", text: "Not installed. Claude Code was not found, so Install skips it.", path: "/home/you/.claude/skills/timber/SKILL.md", tone: "hint" },
		]);
		expect(model.buttons).toEqual([{ action: "install", label: "Install", command: "timber skills install --global" }]);
		expect(model.notice).toBeNull();
	});

	test("installed shows Remove only; an edited stub warns and is left to the person", () => {
		expect(describeAgentSkill(status(shared({ state: "current" }), claude({ state: "current" })))!.buttons).toEqual([{ action: "remove", label: "Remove", command: "timber skills remove --global" }]);
		const edited = describeAgentSkill(status(shared({ state: "modified" }), claude({ state: "current" })))!;
		expect(edited.lines[0]).toMatchObject({ tone: "warning", text: "Changed by hand, or not written by Timber, so Timber leaves it alone. Read by Codex and GitHub Copilot CLI." });
		expect(edited.buttons.map(button => button.label)).toEqual(["Remove"]);
		// Timber leaves an edited stub alone without --force, so Remove alone would only fail.
		expect(describeAgentSkill(status(shared({ state: "modified" }), claude()))!.buttons.map(button => button.label)).toEqual(["Install"]);
	});

	test("a stub from an older Timber offers Update with a one-line notice, not a dialog", () => {
		const model = describeAgentSkill(status(shared({ state: "outdated" }), claude({ state: "current" })))!;
		expect(model.notice).toBe("Timber was updated to 0.5.0, and the agent skill is from an older one. Update it to match.");
		expect(model.buttons).toEqual([
			{ action: "install", label: "Update", command: "timber skills install --global" },
			{ action: "remove", label: "Remove", command: "timber skills remove --global" },
		]);
	});

	test("each Claude Code Config folder has its own line, and the buttons show a command per folder", () => {
		const model = describeAgentSkill(status(shared({ state: "current" }), claude({ state: "current" }), personal(), personal({ path: "/srv/claude/skills/timber/SKILL.md", configFolder: "/srv/claude", detected: false })))!;
		expect(model.lines.slice(1)).toEqual([
			{ id: "claude", label: "Claude Code", text: "Installed.", path: "/home/you/.claude/skills/timber/SKILL.md", tone: "hint" },
			{ id: "claude", label: "Claude Code (/home/you/.claude-personal)", text: "Not installed.", path: "/home/you/.claude-personal/skills/timber/SKILL.md", tone: "hint" },
			{ id: "claude", label: "Claude Code (/srv/claude)", text: "Not installed. The folder /srv/claude does not exist, so Install skips it.", path: "/srv/claude/skills/timber/SKILL.md", tone: "hint" },
		]);
		expect(model.buttons).toEqual([
			{ action: "install", label: "Install", command: "timber skills install --global\nCLAUDE_CONFIG_DIR=/home/you/.claude-personal timber skills install --global\nCLAUDE_CONFIG_DIR=/srv/claude timber skills install --global" },
			{ action: "remove", label: "Remove", command: "timber skills remove --global\nCLAUDE_CONFIG_DIR=/home/you/.claude-personal timber skills remove --global\nCLAUDE_CONFIG_DIR=/srv/claude timber skills remove --global" },
		]);
		const states = (state: AgentSkillTarget["state"]) => describeAgentSkill(status(shared({ state: "current" }), claude({ state: "current" }), personal({ state })))!;
		expect(states("outdated").lines[2]).toMatchObject({ text: "From an older Timber. Update replaces it.", tone: "warning" });
		expect(states("modified").lines[2]!.tone).toBe("warning");
	});

	test("a status that could not be read shows why, with no buttons", () => {
		const failure = { command: "timber skills status --global --json", diagnostic: "could not read the home folder", output: null };
		expect(describeAgentSkill({ kind: "failed", failure })).toEqual({ lines: [], notice: null, failure, buttons: [] });
	});
});

describe("the Agent skill group as drawn", () => {
	test("each button has its command shown above it, which describes it", () => {
		const markup = renderToStaticMarkup(<AgentSkillGroup view={status(shared(), claude())} onRun={never} />);
		expect(markup).toContain("Agent skill");
		expect(markup).toMatch(/<pre id="([^"]+)-install" class="dialog-command" aria-label="Command Install runs">timber skills install --global<\/pre><button type="button" class="button quiet" aria-describedby="\1-install">Install<\/button>/);
		expect(markup).toContain("<code>/home/you/.claude/skills/timber/SKILL.md</code>");
	});

	test("several commands are named as such, and lines for the same agent are told apart by path", () => {
		const markup = renderToStaticMarkup(<AgentSkillGroup view={status(shared(), claude(), personal())} onRun={never} />);
		expect(markup).toContain(`aria-label="Commands Install runs">timber skills install --global\nCLAUDE_CONFIG_DIR=/home/you/.claude-personal timber skills install --global</pre>`);
		expect(markup).toContain("Claude Code (/home/you/.claude-personal)");
		expect(markup).toContain("<code>/home/you/.claude-personal/skills/timber/SKILL.md</code>");
	});

	test("draws nothing, and no error, for a Timber without skills", () => {
		expect(renderToStaticMarkup(<AgentSkillGroup view={{ kind: "unsupported" }} onRun={never} />)).toBe("");
		expect(renderToStaticMarkup(<AgentSkillGroup view={null} onRun={never} />)).toBe("");
	});

	test("shows what the last run said, and why it failed", () => {
		const failed: AgentSkillResult = {
			outcome: "failed", command: "timber skills remove --global", said: ["Removed /home/you/.claude/skills/timber/SKILL.md"],
			failure: { command: "timber skills remove --global", diagnostic: "Left alone: /home/you/.agents/skills/timber/SKILL.md was edited.", output: null }, view: status(shared({ state: "modified" }), claude()),
		};
		const markup = renderToStaticMarkup(<AgentSkillGroup view={failed.view} onRun={never} initialResult={{ action: "remove", result: failed }} />);
		expect(markup).toContain("Removed /home/you/.claude/skills/timber/SKILL.md");
		expect(markup).toContain("Could not remove the agent skill");
		expect(markup).toContain("Left alone: /home/you/.agents/skills/timber/SKILL.md was edited.");
	});

	test("Settings, Agents shows the group only when given it", () => {
		const saved: AgentSetting[] = [{ name: "Claude Code", command: "claude" }];
		const noop = () => {};
		const view = (agentSkill?: Parameters<typeof AgentsSectionView>[0]["agentSkill"]) =>
			renderToStaticMarkup(<AgentsSectionView drafts={agentDraftsOf(saved)} saved={saved} locations={null} save={{ state: "idle" }} onAdd={noop} onEdit={noop} onRemove={noop} onSave={noop} {...(agentSkill ? { agentSkill } : {})} />);
		expect(view()).not.toContain("Agent skill");
		expect(view({ view: { kind: "unsupported" }, onRun: never })).not.toContain("Agent skill");
		expect(view({ view: status(shared()), onRun: never })).toContain("timber skills install --global");
	});
});

describe("the mock engine and the store", () => {
	test("install, then remove, as Timber does them, and the store shows each reading", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine);
		await store.loadAgentSkill();
		expect(store.getState().agentSkill).toMatchObject({ kind: "status", status: { targets: [{ id: "shared", state: "missing" }, { id: "claude", state: "missing" }] } });

		const installed = await store.changeAgentSkill("install");
		expect(installed).toMatchObject({ outcome: "done", command: "timber skills install --global", said: ["Wrote /home/you/.agents/skills/timber/SKILL.md", "Wrote /home/you/.claude/skills/timber/SKILL.md"] });
		expect(describeAgentSkill(store.getState().agentSkill)!.buttons.map(button => button.label)).toEqual(["Remove"]);

		engine.setAgentSkill({ target: "shared", state: "modified" });
		const removed = await store.changeAgentSkill("remove");
		expect(removed).toMatchObject({ outcome: "failed", said: ["Removed /home/you/.claude/skills/timber/SKILL.md"] });
		expect(store.getState().agentSkill).toMatchObject({ status: { targets: [{ state: "modified" }, { state: "missing" }] } });
	});

	test("a saved Claude Code row's Config folder gets its own target in the mock, and Install and Remove take it in", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine);
		await store.loadAgentSkill();
		expect(store.getState().agentSkill).toMatchObject({ status: { configFolders: [] } });
		const agents: AgentSetting[] = [
			{ name: "Claude Code", command: "claude" },
			{ name: "Personal", command: "claude-personal", agent: "claude", configFolder: "~/.claude-personal" },
			{ name: "Personal too", command: "claude", configFolder: "/home/you/.claude-personal" },
			{ name: "Work", command: "claude", configFolder: "~/.claude-work" },
		];
		await engine.savePreferences({ agents });
		await store.loadAgentSkill();
		const read = store.getState().agentSkill;
		expect(read).toMatchObject({ status: { configFolders: ["/home/you/.claude-personal", "/home/you/.claude-work"] } });
		expect(describeAgentSkill(read)!.lines.map(line => line.label)).toEqual(["Shared folder", "Claude Code", "Claude Code (/home/you/.claude-personal)", "Claude Code (/home/you/.claude-work)"]);

		const installed = await store.changeAgentSkill("install");
		expect(installed).toMatchObject({ outcome: "done", command: agentSkillCommand("install", ["/home/you/.claude-personal", "/home/you/.claude-work"]) });
		expect(installed.said).toContain("Wrote /home/you/.claude-personal/skills/timber/SKILL.md");

		engine.setAgentSkill({ target: "claude", configFolder: "/home/you/.claude-work", state: "modified" });
		const removed = await store.changeAgentSkill("remove");
		expect(removed.outcome).toBe("failed");
		expect(store.getState().agentSkill).toMatchObject({ status: { targets: [{ state: "missing" }, { state: "missing" }, { state: "missing" }, { state: "modified" }] } });
	});

	test("an older answer than the one shown is dropped", async () => {
		const engine = createMockEngine();
		let answerLoad: (view: AgentSkillView) => void = () => {};
		const slow = { ...engine, agentSkill: () => new Promise<AgentSkillView>(resolve => {
			answerLoad = resolve;
		}) };
		const store = createAppStore(slow);
		const loading = store.loadAgentSkill();
		await store.changeAgentSkill("install");
		answerLoad(status(shared(), claude()));
		await loading;
		expect(store.getState().agentSkill).toMatchObject({ status: { targets: [{ state: "current" }, { state: "current" }] } });
	});

	test("an outdated stub is brought up to date by Install, and an edited one is left alone", async () => {
		const mock = createMockAgentSkill();
		mock.setAgentSkill({ target: "shared", state: "outdated" });
		mock.setAgentSkill({ target: "claude", state: "modified" });
		const result = await mock.changeAgentSkill("install");
		expect(result.outcome).toBe("done");
		expect(result.view).toMatchObject({ status: { targets: [{ state: "current" }, { state: "modified" }] } });
		expect(result.said[1]).toContain("Left alone");
	});

	test("a Timber without skills hides the group, and the store keeps what it knew when the engine fails", async () => {
		const engine = createMockEngine();
		engine.setAgentSkill({ unsupported: true });
		const store = createAppStore(engine);
		await store.loadAgentSkill();
		expect(store.getState().agentSkill).toEqual({ kind: "unsupported" });

		const failing = createAppStore({ ...engine, agentSkill: () => Promise.reject(new Error("gone")), changeAgentSkill: () => Promise.reject(new Error("gone")) });
		await failing.loadAgentSkill();
		expect(failing.getState().agentSkill).toBeNull();
		expect(await failing.changeAgentSkill("install")).toMatchObject({ outcome: "failed", command: "timber skills install --global", failure: { diagnostic: "The app could not answer: gone" } });
	});
});
