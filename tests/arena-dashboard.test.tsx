import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { type ArenaTile, arenaTiles, describeArenaSummary, describeTileChanges, previewPlacement } from "../src/mainview/arena-dashboard-format";
import { ArenaDashboardView, type ArenaDashboardViewProps } from "../src/mainview/components/ArenaDashboard";
import { titleBarNames } from "../src/mainview/components/TitleBar";
import { createMockEngine, sampleRepositories, sampleStatesRepository } from "../src/mainview/engine/mock";
import { sampleArenaTools } from "../src/mainview/engine/mock-arenas";
import { boardShown, onScreen, sessionShown, worktreeShown } from "../src/mainview/on-screen";
import { createAppStore } from "../src/mainview/store/store";
import type { ArenaAttempt, ArenaInspection } from "../src/shared/arenas";
import type { Worktree } from "../src/shared/model";
import type { TerminalSession } from "../src/shared/terminal";
import { manualClock } from "./support/clock";

/**
 * An arena's dashboard (issue 782): what each tile says, the view, and how
 * the store shows it in place of the selected worktree.
 */

const settle = async () => {
	for (let round = 0; round < 12; round++) await Bun.sleep(0);
};
const TIMBER = "/work/timber";
const TASK = "make login faster";

const worktree = (path: string, fields: Partial<Worktree> = {}): Worktree => ({
	id: `id:${path}`, path, canonicalPath: path, branch: path.split("/").at(-1)!, head: null, primary: false, detached: false, locked: false, prunable: false, pathExists: true,
	changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null, ...fields,
});
const attempt = (label: string, fields: Partial<ArenaAttempt> = {}): ArenaAttempt => ({
	label, tool: "codex", preset: "codex", model: null, effort: null, branch: `arena/demo/${label}`, path: `/w/${label}`, state: "launched", stage: "launched", git: "ok", archive: null, ...fields,
});
const session = (id: string, path: string, fields: Partial<TerminalSession> = {}): TerminalSession => ({
	id, repository: "/w", worktree: `id:${path}`, path, name: id, shell: "/bin/zsh", kind: "agent", state: { kind: "running" }, status: null, children: [], ...fields,
} as TerminalSession);

