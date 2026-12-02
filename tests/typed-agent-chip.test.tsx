import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { sessionsOf } from "../src/mainview/store/state";
import { createAppStore } from "../src/mainview/store/store";

const settle = async () => {
	for (let round = 0; round < 8; round += 1) await Bun.sleep(0);
};
const TIMBER = "/work/timber";
const FEATURE = "/work/timber-worktrees/feat-github-issue-lookup";
const featureId = sampleRepositories[0]!.worktrees.find(worktree => worktree.path === FEATURE)!.id;

/** A started store with one Terminal chip open in the feature worktree. */
async function withTerminal() {
	const store = createAppStore(createMockEngine(), () => () => {});
	store.start();
	await settle();
	store.select(featureId);
	await store.openTerminal({ repository: TIMBER, worktree: FEATURE, cols: 80, rows: 24 });
	await settle();
	const [session] = sessionsOf(store.getState(), featureId);
	const markup = () => renderToStaticMarkup(<App store={store} />);
	const current = () => store.getState().terminals.find(entry => entry.id === session!.id)!;
	return { store, id: session!.id, markup, current };
}

describe("a typed agent on a Terminal chip", () => {
	test("typing claude shows its icon, keeps the name, and says which agent runs, until exit", async () => {
		const { store, id, markup, current } = await withTerminal();
		expect(markup()).toContain(">Terminal<");
		expect(markup()).not.toContain("session-kind branded");
		expect(markup()).toContain("&gt;_");
		store.writeTerminal(id, "claude\r");
		await settle();
		expect(current().typed).toEqual({ program: "claude", executable: "claude" });
		const typed = markup();
		expect(typed).toContain("session-kind branded");
		expect(typed).toContain(">Terminal<");
		expect(typed).toContain(", running Claude Code");
		expect(typed).toContain("Terminal, mock-shell, running Claude Code");
		expect(typed).not.toContain("&gt;_");
		store.writeTerminal(id, "exit\r");
		await settle();
		expect(current().typed).toBeUndefined();
		expect(current().state.kind).toBe("running");
		const back = markup();
		expect(back).not.toContain("session-kind branded");
		expect(back).toContain("&gt;_");
		expect(back).not.toContain("running Claude Code");
	});

	test("an ordinary command leaves the mark off", async () => {
		const { store, id, current } = await withTerminal();
		store.writeTerminal(id, "pwd\r");
		await settle();
		expect(current().typed).toBeUndefined();
	});

	test("a renamed chip keeps its name while an agent runs in it", async () => {
		const { store, id, markup } = await withTerminal();
		await store.renameTerminal(id, "scratch");
		await settle();
		store.writeTerminal(id, "codex\r");
		await settle();
		const typed = markup();
		expect(typed).toContain(">scratch<");
		expect(typed).toContain("session-kind branded");
		expect(typed).toContain(", running Codex");
	});
});
