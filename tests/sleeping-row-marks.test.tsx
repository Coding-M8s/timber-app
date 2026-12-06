import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { memorySessionStorage } from "../src/mainview/engine/mock-session-storage";
import { paletteEntries } from "../src/mainview/palette";
import { chipsOf, rowSessionsOf, sessionsOf } from "../src/mainview/store/state";
import { createAppStore } from "../src/mainview/store/store";
import { type SleepingRowSession, ROW_AGENT_MARKS, describeRowSessions, liveTerminalCount } from "../src/mainview/terminal-format";
import { type SavedSession, serializeSavedSessions } from "../src/shared/saved-sessions";
import type { OpenTerminalRequest, TerminalSession } from "../src/shared/terminal";
import { DEFAULT_DONE_OPTIONS } from "../src/shared/timber-done";

const settle = async (rounds = 20) => {
	for (let round = 0; round < rounds; round += 1) await Bun.sleep(0);
};
const FEATURE = "/work/timber-worktrees/feat-github-issue-lookup";
const timber = sampleRepositories[0]!;
const featureId = timber.worktrees.find(worktree => worktree.path === FEATURE)!.id;
const primaryId = timber.worktrees.find(worktree => worktree.path === "/work/timber")!.id;

const running = (change: Partial<TerminalSession> = {}): TerminalSession => ({
	id: "s", kind: "agent", name: "Codex", repository: "/work/timber", worktree: featureId, path: FEATURE, shell: "/usr/local/bin/codex", command: "codex",
	state: { kind: "running" }, status: null, children: [], ...change,
});
const asleep = (id: string, name: string, brand: SleepingRowSession["brand"] = null): SleepingRowSession => ({ sleeping: true, id, name, brand });

describe("a sleeping chip's mark on its row", () => {
	test("is the agent's icon, not started, with no status, and says so in its words and the row's sentence", () => {
		const row = describeRowSessions([asleep("saved-1", "Claude Code", "claude")]);
		expect(row.marks).toEqual([{ id: "saved-1", initial: "", brand: "claude", status: { kind: "unknown" }, subagents: null, review: null, seen: false, asleep: true, words: "Claude Code: not started" }]);
		expect(row.sentence).toBe("Claude Code: not started.");
		// Nothing runs, so nothing counts as running.
		expect(row.others).toBe(0);
	});

	test("an agent with no icon shows letters, told apart from a running agent's", () => {
		const row = describeRowSessions([running({ id: "a", name: "Cline", shell: "/usr/bin/cline" }), asleep("saved-1", "Codeium")]);
		expect(row.marks.map(mark => [mark.initial, mark.asleep])).toEqual([["Cl", false], ["Co", true]]);
	});

	test("keeps its place among the running marks, and is the first to go behind the count", () => {
		const sessions = [asleep("saved-1", "Claude Code", "claude"), running({ id: "a" }), running({ id: "b", name: "Gemini" }), running({ id: "c", name: "Aider", shell: "/usr/bin/aider" })];
		const row = describeRowSessions(sessions);
		expect(row.marks.map(mark => mark.id)).toEqual(["saved-1", "a", "b", "c"]);
		expect(row.shown.length).toBe(ROW_AGENT_MARKS - 1);
		expect(row.shown.map(mark => mark.id)).not.toContain("saved-1");
		expect(row.hidden.words).toContain("Claude Code: not started.");
	});
});

/** A restart that saved, in the feature worktree, a shell, Claude Code, and Codex, with Claude Code shown (unless `shown` says otherwise) and the primary checkout selected so nothing in the feature is on screen. */
async function afterRestart(sessions: SavedSession[] = [{ kind: "terminal", name: "dev" }, { kind: "agent", agent: "Claude Code" }, { kind: "agent", agent: "Codex" }], shown = 1) {
	const storage = memorySessionStorage();
	storage.write(serializeSavedSessions({ selected: primaryId, worktrees: { [featureId]: { shown, sessions } } }));
	const engine = createMockEngine(sampleRepositories, undefined, { savedSessions: storage });
	const opened: OpenTerminalRequest[] = [];
	const open = engine.openTerminal.bind(engine);
	engine.openTerminal = async request => {
		opened.push(request);
		return open(request);
	};
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	return { engine, store, opened };
}