describe("an arena's tiles in words", () => {
	const tilesOf = (attempts: ArenaAttempt[], worktrees: Worktree[], sessions: TerminalSession[], inspection: ArenaInspection | null = null) =>
		arenaTiles("demo", attempts, worktrees, listed => sessions.filter(candidate => candidate.path === listed.path), {}, inspection);

	test("one tile per attempt Timber lists, with the agent's status in the sidebar's words", () => {
		const attempts = [attempt("codex-1"), attempt("codex-2"), attempt("codex-3"), attempt("codex-4"), attempt("codex-5")];
		const sessions = [
			session("a", "/w/codex-1", { status: { state: "working", progress: null } as TerminalSession["status"] }),
			session("b", "/w/codex-2", { status: { state: "blocked", kind: "permission" } as TerminalSession["status"] }),
			session("c", "/w/codex-3"),
			session("d", "/w/codex-4", { state: { kind: "exited", exitCode: 0, signal: null } }),
		];
		const tiles = tilesOf(attempts, attempts.map(each => worktree(each.path)), sessions);
		expect(tiles.map(tile => [tile.label, tile.words, tile.bucket])).toEqual([
			["codex-1", "Working", "working"],
			["codex-2", "Needs you: approval", "needs-you"],
			["codex-3", "Running", "running"],
			["codex-4", "Stopped", "ended"],
			["codex-5", "Not started", "not-started"],
		]);
		expect(tiles.map(tile => tile.session?.id ?? null)).toEqual(["a", "b", "c", "d", null]);
		// Start agent as Compare offers it: only where nothing runs.
		expect(tiles.map(tile => tile.offersAgent)).toEqual([false, false, false, true, true]);
		expect(describeArenaSummary(tiles)).toBe("1 needs you, 1 working, 1 running, 1 ended, 1 not started");
	});

	test("an attempt whose agent's chip sleeps counts and offers no Start agent, and an agent typed into a Terminal chip is its agent (issue 791)", () => {
		const attempts = [attempt("codex-1"), attempt("codex-2")];
		const worktrees = attempts.map(each => worktree(each.path));
		const typed = session("t", "/w/codex-2", { kind: "terminal", typed: { program: "codex", executable: "codex" } });
		const tiles = arenaTiles("demo", attempts, worktrees, listed => listed.path === "/w/codex-2" ? [typed] : [], {}, null, listed => listed.path === "/w/codex-1");
		expect(tiles.map(tile => [tile.words, tile.bucket, tile.offersAgent, tile.session?.id ?? null])).toEqual([
			["Asleep", "asleep", false, null],
			["Running", "running", false, "t"],
		]);
		expect(tiles[0]!.note).toBe("Its agent is asleep. Open the attempt and Start brings it back in its conversation.");
		expect(describeArenaSummary(tiles)).toBe("1 running, 1 asleep");
		// Beside a shell that runs, with no agent session, it is still the sleeping agent the tile shows.
		const shell = session("s", "/w/codex-1", { kind: "terminal" });
		const [beside] = arenaTiles("demo", [attempts[0]!], [worktrees[0]!], () => [shell], {}, null, () => true);
		expect([beside!.words, beside!.offersAgent]).toEqual(["Asleep", false]);
	});

	test("a manual attempt says it has no agent and never offers one", () => {
		const manual = attempt("manual-1", { tool: "manual", preset: "manual" });
		const [tile] = tilesOf([manual], [worktree(manual.path)], []);
		expect(tile).toMatchObject({ words: "Manual", bucket: "manual", offersAgent: false, session: null, note: "A manual attempt has no agent. Open it to work in it yourself." });
	});

	test("an attempt whose worktree is gone keeps its tile, says why, and offers nothing", () => {
		const gone = attempt("codex-1", { git: "missing" });
		const stale = attempt("codex-2", { git: "stale" });
		const archived = attempt("codex-3", { git: "missing", state: "archived", archive: { ref: "refs/timber/arena/demo/codex-3", commit: "abc", present: true } });
		const unlisted = attempt("codex-4");
		const tiles = tilesOf([gone, stale, archived, unlisted], [worktree(stale.path)], [session("s", stale.path)]);
		expect(tiles.map(tile => [tile.words, tile.bucket, tile.worktree, tile.session, tile.offersAgent])).toEqual([
			["Worktree missing", "missing", null, null, false],
			["Something else is at its folder", "missing", null, null, false],
			["Removed; its work is saved under refs/timber/arena/demo/codex-3", "missing", null, null, false],
			["Not in the worktree list", "missing", null, null, false],
		]);
		expect(tiles[0]!.note).toBe("Worktree missing. Timber made it at /w/codex-1.");
		expect(describeArenaSummary(tiles)).toBe("4 missing");
	});

	test("an Amp attempt that offers Start agent names its one-turn agent, so Start agent asks first (issue 940)", () => {
		const amp = attempt("amp-1", { tool: "amp", preset: "amp" });
		const codex = attempt("codex-1");
		const manual = attempt("manual-1", { tool: "manual", preset: "manual" });
		const running = attempt("amp-2", { tool: "amp", preset: "amp" });
		const gone = attempt("amp-3", { tool: "amp", preset: "amp", git: "missing" });
		const attempts = [amp, codex, manual, running, gone];
		const worktrees = attempts.map(each => worktree(each.path));
		const sessions = [session("r", running.path)];
		const read = (tools: Parameters<typeof arenaTiles>[7]) =>
			arenaTiles("demo", attempts, worktrees, listed => sessions.filter(candidate => candidate.path === listed.path), {}, null, () => false, tools).map(tile => tile.oneTurnAgent);
		// Only a tile that offers Start agent, for a tool Timber lists as `interactive: false`.
		expect(read(sampleArenaTools)).toEqual(["Amp", null, null, null, null]);
		// Until the tools are read, and when they could not be, nothing asks: Start agent starts at once, as before.
		expect(read(null)).toEqual([null, null, null, null, null]);
		expect(read({ state: "failed", message: "Timber did not answer." })).toEqual([null, null, null, null, null]);
		expect(read({ state: "older" })).toEqual([null, null, null, null, null]);
		expect(read({ state: "listed", tools: [{ tool: "amp", effort: false, interactive: true }] })).toEqual([null, null, null, null, null]);
		// Its session ended: the tile still offers Start agent, so it still asks.
		const ended = session("e", amp.path, { state: { kind: "exited", exitCode: 0, signal: null } });
		const [tile] = arenaTiles("demo", [amp], [worktree(amp.path)], () => [ended], {}, null, () => false, sampleArenaTools);
		expect([tile!.offersAgent, tile!.oneTurnAgent]).toEqual([true, "Amp"]);
		// Its agent's chip sleeps: no Start agent, so nothing to ask.
		const [asleep] = arenaTiles("demo", [amp], [worktree(amp.path)], () => [], {}, null, () => true, sampleArenaTools);
		expect([asleep!.offersAgent, asleep!.oneTurnAgent]).toEqual([false, null]);
	});

	test("changes are Timber's comparison once read, else the uncommitted files the list has", () => {
		const listed = worktree("/w/codex-1", { changes: { kind: "known", modified: ["a.ts", "b.ts"], untracked: ["c.ts"] } });
		expect(describeTileChanges(attempt("codex-1"), listed, null)).toEqual(["2 modified, 1 untracked"]);
		expect(describeTileChanges(attempt("codex-1"), worktree("/w/codex-1"), null)).toEqual(["No uncommitted changes"]);
		expect(describeTileChanges(attempt("codex-1"), worktree("/w/codex-1", { changes: { kind: "unknown", reason: "gone" } }), null)).toEqual(["Counting the changes"]);
		const inspection: ArenaInspection = {
			state: "inspected", arena: "demo", base: null, winner: null, takesName: false,
			attempts: [{
				...attempt("codex-1"), removed: false, archiveRef: null, reason: null,
				comparison: { commits: 2, committed: { files: 3, insertions: 84, deletions: 12 }, uncommitted: { files: 1, insertions: 6, deletions: 0 }, untracked: 0, ignored: 0 },
			}],
		};
		expect(describeTileChanges(attempt("codex-1"), listed, inspection)).toEqual(["2 commits: 3 files, +84 -12", "Uncommitted: 1 file, +6 -0. Untracked: none."]);
		expect(describeTileChanges(attempt("codex-1"), listed, { state: "failed", message: "no" })).toEqual(["2 modified, 1 untracked"]);
	});
});

