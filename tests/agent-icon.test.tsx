import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AgentIcon } from "../src/mainview/components/AgentIcon";
import { AGENTS } from "../src/shared/agent-registry";
import type { TerminalSession } from "../src/shared/terminal";
import { SessionIcon } from "../src/phone/screens/parts";

describe("an agent's mark", () => {
	test("every agent of the registry draws its own mark, hidden from assistive technology", () => {
		for (const agent of AGENTS) {
			const markup = renderToStaticMarkup(<AgentIcon brand={agent.id} />);
			expect(markup).toContain(`<svg class="agent-icon agent-icon-${agent.id}" aria-hidden="true" width="12" height="12" viewBox="${agent.mark.viewBox}">`);
			expect(markup.match(/<path /g)).toHaveLength(agent.mark.paths.length);
			for (const path of agent.mark.paths) expect(markup).toContain(`d="${path.d}"`);
		}
	});

	test("one-color marks take the theme's text color, so they read in light and dark themes", () => {
		for (const id of ["codex", "cursor", "antigravity", "grok", "opencode", "copilot", "qwen", "amp", "pi"] as const) {
			const markup = renderToStaticMarkup(<AgentIcon brand={id} />);
			expect(markup).toContain('fill="currentColor"');
			expect(markup).not.toContain("<radialGradient");
		}
		expect(renderToStaticMarkup(<AgentIcon brand="claude" />)).toContain('fill="#D97757"');
	});

	test("Copilot's holes stay open, and OpenCode's inner square is faint", () => {
		const copilot = renderToStaticMarkup(<AgentIcon brand="copilot" />);
		expect(copilot.match(/fill-rule="evenodd"/g)).toHaveLength(3);
		const opencode = renderToStaticMarkup(<AgentIcon brand="opencode" />);
		expect(opencode.match(/fill-opacity="0.2"/g)).toHaveLength(1);
	});

	test("Gemini's spark is filled with its gradient, under an id of each drawing's own", () => {
		const markup = renderToStaticMarkup(<><AgentIcon brand="gemini" /><AgentIcon brand="gemini" /></>);
		const ids = [...markup.matchAll(/<radialGradient id="([^"]+)"/g)].map(match => match[1]!);
		expect(ids).toHaveLength(2);
		expect(new Set(ids).size).toBe(2);
		for (const id of ids) expect(markup).toContain(`fill="url(#${id})"`);
		expect(markup).toContain('stop-color="#9168C0"');
		expect(markup).toContain('gradientUnits="userSpaceOnUse"');
	});
});

describe("the phone's session icon", () => {
	const session = (fields: Partial<TerminalSession>): TerminalSession => ({
		id: "s1", kind: "agent", name: "Agent", repository: "/r", worktree: "w", path: "/r", shell: "/usr/bin/zsh", command: "", state: { kind: "running" }, status: null, children: [],
		...fields,
	} as TerminalSession);

	test("is each agent's mark exactly as the desktop's AgentIcon draws it, at the phone's 20px", () => {
		for (const agent of AGENTS) {
			const phone = renderToStaticMarkup(<SessionIcon session={session({ shell: `/usr/local/bin/${agent.executables[0]}` })} />);
			expect(phone).toBe(renderToStaticMarkup(<AgentIcon brand={agent.id} size={20} />));
			expect(phone).toContain(`<svg class="agent-icon agent-icon-${agent.id}" aria-hidden="true" width="20" height="20" viewBox="${agent.mark.viewBox}">`);
			// The same drawing as the desktop's 12px chip, only larger.
			const desktop = renderToStaticMarkup(<AgentIcon brand={agent.id} />);
			expect(phone.replace(/width="20" height="20"/, "")).toBe(desktop.replace(/width="12" height="12"/, ""));
		}
	});

	test("follows the agent picked in Settings, and a shell an agent left behind keeps its mark, as on the desktop", () => {
		expect(renderToStaticMarkup(<SessionIcon session={session({ shell: "/usr/local/bin/claude", program: "codex" })} />)).toContain("agent-icon-codex");
		expect(renderToStaticMarkup(<SessionIcon session={session({ kind: "terminal", endedAgent: { program: "claude" } } as Partial<TerminalSession>)} />)).toContain("agent-icon-claude");
	});

	test("an agent the registry does not know keeps the generic agent icon, and a shell keeps the shell icon", () => {
		expect(renderToStaticMarkup(<SessionIcon session={session({ shell: "/usr/bin/bun" })} />)).toContain('class="unbranded-agent-icon"');
		expect(renderToStaticMarkup(<SessionIcon session={session({ kind: "terminal" })} />)).toContain('class="shell-icon"');
	});
});
