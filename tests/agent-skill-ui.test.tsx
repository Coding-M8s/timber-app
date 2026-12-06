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
import type { AgentSkillResult, AgentSkillTarget, AgentSkillView } from "../src/shared/agent-skill";

const shared = (more: Partial<AgentSkillTarget> = {}): AgentSkillTarget => ({ id: "shared", agents: ["codex", "gemini"], path: "/home/you/.agents/skills/timber/SKILL.md", detected: true, state: "missing", ...more });
const claude = (more: Partial<AgentSkillTarget> = {}): AgentSkillTarget => ({ id: "claude", agents: ["claude"], path: "/home/you/.claude/skills/timber/SKILL.md", detected: true, state: "missing", ...more });
const status = (...targets: AgentSkillTarget[]): AgentSkillView => ({ kind: "status", status: { timberVersion: "0.5.0", targets } });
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
			{ id: "shared", label: "Shared folder", text: "Not installed. Read by Codex and Gemini CLI.", path: "/home/you/.agents/skills/timber/SKILL.md", tone: "hint" },
			{ id: "claude", label: "Claude Code", text: "Not installed. Claude Code was not found, so Install skips it.", path: "/home/you/.claude/skills/timber/SKILL.md", tone: "hint" },
		]);
		expect(model.buttons).toEqual([{ action: "install", label: "Install", command: "timber skills install --global" }]);
		expect(model.notice).toBeNull();
	});

	test("installed shows Remove only; an edited stub warns and is left to the person", () => {
		expect(describeAgentSkill(status(shared({ state: "current" }), claude({ state: "current" })))!.buttons).toEqual([{ action: "remove", label: "Remove", command: "timber skills remove --global" }]);
		const edited = describeAgentSkill(status(shared({ state: "modified" }), claude({ state: "current" })))!;
		expect(edited.lines[0]).toMatchObject({ tone: "warning", text: "Changed by hand, or not written by Timber, so Timber leaves it alone. Read by Codex and Gemini CLI." });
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