describe("where a tile's screen goes", () => {
	test("shrinks to the box's width and never grows", () => {
		expect(previewPlacement({ width: 300, height: 160 }, { width: 600, height: 240 }, 24, 0)).toEqual({ scale: 0.5, top: 0 });
		expect(previewPlacement({ width: 800, height: 160 }, { width: 400, height: 100 }, 10, 0).scale).toBe(1);
	});

	test("moves up just enough that the rows down to the cursor are in sight", () => {
		// 24 rows of 10px at half size: the cursor on row 23 ends 120px down, inside a 160px box.
		expect(previewPlacement({ width: 300, height: 160 }, { width: 600, height: 240 }, 24, 23).top).toBe(0);
		// 48 rows of 10px at half size: row 47 ends 240px down, so the screen moves up 80px.
		expect(previewPlacement({ width: 300, height: 160 }, { width: 600, height: 480 }, 48, 47).top).toBe(-80);
	});
});

describe("the dashboard's view", () => {
	const tile = (label: string, fields: Partial<ArenaTile> = {}): ArenaTile => ({
		label, tool: "codex", worktree: worktree(`/w/${label}`), session: null, status: null, seen: false, words: "Not started", bucket: "not-started", offersAgent: true, oneTurnAgent: null,
		note: "No agent runs in this attempt. Start agent runs what Timber names for it.", changes: ["No uncommitted changes"], ...fields,
	});
	const props = (change: Partial<ArenaDashboardViewProps> = {}): ArenaDashboardViewProps => ({
		arena: "demo", detail: "3 attempts from main @ abcdef0", inspectCommand: "timber arena pick demo --inspect --json", inspectProblem: null,
		tiles: [
			tile("codex-1", { session: session("a", "/w/codex-1"), status: { kind: "working", progress: null }, words: "Working", bucket: "working", offersAgent: false, note: null }),
			tile("codex-2"),
			tile("manual-1", { worktree: worktree("/w/manual-1"), words: "Manual", bucket: "manual", offersAgent: false, note: "A manual attempt has no agent. Open it to work in it yourself." }),
			tile("codex-3", { worktree: null, words: "Worktree missing", bucket: "missing", offersAgent: false, note: "Worktree missing. Timber made it at /w/codex-3." }),
		],
		toolsRead: true, starting: null,
		onCompare() {}, onOpen() {}, onStartAgent() {}, onConfirmStart() {}, onCancelStart() {}, ...change,
	});

	test("shows the arena, its summary, Compare, and the read-only command that counts the changes", () => {
		const markup = renderToStaticMarkup(<ArenaDashboardView {...props()} />);
		expect(markup).toContain("<h2>Arena demo</h2>");
		expect(markup).toContain("3 attempts from main @ abcdef0");
		expect(markup).toContain(">Compare…</button>");
		expect(markup).toContain('<p class="arena-dashboard-summary" role="status">1 working, 1 not started, 1 manual, 1 missing</p>');
		expect(markup).toContain("<code>timber arena pick demo --inspect --json</code>");
	});

	test("one tile per attempt; Open on each with a worktree, Start agent only where offered, and none on a missing one", () => {
		const markup = renderToStaticMarkup(<ArenaDashboardView {...props()} />);
		expect(markup.match(/<article /g)).toHaveLength(4);
		expect(markup.match(/>Open</g)).toHaveLength(3);
		expect(markup.match(/>Start agent</g)).toHaveLength(1);
		expect(markup).toContain('aria-label="codex-3: Worktree missing"');
		expect(markup).toContain("Worktree missing. Timber made it at /w/codex-3.");
		expect(markup).not.toContain('aria-label="Open codex-3"');
		// A tile with a session shows its screen; the others say why they have none.
		expect(markup.match(/class="arena-tile-screen"/g)).toHaveLength(1);
		expect(markup).toContain("A manual attempt has no agent. Open it to work in it yourself.");
	});

	test("until Timber's tools are read, Start agent cannot be clicked (issue 940)", () => {
		const markup = renderToStaticMarkup(<ArenaDashboardView {...props({ toolsRead: false })} />);
		expect(markup).toContain('<button type="button" class="text-button" disabled="" title="Reading Timber&#x27;s tools first">Start agent</button>');
		expect(renderToStaticMarkup(<ArenaDashboardView {...props()} />)).toContain('<button type="button" class="text-button">Start agent</button>');
	});

	test("the tile that asks names its agent, says the task runs again, and shows the launch command, in place of its Start agent (issue 940)", () => {
		const amp = tile("amp-1", { tool: "amp", oneTurnAgent: "Amp" });
		const markup = renderToStaticMarkup(<ArenaDashboardView {...props({ tiles: [amp, tile("codex-2")], starting: "amp-1" })} />);
		expect(markup).toContain('role="group" aria-label="Start Amp again in amp-1?"');
		expect(markup).toContain("<p>Amp runs the task again, for one turn, on this attempt&#x27;s current work. Start it?</p>");
		expect(markup).toContain("<code>timber __app-arena launch demo --attempt amp-1</code>");
		expect(markup).toContain(">Cancel</button>");
		expect(markup).toContain(">Start Amp</button>");
		// Only the other tile still offers Start agent; Open stays on both.
		expect(markup.match(/>Start agent</g)).toHaveLength(1);
		expect(markup.match(/>Open</g)).toHaveLength(2);
		// No tile asks while none is starting, and a label whose tile has no one-turn agent asks nothing.
		expect(renderToStaticMarkup(<ArenaDashboardView {...props({ tiles: [amp] })} />)).not.toContain("arena-tile-question");
		expect(renderToStaticMarkup(<ArenaDashboardView {...props({ starting: "codex-2" })} />)).not.toContain("arena-tile-question");
	});

	test("says when the changes could not be counted", () => {
		const markup = renderToStaticMarkup(<ArenaDashboardView {...props({ inspectProblem: "The changes could not be counted: no" })} />);
		expect(markup).toContain('role="alert">The changes could not be counted: no</p>');
	});
});

