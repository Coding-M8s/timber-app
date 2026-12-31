import { messageOf } from "./error-message";
import { readOffer } from "./phone/offer";
import { type SavedDesktop, pairingRecord } from "./phone/saved-desktop";
import { b64 } from "./phone/secure-channel";

/**
 * My computers (issue 1648): the other computers this one can reach, the other
 * direction from the paired computers of Settings, Phone. The rules of the
 * list, one for the app (src/bun/computers.ts) and the mock engine alike; each
 * gives it only where the list is kept and how a computer is asked.
 */

/** One of my computers as the window is shown it: never a key. */
export interface SavedComputer {
	id: string;
	name: string;
	/** Its http or https origins, such as `http://192.168.1.20:7420`. At least one. */
	addresses: string[];
}

export interface ComputerList {
	computers: SavedComputer[];
	/** Why the list cannot be read or changed now, or null. */
	problem: string | null;
}

export type ComputerReach =
	| { state: "reachable"; address: string }
	| { state: "unreachable" }
	/** It answered with its own key that it no longer takes this computer, as after Revoke there. */
	| { state: "refused" };

/** A computer as kept: with the pairing, which holds its keys (see ./phone/saved-desktop.ts). */
export interface KeptComputer extends SavedComputer {
	pairing: SavedDesktop;
}

export type Handshake = "ok" | "refused" | "unreachable";

export interface ComputerParts {
	/** The computers as kept, or why they cannot be read. Nothing is changed while there is a problem. */
	read(): { computers: KeptComputer[]; problem: string | null };
	/** Throws when they cannot be saved. */
	write(computers: KeptComputer[]): void;
	/**
	 * Say hello to a computer at one of its addresses. `welcome` only asks whether it is there, and changes nothing on
	 * it; `ready` pairs. Never rejects.
	 */
	handshake(origin: string, pairing: SavedDesktop, stop: "welcome" | "ready", timeoutMs: number): Promise<Handshake>;
	/** This computer's own public key, so its own link is refused; null when it has none to compare. */
	ownKey(): Uint8Array | null;
	/** What the computer paired with calls this one. */
	ownName: string;
	newId(): string;
	/** A computer was removed: delete what else is kept for it, such as its web view's storage. */
	forget?(id: string): void;
}

export interface Computers {
	list(): Promise<ComputerList>;
	/** Pair with a computer by the link of its Connect a computer dialog, or add that link's address to one already kept. */
	add(request: { link: string; name: string }): Promise<ComputerList>;
	rename(request: { id: string; name: string }): Promise<ComputerList>;
	/** Forget a computer and its keys, here only. */
	remove(request: { id: string }): Promise<ComputerList>;
	/** Whether it can be reached. `at` is an address in use, answered with whenever it answers, however late. */
	check(request: { id: string; at?: string }): Promise<ComputerReach>;
}

/** The whole of adding a computer, shorter than the window waits for an answer. */
export const ADD_LIMIT_MS = 10_000;

/** How long one address may take to answer. */
export const CHECK_LIMIT_MS = 5_000;

/**
 * The storage partition of a computer's web view (issue 1649), one for each, so that removing the computer can delete
 * it. The main process knows a computer's view by it.
 */
export const COMPUTER_PARTITION = "persist:computer-";
export const computerPartition = (id: string): string => `${COMPUTER_PARTITION}${id}`;

/** What a computer's page tells the window once it has the pairing record, and all the window does is show the page. */
export const HOSTED_MESSAGE = "timber-hosted";

/** The longest name kept, as long as the name a computer gives itself. */
export const COMPUTER_NAME_LENGTH = 32;

export const NOT_A_LINK = "Paste the whole link from Connect a computer, starting with http:// or https://.";
export const NOT_A_COMPUTER_LINK = "That is a phone's link. On the other computer, open Settings, Phone, press Connect a computer, and paste that link.";
export const OWN_LINK = "That is this computer's own link. Paste the link from the other computer.";
export const NO_ANSWER = "That computer did not answer. Check that Timber runs there with Let phones connect on, and that both are on the same network.";
export const LINK_NOT_TAKEN = "That computer did not take the link. It may be used or too old: press New link there and paste that one.";
export const NO_SUCH_COMPUTER = "That computer is not in the list any more.";
export const NO_NAME = "Type a name for the computer.";

const cleanName = (name: string): string => name.trim().slice(0, COMPUTER_NAME_LENGTH).trim();

const shown = ({ id, name, addresses }: KeptComputer): SavedComputer => ({ id, name, addresses: [...addresses] });

const withAddress = (addresses: readonly string[], address: string): string[] => addresses.includes(address) ? [...addresses] : [...addresses, address];

