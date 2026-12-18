import { describe, expect, test } from "bun:test";
import { ENGINE_EVENTS, ENGINE_EVENT_NAMES, type EngineEventName, type EngineEventSubscriptions, subscriptionName } from "../../../src/shared/engine-events";

/** An engine's events: its `on*` subscriptions, and, where the engine has one, a way to hand it an event's message as the bridge does. */
export interface EventEngine {
	engine: EngineEventSubscriptions;
	deliver?: (name: EngineEventName, wire: unknown) => void;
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
