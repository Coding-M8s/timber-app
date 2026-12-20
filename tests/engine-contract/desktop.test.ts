import { desktopEvents } from "../../src/mainview/engine/desktop-events";
import type { EngineEventName } from "../../src/shared/engine-events";
import { eventsSuite } from "./suites/events";

// The events suite over the desktop engine's side of the events (src/mainview/engine/desktop-events.ts), the part
// `createDesktopEngine` gives the bridge's messages to, here handed each message by hand. ./mock.test.ts runs it over
// the mock engine. The main process's engine (./bun.test.ts) only sends events, so it has none to subscribe to.
eventsSuite("desktop engine", () => {
	const { messages, subscriptions } = desktopEvents();
	const deliver = (name: EngineEventName, wire: unknown) => (messages[name] as (wire: unknown) => void)(wire);
	return {
		engine: subscriptions,
		deliver,
		// The bridge's message, as the main process sends the record it read.
		handOff: (repository, rest) => {
			const handoff = { repository, worktree: `${repository}-worktrees/feat/contract-handoff`, ...rest };
			deliver("worktreeHandedOff", handoff);
			return handoff;
		},
	};
});
