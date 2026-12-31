import { describe, expect, test } from "bun:test";
import { NOTHING_WAITS, ORCHESTRATOR_RUNS, PICK_CHANGED, pickMessage } from "../../../src/shared/orchestrator";
import { RECORDING_OFF } from "../../../src/shared/terminal-recording";
import type { OpenTerminalRequest } from "../../../src/shared/terminal";
import { ANSWER_GONE, NOT_ASKING } from "../../../src/shared/terminal-answer";
import { sessionChopOf } from "../../../src/shared/session-chop";
import { until } from "../../support/runtime";
import { ASLEEP, type EngineFactory, onScene } from "../engines";
import { sessionPart } from "../projections";

/**
 * A shell session's records: `openTerminal`, `listTerminals`, `readTerminal`,
 * `renameTerminal`, and `closeTerminal`. Only the records, never what a
 * session prints: the mock acts out a shell (see
 * docs/decisions/0002-terminal-session-lifecycle.md). Putting a session to
 * sleep is not a request of the engine core yet, so a workflow's agent is only
 * started here; its sleep is checked in tests/session-layout.test.ts and
 * tests/mock-terminals.test.ts. With `listens`, for the main process's engine,
 * a session's changes are checked to reach the saved sessions and the phones'
 * alerts (`HeardTerminalChanges`, issue 1036).
 */
