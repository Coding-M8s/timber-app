import {
	ENGINE_EVENTS,
	type EngineEventAudience,
	type EngineEventName,
	type EngineEventWire,
	type PhoneEngineEventName,
} from "../shared/engine-events";
import { messageOf } from "../shared/error-message";
import type { PhoneBroadcast, PhoneEvents } from "../shared/phone/methods";

export interface EventHubOptions {
	/** Send an event to the window (`rpc.send[name](wire)`). */
	window: <Name extends EngineEventName>(name: Name, wire: EngineEventWire<Name>) => void;
	/** Send a broadcast event to every paired phone (`phoneBridge?.send(name, data)`). */
	phones: <Name extends PhoneBroadcast>(name: Name, data: PhoneEvents[Name]) => void;
	/** Report a failed send without the payload or paths. Defaults to `console.warn`. */
	warn?: (message: string) => void;
}

export interface EventHub {
	/** Tell an `ENGINE_EVENTS` entry to the audience its map entry names. A failure on one side never stops the other. */
	tell<Name extends EngineEventName>(name: Name, wire: EngineEventWire<Name>): void;
	/** Tell an `ENGINE_EVENTS` entry only to the window, whatever its audience (for `botsChanged` the window must read again because of a phone). */
	tellWindow<Name extends EngineEventName>(name: Name, wire: EngineEventWire<Name>): void;
	/** Tell a phone broadcast event only to paired phones (for phone-only broadcasts and window-started `pullRequestsChanged`). */
	tellPhone<Name extends PhoneBroadcast>(name: Name, data: PhoneEvents[Name]): void;
}

/**
 * The main process's single event hub (issue 1034). Each `tell(name, wire)`
 * reads `ENGINE_EVENTS[name].audience` and sends to the window, the paired
 * phones, or both. Each side runs in its own try/catch so a failure on one
 * side never keeps the other from hearing.
 */
export function createEventHub({ window, phones, warn = message => console.warn(message) }: EventHubOptions): EventHub {
	const sendWindow = <Name extends EngineEventName>(name: Name, wire: EngineEventWire<Name>): void => {
		try {
			window(name, wire);
		} catch (error) {
			warn(`Could not report ${name} to the window: ${messageOf(error)}`);
		}
	};
	const sendPhone = <Name extends PhoneBroadcast>(name: Name, data: PhoneEvents[Name]): void => {
		try {
			phones(name, data);
		} catch (error) {
			warn(`Could not pass ${name} on to the phones: ${messageOf(error)}`);
		}
	};
	return {
		tell(name, wire) {
			// Widen past the current literal union ("window" | "both") so "phones"-only entries remain supported.
			const audience = ENGINE_EVENTS[name].audience as EngineEventAudience;
			if (audience !== "phones") sendWindow(name, wire);
			if (audience !== "window") sendPhone(name as PhoneEngineEventName, wire as PhoneEvents[PhoneEngineEventName]);
		},
		tellWindow: sendWindow,
		tellPhone: sendPhone,
	};
}
