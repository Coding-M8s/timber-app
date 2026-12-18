import { createMockEngine, sampleRepositories } from "../../src/mainview/engine/mock";
import { memorySessionStorage } from "../../src/mainview/engine/mock-session-storage";
import { serializeSavedSessions } from "../../src/shared/saved-sessions";
import { mountTestApp } from "./mount-test-app";

/**
 * The app over the mock engine after a restart, for the tests that drive a
 * real browser (see ./browser.ts): the primary checkout of the first
 * repository is selected, and its second worktree saved an agent in its
 * conversation, whose chip sleeps until it is shown.
 */
const timber = sampleRepositories[0]!;
const storage = memorySessionStorage();
storage.write(serializeSavedSessions({
	selected: timber.worktrees[0]!.id,
	worktrees: { [timber.worktrees[1]!.id]: { shown: 0, sessions: [{ kind: "agent", agent: "Claude Code", conversation: "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a11" }] } },
}));
await mountTestApp(createMockEngine(sampleRepositories, undefined, { savedSessions: storage }));