const rowOf = (store: Awaited<ReturnType<typeof afterRestart>>["store"]) => {
	const state = store.getState();
	return describeRowSessions(rowSessionsOf(state, featureId), state.seenStatuses);
};

describe("the sidebar after a restart", () => {
	test("shows a mark for each saved agent, in its saved order, before any chip is clicked, and starts nothing", async () => {
		const { store, opened } = await afterRestart();
		const row = rowOf(store);
		expect(row.marks.map(mark => [mark.words, mark.asleep])).toEqual([["Claude Code: not started", true], ["Codex: not started", true]]);
		expect(row.marks.map(mark => mark.brand)).toEqual(["claude", "codex"]);
		// The sleeping shell adds no mark and no count.
		expect(row.others).toBe(0);
		expect(opened.filter(request => request.restore !== undefined)).toEqual([]);
		expect(sessionsOf(store.getState(), featureId)).toEqual([]);
		// Quitting has no running terminal to warn about.
		expect(liveTerminalCount(store.getState().terminals)).toBe(0);
		const markup = renderToStaticMarkup(<App store={store} />);
		expect(markup).toContain("row-agent asleep branded");
		expect(markup).toContain("title=\"Claude Code: not started\"");
		expect(markup).toContain("Claude Code: not started. Codex: not started.");
		// The palette's entry for the worktree says the same.
		const entry = paletteEntries(store.getState()).find(candidate => candidate.id === `worktree:${featureId}`)!;
		expect(entry.sessionWords).toBe("Claude Code: not started. Codex: not started.");
	});

	test("starting a chip turns its mark into the running mark in the same place", async () => {
		// Codex is the second mark, so a running mark moved to the front would show. Only the shown chip starts.
		const { store } = await afterRestart(undefined, 2);
		const codex = chipsOf(store.getState(), featureId)[2]!;
		if (codex.kind !== "sleeping") throw new Error("Codex's chip should sleep");
		await store.startSavedChip(codex.chip.id);
		await settle();
		const row = rowOf(store);
		expect(row.marks.map(mark => [mark.brand, mark.asleep])).toEqual([["claude", true], ["codex", false]]);
		expect(row.marks[1]!.words).not.toContain("not started");
	});

	test("closing a sleeping chip removes its mark", async () => {
		const { store } = await afterRestart();
		const codex = chipsOf(store.getState(), featureId)[2]!;
		if (codex.kind !== "sleeping") throw new Error("Codex's chip should sleep");
		await store.closeTerminal(codex.chip.id);
		await settle();
		expect(rowOf(store).marks.map(mark => mark.words)).toEqual(["Claude Code: not started"]);
	});

	test("removing the worktree removes its marks", async () => {
		const { engine, store } = await afterRestart();
		const preview = await engine.previewDone({ repository: "/work/timber", path: FEATURE, options: DEFAULT_DONE_OPTIONS });
		if (preview.outcome !== "previewed") throw new Error(preview.failure.diagnostic);
		expect(await store.applyDone({ repository: "/work/timber", path: FEATURE, preview: preview.id })).toEqual({ outcome: "removed", review: null });
		await settle();
		expect(rowOf(store).marks).toEqual([]);
		expect(chipsOf(store.getState(), featureId)).toEqual([]);
	});

	test("an agent that left Settings still shows, in letters", async () => {
		const { store } = await afterRestart([{ kind: "agent", agent: "Gone Agent" }]);
		expect(rowOf(store).marks.map(mark => [mark.initial, mark.brand, mark.words])).toEqual([["G", null, "Gone Agent: not started"]]);
	});
});
