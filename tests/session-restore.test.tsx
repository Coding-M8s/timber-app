import { describe, expect, test } from "bun:test";
import { type MockEngine, type MockEngineOptions, createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { type MockSessionStorage, memorySessionStorage } from "../src/mainview/engine/mock-session-storage";
import { sleepingChipName } from "../src/shared/sleeping-sessions";
import { SAVED_SESSIONS_ELSEWHERE, SAVED_SESSIONS_HANDED_OVER, goneSavedWorktrees, restoreJobs } from "../src/mainview/store/restore";
import { type Chip, chipsOf, runningSessionCount, sessionsOf, shownChip, shownSession, wakeAwaited } from "../src/mainview/store/state";
import { QuitDialog } from "../src/mainview/components/QuitDialog";
import { renderToStaticMarkup } from "react-dom/server";
import { StoreProvider } from "../src/mainview/store/react";
import { createAppStore } from "../src/mainview/store/store";
import { takeTerminalFocus } from "../src/mainview/terminal-focus";
import type { Attention } from "../src/shared/attention";
import type { Repository } from "../src/shared/model";
import type { OpenTerminalRequest, TerminalSession } from "../src/shared/terminal";
import { type SavedSessions, parseSavedSessions, serializeSavedSessions } from "../src/shared/saved-sessions";
import { SLEEP_REFUSALS } from "../src/shared/sleep";

const settle = async (rounds = 8) => {
	for (let round = 0; round < rounds; round += 1) await Bun.sleep(0);
};
const TIMBER = "/work/timber";
const FEATURE = "/work/timber-worktrees/feat-github-issue-lookup";
const timberRepository = sampleRepositories[0]!;
const featureId = timberRepository.worktrees.find(worktree => worktree.path === FEATURE)!.id;
const primaryId = timberRepository.worktrees.find(worktree => worktree.path === TIMBER)!.id;

type Store = ReturnType<typeof createAppStore>;

function run(storage: MockSessionStorage, repositories: Repository[] = sampleRepositories, options: MockEngineOptions = {}, before: (engine: MockEngine) => void = () => {}) {
	const engine = createMockEngine(repositories, undefined, { savedSessions: storage, ...options });
	before(engine);
	const store = createAppStore(engine, () => () => {});
	store.start();
	return { engine, store };
}

/** Wait until a check holds, or a second passed. */
async function until(check: () => boolean, milliseconds = 1000): Promise<void> {
	const end = Date.now() + milliseconds;
	while (!check() && Date.now() < end) await Bun.sleep(1);
	if (!check()) throw new Error("did not happen in time");
}

const open = (store: Store, worktree: string, agent?: string) =>
	store.openTerminal({ repository: TIMBER, worktree, cols: 80, rows: 24, ...(agent ? { agent } : {}) });

const quit = async (engine: MockEngine, store: Store) => {
	if (!engine.requestQuit()) await store.confirmQuit();
	expect(engine.quitConfirmed()).toBe(true);
};

/** A first run with, in FEATURE, a terminal, Claude Code, and Codex, with Claude Code showing, and in TIMBER a terminal; FEATURE selected. */
async function firstRun(storage: MockSessionStorage) {
	const { engine, store } = run(storage);
	await settle();
	store.select(featureId);
	await open(store, FEATURE);
	await open(store, FEATURE, "Claude Code");
	await open(store, FEATURE, "Codex");
	store.select(primaryId);
	await open(store, TIMBER);
	await settle();
	const [terminal, claude, codex] = sessionsOf(store.getState(), featureId);
	store.select(featureId);
	store.showSession(claude!.id);
	await settle();
	return { engine, store, terminal: terminal!, claude: claude!, codex: codex! };
}

/** The chips of a worktree: a session as its kind, name, and state, a sleeping chip as "sleeping" and its name. */
const chips = (store: Store, worktree: string) => chipsOf(store.getState(), worktree).map(chip => chip.kind === "session" ? [chip.session.kind, chip.session.name, chip.session.state.kind] : ["sleeping", sleepingChipName(chip.chip.saved)]);
const sleeping = (store: Store, worktree: string) => chipsOf(store.getState(), worktree).filter((chip): chip is Extract<Chip, { kind: "sleeping" }> => chip.kind === "sleeping");

/** Show every chip of a worktree that sleeps, one after another, and wait until each runs. */
async function wakeAll(store: Store, worktree: string): Promise<void> {
	for (const chip of sleeping(store, worktree)) {
		store.showSession(chip.chip.id);
		await until(() => !sleeping(store, worktree).some(other => other.chip.id === chip.chip.id));
	}
	await settle();
}

describe("which saved sessions open, and how", () => {
	const saved: SavedSessions = {
		selected: "api",
		worktrees: {
			[featureId]: { shown: 0, sessions: [{ kind: "terminal" }] },
			[primaryId]: { shown: 0, sessions: [{ kind: "terminal" }] },
			api: { shown: 0, sessions: [{ kind: "terminal" }] },
			gone: { shown: 0, sessions: [{ kind: "terminal" }] },
			missing: { shown: 0, sessions: [{ kind: "terminal" }] },
			off: { shown: 0, sessions: [{ kind: "terminal" }] },
		},
	};
	const worktree = (id: string, path: string, pathExists = true) => ({ ...timberRepository.worktrees[1]!, id, path, pathExists });
	const repositories: Repository[] = [
		timberRepository,
		{ ...sampleRepositories[1]!, worktrees: [worktree("api", "/work/api-server"), worktree("missing", "/work/api-server-worktrees/missing", false)] },
		{ ...sampleRepositories[1]!, path: "/work/off", available: false, worktrees: [worktree("off", "/work/off")] },
	];

	test("the saved selected worktree first, then the rest in list order, and only what is listed with its folder there", () => {
		expect(restoreJobs(saved, repositories).map(job => [job.repository, job.worktreeId, job.path])).toEqual([
			["/work/api-server", "api", "/work/api-server"],
			[TIMBER, primaryId, TIMBER],
			[TIMBER, featureId, FEATURE],
		]);
		expect(restoreJobs({ worktrees: {} }, repositories)).toEqual([]);
		expect(restoreJobs({ selected: "gone", worktrees: saved.worktrees }, repositories).map(job => job.worktreeId)).toEqual([primaryId, featureId, "api"]);
	});

	test("only saved worktrees known to be gone are forgotten", () => {
		const id = (common: string, path: string) => [common, "verified", path].join("\0");
		const repo = (path: string, worktrees: { id: string; pathExists?: boolean }[], more: Partial<Repository> = {}): Repository =>
			({ ...timberRepository, path, worktrees: worktrees.map(entry => ({ ...timberRepository.worktrees[0]!, id: entry.id, path: entry.id, pathExists: entry.pathExists ?? true })), ...more });
		const store = { shown: 0, sessions: [{ kind: "terminal" as const }] };
		const saved: SavedSessions = { worktrees: { [id("/a/.git", "/a")]: store, [id("/a/.git", "/a-old")]: store, [id("/b/.git", "/b-old")]: store, [id("/c/.git", "/c")]: store } };
		const a = repo("/a", [{ id: id("/a/.git", "/a") }]);
		const b = repo("/b", [{ id: id("/b/.git", "/b") }]);
		// Every repository read and every folder there: an unlisted worktree is gone, and so is one of a repository no longer listed.
		expect(goneSavedWorktrees(saved, [a, b]).sort()).toEqual([id("/a/.git", "/a-old"), id("/b/.git", "/b-old"), id("/c/.git", "/c")].sort());
		// A repository that cannot be read may hold any of the others.
		expect(goneSavedWorktrees(saved, [a, repo("/b", [], { available: false })])).toEqual([id("/a/.git", "/a-old")]);
		expect(goneSavedWorktrees(saved, [a, repo("/b", [], { failure: "Timber failed" })])).toEqual([id("/a/.git", "/a-old")]);
		// A missing folder changes its worktree's id, so nothing of that repository is forgotten.
		expect(goneSavedWorktrees(saved, [a, repo("/b", [{ id: ["/b/.git", "registered", "/b"].join("\0"), pathExists: false }])])).toEqual([id("/a/.git", "/a-old")]);
	});
});

describe("sessions after a restart", () => {
	test("every worktree has its chips, in order, and only the selected worktree's shown chip runs", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		// Something else is selected in between: the last report of each worktree counts.
		first.store.select(primaryId);
		first.store.select(featureId);
		await quit(first.engine, first.store);
		const ids = [first.terminal.id, first.claude.id, first.codex.id];

		const { store, engine } = run(storage);
		await until(() => sessionsOf(store.getState(), featureId).length === 1);
		await settle(20);
		expect(chips(store, featureId)).toEqual([["sleeping", "Terminal"], ["agent", "Claude Code", "running"], ["sleeping", "Codex"]]);
		expect(chips(store, primaryId)).toEqual([["sleeping", "Terminal"]]);
		expect(shownSession(store.getState(), featureId)!.name).toBe("Claude Code");
		expect(store.getState().selection!.worktree).toBe(featureId);
		expect(store.getState().terminals).toHaveLength(1);
		expect(ids.includes(store.getState().terminals[0]!.id)).toBe(false);
		expect((await engine.listTerminals()).length).toBe(1);
		expect(store.getState().toasts).toEqual([]);
	});

	test("selecting another worktree starts its shown chip, and only that one", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await quit(first.engine, first.store);
		const { store } = run(storage);
		await until(() => sessionsOf(store.getState(), featureId).length === 1);
		store.select(primaryId);
		await until(() => sessionsOf(store.getState(), primaryId).length === 1);
		await settle();
		expect(chips(store, primaryId)).toEqual([["terminal", "Terminal", "running"]]);
		expect(chips(store, featureId)).toEqual([["sleeping", "Terminal"], ["agent", "Claude Code", "running"], ["sleeping", "Codex"]]);
		expect(shownChip(store.getState(), primaryId)!.kind).toBe("session");
	});

	test("each agent is back in its own conversation", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		const claudeConversation = first.engine.conversationOf(first.claude.id)!;
		const codexConversation = first.engine.conversationOf(first.codex.id)!;
		expect(claudeConversation).not.toBe(codexConversation);
		await quit(first.engine, first.store);

		const { engine, store } = run(storage);
		await until(() => sessionsOf(store.getState(), featureId).length === 1);
		await wakeAll(store, featureId);
		const [terminal, claude, codex] = chipsOf(store.getState(), featureId).map(chip => chip.kind === "session" ? chip.session : null);
		expect(terminal!.kind).toBe("terminal");
		expect(engine.conversationOf(claude!.id)).toBe(claudeConversation);
		expect(engine.conversationOf(codex!.id)).toBe(codexConversation);
		expect(claude!.command.endsWith(`--resume ${claudeConversation}`)).toBe(true);
		expect(codex!.command.endsWith(`resume ${codexConversation}`)).toBe(true);
	});

	test("showing a sleeping chip starts it, and it takes the chip's place as the shown one", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await quit(first.engine, first.store);
		const { store } = run(storage);
		await until(() => sessionsOf(store.getState(), featureId).length === 1);
		const [codex] = sleeping(store, featureId).slice(1);
		store.showSession(codex!.chip.id);
		expect(shownChip(store.getState(), featureId)!.kind).toBe("sleeping");
		await until(() => sessionsOf(store.getState(), featureId).length === 2);
		await settle();
		const shown = shownChip(store.getState(), featureId)!;
		expect(shown.kind === "session" && shown.session.name).toBe("Codex");
		expect(chips(store, featureId)).toEqual([["sleeping", "Terminal"], ["agent", "Claude Code", "running"], ["agent", "Codex", "running"]]);
		// Showing it again starts nothing more.
		store.showSession(sessionsOf(store.getState(), featureId)[0]!.id);
		await settle();
		expect(sessionsOf(store.getState(), featureId)).toHaveLength(2);
	});

	test("a conversation that is gone starts the agent fresh and says so", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		const gone = first.engine.conversationOf(first.claude.id)!;
		await quit(first.engine, first.store);

		const { engine, store } = run(storage, sampleRepositories, {}, next => next.missingConversations([gone]));
		await until(() => sessionsOf(store.getState(), featureId).length === 1);
		await wakeAll(store, featureId);
		const claude = sessionsOf(store.getState(), featureId).find(session => session.name === "Claude Code")!;
		expect(claude.state.kind).toBe("running");
		expect(claude.command).toContain("--session-id");
		expect(claude.command).not.toContain(gone);
		expect((await engine.readTerminal(claude.id))!.data).toContain("The saved conversation was not found, so Claude Code started fresh.");
		const codex = sessionsOf(store.getState(), featureId).find(session => session.name === "Codex")!;
		expect((await engine.readTerminal(codex.id))!.data).not.toContain("not found");
	});

	test("a renamed chip keeps its name, a default name is made again", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await first.store.savePreferences({ sessionNames: "branch" });
		await open(first.store, FEATURE, "Codex");
		await first.store.renameTerminal(first.terminal.id, "dev server");
		await settle();
		const names = sessionsOf(first.store.getState(), featureId).map(session => session.name);
		expect(names).toEqual(["dev server", "Claude Code", "Codex", "Codex: feat/github-issue-lookup"]);
		await quit(first.engine, first.store);

		const { store } = run(storage, sampleRepositories, {}, next => void next.savePreferences({ sessionNames: "branch" }));
		await until(() => sessionsOf(store.getState(), featureId).length === 1);
		// A chip that sleeps says the name it was saved with.
		expect(chips(store, featureId)[0]).toEqual(["sleeping", "dev server"]);
		await wakeAll(store, featureId);
		// The default names are made again by the naming Settings choose now, in the order the chips started: the last Codex showed, so it started first.
		expect(chips(store, featureId).map(chip => chip[1])).toEqual(["dev server", "Claude Code: feat/github-issue-lookup", "Codex: feat/github-issue-lookup 2", "Codex: feat/github-issue-lookup"]);
	});

	test("a closed session does not come back", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await first.store.closeTerminal(first.codex.id);
		await settle();
		await quit(first.engine, first.store);
		const { store } = run(storage);
		await until(() => sessionsOf(store.getState(), featureId).length === 1);
		await settle(20);
		expect(chips(store, featureId)).toEqual([["sleeping", "Terminal"], ["agent", "Claude Code", "running"]]);
	});

	test("a session that had ended does not come back", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		first.engine.endTerminal(first.terminal.id, 0);
		await settle();
		await quit(first.engine, first.store);
		const { store } = run(storage);
		await until(() => sessionsOf(store.getState(), featureId).length === 1);
		await settle(20);
		expect(chips(store, featureId)).toEqual([["agent", "Claude Code", "running"], ["sleeping", "Codex"]]);
		// The shown chip was the second of three; it is the first of the two now.
		expect(shownSession(store.getState(), featureId)!.name).toBe("Claude Code");
	});

	test("a Timber setup session does not come back", async () => {
		const storage = memorySessionStorage();
		const first = run(storage);
		await settle();
		first.engine.endWorktreeSetups(null);
		const started = await first.engine.openTerminal({ repository: TIMBER, worktree: FEATURE, timberWorktreeSetup: {}, cols: 80, rows: 24 });
		expect(started.outcome).toBe("opened");
		await open(first.store, FEATURE);
		await settle();
		await quit(first.engine, first.store);
		const { store } = run(storage);
		await until(() => chipsOf(store.getState(), featureId).length === 1);
		await settle(20);
		expect(chips(store, featureId)).toEqual([["sleeping", "Terminal"]]);
	});

	test("a worktree that no longer exists is skipped, and the rest still show", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await quit(first.engine, first.store);
		const withoutFeature: Repository[] = [{ ...timberRepository, worktrees: timberRepository.worktrees.filter(worktree => worktree.path !== FEATURE) }, sampleRepositories[1]!];
		const second = run(storage, withoutFeature);
		await until(() => chipsOf(second.store.getState(), primaryId).length === 1);
		await settle(20);
		expect(second.store.getState().savedChips.some(chip => chip.path === FEATURE)).toBe(false);
		expect(second.store.getState().terminals.some(session => session.path === FEATURE)).toBe(false);
		expect(second.store.getState().toasts).toEqual([]);
		await quit(second.engine, second.store);
		// The save holds only what is still listed.
		const read = parseSavedSessions(storage.read()!);
		expect(read.ok && Object.keys(read.saved.worktrees)).toEqual([primaryId]);
	});

	test("a repository removed from the list is skipped", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await quit(first.engine, first.store);
		const { store } = run(storage, [sampleRepositories[1]!]);
		await until(() => store.getState().loaded);
		await settle(20);
		expect(store.getState().terminals).toEqual([]);
		expect(store.getState().savedChips).toEqual([]);
		expect(store.getState().toasts).toEqual([]);
	});

	test("an agent that Settings no longer has keeps its chip asleep, says why in its pane, and is saved for when it is added again (issue 1221)", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await quit(first.engine, first.store);
		const text = storage.read()!.replace("\"agent\":\"Claude Code\"", "\"agent\":\"Gone\"");
		storage.write(text);
		const { store, engine } = run(storage);
		await until(() => store.getState().terminalProblem !== null);
		await settle(20);
		// It was the shown chip and started at once: it cannot start, so it sleeps on, and no toast says so.
		expect(store.getState().toasts).toEqual([]);
		expect(chips(store, featureId)).toEqual([["sleeping", "Terminal"], ["sleeping", "Gone"], ["sleeping", "Codex"]]);
		expect(store.getState().terminalProblem).toMatchObject({ worktree: featureId, agent: "Gone" });
		expect(store.getState().terminalProblem!.message).toContain("No agent called \"Gone\"");
		expect(store.getState().terminals).toEqual([]);
		engine.requestQuit();
		const read = parseSavedSessions(storage.read()!);
		expect(read.ok && read.saved.worktrees[featureId]!.sessions).toEqual([{ kind: "terminal" }, expect.objectContaining({ agent: "Gone", missed: 1 }), { kind: "agent", agent: "Codex", conversation: expect.any(String) }]);
	});

	/** FEATURE with a terminal and tmux beside each other in two panes, tmux renamed when `name` is given; then the app quits. */
	async function multiplexerRun(storage: MockSessionStorage, name?: string) {
		const { engine, store } = run(storage);
		await settle();
		// Sessions that end with the app, which is what the quit dialog counts here.
		await store.savePreferences({ keepSessions: false });
		store.select(featureId);
		await open(store, FEATURE);
		await store.openTerminal({ repository: TIMBER, worktree: FEATURE, cols: 80, rows: 24, multiplexer: "tmux" });
		const [terminal, tmux] = sessionsOf(store.getState(), featureId);
		if (name !== undefined) await store.renameTerminal(tmux!.id, name);
		await engine.reportPanes(featureId, { tree: { axis: "row", sizes: [0.5, 0.5], children: [{ tabs: [{ session: terminal!.id }], active: { session: terminal!.id } }, { tabs: [{ session: tmux!.id }], active: { session: tmux!.id } }] }, pinned: [] });
		store.showSession(terminal!.id);
		await settle();
		expect(engine.requestQuit()).toBe(false);
		expect(store.getState().quitRequest).toEqual({ live: 2, kept: 0, multiplexers: 1 });
		expect(renderToStaticMarkup(<StoreProvider store={store}><QuitDialog /></StoreProvider>)).toContain("but what runs in a multiplexer keeps running.");
		await store.confirmQuit();
		return tmux!;
	}

	test("a multiplexer is back in its pane, and starts the same command, so it attaches to its session (issue 1115)", async () => {
		const storage = memorySessionStorage();
		const before = await multiplexerRun(storage, "logs");
		const { engine, store } = run(storage);
		await settle(20);
		expect(chips(store, featureId)).toEqual([["terminal", "Terminal", "running"], ["sleeping", "logs"]]);
		await wakeAll(store, featureId);
		const [, after] = sessionsOf(store.getState(), featureId);
		expect(after).toMatchObject({ kind: "multiplexer", name: "logs", command: before.command });
		await quit(engine, store);
		const read = parseSavedSessions(storage.read()!);
		if (!read.ok) throw new Error("the save did not read");
		expect(read.saved.worktrees[featureId]).toMatchObject({
			sessions: [{ kind: "terminal" }, { kind: "multiplexer", multiplexer: "tmux", name: "logs" }],
			panes: { tree: { axis: "row", children: [{ tabs: [0] }, { tabs: [1] }] } },
		});
	});

	test("a multiplexer that Settings no longer has keeps its chip asleep, says why in its pane, and is saved with a miss (issues 1115 and 1221)", async () => {
		const storage = memorySessionStorage();
		await multiplexerRun(storage);
		const { engine, store } = run(storage);
		await settle(20);
		await store.savePreferences({ multiplexers: [] });
		store.showSession(sleeping(store, featureId)[0]!.chip.id);
		await until(() => store.getState().terminalProblem !== null);
		expect(store.getState().terminalProblem).toMatchObject({ worktree: featureId, agent: "tmux", message: 'No multiplexer called "tmux" is set in Settings, Multiplexers. Nothing was started.' });
		expect(chips(store, featureId)).toEqual([["terminal", "Terminal", "running"], ["sleeping", "tmux"]]);
		await quit(engine, store);
		expect(storage.read()).toContain('"multiplexer":"tmux","missed":1');
	});

	test("a multiplexer is not put to sleep (issue 1115)", async () => {
		const { engine, store } = run(memorySessionStorage());
		await settle();
		await store.openTerminal({ repository: TIMBER, worktree: FEATURE, cols: 80, rows: 24, multiplexer: "tmux" });
		const { id } = sessionsOf(store.getState(), featureId)[0]!;
		expect(await engine.sleepable([id])).toEqual({ [id]: SLEEP_REFUSALS.multiplexer });
		expect(await engine.sleepSessions({ sessions: [id] })).toEqual([{ id, outcome: "kept", reason: SLEEP_REFUSALS.multiplexer }]);
	});

	test("a start that failed leaves the chip asleep with why in its pane, and Start tries again", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await quit(first.engine, first.store);
		const { store, engine } = run(storage, sampleRepositories, {}, next => {
			const start = next.openTerminal.bind(next);
			let failures = 1;
			next.openTerminal = async request => {
				if (failures-- > 0) return { outcome: "failed", message: "Could not start it today." };
				return start(request);
			};
		});
		await until(() => store.getState().terminalProblem !== null);
		await settle(20);
		expect(store.getState().terminalProblem).toMatchObject({ worktree: featureId, message: "Could not start it today." });
		expect(store.getState().terminals).toEqual([]);
		const shown = shownChip(store.getState(), featureId)!;
		expect(shown.kind).toBe("sleeping");
		await store.startSavedChip(shown.kind === "sleeping" ? shown.chip.id : "");
		await settle();
		expect(chips(store, featureId)).toEqual([["sleeping", "Terminal"], ["agent", "Claude Code", "running"], ["sleeping", "Codex"]]);
		expect(store.getState().terminalProblem).toBeNull();
		expect((await engine.listTerminals()).length).toBe(1);
	});

	test("closing a sleeping chip forgets it: it is gone after the next restart", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await quit(first.engine, first.store);
		const second = run(storage);
		await until(() => sessionsOf(second.store.getState(), featureId).length === 1);
		const codex = sleeping(second.store, featureId)[1]!;
		await second.store.closeTerminal(codex.chip.id);
		expect(chips(second.store, featureId)).toEqual([["sleeping", "Terminal"], ["agent", "Claude Code", "running"]]);
		await quit(second.engine, second.store);
		const third = run(storage);
		await until(() => sessionsOf(third.store.getState(), featureId).length === 1);
		await settle(20);
		expect(chips(third.store, featureId)).toEqual([["sleeping", "Terminal"], ["agent", "Claude Code", "running"]]);
	});

	test("closing the shown sleeping chip chooses the one beside it, which stays asleep", async () => {
		const storage = memorySessionStorage();
		storage.write(serializeSavedSessions({ selected: primaryId, worktrees: { [featureId]: { shown: 1, sessions: [{ kind: "terminal", name: "one" }, { kind: "terminal", name: "two" }, { kind: "terminal", name: "three" }] } } }));
		const { store } = run(storage);
		await until(() => chipsOf(store.getState(), featureId).length === 3);
		const two = sleeping(store, featureId)[1]!;
		expect(shownChip(store.getState(), featureId)).toEqual(two);
		await store.closeTerminal(two.chip.id);
		await settle(20);
		expect(chips(store, featureId)).toEqual([["sleeping", "one"], ["sleeping", "three"]]);
		const shown = shownChip(store.getState(), featureId)!;
		expect(shown.kind === "sleeping" && shown.chip.saved).toEqual({ kind: "terminal", name: "three" });
		expect(sessionsOf(store.getState(), featureId)).toEqual([]);
	});

	test("closing the shown session in the selected worktree leaves its sleeping neighbour asleep, with Start", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await quit(first.engine, first.store);
		const { store } = run(storage);
		await until(() => sessionsOf(store.getState(), featureId).length === 1);
		const claude = sessionsOf(store.getState(), featureId)[0]!;
		// What the strip does: choose the neighbour without starting it, then close.
		const next = sleeping(store, featureId)[1]!;
		store.showSession(next.chip.id, false);
		store.showSession(claude.id, false);
		store.showSession(next.chip.id, false);
		await store.closeTerminal(claude.id);
		await settle(20);
		expect(sessionsOf(store.getState(), featureId)).toEqual([]);
		expect(chips(store, featureId)).toEqual([["sleeping", "Terminal"], ["sleeping", "Codex"]]);
		expect(shownChip(store.getState(), featureId)!.kind).toBe("sleeping");
		// Closing the shown running session itself also leaves the next chip asleep.
		store.showSession(sleeping(store, featureId)[0]!.chip.id);
		await until(() => sessionsOf(store.getState(), featureId).length === 1);
		await store.closeTerminal(sessionsOf(store.getState(), featureId)[0]!.id);
		await settle(20);
		expect(chips(store, featureId)).toEqual([["sleeping", "Codex"]]);
		// Reading the list again, with the same worktree selected, starts nothing.
		await store.refresh();
		await store.reloadRepository(TIMBER);
		await settle(20);
		expect(sessionsOf(store.getState(), featureId)).toEqual([]);
		expect(chips(store, featureId)).toEqual([["sleeping", "Codex"]]);
	});

	test("closing a sleeping chip while it starts leaves nothing running", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await quit(first.engine, first.store);
		let release = () => {};
		const gate = new Promise<void>(resolve => void (release = resolve));
		const { store, engine } = run(storage, sampleRepositories, {}, next => {
			const start = next.openTerminal.bind(next);
			next.openTerminal = async request => {
				const result = await start(request);
				await gate;
				return result;
			};
		});
		await until(() => store.getState().operations.some(operation => operation.kind === "open-terminal"));
		// The engine already told the window of the session; the answer is still on its way.
		const claudeChip = store.getState().savedChips.find(chip => chip.worktree === featureId && chip.index === 1)!;
		await store.closeTerminal(claudeChip.id);
		release();
		await settle(30);
		expect(sessionsOf(store.getState(), featureId)).toEqual([]);
		expect(chips(store, featureId).some(chip => chip[1] === "Claude Code")).toBe(false);
		expect((await engine.listTerminals()).length).toBe(0);
	});

	test("showing the Workspace tab starts the shown chip of a worktree selected on another tab", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await quit(first.engine, first.store);
		const { store } = run(storage);
		await until(() => sessionsOf(store.getState(), featureId).length === 1);
		store.select(primaryId);
		await until(() => sessionsOf(store.getState(), primaryId).length === 1);
		await store.closeTerminal(sessionsOf(store.getState(), primaryId)[0]!.id);
		await settle(10);
		expect(chips(store, primaryId)).toEqual([]);
		store.select(featureId);
		store.showTab("pull-request");
		store.showSession(sleeping(store, featureId)[0]!.chip.id, false);
		await settle(20);
		expect(sessionsOf(store.getState(), featureId)).toHaveLength(1);
		store.showTab("workspace");
		await until(() => sessionsOf(store.getState(), featureId).length === 2);
	});

	test("choosing another worktree's row from the Pull request tab wakes its shown chip, and not the one it leaves (issue 1145)", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await quit(first.engine, first.store);
		const { store } = run(storage);
		await until(() => sessionsOf(store.getState(), featureId).length === 1);
		store.showTab("pull-request");
		store.showSession(sleeping(store, featureId)[0]!.chip.id, false);
		await settle(20);
		expect(sessionsOf(store.getState(), featureId)).toHaveLength(1);
		store.showWorktree(primaryId);
		await until(() => sessionsOf(store.getState(), primaryId).length === 1);
		await settle(20);
		expect(store.getState().tab).toBe("workspace");
		expect(sessionsOf(store.getState(), featureId)).toHaveLength(1);
	});

	test("a click on the Workspace tab wakes a sleeping shown chip, and its terminal, once started, takes the keyboard", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await quit(first.engine, first.store);
		const { store } = run(storage);
		await until(() => sessionsOf(store.getState(), featureId).length === 1);
		store.showTab("pull-request");
		store.showSession(sleeping(store, featureId)[0]!.chip.id, false);
		await settle(20);
		// The wish is the window's one: forget any an earlier step left.
		takeTerminalFocus(featureId);
		const { Workspace } = await import("../src/mainview/components/Workspace");
		let tab: { props: { onClick: () => void } } | undefined;
		function Probe() {
			const find = (node: unknown): typeof tab => {
				if (Array.isArray(node)) return node.map(find).find(Boolean);
				if (typeof node !== "object" || node === null || !("props" in node)) return undefined;
				const props = (node as { props: Record<string, unknown> }).props;
				return props.id === "tab-workspace" ? node as typeof tab : find(props.children);
			};
			tab = find(Workspace());
			return null;
		}
		renderToStaticMarkup(<StoreProvider store={store}><Probe /></StoreProvider>);
		tab!.props.onClick();
		expect(store.getState().tab).toBe("workspace");
		// The chip starts, and the terminal it becomes is the shown one, which a wish is for.
		await until(() => sessionsOf(store.getState(), featureId).length === 2);
		const woken = shownSession(store.getState(), featureId);
		expect(woken?.state.kind).toBe("running");
		await Bun.sleep(5);
		expect(takeTerminalFocus(featureId)).toBe(true);
	});

	test("revealing a sleeping chip from another tab shows its worktree's Workspace tab, starts it, and asks its terminal for the keyboard (issue 1008)", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await quit(first.engine, first.store);
		const { store } = run(storage);
		await until(() => sessionsOf(store.getState(), featureId).length === 1);
		store.select(primaryId);
		store.showTab("pull-request");
		await settle(20);
		takeTerminalFocus(featureId);
		const chip = sleeping(store, featureId)[0]!.chip.id;
		store.revealSession(chip);
		expect(store.getState().selection?.worktree).toBe(featureId);
		expect(store.getState().tab).toBe("workspace");
		expect(store.getState().shownSessions[featureId]).toBe(chip);
		await until(() => sessionsOf(store.getState(), featureId).length === 2);
		expect(shownSession(store.getState(), featureId)?.state.kind).toBe("running");
		expect(takeTerminalFocus(featureId)).toBe(true);
	});

	test("revealing a chip put to sleep shows it and leaves it asleep", async () => {
		const storage = memorySessionStorage();
		const { store } = run(storage);
		await settle();
		store.select(featureId);
		await open(store, FEATURE, "Claude Code");
		const agent = store.getState().terminals.at(-1)!.id;
		await store.sleepSession(agent);
		const chip = sleeping(store, featureId)[0]!.chip.id;
		store.select(primaryId);
		takeTerminalFocus(featureId);
		store.revealSession(chip);
		await settle(20);
		// No terminal will show, so nothing is asked that a later one would take.
		expect(takeTerminalFocus(featureId)).toBe(false);
		expect(store.getState().selection?.worktree).toBe(featureId);
		expect(store.getState().shownSessions[featureId]).toBe(chip);
		expect(sessionsOf(store.getState(), featureId)).toHaveLength(0);
	});

	test("a press that names a chip put to sleep or snoozed starts it (issue 1221)", async () => {
		const { store } = run(memorySessionStorage());
		await settle();
		store.select(featureId);
		await open(store, FEATURE, "Claude Code");
		await store.sleepSession(store.getState().terminals.at(-1)!.id);
		const chip = sleeping(store, featureId)[0]!.chip.id;
		store.select(primaryId);
		store.revealSession(chip, true);
		await until(() => sessionsOf(store.getState(), featureId).length === 1);
	});

	test("a take that failed still gives what sleeps its chips (issue 1221)", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await quit(first.engine, first.store);
		const { store } = run(storage, sampleRepositories, {}, next => {
			const take = next.takeSavedSessions.bind(next);
			next.takeSavedSessions = async () => {
				await take();
				throw new Error("The request took too long.");
			};
		});
		await until(() => sleeping(store, featureId).length === 3);
	});

	test("a chip never shown survives two restarts, and its miss count does not grow", async () => {
		const storage = memorySessionStorage();
		const saved: SavedSessions = {
			selected: primaryId,
			worktrees: {
				[primaryId]: { shown: 0, sessions: [{ kind: "terminal" }] },
				[featureId]: { shown: 0, sessions: [{ kind: "terminal", name: "one" }, { kind: "agent", agent: "Codex", missed: 1 }, { kind: "terminal", name: "three", missed: 2 }] },
			},
		};
		storage.write(serializeSavedSessions(saved));
		for (let launch = 0; launch < 2; launch += 1) {
			const { store, engine } = run(storage);
			await until(() => sessionsOf(store.getState(), primaryId).length === 1);
			await settle(20);
			expect(sessionsOf(store.getState(), featureId)).toEqual([]);
			await quit(engine, store);
			const read = parseSavedSessions(storage.read()!);
			expect(read.ok && read.saved.worktrees[featureId]).toEqual(saved.worktrees[featureId]);
		}
	});

	test("sleeping chips are not running sessions, and do not stop the app from quitting", async () => {
		const storage = memorySessionStorage();
		storage.write(serializeSavedSessions({ worktrees: { [featureId]: { shown: 0, sessions: [{ kind: "terminal" }, { kind: "agent", agent: "Codex" }] } } }));
		const { store, engine } = run(storage);
		await until(() => chipsOf(store.getState(), featureId).length === 2);
		await settle(20);
		expect(sessionsOf(store.getState(), featureId)).toEqual([]);
		expect(runningSessionCount(store.getState(), featureId)).toBe(0);
		// Nothing runs, so the quit goes ahead without a question.
		expect(engine.requestQuit()).toBe(true);
		expect(store.getState().quitRequest).toBeNull();
		const read = parseSavedSessions(storage.read()!);
		expect(read.ok && read.saved.worktrees[featureId]!.sessions).toHaveLength(2);
	});

	test("removing a worktree drops its sleeping chips", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await quit(first.engine, first.store);
		const { store, engine } = run(storage);
		await until(() => sessionsOf(store.getState(), featureId).length === 1);
		store.select(primaryId);
		await until(() => sessionsOf(store.getState(), primaryId).length === 1);
		expect(sleeping(store, featureId)).toHaveLength(2);
		const preview = await store.previewDone({ repository: TIMBER, path: FEATURE, options: { keepBranch: false, keepIgnored: false, base: null, review: "keep" } });
		if (preview.outcome !== "previewed") throw new Error("No preview");
		expect((await store.applyDone({ repository: TIMBER, path: FEATURE, preview: preview.id })).outcome).toBe("removed");
		await settle(20);
		expect(chipsOf(store.getState(), featureId)).toEqual([]);
		await quit(engine, store);
		const read = parseSavedSessions(storage.read()!);
		expect(read.ok && Object.keys(read.saved.worktrees)).toEqual([primaryId]);
	});

	test("restored chips keep the saved order when they start out of order", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await quit(first.engine, first.store);
		const { store, engine } = run(storage);
		await until(() => sessionsOf(store.getState(), featureId).length === 1);
		// Codex first, then the terminal, then a new session of the person's own.
		const [terminal, codex] = sleeping(store, featureId);
		store.showSession(codex!.chip.id);
		await until(() => sessionsOf(store.getState(), featureId).length === 2);
		store.showSession(terminal!.chip.id);
		await until(() => sessionsOf(store.getState(), featureId).length === 3);
		await open(store, FEATURE);
		await settle();
		expect(chips(store, featureId)).toEqual([["terminal", "Terminal", "running"], ["agent", "Claude Code", "running"], ["agent", "Codex", "running"], ["terminal", "Terminal 2", "running"]]);
		await quit(engine, store);
		const read = parseSavedSessions(storage.read()!);
		expect(read.ok && read.saved.worktrees[featureId]!.sessions.map(session => session.kind === "agent" ? session.agent : "terminal")).toEqual(["terminal", "Claude Code", "Codex", "terminal"]);
	});

	test("a worktree not visited after a restart keeps its shown chip over the next restart", async () => {
		const storage = memorySessionStorage();
		storage.write(serializeSavedSessions({
			selected: primaryId,
			worktrees: {
				[primaryId]: { shown: 0, sessions: [{ kind: "terminal" }] },
				[featureId]: { shown: 2, sessions: [{ kind: "terminal", name: "one" }, { kind: "terminal", name: "two" }, { kind: "terminal", name: "three" }] },
			},
		}));
		const second = run(storage);
		await until(() => chipsOf(second.store.getState(), featureId).length === 3);
		await settle(20);
		expect(second.store.getState().selection!.worktree).toBe(primaryId);
		await quit(second.engine, second.store);
		const read = parseSavedSessions(storage.read()!);
		expect(read.ok && read.saved.worktrees[featureId]!.shown).toBe(2);
		const third = run(storage);
		await until(() => chipsOf(third.store.getState(), featureId).length === 3);
		await settle(20);
		expect(chips(third.store, featureId)[2]).toEqual(["sleeping", "three"]);
		expect(shownChip(third.store.getState(), featureId)!.kind).toBe("sleeping");
		third.store.select(featureId);
		await until(() => sessionsOf(third.store.getState(), featureId).length === 1);
		expect(shownSession(third.store.getState(), featureId)!.name).toBe("three");
	});

	test("a repository that is unavailable keeps its saved sessions for a later launch", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await quit(first.engine, first.store);
		const away: Repository[] = [{ ...timberRepository, available: false, worktrees: [] }, sampleRepositories[1]!];
		const second = run(storage, away);
		await until(() => second.store.getState().loaded);
		await settle(20);
		expect(second.store.getState().terminals).toEqual([]);
		await quit(second.engine, second.store);
		const third = run(storage);
		await until(() => chipsOf(third.store.getState(), featureId).length === 3 && chipsOf(third.store.getState(), primaryId).length === 1);
	});

	test("a reloaded window has its sleeping chips again, and not one that was closed (issue 1221)", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await quit(first.engine, first.store);
		const { engine, store } = run(storage);
		await until(() => chipsOf(store.getState(), featureId).length === 3);
		await settle(20);
		await store.closeTerminal(sleeping(store, featureId)[0]!.chip.id);
		await settle(20);
		const again = createAppStore(engine, () => () => {});
		again.start();
		await until(() => sleeping(again, featureId).length === 1 && sleeping(again, primaryId).length === 1);
		await settle(20);
		// The one that runs is its session, not a chip that sleeps beside it, and it is still the one shown.
		expect(chips(again, featureId)).toEqual([["sleeping", "Codex"], ["agent", "Claude Code", "running"]]);
		expect(shownSession(again.getState(), featureId)?.kind).toBe("agent");
	});

	test("a repository that could not be read at launch has its chips once it is listed, and only once (issue 1221)", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await quit(first.engine, first.store);
		const away: Repository[] = [{ ...timberRepository, available: false, worktrees: [] }, sampleRepositories[1]!];
		const { engine, store } = run(storage, away);
		await until(() => store.getState().loaded);
		await settle(20);
		expect(chips(store, featureId)).toEqual([]);
		engine.setRepositories(sampleRepositories);
		await store.refresh();
		await until(() => sleeping(store, featureId).length === 3 && sleeping(store, primaryId).length === 1);
		engine.setRepositories(away);
		await store.refresh();
		engine.setRepositories(sampleRepositories);
		await store.refresh();
		await settle(20);
		expect([sleeping(store, featureId).length, sleeping(store, primaryId).length, store.getState().terminals]).toEqual([3, 1, []]);
	});

	test("a session a phone woke before the window had its chip gets no second chip, and closing it brings none back (issue 1221)", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await quit(first.engine, first.store);
		const away: Repository[] = [{ ...timberRepository, available: false, worktrees: [] }, sampleRepositories[1]!];
		const { engine, store } = run(storage, away);
		await until(() => store.getState().loaded);
		await settle(20);
		const [terminal] = (await engine.readSleepingSaved()).find(entry => entry.worktree === featureId)!.sessions;
		// The engine can read the repository again, and the window does not know yet.
		engine.setRepositories(sampleRepositories);
		const started = await engine.openTerminal({ repository: TIMBER, worktree: FEATURE, cols: 80, rows: 24, restore: { worktree: featureId, index: terminal!.index } });
		if (started.outcome !== "opened") throw new Error(started.message);
		await store.refresh();
		await until(() => sleeping(store, featureId).length === 2);
		await settle(20);
		expect(chips(store, featureId).map(([kind]) => kind)).toEqual(["sleeping", "sleeping", "terminal"]);
		await store.closeTerminal(started.session.id);
		await settle(20);
		expect(chips(store, featureId).map(([kind]) => kind)).toEqual(["sleeping", "sleeping"]);
	});

	test("a repository removed from the list keeps its sessions while another worktree's folder is missing, and drops them once every one is read", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await quit(first.engine, first.store);
		// The api-server sample has a worktree whose folder is missing, so the timber worktrees may still be among its ids.
		const unsure = run(storage, [sampleRepositories[1]!]);
		await until(() => unsure.store.getState().loaded);
		await settle(20);
		await quit(unsure.engine, unsure.store);
		const kept = parseSavedSessions(storage.read()!);
		expect(kept.ok && Object.keys(kept.saved.worktrees).sort()).toEqual([featureId, primaryId].sort());
		const allThere: Repository[] = [{ ...sampleRepositories[1]!, worktrees: sampleRepositories[1]!.worktrees.filter(worktree => worktree.pathExists) }];
		const sure = run(storage, allThere);
		await until(() => sure.store.getState().loaded);
		await settle(20);
		await quit(sure.engine, sure.store);
		const dropped = parseSavedSessions(storage.read()!);
		expect(dropped.ok && dropped.saved.worktrees).toEqual({});
	});

	test("quitting after a restart keeps every chip that never started, in its order, and the one that ran", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await quit(first.engine, first.store);
		const before = parseSavedSessions(storage.read()!);
		const second = run(storage);
		await until(() => second.store.getState().terminals.length === 1);
		await quit(second.engine, second.store);
		const after = parseSavedSessions(storage.read()!);
		expect(after.ok && after.saved).toEqual(before.ok && before.saved);
	});

	test("the sessions are shown once per run", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await quit(first.engine, first.store);
		const { engine, store } = run(storage);
		await until(() => sessionsOf(store.getState(), featureId).length === 1);
		// The window reloads: a new store on the same engine. The saved sessions are not answered again; what sleeps still gets its chips (issue 1221).
		const again = createAppStore(engine, () => () => {});
		again.start();
		await until(() => again.getState().loaded);
		await settle(20);
		await until(() => chipsOf(again.getState(), featureId).length === 3);
		expect(sessionsOf(again.getState(), featureId)).toHaveLength(1);
		expect((await engine.listTerminals()).length).toBe(1);
		expect(await engine.takeSavedSessions()).toBeNull();
		await quit(engine, store);
		const next = run(storage);
		await until(() => chipsOf(next.store.getState(), featureId).length === 3);
	});

	test("nothing is saved while the app runs", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await first.store.renameTerminal(first.terminal.id, "dev");
		await first.store.closeTerminal(first.codex.id);
		await settle();
		expect(storage.read()).toBeNull();
		await quit(first.engine, first.store);
		expect(storage.read()).not.toBeNull();
	});

	test("quitting with nothing open saves that", async () => {
		const storage = memorySessionStorage();
		const first = run(storage);
		await settle();
		await open(first.store, FEATURE);
		await first.store.closeTerminal(sessionsOf(first.store.getState(), featureId)[0]!.id);
		await settle();
		expect(first.engine.requestQuit()).toBe(true);
		expect(parseSavedSessions(storage.read()!)).toEqual({ ok: true, saved: { selected: primaryId, worktrees: {} } });
		const { engine, store } = run(storage);
		await until(() => store.getState().loaded);
		await settle(20);
		expect(store.getState().terminals).toEqual([]);
		expect(await engine.takeSavedSessions()).toBeNull();
	});

	test("a crash keeps the older save", async () => {
		const storage = memorySessionStorage();
		const first = run(storage);
		await settle();
		await open(first.store, FEATURE);
		await quit(first.engine, first.store);
		const second = run(storage);
		await until(() => chipsOf(second.store.getState(), featureId).length === 1);
		await open(second.store, FEATURE);
		await open(second.store, FEATURE);
		await settle();
		expect(chipsOf(second.store.getState(), featureId)).toHaveLength(3);
		// Dropped without quitting.
		const third = run(storage);
		await until(() => chipsOf(third.store.getState(), featureId).length === 1);
		await settle(20);
		expect(chips(third.store, featureId)).toEqual([["sleeping", "Terminal"]]);
	});

	test("a damaged or newer save shows nothing and does not throw", async () => {
		for (const text of ["{oops", "{\"version\":2,\"worktrees\":{}}"]) {
			const storage = memorySessionStorage();
			storage.write(text);
			const { store } = run(storage);
			await until(() => store.getState().loaded);
			await settle(20);
			expect(store.getState().terminals).toEqual([]);
			expect(store.getState().savedChips).toEqual([]);
			expect(store.getState().toasts).toEqual([]);
		}
	});

	test("the person's own choice of chip before the saved ones show wins", async () => {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await quit(first.engine, first.store);
		const { store } = run(storage, sampleRepositories, { terminalMilliseconds: 20 });
		await until(() => chipsOf(store.getState(), featureId).length === 3);
		const [terminal] = sleeping(store, featureId);
		store.showSession(terminal!.chip.id);
		await until(() => sessionsOf(store.getState(), featureId).length === 2);
		await Bun.sleep(30);
		const shown = shownChip(store.getState(), featureId)!;
		expect(shown.kind === "session" && shown.session.kind).toBe("terminal");
	});

	test("what the window tells the engine names the selected worktree's id and its shown chip", async () => {
		const storage = memorySessionStorage();
		const { engine, store } = run(storage);
		const told: Attention[] = [];
		const attend = engine.attend.bind(engine);
		engine.attend = attention => {
			told.push(attention);
			attend(attention);
		};
		await settle();
		store.select(featureId);
		await open(store, FEATURE);
		await open(store, FEATURE);
		const [one] = sessionsOf(store.getState(), featureId);
		store.showSession(one!.id);
		await settle();
		expect(told.at(-1)).toMatchObject({ selected: { repository: TIMBER, worktree: FEATURE, id: featureId }, session: one!.id });
	});
});

