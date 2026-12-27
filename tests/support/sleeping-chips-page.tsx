import { createMockEngine, sampleRepositories } from "../../src/mainview/engine/mock";
import { memorySessionStorage } from "../../src/mainview/engine/mock-session-storage";
import { serializeSavedSessions } from "../../src/shared/saved-sessions";
import { mountTestApp } from "./mount-test-app";

/**
 * The app over the mock engine after a restart, for the test of the sleeping
 * chips in a real browser (see ./browser.ts): the primary checkout of the
 * first repository is selected, and its second worktree is snoozed, with a
 * shell, an agent in its conversation, an agent Settings no longer has, and one
 * whose conversation is gone. Its third worktree has an agent put to sleep.
 */
const timber = sampleRepositories[0]!;
const LOST = "22222222-2222-4222-8222-222222222222";
const storage = memorySessionStorage();
storage.write(serializeSavedSessions({
	selected: timber.worktrees[0]!.id,
	worktrees: {
		[timber.worktrees[1]!.id]: {
			shown: 1,
			snoozed: true,
			sessions: [{ kind: "terminal", name: "dev" }, { kind: "agent", agent: "Claude Code", conversation: "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a11" }, { kind: "agent", agent: "Gone" }, { kind: "agent", agent: "Codex", conversation: LOST }],
		},
		[timber.worktrees[2]!.id]: { shown: 0, sessions: [{ kind: "agent", agent: "Claude Code", conversation: "33333333-3333-4333-8333-333333333333", asleep: true }] },
	},
}));
const engine = createMockEngine(sampleRepositories, undefined, { savedSessions: storage });
engine.missingConversations([LOST]);
await mountTestApp(engine);
