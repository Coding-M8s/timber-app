import { desktopEvents } from "../../src/mainview/engine/desktop-events";
import { eventsSuite } from "./suites/events";

// The events suite over the desktop engine's side of the events (src/mainview/engine/desktop-events.ts), the part
// `createDesktopEngine` gives the bridge's messages to, here handed each message by hand. ./mock.test.ts runs it over
// the mock engine. The main process's engine (./bun.test.ts) only sends events, so it has none to subscribe to.
eventsSuite("desktop engine", () => {
	const { messages, subscriptions } = desktopEvents();
	return { engine: subscriptions, deliver: (name, wire) => (messages[name] as (wire: unknown) => void)(wire) };
});