describe("sessions the host kept", () => {
	test("the session that took a saved chip's place is that chip, and nothing starts a second time", async () => {
		const id = "6f1c2a3e-1111-4222-8333-444455556666";
		const adopted: TerminalSession = {
			id, kind: "terminal", name: "Terminal", repository: TIMBER, worktree: featureId, path: FEATURE, shell: "/bin/sh", command: "/bin/sh",
			state: { kind: "running" }, status: null, children: [], kept: true, restored: { worktree: featureId, index: 0 },
		};
		const saved: SavedSessions = { selected: featureId, worktrees: { [featureId]: { shown: 0, sessions: [{ kind: "terminal", kept: id }] } } };
		const mock = createMockEngine();
		const opened: string[] = [];
		const engine = {
			...mock,
			listTerminals: async () => [adopted],
			takeSavedSessions: async () => saved,
			openTerminal: async (request: OpenTerminalRequest) => {
				opened.push(request.worktree);
				return mock.openTerminal(request);
			},
		};
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		store.select(featureId);
		await settle();
		store.showSession(id);
		await settle();
		const shown = chips(store, featureId);
		expect(shown).toEqual([["terminal", "Terminal", "running"]]);
		expect(sleeping(store, featureId)).toEqual([]);
		expect(opened).toEqual([]);
		expect(store.getState().terminals.map(session => session.kept)).toEqual([true]);
	});

	test("three kept sessions in one worktree come back in their saved order, with the saved chip shown, and none starts again", async () => {
		const ids = ["6f1c2a3e-1111-4222-8333-000000000001", "6f1c2a3e-1111-4222-8333-000000000002", "6f1c2a3e-1111-4222-8333-000000000003"];
		const CONVERSATION = "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a11";
		const record = (index: number, kind: "terminal" | "agent", name: string): TerminalSession => ({
			id: ids[index]!, kind, name, repository: TIMBER, worktree: featureId, path: FEATURE, shell: "/bin/sh", command: "/bin/sh",
			state: { kind: "running" }, status: null, children: [], kept: true, restored: { worktree: featureId, index },
		});
		const adopted = [record(0, "terminal", "Terminal"), record(1, "agent", "Claude Code"), record(2, "agent", "Codex")];
		const saved: SavedSessions = {
			selected: featureId,
			worktrees: {
				[featureId]: {
					shown: 1,
					sessions: [
						{ kind: "terminal", kept: ids[0]! },
						{ kind: "agent", agent: "Claude Code", conversation: CONVERSATION, kept: ids[1]! },
						{ kind: "agent", agent: "Codex", kept: ids[2]! },
					],
				},
			},
		};
		const mock = createMockEngine();
		const opened: OpenTerminalRequest[] = [];
		const engine = {
			...mock,
			// The host hands its sessions over in its own order, not the saved one.
			listTerminals: async () => [adopted[2]!, adopted[0]!, adopted[1]!],
			takeSavedSessions: async () => saved,
			openTerminal: async (request: OpenTerminalRequest) => {
				opened.push(request);
				return mock.openTerminal(request);
			},
		};
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		expect(store.getState().selection).toMatchObject({ worktree: featureId });
		expect(chips(store, featureId)).toEqual([["terminal", "Terminal", "running"], ["agent", "Claude Code", "running"], ["agent", "Codex", "running"]]);
		expect(shownSession(store.getState(), featureId)?.id).toBe(ids[1]);
		expect(sleeping(store, featureId)).toEqual([]);
		expect(opened).toEqual([]);
	});
});

