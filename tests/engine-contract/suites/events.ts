import { describe, expect, test } from "bun:test";
import { ENGINE_EVENTS, ENGINE_EVENT_NAMES, type EngineEventName, type EngineEventSubscriptions, subscriptionName } from "../../../src/shared/engine-events";
import type { WorktreeHandoff } from "../../../src/shared/handoff";

/** An engine's events: its `on*` subscriptions, and, where the engine has one, a way to hand it an event's message as the bridge does. */
export interface EventEngine {
	engine: EngineEventSubscriptions;
	deliver?: (name: EngineEventName, wire: unknown) => void;
	/** Hand the engine a worktree `timber new` handed off in `repository`, as its way of hearing one, and answer the handoff it sent. */
	handOff?: (repository: string, handoff: Omit<WorktreeHandoff, "repository" | "worktree">) => WorktreeHandoff;
}

/** A payload that every entry of the map can open: each wrapped value is there, marked with the event's name. */
const wireOf = (name: EngineEventName) => ({ event: name, path: `${name}:path`, repository: `${name}:repository`, id: `${name}:id`, phones: [] });

/**
 * The events of the `EngineEvents` map (issue 1033): every one can be
 * subscribed to on the engine, and its subscription stops. Where the engine
 * takes the bridge's messages, each message reaches its listeners opened as
 * the map says, and no longer once they stop. Needs no scene: events carry
 * no repository of their own.
 */
export function eventsSuite(engineName: string, make: () => EventEngine): void {
	describe(`${engineName}: events`, () => {
		test("every event of the map can be subscribed to, and the subscription stops", () => {
			const { engine } = make();
			const subscriptions = engine as unknown as Record<string, unknown>;
			for (const name of ENGINE_EVENT_NAMES) {
				const subscribe = subscriptions[subscriptionName(name)];
				expect(typeof subscribe).toBe("function");
				const stop = (subscribe as (listener: () => void) => unknown)(() => {});
				expect(typeof stop).toBe("function");
				(stop as () => void)();
			}
		});

		// What a handoff that names a workflow carries to the window, with setup left to the app (issue 1106), and the session it came from (issue 1475).
		test("a handoff reaches its listeners with the workflow and the setup its record named, and its session", () => {
			const { engine, handOff } = make();
			if (handOff === undefined) throw new Error("This engine has no way to hear a handoff.");
			const heard: WorktreeHandoff[] = [];
			const stop = engine.onWorktreeHandedOff(handoff => void heard.push(handoff));
			const sent = handOff("/work/timber", { agent: true, workflow: "review", setup: { workflow: "review" }, session: "session-1" });
			stop();
			expect(sent).toMatchObject({ repository: "/work/timber", agent: true, workflow: "review", setup: { workflow: "review" }, session: "session-1" });
			expect(heard).toEqual([sent]);
		});

		if (make().deliver === undefined) return;
		test("each event's message reaches its listeners, opened as the map says, until they stop", () => {
			const { engine, deliver } = make();
			const subscriptions = engine as unknown as Record<string, (listener: (value: unknown) => void) => () => void>;
			for (const name of ENGINE_EVENT_NAMES) {
				const heard: unknown[] = [];
				const stop = subscriptions[subscriptionName(name)]!(value => void heard.push(value));
				const wire = wireOf(name);
				deliver!(name, wire);
				stop();
				deliver!(name, wire);
				expect({ name, heard }).toEqual({ name, heard: [(ENGINE_EVENTS[name].open as (wire: unknown) => unknown)(wire)] });
			}
		});
	});
}
