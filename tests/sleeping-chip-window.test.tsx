import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { memorySessionStorage } from "../src/mainview/engine/mock-session-storage";
import { SLEEPING_NOTE } from "../src/shared/sleeping-sessions";
import { chipsOf, sessionsOf, shownChip } from "../src/mainview/store/state";
import { createAppStore } from "../src/mainview/store/store";
import { serializeSavedSessions } from "../src/shared/saved-sessions";

const settle = async (rounds = 20) => {
	for (let round = 0; round < rounds; round += 1) await Bun.sleep(0);
};
const FEATURE = "/work/timber-worktrees/feat-github-issue-lookup";
const timber = sampleRepositories[0]!;
const featureId = timber.worktrees.find(worktree => worktree.path === FEATURE)!.id;
const primaryId = timber.worktrees.find(worktree => worktree.path === "/work/timber")!.id;
const CONVERSATION = "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a11";

/**
 * A restart that saved, in the feature worktree, a shell and an agent in its conversation, with the agent's chip shown. The first start fails,
 * so the shown chip still sleeps once the worktree is selected.
 */
async function afterRestart() {
	const storage = memorySessionStorage();
	storage.write(serializeSavedSessions({
		selected: primaryId,
		worktrees: { [featureId]: { shown: 1, sessions: [{ kind: "terminal", name: "dev" }, { kind: "agent", agent: "Claude Code", conversation: CONVERSATION }] } },
	}));
	const engine = createMockEngine(sampleRepositories, undefined, { savedSessions: storage });
	const open = engine.openTerminal.bind(engine);
	let failures = 1;
	engine.openTerminal = async request => failures-- > 0 && request.restore !== undefined ? { outcome: "failed", message: "Could not start it today." } : open(request);
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	store.select(featureId);
	await settle();
	return store;
}

describe("the Workspace tab after a restart", () => {
	test("the strip shows a chip for each saved session, and the pane of the shown one says what will start and has Start", async () => {
		const store = await afterRestart();
		const markup = renderToStaticMarkup(<App store={store} />);
		expect(markup).toContain("session-chip sleeping selected");
		expect(markup).toContain(">dev<");
		expect(markup).toContain(">Claude Code<");
		expect(markup).toContain("Claude Code, back in its conversation");
		expect(markup).toContain(">Start</button>");
		expect(markup).toContain(SLEEPING_NOTE);
		// Why the start failed shows in the same pane.
		expect(markup).toContain("Could not start it today.");
	});

	test("Start starts the shown chip: its terminal takes the pane, and the other chip still sleeps", async () => {
		const store = await afterRestart();
		const shown = shownChip(store.getState(), featureId);
		if (shown?.kind !== "sleeping") throw new Error("The agent's chip should sleep");
		await store.startSavedChip(shown.chip.id);
		await settle();
		expect(sessionsOf(store.getState(), featureId).map(session => session.kind)).toEqual(["agent"]);
		expect(chipsOf(store.getState(), featureId).map(chip => chip.kind)).toEqual(["sleeping", "session"]);
		const markup = renderToStaticMarkup(<App store={store} />);
		expect(markup).not.toContain(">Start</button>");
		expect(markup).not.toContain("back in its conversation");
		expect(markup).toContain("session-chip sleeping\"");
	});
});