describe("showing an arena's dashboard", () => {
	async function arenaStore() {
		const engine = createMockEngine([...sampleRepositories, sampleStatesRepository]);
		const store = createAppStore(engine, manualClock().schedule);
		store.start();
		await settle();
		await store.newArena({ repository: TIMBER, name: "demo", task: TASK, base: null, groups: [{ kind: "tool", tool: "codex", model: null, effort: null, runs: 2 }, { kind: "tool", tool: "manual", model: null, effort: null, runs: 1 }] });
		await settle();
		return { store, engine };
	}
	const agentOf = (store: ReturnType<typeof createAppStore>, name: string) => store.getState().terminals.find(candidate => candidate.name === name)!;

	test("the header shows it in place of the selected worktree, stays selected, and the worktree's sessions keep running", async () => {
		const { store } = await arenaStore();
		const selected = store.getState().selection;
		expect(sessionShown(onScreen(store.getState()))).not.toBeNull();
		store.showArena(TIMBER, "demo");
		const state = store.getState();
		expect(onScreen(state)).toEqual({ kind: "arena", repository: TIMBER, arena: "demo" });
		expect(state.selection).toEqual(selected);
		// Nothing of the worktree is on screen, so its sessions are not seen meanwhile.
		expect(sessionShown(onScreen(state))).toBeNull();
		expect(titleBarNames(state).branch).toBe("Arena demo");
		const markup = renderToStaticMarkup(<App store={store} />);
		expect(markup).toMatch(/<button type="button" class="arena-head selected" aria-current="true"/);
		expect(markup).toContain('aria-label="Arena demo"');
		expect(markup.match(/<article class="arena-tile/g)).toHaveLength(3);
		expect(markup).toContain('aria-label="manual-1: Manual"');
		// No worktree row is the one shown.
		expect(markup).not.toMatch(/class="row[^"]* selected"/);
	});

	test("a tile follows its agent's status live, with no reload", async () => {
		const { store, engine } = await arenaStore();
		store.showArena(TIMBER, "demo");
		const codex = agentOf(store, "codex-1");
		expect(renderToStaticMarkup(<App store={store} />)).toContain('aria-label="codex-1: Running"');
		engine.agentStatus(codex.id, "state=blocked:kind=permission");
		await settle();
		const markup = renderToStaticMarkup(<App store={store} />);
		expect(markup).toContain('aria-label="codex-1: Needs you: approval"');
		expect(markup).toContain("1 needs you, 1 running, 1 manual");
	});

	test("Open shows the attempt's session in its workspace, and choosing a worktree or the board puts the dashboard away", async () => {
		const { store } = await arenaStore();
		store.showArena(TIMBER, "demo");
		const codex = agentOf(store, "codex-2");
		store.revealSession(codex.id);
		expect(worktreeShown(onScreen(store.getState()))).not.toBeNull();
		expect(sessionShown(onScreen(store.getState()))?.id).toBe(codex.id);

		store.showArena(TIMBER, "demo");
		store.select(store.getState().selection!.worktree);
		expect(worktreeShown(onScreen(store.getState()))).not.toBeNull();

		store.showArena(TIMBER, "demo");
		store.openBoard(TIMBER);
		expect(boardShown(onScreen(store.getState()))).toBe(TIMBER);
		expect(onScreen(store.getState()).kind).toBe("board");
		store.showArena(TIMBER, "demo");
		expect(boardShown(onScreen(store.getState()))).toBeNull();
	});

	test("Start agent from the dashboard starts the attempt's agent and keeps the dashboard showing", async () => {
		const { store } = await arenaStore();
		const codex = agentOf(store, "codex-2");
		await store.closeTerminal(codex.id);
		await settle();
		store.showArena(TIMBER, "demo");
		expect(renderToStaticMarkup(<App store={store} />)).toContain('aria-label="codex-2: Not started"');
		const path = store.getState().repositories.find(each => each.path === TIMBER)!.worktrees.find(each => each.path.endsWith("arena-demo-codex-2"))!.path;
		store.startAttemptAgent({ repository: TIMBER, worktree: path, arena: "demo", attempt: "codex-2" }, true);
		await settle();
		expect(onScreen(store.getState()).kind).toBe("arena");
		expect(agentOf(store, "codex-2").state.kind).toBe("running");
		expect(renderToStaticMarkup(<App store={store} />)).toContain('aria-label="codex-2: Running"');
	});

	test("a pick from the dashboard that gave the winner the arena's name shows the winner, and the dashboard does not come back", async () => {
		const { store } = await arenaStore();
		// The worktree selected under the dashboard is one the pick removes.
		store.revealSession(agentOf(store, "codex-2").id);
		store.showArena(TIMBER, "demo");
		const picked = await store.pickArena({ repository: TIMBER, arena: "demo", winner: "codex-1", takeName: true });
		await settle();
		expect(picked.outcome).toBe("picked");
		const state = store.getState();
		expect(state.main).toBeNull();
		const selected = state.repositories.find(each => each.path === TIMBER)!.worktrees.find(each => each.id === state.selection!.worktree)!;
		expect(selected.branch).toBe("demo");
		expect(renderToStaticMarkup(<App store={store} />)).not.toContain('class="workspace arena-dashboard"');
	});

	test("nothing behind the issues board counts as on screen either", async () => {
		const { store } = await arenaStore();
		expect(sessionShown(onScreen(store.getState()))).not.toBeNull();
		store.openBoard(TIMBER);
		expect(sessionShown(onScreen(store.getState()))).toBeNull();
	});

	test("a watcher hears the session's size before the first draw, and nothing once it stopped", async () => {
		const { store, engine } = await arenaStore();
		const codex = agentOf(store, "codex-1");
		const heard: string[] = [];
		const stop = store.watchTerminal(codex.id, (draw, done) => {
			heard.push(draw.reset ? "draw" : "part");
			done();
		}, size => heard.push(`size ${size.cols}x${size.rows}`));
		await settle();
		expect(heard.slice(0, 2)).toEqual([`size ${engine.terminalSize(codex.id)!.cols}x${engine.terminalSize(codex.id)!.rows}`, "draw"]);
		expect(await engine.readTerminal(codex.id)).toMatchObject(engine.terminalSize(codex.id)!);
		stop();
		const late: string[] = [];
		store.watchTerminal(codex.id, () => {}, () => late.push("size"))();
		await settle();
		expect(late).toEqual([]);
	});

	test("an arena the store does not list, or a repository not in the list, is ignored", async () => {
		const { store } = await arenaStore();
		store.showArena("/nowhere", "demo");
		expect(store.getState().main).toBeNull();
		store.showArena(TIMBER, "other");
		expect(worktreeShown(onScreen(store.getState()))).not.toBeNull();
	});
});
