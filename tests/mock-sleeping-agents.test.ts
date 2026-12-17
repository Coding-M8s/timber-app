import { describe, expect, test } from "bun:test";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { memorySessionStorage } from "../src/mainview/engine/mock-session-storage";
import { serializeSavedSessions } from "../src/shared/saved-sessions";

const timber = sampleRepositories[0]!;
const featureId = timber.worktrees.find(worktree => worktree.path === "/work/timber-worktrees/feat-github-issue-lookup")!.id;
const primaryId = timber.worktrees.find(worktree => worktree.path === "/work/timber")!.id;
const CONVERSATION = "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a11";

describe("the mock engine's sleeping agents (issue 920)", () => {
	test("lists the worktrees with a saved agent or a typed agent, and not those with only shells, as the main process does", async () => {
		const storage = memorySessionStorage();
		storage.write(serializeSavedSessions({
			selected: primaryId,
			worktrees: {
				[featureId]: { shown: 0, sessions: [{ kind: "terminal", name: "dev" }, { kind: "agent", agent: "Claude Code", conversation: CONVERSATION }] },
				[primaryId]: { shown: 0, sessions: [{ kind: "terminal", name: "shell" }] },
			},
		}));
		const engine = createMockEngine(sampleRepositories, undefined, { savedSessions: storage });
		expect(await engine.listSleepingAgents()).toEqual([featureId]);
		// A chip the person closed is forgotten, and the worktree no longer sleeps an agent.
		await engine.dropSavedSession({ worktree: featureId, index: 1 });
		expect(await engine.listSleepingAgents()).toEqual([]);
	});

	test("is empty when nothing was saved", async () => {
		expect(await createMockEngine(sampleRepositories).listSleepingAgents()).toEqual([]);
	});
});