export function terminalSuite(engineName: string, factory: EngineFactory, { skip = false, listens = false }: { skip?: boolean; listens?: boolean } = {}): void {
	describe.skipIf(skip)(`${engineName}: terminals`, () => {
		const { scene, engine, readOnly, heard } = onScene(factory);

		const request = (worktree: string, repository = scene().primary): OpenTerminalRequest => ({ repository, worktree, cols: 80, rows: 24 });
		const ids = async () => (await engine().listTerminals()).map(session => session.id);
		/** Close a session, and wait until it is gone: the main process hangs up and kills later; the mock forgets at once. */
		const closeAndWait = async (id: string) => {
			await engine().closeTerminal(id);
			expect(await until(async () => !(await ids()).includes(id))).toBe(true);
		};

		test("a shell opens in the worktree, is listed and read, takes a new name, and is gone once closed", async () => {
			const opened = await engine().openTerminal(request(scene().linked));
			if (opened.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(opened)}`);
			const { id } = opened.session;
			expect(sessionPart(opened.session)).toEqual({ kind: "terminal", repository: scene().primary, path: scene().linked, name: "Terminal", state: "running" });

			expect(await readOnly(ids)).toEqual([id]);
			const reading = await readOnly(() => engine().readTerminal(id));
			expect(reading && { cols: reading.cols, rows: reading.rows }).toEqual({ cols: 80, rows: 24 });

			const renamed = await engine().renameTerminal(id, "  Contract  ");
			expect(renamed && sessionPart(renamed).name).toBe("Contract");

			await engine().closeTerminal(id);
			// The main process hangs up and kills later; the mock forgets at once.
			expect(await until(async () => (await ids()).length === 0)).toBe(true);
			expect(await engine().readTerminal(id)).toBeNull();
		});

		test("a name from before a restart comes back as it was, though another session has it (issue 1151)", async () => {
			const names: string[] = [];
			const opened: string[] = [];
			for (let time = 0; time < 2; time += 1) {
				const result = await engine().openTerminal({ ...request(scene().linked), name: "Review" });
				if (result.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(result)}`);
				names.push(result.session.name);
				opened.push(result.session.id);
			}
			expect(names).toEqual(["Review", "Review"]);
			for (const id of opened) await closeAndWait(id);
		});

		test("an answer to a session that asks nothing, or is not there, goes nowhere (issue 1163)", async () => {
			const opened = await engine().openTerminal(request(scene().linked));
			if (opened.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(opened)}`);
			const { id } = opened.session;
			const answer = { seq: (await engine().readTerminal(id))!.seq, question: "q", key: "1" };
			expect(await engine().answerTerminal({ id, ...answer })).toEqual({ outcome: "refused", message: NOT_ASKING });
			expect(await engine().answerTerminal({ id: "no-such-session", ...answer })).toEqual({ outcome: "gone", message: ANSWER_GONE });
			await closeAndWait(id);
		});

		// The main process's glue, in the core since issue 1036: one change goes to the window, the saved sessions, and the alerts of both sides.
		test.if(listens)("a session's changes reach the save of the sessions and the phones' alerts", async () => {
			const listeners = heard();
			if (listeners === undefined) throw new Error("This engine tells no listeners.");
			const saves = listeners.layoutSaves;
			const opened = await engine().openTerminal(request(scene().linked));
			if (opened.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(opened)}`);
			const { id } = opened.session;
			expect(await until(async () => listeners.phoneAlerts.some(change => change.id === id && change.session !== null))).toBe(true);
			expect(listeners.layoutSaves).toBeGreaterThan(saves);
			await closeAndWait(id);
			expect(await until(async () => listeners.phoneAlerts.some(change => change.id === id && change.session === null))).toBe(true);
		});

		test("a worktree of a repository not in the list is not-listed, and nothing starts", async () => {
			const before = await ids();
			const opened = await engine().openTerminal(request(scene().unlisted, scene().unlisted));
			expect(opened.outcome).toBe("not-listed");
			expect(await ids()).toEqual(before);
		});

		test("the orchestrator starts in the primary checkout, marked, no second one starts, and a plan is checked before it goes (issue 1229)", async () => {
			const start = { ...request(scene().primary), agent: "Plain", orchestrator: {} };
			// A crew role's model goes with it (issue 1231), and an agent that takes none is refused.
			expect(await engine().openTerminal({ ...start, model: "opus" })).toMatchObject({ outcome: "failed", message: expect.stringContaining("takes no model") });
			const opened = await engine().openTerminal(start);
			if (opened.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(opened)}`);
			expect([opened.session.name, opened.session.orchestrator, opened.session.path]).toEqual(["Plain", true, scene().primary]);
			const before = await ids();
			expect(await engine().openTerminal(start)).toEqual({ outcome: "failed", message: `${ORCHESTRATOR_RUNS} Nothing was started.` });
			expect(await engine().openTerminal({ ...start, worktree: scene().linked })).toMatchObject({ outcome: "failed" });
			expect(await ids()).toEqual(before);
			const send = (session: string, goal: string) => engine().planWithOrchestrator({ repository: scene().primary, session, issues: [], goal });
			expect((await send(opened.session.id, " ")).outcome).toBe("refused");
			expect((await send("no-such-session", "Ship it")).outcome).toBe("gone");
			await closeAndWait(opened.session.id);
		});

		test("a new chat picked as the orchestrator takes the mark, and a stale pick changes nothing (issue 1557)", async () => {
			const repository = scene().primary;
			const first = await engine().openTerminal({ ...request(repository), agent: "Plain", orchestrator: {} });
			if (first.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(first)}`);
			const chat = { open: { ...request(repository), agent: "Plain" } };
			expect(await engine().pickOrchestrator({ repository, chat, message: "Something else." })).toEqual({ outcome: "refused", message: PICK_CHANGED });
			const picked = await engine().pickOrchestrator({ repository, chat, message: pickMessage(false, NOTHING_WAITS) });
			if (picked.outcome !== "picked") throw new Error(`Not picked: ${JSON.stringify(picked)}`);
			const marked = async () => (await engine().listTerminals()).filter(session => session.orchestrator).map(session => session.id);
			expect(await marked()).toEqual([picked.session.id]);
			expect((await ids()).sort()).toEqual([first.session.id, picked.session.id].sort());
			for (const id of await ids()) await engine().closeTerminal(id);
		});

		test("a sleeping session is listed with its command, wakes once as it was shown, and leaves the list (issue 1164)", async () => {
			const place = { repository: scene().primary, worktree: scene().linked };
			const [asleep, ...others] = await readOnly(() => engine().listSleepingSessions(place));
			expect(others).toEqual([]);
			// Taken before the match below, which Bun may write its matchers into.
			const wake = { ...place, index: 0, key: asleep!.key };
			expect(asleep).toMatchObject({ index: 0, name: ASLEEP, agent: null, what: `Terminal in ${place.worktree}`, problem: null, command: expect.any(String), key: expect.stringMatching(/^[0-9a-f]{64}$/) });
			expect(await readOnly(() => engine().listSleepingWorktrees())).toEqual([{ worktree: expect.any(String), sessions: 1, snoozed: false }]);
			expect(await readOnly(() => engine().readSleepingSaved())).toEqual([{ worktree: expect.any(String), snoozed: false, sessions: [{ index: 0, session: { kind: "terminal", name: ASLEEP } }] }]);
			expect(await engine().wakeSession({ ...place, index: 0, key: "0".repeat(64) })).toMatchObject({ outcome: "failed" });
			expect(await ids()).toEqual([]);
			const [first, second] = await Promise.all([engine().wakeSession(wake), engine().wakeSession(wake)]);
			if (first.outcome !== "opened" || second.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify([first, second])}`);
			expect(sessionPart(first.session)).toEqual({ kind: "terminal", repository: place.repository, path: place.worktree, name: ASLEEP, state: "running" });
			expect([second.session.id, await ids()]).toEqual([first.session.id, [first.session.id]]);
			expect(await engine().listSleepingSessions(place)).toEqual([]);
			expect([await engine().listSleepingWorktrees(), await engine().readSleepingSaved()]).toEqual([[], []]);
			await closeAndWait(first.session.id);
			expect(await engine().wakeSession(wake)).toMatchObject({ outcome: "failed" });
			expect(await engine().listSleepingSessions({ repository: scene().unlisted, worktree: scene().unlisted })).toEqual([]);
			expect(await engine().wakeSession({ ...wake, repository: scene().unlisted, worktree: scene().unlisted })).toMatchObject({ outcome: "not-listed" });
		});

		test("a typed command opens a shell session named after it, and one of two lines starts nothing (issue 950)", async () => {
			const opened = await engine().openTerminal({ ...request(scene().linked), command: "  echo contract  " });
			if (opened.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(opened)}`);
			expect(sessionPart(opened.session)).toEqual({ kind: "terminal", repository: scene().primary, path: scene().linked, name: "echo contract", state: "running" });
			await closeAndWait(opened.session.id);
			const before = await ids();
			for (const command of ["echo one\necho two", "   ", "echo\tx"]) {
				expect(await engine().openTerminal({ ...request(scene().linked), command })).toMatchObject({ outcome: "failed" });
			}
			expect(await engine().openTerminal({ ...request(scene().linked), command: "ls", agent: "Plain" })).toMatchObject({ outcome: "failed" });
			expect(await ids()).toEqual(before);
		});

		test("the session starts are the found agents with their registry agent, and every saved multiplexer, by name (issue 950)", async () => {
			expect(await readOnly(() => engine().listSessionStarts())).toEqual({ agents: [{ name: "Plain", program: null }, { name: "Codex", program: "codex" }], multiplexers: ["tmux"] });
		});

		test("a multiplexer starts nothing beside a workflow's agent, which the mock once opened (issue 1285)", async () => {
			const before = await ids();
			const result = await engine().openTerminal({ ...request(scene().linked), multiplexer: "tmux", workflowAgent: { workflow: "implement", agent: "Plain", override: true } });
			expect(result).toEqual({ outcome: "failed", message: "A multiplexer cannot start together with an agent, a workflow, an arena attempt, an editor, or a chop. Nothing was started." });
			expect(await ids()).toEqual(before);
		});

		test("an agent from Settings launches its own executable with its own words, and names its program (issue 1286)", async () => {
			const opened = await engine().openTerminal({ ...request(scene().linked), agent: "Codex" });
			if (opened.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(opened)}`);
			expect(opened.session).toMatchObject({ kind: "agent", name: "Codex", program: "codex" });
			// The mock's pretend PATH and the scene's own folder find it in different places.
			expect(opened.session.command).toMatch(/\/codex --full-auto$/);
			expect(opened.session.shell).toMatch(/\/codex$/);
			await closeAndWait(opened.session.id);
		});

		test("Sign in runs only the saved row's executable and the registry's login, as shown, in a session of its own (issue 348)", async () => {
			const opened = await engine().openTerminal({ ...request(scene().linked), signIn: { agent: "Codex", shown: "codex login" } });
			if (opened.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(opened)}`);
			expect(sessionPart(opened.session)).toEqual({ kind: "sign-in", repository: scene().primary, path: scene().linked, name: "Sign in to Codex", state: "running" });
			// The row's own words (`--full-auto`) never run, and nothing is added: no conversation, no resume.
			expect(opened.session.command).toMatch(/\/codex login$/);
			expect(opened.session.program).toBeUndefined();
			await closeAndWait(opened.session.id);
		});

		test("Sign in starts nothing for a login that changed after it was shown, an agent the app cannot sign in to, or a request with more in it (issue 348)", async () => {
			const before = await ids();
			expect(await engine().openTerminal({ ...request(scene().linked), signIn: { agent: "Codex", shown: "codex login --other" } })).toMatchObject({ outcome: "not-configured" });
			expect(await engine().openTerminal({ ...request(scene().linked), signIn: { agent: "Plain", shown: "/bin/sh" } })).toMatchObject({ outcome: "not-configured" });
			expect(await engine().openTerminal({ ...request(scene().linked), signIn: { agent: "Nobody", shown: "codex login" } })).toMatchObject({ outcome: "not-configured" });
			expect(await engine().openTerminal({ ...request(scene().linked), signIn: { agent: "Codex", shown: "codex login" }, agent: "Codex" })).toMatchObject({ outcome: "failed" });
			expect(await engine().openTerminal({ ...request(scene().linked), signIn: { agent: "Codex", shown: "" } })).toMatchObject({ outcome: "failed" });
			expect(await ids()).toEqual(before);
		});

		test("a workflow's own Claude Code with a prompt starts in a new conversation, its id first and shown in the command (issue 1043)", async () => {
			const opened = await engine().openTerminal({ ...request(scene().linked), workflowAgent: { workflow: "implement" } });
			if (opened.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(opened)}`);
			expect(opened.session).toMatchObject({ kind: "agent", name: "implement", program: "claude" });
			// The mock's pretend PATH and the scene's own folder find it in different places.
			expect(opened.session.command).toMatch(/\/claude --session-id [0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12} 'fix it'$/);
			await closeAndWait(opened.session.id);
		});

		test("a prompt replaces the one among a workflow's own arguments, an empty one takes it out, and an option is refused (issue 1202)", async () => {
			const replaced = await engine().openTerminal({ ...request(scene().linked), workflowAgent: { workflow: "implement", prompt: "do it differently" } });
			if (replaced.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(replaced)}`);
			expect(replaced.session.command).toMatch(/\/claude --session-id [0-9a-f-]{36} 'do it differently'$/);
			await closeAndWait(replaced.session.id);
			const emptied = await engine().openTerminal({ ...request(scene().linked), workflowAgent: { workflow: "implement", prompt: "" } });
			if (emptied.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(emptied)}`);
			expect(emptied.session.command).toMatch(/\/claude --session-id [0-9a-f-]{36}$/);
			await closeAndWait(emptied.session.id);
			const before = await ids();
			expect(await engine().openTerminal({ ...request(scene().linked), workflowAgent: { workflow: "implement", prompt: "--evil" } })).toMatchObject({ outcome: "failed" });
			expect(await ids()).toEqual(before);
		});

		// What a handoff that names a workflow asks for, with the default agent as its fallback (issue 1106).
		test("a workflow with a fallback agent starts the workflow's own agent when it sets one, else the fallback (issue 1106)", async () => {
			const own = await engine().openTerminal({ ...request(scene().linked), workflowAgent: { workflow: "implement", agent: "Plain" } });
			if (own.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(own)}`);
			expect(own.session).toMatchObject({ kind: "agent", name: "implement", program: "claude" });
			await closeAndWait(own.session.id);
			const fallback = await engine().openTerminal({ ...request(scene().linked), workflowAgent: { workflow: "explore", agent: "Plain" } });
			if (fallback.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(fallback)}`);
			expect(sessionPart(fallback.session)).toEqual({ kind: "agent", repository: scene().primary, path: scene().linked, name: "Plain", state: "running" });
			await closeAndWait(fallback.session.id);
		});

		// So the window never sends a workflow session for one: Timber's --agent over it asks for the ordinary agent.
		test("a workflow that turns the agent off starts nothing, even with a fallback agent (issue 1106)", async () => {
			const before = await ids();
			expect(await engine().openTerminal({ ...request(scene().linked), workflowAgent: { workflow: "triage", agent: "Plain" } })).toMatchObject({ outcome: "not-configured" });
			expect(await ids()).toEqual(before);
		});

		test("a session records the chop that started it, which follows a rename and stays what it was once deleted (issue 1455)", async () => {
			const chop = (name: string, kind: "command" | "prompt", text: string) => ({ name, kind, text, description: "", agent: kind === "prompt" ? "Plain" : null, repository: null, sound: null });
			const save = async (...chops: ReturnType<typeof chop>[]) => expect((await engine().savePreferences({ chops })).outcome).toBe("saved");
			const recorded = async (id: string) => {
				const { name, kind, mark } = (await engine().listTerminals()).find(session => session.id === id)!.chop!;
				return { name, kind, mark };
			};
			const command = chop("Say", "command", "true");
			const prompt = chop("Ask", "prompt", "What changed?");
			await save(command, prompt);
			const opened: string[] = [];
			for (const { name } of [command, prompt]) {
				const ran = await engine().runChop({ ...request(scene().linked), chop: name });
				if (ran.outcome !== "opened") throw new Error(`Not run: ${JSON.stringify(ran)}`);
				opened.push(ran.session.id);
			}
			const [say, ask] = opened as [string, string];
			expect(await recorded(say)).toEqual(sessionChopOf(command));
			expect(await recorded(ask)).toEqual(sessionChopOf(prompt));
			// A shell that no chop started records none.
			const plain = await engine().openTerminal(request(scene().linked));
			if (plain.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(plain)}`);
			expect(plain.session.chop).toBeUndefined();

			await save({ ...command, name: "Speak" }, prompt);
			expect((await recorded(say)).name).toBe("Speak");
			await save(prompt);
			await save(chop("Speak", "command", "false"), prompt);
			expect(await recorded(say)).toEqual(sessionChopOf({ ...command, name: "Speak" }));
			await save();
			for (const id of [...opened, plain.session.id]) await closeAndWait(id);
		});

		test("reading or renaming a session that does not exist answers null", async () => {
			expect(await engine().readTerminal("no-such-session")).toBeNull();
			expect(await engine().renameTerminal("no-such-session", "Name")).toBeNull();
			// The setting is off at first, so nothing is recorded or written.
			expect(await engine().saveTerminalRecording("no-such-session")).toEqual({ outcome: "failed", message: RECORDING_OFF });
		});
	});
}
