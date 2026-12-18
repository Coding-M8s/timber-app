import { describe, expect, test } from "bun:test";
import type { OpenTerminalRequest } from "../../../src/shared/terminal";
import { until } from "../../support/runtime";
import { type EngineFactory, onScene } from "../engines";
import { sessionPart } from "../projections";

/**
 * A shell session's records: `openTerminal`, `listTerminals`, `readTerminal`,
 * `renameTerminal`, and `closeTerminal`. Only the records, never what a
 * session prints: the mock acts out a shell (see
 * docs/decisions/0002-terminal-session-lifecycle.md). Putting a session to
 * sleep is not a request of `EngineCore` yet, so a workflow's agent is only
 * started here; its sleep is checked in tests/session-layout.test.ts and
 * tests/mock-terminals.test.ts.
 */
export function terminalSuite(engineName: string, factory: EngineFactory, { skip = false }: { skip?: boolean } = {}): void {
	describe.skipIf(skip)(`${engineName}: terminals`, () => {
		const { scene, engine, readOnly } = onScene(factory);

		const request = (worktree: string, repository = scene().primary): OpenTerminalRequest => ({ repository, worktree, cols: 80, rows: 24 });
		const ids = async () => (await engine().listTerminals()).map(session => session.id);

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

		test("a worktree of a repository not in the list is not-listed, and nothing starts", async () => {
			const before = await ids();
			const opened = await engine().openTerminal(request(scene().unlisted, scene().unlisted));
			expect(opened.outcome).toBe("not-listed");
			expect(await ids()).toEqual(before);
		});

		test("a typed command opens a shell session named after it, and one of two lines starts nothing (issue 950)", async () => {
			const opened = await engine().openTerminal({ ...request(scene().linked), command: "  echo contract  " });
			if (opened.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(opened)}`);
			expect(sessionPart(opened.session)).toEqual({ kind: "terminal", repository: scene().primary, path: scene().linked, name: "echo contract", state: "running" });
			await engine().closeTerminal(opened.session.id);
			expect(await until(async () => !(await ids()).includes(opened.session.id))).toBe(true);
			const before = await ids();
			for (const command of ["echo one\necho two", "   ", "echo\tx"]) {
				expect(await engine().openTerminal({ ...request(scene().linked), command })).toMatchObject({ outcome: "failed" });
			}
			expect(await engine().openTerminal({ ...request(scene().linked), command: "ls", agent: "Plain" })).toMatchObject({ outcome: "failed" });
			expect(await ids()).toEqual(before);
		});

		test("the session starts are the found agents with their registry agent, and every saved multiplexer, by name (issue 950)", async () => {
			expect(await readOnly(() => engine().listSessionStarts())).toEqual({ agents: [{ name: "Plain", program: null }], multiplexers: ["tmux"] });
		});

		test("a workflow's own Claude Code with a prompt starts in a new conversation, its id first and shown in the command (issue 1043)", async () => {
			const opened = await engine().openTerminal({ ...request(scene().linked), workflowAgent: { workflow: "implement" } });
			if (opened.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(opened)}`);
			expect(opened.session).toMatchObject({ kind: "agent", name: "implement", program: "claude" });
			// The mock's pretend PATH and the scene's own folder find it in different places.
			expect(opened.session.command).toMatch(/\/claude --session-id [0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12} 'fix it'$/);
			await engine().closeTerminal(opened.session.id);
			expect(await until(async () => !(await ids()).includes(opened.session.id))).toBe(true);
		});

		test("reading or renaming a session that does not exist answers null", async () => {
			expect(await engine().readTerminal("no-such-session")).toBeNull();
			expect(await engine().renameTerminal("no-such-session", "Name")).toBeNull();
		});
	});
}
