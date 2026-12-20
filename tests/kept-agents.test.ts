import { describe, expect, test } from "bun:test";
import { withKnownAgents } from "../src/bun/kept-agents";
import type { KeptSession } from "../src/bun/kept-sessions";
import { isAgentId } from "../src/shared/agent-registry";

/**
 * A session the host kept through an upgrade may name an agent this version
 * dropped, such as Gemini CLI (issue 1061): it runs on with no agent and no
 * mark, and every agent still known keeps its own.
 */

const kept = (session: Record<string, unknown>, carry: Record<string, unknown> | null): KeptSession => ({
	id: "s1", pid: 1, bytes: 0, cols: 80, rows: 24, pasteMode: false, leftovers: null, exit: null, replay: "",
	status: { root: null, children: [], native: false },
	session: { id: "s1", path: "/work/a", name: "Terminal", kind: "terminal", state: { kind: "running" }, status: null, children: [], ...session },
	carry: carry === null ? null : { startedAt: 1, agent: null, resumable: null, conversation: null, conversationFolder: null, typed: null, ...carry },
}) as unknown as KeptSession;

describe("a kept session's agents, as the app takes it over", () => {
	test("an id the registry no longer has is dropped, wherever it is", () => {
		expect(isAgentId("gemini")).toBe(false);
		const item = withKnownAgents(kept(
			{ program: "gemini", typed: { program: "gemini", executable: "gemini" }, endedAgent: { name: "Gemini CLI", agent: "Gemini CLI", program: "gemini", resumable: "gemini" } },
			{ agent: "Gemini CLI", resumable: "gemini", typed: { program: "gemini", row: null, executable: "gemini" } },
		));
		expect(item.session).not.toHaveProperty("program");
		expect(item.session).not.toHaveProperty("typed");
		expect(item.session.endedAgent as unknown).toEqual({ name: "Gemini CLI", agent: "Gemini CLI", program: null, resumable: null });
		// The row's name stays: it is a name, not an agent of the registry.
		expect(item.carry).toMatchObject({ agent: "Gemini CLI", resumable: null, typed: null });
	});

	test("an agent still known, and a session with none, are kept as they came", () => {
		const claude = kept(
			{ kind: "agent", program: "claude", typed: { program: "codex", executable: "codex" }, endedAgent: { name: "Claude Code", agent: "Claude Code", program: "claude", resumable: "claude" } },
			{ agent: "Claude Code", resumable: "claude", conversation: "c", typed: { program: "codex", row: null, executable: "codex" } },
		);
		expect(withKnownAgents(claude)).toEqual(claude);
		const plain = kept({}, null);
		expect(withKnownAgents(plain)).toEqual(plain);
	});
});