describe("saved sessions another running copy of the app owns (issue 903)", () => {
	const theirs: SavedSessions = { selected: featureId, worktrees: { [featureId]: { shown: 0, sessions: [{ kind: "terminal", name: "theirs" }] } } };
	const toastTexts = (store: Store) => store.getState().toasts.map(toast => toast.text);

	test("a guest says why no session came back, and shows that copy's sessions asleep once it quits, keeping the selection", async () => {
		const { engine, store } = run(memorySessionStorage(), sampleRepositories, {}, engine => engine.savedSessionsOwnedElsewhere(null));
		await settle();
		expect(toastTexts(store)).toContain(SAVED_SESSIONS_ELSEWHERE);
		expect(sleeping(store, featureId)).toEqual([]);
		store.select(primaryId);
		await settle();
		engine.savedSessionsOwnedElsewhere(theirs);
		await until(() => sleeping(store, featureId).length === 1);
		expect(chips(store, featureId)).toEqual([["sleeping", "theirs"]]);
		expect(toastTexts(store)).toContain(SAVED_SESSIONS_HANDED_OVER);
		// The person's selection stays, and nothing started.
		expect(store.getState().selection?.worktree).toBe(primaryId);
		expect(sessionsOf(store.getState(), featureId)).toEqual([]);
	});

	test("the copy that owns them says nothing", async () => {
		const { store } = run(memorySessionStorage());
		await settle();
		expect(toastTexts(store)).not.toContain(SAVED_SESSIONS_ELSEWHERE);
	});
});