export function createComputers(parts: ComputerParts): Computers {
	/** The pairing made for each link not yet saved, so another try of it sends the keys the computer may have taken. */
	const pending = new Map<string, SavedDesktop>();

	const list = (): ComputerList => {
		const { computers, problem } = parts.read();
		return { computers: computers.map(shown), problem };
	};

	/** The kept computers, for a change: throws while they cannot be read. */
	function kept(): KeptComputer[] {
		const { computers, problem } = parts.read();
		if (problem !== null) throw new Error(problem);
		return computers;
	}

	function save(computers: KeptComputer[]): ComputerList {
		try {
			parts.write(computers);
		} catch (error) {
			throw new Error(`The list could not be saved: ${messageOf(error)}`);
		}
		return list();
	}

	function change(id: string, next: (computer: KeptComputer) => KeptComputer): ComputerList {
		const computers = kept();
		if (!computers.some(each => each.id === id)) throw new Error(NO_SUCH_COMPUTER);
		return save(computers.map(each => each.id === id ? next(each) : each));
	}

	/** The link of another computer's Connect a computer dialog, or a throw that says why it is not one. */
	function computerLink(link: string) {
		if (!/^https?:\/\//i.test(link.trim())) throw new Error(NOT_A_LINK);
		const read = readOffer(link);
		if (!read.ok) throw new Error(read.reason);
		const { origin, offer } = read;
		if (offer.device !== "computer") throw new Error(NOT_A_COMPUTER_LINK);
		const desktopKey = b64(offer.publicKey);
		const own = parts.ownKey();
		if (own !== null && desktopKey === b64(own)) throw new Error(OWN_LINK);
		return { origin, offer, desktopKey };
	}

	/**
	 * Ask a computer in the list, by the keys it has, at the link's address: a second pairing would leave a dead one
	 * listed over there. Null when it no longer takes them, so the link has to pair anew.
	 */
	async function addAddress(known: KeptComputer, origin: string, label: string, timeoutMs: number): Promise<ComputerList | null> {
		const answer = await parts.handshake(origin, known.pairing, "welcome", timeoutMs);
		if (answer === "unreachable") throw new Error(NO_ANSWER);
		if (answer === "refused") return null;
		return change(known.id, each => ({ ...each, name: label || each.name, addresses: withAddress(each.addresses, origin) }));
	}

	/** Pair by a link and save it, in place of the same computer's when it is in the list. */
	async function pair({ origin, offer, desktopKey }: ReturnType<typeof computerLink>, label: string, timeoutMs: number): Promise<ComputerList> {
		const pairing = pairingRecord(pending.get(offer.deviceId) ?? null, { origin, offer }, parts.ownName);
		pending.set(offer.deviceId, pairing);
		const answer = await parts.handshake(origin, pairing, "ready", timeoutMs);
		if (answer === "unreachable") throw new Error(NO_ANSWER);
		if (answer === "refused") {
			pending.delete(offer.deviceId);
			throw new Error(LINK_NOT_TAKEN);
		}
		// Read again: the list may have changed while the computer answered.
		const computers = kept();
		const same = computers.find(each => each.pairing.desktopKey === desktopKey);
		const next: KeptComputer = same === undefined
			? { id: parts.newId(), name: label || cleanName(offer.desktopName) || new URL(origin).hostname, addresses: [origin], pairing }
			: { ...same, name: label || same.name, addresses: withAddress(same.addresses, origin), pairing };
		const saved = save(same === undefined ? [...computers, next] : computers.map(each => each === same ? next : each));
		pending.delete(offer.deviceId);
		return saved;
	}

	async function add({ link, name }: { link: string; name: string }): Promise<ComputerList> {
		const deadline = Date.now() + ADD_LIMIT_MS;
		const left = () => Math.max(0, deadline - Date.now());
		const computers = kept();
		const read = computerLink(link);
		const label = cleanName(name);
		const known = computers.find(each => each.pairing.desktopKey === read.desktopKey);
		const added = known === undefined ? null : await addAddress(known, read.origin, label, left());
		return added ?? pair(read, label, left());
	}

	/** Every address is asked at once. The one in use wins when it answers, and otherwise the first that does. */
	async function check({ id, at }: { id: string; at?: string }): Promise<ComputerReach> {
		const computer = kept().find(each => each.id === id);
		if (computer === undefined) throw new Error(NO_SUCH_COMPUTER);
		const asked = computer.addresses.map(async address => ({ address, answer: await parts.handshake(address, computer.pairing, "welcome", CHECK_LIMIT_MS) }));
		const own = await asked[computer.addresses.indexOf(at ?? "")];
		if (own?.answer === "ok") return { state: "reachable", address: own.address };
		try {
			const { address } = await Promise.any(asked.map(async each => {
				const result = await each;
				if (result.answer !== "ok") throw new Error(result.answer);
				return result;
			}));
			return { state: "reachable", address };
		} catch {
			const results = await Promise.all(asked);
			return { state: results.some(each => each.answer === "refused") ? "refused" : "unreachable" };
		}
	}

	return {
		list: async () => list(),
		add,
		async rename({ id, name }) {
			const label = cleanName(name);
			if (label === "") throw new Error(NO_NAME);
			return change(id, each => ({ ...each, name: label }));
		},
		async remove({ id }) {
			const left = save(kept().filter(each => each.id !== id));
			try {
				parts.forget?.(id);
			} catch (error) {
				// The computer and its keys are gone: only what its view stored stays.
				console.warn(`What was stored for a removed computer stays: ${messageOf(error)}`);
			}
			return left;
		},
		check,
	};
}
