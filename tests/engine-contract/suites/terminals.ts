import { describe, expect, test } from "bun:test";
import type { OpenTerminalRequest } from "../../../src/shared/terminal";
import { until } from "../../support/runtime";
import { type EngineFactory, onScene } from "../engines";
import { sessionPart } from "../projections";

/**
 * A shell session's records: `openTerminal`, `listTerminals`, `readTerminal`,
 * `renameTerminal`, and `closeTerminal`. Only the records, never what a
 * session prints: the mock acts out a shell (see
 * docs/decisions/0002-terminal-session-lifecycle.md).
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

		test("reading or renaming a session that does not exist answers null", async () => {
			expect(await engine().readTerminal("no-such-session")).toBeNull();
			expect(await engine().renameTerminal("no-such-session", "Name")).toBeNull();
		});
	});
}