describe("a sleeping chip chosen while another session starts (issue 1400)", () => {
	const size = { cols: 80, rows: 24 };
	const chop = (store: Store) => store.runChop(TIMBER, featureId, "Test", size, { approve: "bun test" });
	const review = (store: Store) => store.startReviewAgent(featureId, "Look at this.", size);
	/**
	 * A second run: Claude Code's chip woke as the chosen one, the terminal's and Codex's still sleep. From then on the
	 * engine holds its answer to a plain start, a chop's, and a review agent's until `release`; with `fail`, a chop fails.
	 */
	async function secondRun(fail?: string) {
		const storage = memorySessionStorage();
		const first = await firstRun(storage);
		await quit(first.engine, first.store);
		let release!: () => void;
		const held = new Promise<void>(resolve => {
			release = resolve;
		});
		const asked: string[] = [];
		const { store } = run(storage, sampleRepositories, {}, engine => {
			const openTerminal = engine.openTerminal.bind(engine);
			const runChop = engine.runChop.bind(engine);
			engine.openTerminal = async request => {
				if (request.restore === undefined) await held;
				return openTerminal(request);
			};
			engine.runChop = async request => {
				asked.push(request.chop);
				await held;
				return fail === undefined ? runChop(request) : { outcome: "failed", message: fail };
			};
		});
		await until(() => sleeping(store, featureId).length === 2);
		await settle();
		const [terminal] = sleeping(store, featureId);
		return { store, terminal: terminal!.chip, release, asked };
	}

	/** Start something else, choose the sleeping chip before it is answered, then answer. */
	async function chooseWhile(run: Awaited<ReturnType<typeof secondRun>>, start: (store: Store) => Promise<unknown>) {
		const { store, terminal, release } = run;
		const before = sessionsOf(store.getState(), featureId).length;
		const other = start(store);
		await settle();
		store.showSession(terminal.id);
		await settle();
		release();
		await other;
		await until(() => sleeping(store, featureId).length === 1);
		await settle();
		return { started: sessionsOf(store.getState(), featureId).length - before };
	}

	const woken = (run: Awaited<ReturnType<typeof secondRun>>) => ({ worktree: featureId, index: run.terminal.index });

	test.each([
		["a new terminal", (store: Store) => open(store, FEATURE)],
		["a chop", chop],
		["a review agent", review],
	])("it wakes, and stays chosen, once %s is answered", async (_name, start) => {
		const second = await secondRun();
		expect((await chooseWhile(second, start)).started).toBe(2);
		expect(shownSession(second.store.getState(), featureId)?.restored).toEqual(woken(second));
		expect(second.store.getState().waitingWakes).toEqual([]);
	});

	test("the pane always sees it waiting or starting, so the keyboard asked for is kept", async () => {
		const second = await secondRun();
		const gaps: boolean[] = [];
		const stop = second.store.subscribe(() => {
			const state = second.store.getState();
			const shown = shownChip(state, featureId);
			if (shown?.kind !== "sleeping" || shown.chip.id !== second.terminal.id) return;
			gaps.push(!wakeAwaited(state, featureId) && !state.operations.some(operation => operation.kind === "open-terminal"));
		});
		takeTerminalFocus(featureId);
		await chooseWhile(second, chop);
		stop();
		// The first change is the choice itself, before its wake is asked.
		expect(gaps.slice(1)).not.toContain(true);
		expect(takeTerminalFocus(featureId)).toBe(true);
	});

	test("a chop that did not start stays said in the pane once the chip woke", async () => {
		const second = await secondRun("No shell for it.");
		await chooseWhile(second, chop);
		expect(shownSession(second.store.getState(), featureId)?.restored).toEqual(woken(second));
		expect(second.store.getState().terminalProblem).toMatchObject({ worktree: featureId, agent: "Test", message: "No shell for it." });
	});

	test("an answered start takes the view when the person moved on to a running session", async () => {
		const { store, terminal, release } = await secondRun();
		const claude = shownSession(store.getState(), featureId)!;
		const other = open(store, FEATURE);
		await settle();
		store.showSession(terminal.id);
		await settle();
		store.showSession(claude.id);
		release();
		await other;
		await settle();
		expect(shownSession(store.getState(), featureId)?.id).not.toBe(claude.id);
		expect(sleeping(store, featureId).map(chip => chip.chip.id)).toContain(terminal.id);
		expect(store.getState().waitingWakes).toEqual([]);
	});

	test("a chop is still refused while a review agent starts there", async () => {
		const { store, release, asked } = await secondRun();
		const other = review(store);
		await settle();
		await chop(store);
		release();
		await other;
		expect(asked).toEqual([]);
	});
});
