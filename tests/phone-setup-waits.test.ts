import { describe, expect, test } from "bun:test";
import type { TerminalChange, TerminalSession } from "../src/shared/terminal";
import { type NewWorktreeRun, type WaitingAgent, waitDropped, waitingNotice } from "../src/phone/action-plan";
import { createSetupWaits } from "../src/phone/setup-waits";

const waitingFor = (worktree: string): WaitingAgent => ({
	agent: "Codex", start: { agent: "Codex" }, repository: "/r", worktree, label: worktree.slice(1), setup: { id: `setup-${worktree}`, state: { kind: "running" } } as unknown as TerminalSession,
});
const ran = (notes: string[], waiting: WaitingAgent | null = null): NewWorktreeRun => ({ problem: null, changed: true, notes, waiting, made: null });

/** A fake engine that records agents opened and lets a test end a setup session. */
function fake() {
	const listeners = new Set<(change: TerminalChange) => void>();
	const opened: string[] = [];
	const over = new Set<string>();
	const engine = {
		listTerminals: async () => ["/a", "/b"].filter(worktree => !over.has(worktree)).map(worktree => waitingFor(worktree).setup),
		openTerminal: async (request: { agent?: string; worktree: string }) => {
			opened.push(`${request.agent}@${request.worktree}`);
			return { outcome: "opened" as const, session: {} as TerminalSession };
		},
		onTerminalChanged(listener: (change: TerminalChange) => void) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	} as never;
	const end = (worktree: string, code: number) => over.add(worktree) && [...listeners].forEach(listener => listener({ id: `setup-${worktree}`, session: { id: `setup-${worktree}`, state: { kind: "exited", exitCode: code, signal: null } } as unknown as TerminalSession }));
	return { engine, opened, listeners, end };
}

describe("the waits of agents for setup", () => {
	test("a run with no wait never ends another worktree's wait, and notes and live lines are shown together", async () => {
		const { engine, opened, end } = fake();
		const shown: string[][] = [];
		const waits = createSetupWaits(lines => shown.push(lines));
		waits.run(engine, () => engine, ran(["first note"], waitingFor("/a")));
		expect(shown.at(-1)).toEqual(["first note", waitingNotice(waitingFor("/a"))]);
		waits.run(engine, () => engine, ran(["second note"]));
		expect(shown.at(-1)).toEqual(["second note", waitingNotice(waitingFor("/a"))]);
		waits.run(engine, () => engine, ran([], waitingFor("/b")));
		expect(shown.at(-1)).toEqual([waitingNotice(waitingFor("/a")), waitingNotice(waitingFor("/b"))]);
		end("/a", 0);
		await Bun.sleep(5);
		expect(opened).toEqual(["Codex@/a"]);
		expect(shown.at(-1)).toEqual([waitingNotice(waitingFor("/b"))]);
	});

	test("a second start on the same worktree waits for its own setup and leaves the first one's wait alone (issue 918)", async () => {
		const { engine, opened, end } = fake();
		const shown: string[][] = [];
		const waits = createSetupWaits(lines => shown.push(lines));
		const second: WaitingAgent = { ...waitingFor("/a"), agent: "Claude", start: { agent: "Claude" }, setup: waitingFor("/b").setup };
		waits.run(engine, () => engine, ran([], waitingFor("/a")));
		waits.run(engine, () => engine, ran([], second));
		expect(shown.at(-1)).toEqual([waitingNotice(waitingFor("/a")), waitingNotice(second)]);
		end("/a", 0);
		expect(opened).toEqual(["Codex@/a"]);
		end("/b", 0);
		expect(opened).toEqual(["Codex@/a", "Claude@/a"]);
	});

	test("dropAll ends every wait with its line and no agent, and leaves no listener", () => {
		const { engine, opened, listeners, end } = fake();
		const shown: string[][] = [];
		const waits = createSetupWaits(lines => shown.push(lines));
		waits.run(engine, () => engine, ran([], waitingFor("/a")));
		waits.run(engine, () => engine, ran([], waitingFor("/b")));
		waits.dropAll();
		expect(shown.at(-1)).toEqual([waitDropped(waitingFor("/a")), waitDropped(waitingFor("/b"))]);
		expect(listeners.size).toBe(0);
		end("/a", 0);
		expect(opened).toEqual([]);
	});

	test("an engine that is no longer the page's is not waited on, and the line says so", () => {
		const { engine, listeners } = fake();
		const shown: string[][] = [];
		const waits = createSetupWaits(lines => shown.push(lines));
		waits.run(engine, () => null, ran(["note"], waitingFor("/a")));
		expect(shown.at(-1)).toEqual(["note", waitDropped(waitingFor("/a"))]);
		expect(listeners.size).toBe(0);
	});

	test("seen forgets the notes and ended waits' lines, and keeps the lines of waits still on", () => {
		const { engine, end } = fake();
		const shown: string[][] = [];
		const waits = createSetupWaits(lines => shown.push(lines));
		waits.run(engine, () => engine, ran(["note"], waitingFor("/a")));
		waits.run(engine, () => engine, ran(["note"], waitingFor("/b")));
		end("/b", 1);
		expect(shown.at(-1)).toHaveLength(3);
		waits.seen();
		expect(shown.at(-1)).toEqual([waitingNotice(waitingFor("/a"))]);
	});
});
