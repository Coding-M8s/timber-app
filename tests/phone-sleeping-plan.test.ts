import { describe, expect, test } from "bun:test";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { memorySessionStorage } from "../src/mainview/engine/mock-session-storage";
import { runWake, sleepingDetail, stillAsleep, wakeInTurn } from "../src/phone/sleeping-plan";
import type { SleepingSession } from "../src/shared/sleeping-sessions";
import type { TerminalSession } from "../src/shared/terminal";

/* The sleeping sessions on the phone's Sessions tab (issue 1164), and the mock engine behind the demo. */

const asleep: SleepingSession = { index: 0, key: "k", name: "Docs", agent: "Claude Code", program: "claude", what: "Claude Code, back in its conversation", note: "Start opens it again.", lost: false, command: "claude --resume 1", problem: null };
const session = (worktree: string, index: number, kind = "running") => ({ id: "s1", worktree, state: { kind }, restored: { worktree, index } }) as TerminalSession;

describe("the sleeping sessions of a worktree", () => {
	test("one that a running session comes from leaves the list, and is back once that session is gone", () => {
		const other = { ...asleep, index: 1 };
		expect(stillAsleep([asleep, other], "w1", [session("w1", 0)])).toEqual([other]);
		expect(stillAsleep([asleep, other], "w1", [session("w2", 0), session("w1", 1, "exited")])).toEqual([asleep, other]);
		expect(stillAsleep([asleep], "w1", [])).toEqual([asleep]);
	});

	test("the agent is named where what starts does not name it", () => {
		expect(sleepingDetail(asleep)).toBe("Claude Code, back in its conversation");
		expect(sleepingDetail({ agent: "Codex", what: "Terminal in /w" })).toBe("Codex: Terminal in /w");
		expect(sleepingDetail({ agent: null, what: "Terminal in /w" })).toBe("Terminal in /w");
	});

	test("a wake answers the session, the desktop's reason, or that it may run when no answer came", async () => {
		const request = { repository: "/r", worktree: "/w", index: 0, key: "k" };
		const opened = session("w1", 0);
		expect(await runWake({ wakeSession: async () => ({ outcome: "opened", session: opened }) }, request)).toEqual({ session: opened });
		expect(await runWake({ wakeSession: async () => ({ outcome: "failed", message: "Changed." }) }, request)).toEqual({ message: "Changed." });
		expect(await runWake({ wakeSession: () => Promise.reject(new Error("gone")) }, request)).toEqual({ message: "The phone did not hear whether the session started, so it may run: gone" });
	});
});

describe("starting several in turn (issue 1221)", () => {
	test("goes on past one that does not start, clearing each reason before its try", async () => {
		const opened = session("w1", 1);
		const told: unknown[] = [];
		await wakeInTurn({ wakeSession: async ({ index }) => index === 0 ? { outcome: "failed", message: "Changed." } : { outcome: "opened", session: opened } }, { repository: "/r", worktree: "/w" }, [asleep, { ...asleep, index: 1 }], {
			starting: index => told.push(["starting", index]),
			woke: woken => told.push(["woke", woken.id]),
			failed: (index, message) => told.push(["failed", index, message]),
		});
		expect(told).toEqual([["starting", 0], ["failed", 0, null], ["failed", 0, "Changed."], ["starting", 1], ["failed", 1, null], ["woke", "s1"], ["starting", null]]);
	});
});

describe("the mock engine's sleeping sessions", () => {
	const [repository] = sampleRepositories;
	const worktree = repository!.worktrees.find(each => !each.primary)!;
	const place = { repository: repository!.path, worktree: worktree.path };
	const conversation = "11111111-1111-4111-8111-111111111111";
	const storage = () => {
		const saved = memorySessionStorage();
		saved.write(JSON.stringify({ version: 1, worktrees: { [worktree.id]: { shown: 0, sessions: [{ kind: "agent", agent: "Claude Code", conversation }, { kind: "terminal" }] } } }));
		return saved;
	};

	test("are listed with their commands, and one wakes once in its conversation", async () => {
		const engine = createMockEngine(sampleRepositories, undefined, { savedSessions: storage() });
		const listed = await engine.listSleepingSessions(place);
		expect(listed.map(({ index, agent, command }) => [index, agent, command])).toEqual([[0, "Claude Code", expect.stringContaining(`--resume ${conversation}`)], [1, null, "/bin/mock-shell"]]);
		expect(listed[0]!.key).toMatch(/^[0-9a-f]{64}$/);
		const before = (await engine.listTerminals()).length;
		const woken = await Promise.all([0, 1].map(() => engine.wakeSession({ ...place, index: 0, key: listed[0]!.key })));
		expect(woken).toMatchObject([{ outcome: "opened" }, { outcome: "opened" }]);
		expect((await engine.listTerminals()).length).toBe(before + 1);
		expect((await engine.listSleepingSessions(place)).map(({ index }) => index)).toEqual([1]);
	});

	test("one whose conversation is gone says so, with the new conversation's id masked, so its key stays", async () => {
		const engine = createMockEngine(sampleRepositories, undefined, { savedSessions: storage() });
		engine.missingConversations([conversation]);
		const [first] = await engine.listSleepingSessions(place);
		expect(first).toMatchObject({ what: "Claude Code, in a new conversation", note: "The saved conversation was not found, so Claude Code started fresh.", lost: true, command: expect.stringContaining("--session-id <new id>") });
		expect(await engine.wakeSession({ ...place, index: 0, key: first!.key })).toMatchObject({ outcome: "opened" });
	});
});
