import { randomBytes } from "node:crypto";
import { type Clock, realClock } from "../shared/clock";
import type { PhoneAsk, PhoneAsks } from "../shared/phone/settings";
import { OFFER_LIFE_MS } from "./phone-pairing";

/**
 * The phones asking to be allowed (issue 1224), kept in memory by the bridge.
 * The door is open only while the desktop's Connect a phone dialog keeps it
 * so: the dialog opens it with each pairing code it makes and closes it when
 * it is closed, and it closes by itself if the window dies. One opening lets
 * `ASK_BUDGET` phones ask, however each of them ends, so whoever tries for a
 * matching check gets that many tries and no more. Only an opening of a closed
 * door gives the budget again.
 */

export const DOOR_LIFE_MS = OFFER_LIFE_MS + 60_000;
/** How long a listed ask waits for the person. */
export const ASK_LIFE_MS = 2 * 60_000;
export const ASK_BUDGET = 10;
export const MAX_ASKS = 3;

/** What phones may call themselves in the Allow panel: the names the page gives (`phoneName`). The panel shows nothing else a stranger wrote, such as digits dressed up as a check. */
const ASK_NAMES: readonly string[] = ["iPhone", "iPad", "iPhone app", "iPad app", "Android phone"];

export const askName = (name: string): string => ASK_NAMES.includes(name) ? name : "Phone";

/** One listed ask: what the panel shows, and what the bridge pairs when it is allowed. */
export interface HeldAsk<Holder> extends PhoneAsk {
	/** The bridge's socket. */
	holder: Holder;
	deviceId: string;
	phoneKey: Uint8Array;
	token: string;
}

export interface PhoneAskDoor<Holder> {
	/** Open the door, or keep it open. Tells the asks. */
	open(): void;
	/** Close it: every ask ends. */
	close(): void;
	isOpen(): boolean;
	/** Count one phone that is about to be given its part of a check. False when the door is closed or none is left. */
	spend(): boolean;
	/**
	 * List an ask whose phone proved it holds its key. The same phone's older ask ends. False when it is refused: the
	 * door is closed, another key holds the id, or `MAX_ASKS` are listed.
	 */
	list(ask: Omit<HeldAsk<Holder>, "id">): boolean;
	/** Take an ask out, to answer it. Null when it is gone. */
	take(id: string): HeldAsk<Holder> | null;
	/** Its socket closed. */
	drop(holder: Holder): void;
}

export interface PhoneAskDoorOptions<Holder> {
	/** The door ended an ask, and its phone is to be told no. Never called for one taken or dropped. */
	end: (holder: Holder) => void;
	onChange?: (asks: PhoneAsks) => void;
	clock?: Clock;
}

export function createPhoneAskDoor<Holder>({ end, onChange, clock = realClock }: PhoneAskDoorOptions<Holder>): PhoneAskDoor<Holder> {
	let held: (HeldAsk<Holder> & { timer: unknown })[] = [];
	let left = 0;
	let until: unknown = null;

	const state = (): PhoneAsks => ({ asks: held.map(({ id, name, check }) => ({ id, name, check })), spent: until !== null && left === 0 });
	const tell = () => onChange?.(state());

	/** Take these out and stop their timers. */
	function remove(which: (ask: HeldAsk<Holder>) => boolean): HeldAsk<Holder>[] {
		const gone = held.filter(which);
		held = held.filter(each => !gone.includes(each));
		for (const each of gone) clock.clear(each.timer);
		return gone;
	}

	function endThose(which: (ask: HeldAsk<Holder>) => boolean): boolean {
		const gone = remove(which);
		for (const each of gone) end(each.holder);
		return gone.length > 0;
	}

	function close(): void {
		if (until === null) return;
		clock.clear(until);
		until = null;
		left = 0;
		endThose(() => true);
		tell();
	}

	return {
		open() {
			if (until === null) left = ASK_BUDGET;
			else clock.clear(until);
			until = clock.set(close, DOOR_LIFE_MS);
			tell();
		},
		close,
		isOpen: () => until !== null,
		spend() {
			if (until === null || left === 0) return false;
			left -= 1;
			if (left === 0) tell();
			return true;
		},
		list(ask) {
			if (until === null || held.some(each => each.deviceId === ask.deviceId && !sameKey(each.phoneKey, ask.phoneKey))) return false;
			endThose(each => each.deviceId === ask.deviceId);
			if (held.length >= MAX_ASKS) return false;
			const id = randomBytes(12).toString("base64url");
			const timer = clock.set(() => {
				if (endThose(each => each.id === id)) tell();
			}, ASK_LIFE_MS);
			held = [...held, { ...ask, id, name: askName(ask.name), timer }];
			tell();
			return true;
		},
		take(id) {
			const [taken] = remove(each => each.id === id);
			if (taken === undefined) return null;
			tell();
			return taken;
		},
		drop(holder) {
			if (remove(each => each.holder === holder).length > 0) tell();
		},
	};
}

const sameKey = (one: Uint8Array, other: Uint8Array): boolean => one.length === other.length && one.every((byte, at) => byte === other[at]);
