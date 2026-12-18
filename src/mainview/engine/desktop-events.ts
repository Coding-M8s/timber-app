import {
	ENGINE_EVENTS,
	ENGINE_EVENT_NAMES,
	type EngineEventName,
	type EngineEventSubscriptions,
	type EngineEventWire,
	createEngineEventHub,
} from "../../shared/engine-events";

/** A handler for every event's bridge message, none left out. */
export type EventMessages = { [Name in EngineEventName]-?: (wire: EngineEventWire<Name>) => void };

/**
 * The desktop engine's side of the events, without the bridge: a handler for
 * each event's message, which opens its payload and tells the listeners, and
 * the `on*` subscriptions those listeners use. Both derive from the
 * `EngineEvents` map, so no event can be left out of either.
 */
export function desktopEvents(): { messages: EventMessages; subscriptions: EngineEventSubscriptions } {
	const hub = createEngineEventHub();
	const tell = hub.emit as (name: EngineEventName, value: unknown) => void;
	const messages = Object.fromEntries(ENGINE_EVENT_NAMES.map(name => {
		const open = ENGINE_EVENTS[name].open as (wire: unknown) => unknown;
		return [name, (wire: unknown) => tell(name, open(wire))];
	})) as EventMessages;
	return { messages, subscriptions: hub.subscriptions };
}
