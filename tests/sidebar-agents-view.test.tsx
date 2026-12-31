import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SidebarAgents } from "../src/mainview/components/SidebarAgents";
import { createMockEngine } from "../src/mainview/engine/mock";
import { StoreProvider } from "../src/mainview/store/react";
import { createAppStore } from "../src/mainview/store/store";

/** What the Agents view draws (issue 1656). Its clicks and keys are tests/sidebar-agents-browser.test.ts. */

const TIMBER = "/work/timber";
const LOOKUP = "/work/timber-worktrees/feat-github-issue-lookup";

async function started(showOrchestration = true) {
	const engine = createMockEngine();
	const store = createAppStore(engine);
	store.start();
	await until(() => store.getState().loaded);
	await store.savePreferences({ showOrchestration });
	await store.locateAgents();
	const open = async (worktree: string, name: string) => {
		await store.openTerminal({ repository: TIMBER, worktree, cols: 80, rows: 24, name, agent: "Claude Code" });
		return store.getState().terminals.find(session => session.name === name)!.id;
	};
	const draw = (filter = "") => renderToStaticMarkup(<StoreProvider store={store}><SidebarAgents filter={filter} /></StoreProvider>);
	return { engine, store, open, draw };
}

async function until(done: () => boolean): Promise<void> {
	for (let round = 0; round < 500 && !done(); round += 1) await Bun.sleep(2);
	expect(done()).toBe(true);
}

describe("the Agents view as drawn", () => {
	test("offers an orchestrator where there is none, with the command it would run", async () => {
		const markup = (await started()).draw();
		expect(markup).toContain("No orchestrator yet");
		expect(markup).toContain("Start orchestrator</button>");
		expect(markup).toMatch(/title="Runs: claude[^"]*starting prompt\./);
	});

	test("draws the orchestrator with its arrow, its workers, and the other chats, the one on screen marked", async () => {
		const { store, open, draw } = await started();
		await open(TIMBER, "other");
		const lead = await open(TIMBER, "lead");
		await open(LOOKUP, "worker chat");
		store.revealSession(lead);
		const markup = draw();
		expect(markup).toContain('class="agent-lead current"');
		expect(markup).toContain("lead in main");
		expect(markup).toContain("session-chip-pick");
		expect(markup).toContain('class="rows agent-chats agent-workers"');
		expect(markup).toContain(">Other chats</p>");
	});

	test("a folded repository says what its agents need, and a filter opens it", async () => {
		const { engine, store, open, draw } = await started(false);
		const id = await open(LOOKUP, "worker chat");
		engine.agentStatus(id, "state=blocked:kind=permission");
		await until(() => store.getState().terminals[0]!.status !== null);
		store.toggleGroup(TIMBER);
		const folded = draw();
		expect(folded).toContain('aria-expanded="false"');
		expect(folded).toMatch(/>Agents: [^<]*needs you[^<]*\.</);
		expect(folded).not.toContain("agent-chat-title");
		expect(draw("worker")).toContain("agent-chat-title");
	});

	test("says there is nothing: no chats, or none that matches", async () => {
		const { draw } = await started(false);
		expect(draw()).toContain("No chats yet.");
		expect(draw("zzz")).toContain("Nothing matches.");
	});
});
