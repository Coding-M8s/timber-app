import { type KeptComputer, createComputers } from "../../shared/computers";
import type { Engine } from "../../shared/engine";
import { offerLink } from "../../shared/phone/offer";
import { b64, b64url } from "../../shared/phone/secure-channel";

export interface ComputerControls {
	/**
	 * The link another computer's Connect a computer dialog would give: the same computer for the same `name`, at
	 * `host`, its own unless one is given. A link works once, until the next is made.
	 */
	makeMockComputerLink(name: string, host?: string): string;
	/** Turn another computer off, or on again. */
	setMockComputerOff(name: string, off: boolean): void;
	/** Press Revoke on another computer for this one. */
	revokeOnMockComputer(name: string): void;
}

interface OtherComputer {
	publicKey: Uint8Array;
	hosts: Set<string>;
	/** The device id of the one link that works: a new one voids it, as New link does. */
	offered: string | null;
	paired: Set<string>;
	off: boolean;
}

/** As the key of the mock's own phone bridge (./mock-phone.ts), so this computer's own link is refused. */
const OWN_KEY = Uint8Array.from({ length: 32 }, (_, index) => (31 + index * 7) % 256);

/** My computers as the mock acts them out: the app's own list rules over an in-memory list and pretend computers. */
export function createMockComputers(locked: () => boolean): Pick<Engine, "listComputers" | "addComputer" | "renameComputer" | "removeComputer" | "checkComputer"> & ComputerControls {
	const others = new Map<string, OtherComputer>();
	let saved: KeptComputer[] = [];
	let links = 0;
	let ids = 0;

	const bytes = (seed: number, length: number) => Uint8Array.from({ length }, (_, index) => (seed * 37 + index * 11) % 256);

	function other(name: string): OtherComputer {
		let computer = others.get(name);
		if (computer === undefined) {
			computer = { publicKey: bytes(others.size + 40, 32), hosts: new Set(), offered: null, paired: new Set(), off: false };
			others.set(name, computer);
		}
		return computer;
	}

	const computers = createComputers({
		read: () => locked()
			? { computers: [], problem: "computers.json's keys are in the system keyring, which did not give them." }
			: { computers: structuredClone(saved), problem: null },
		write: next => void (saved = structuredClone(next)),
		async handshake(origin, pairing, stop) {
			const found = [...others.values()].find(each => b64(each.publicKey) === pairing.desktopKey);
			if (found === undefined || found.off || !found.hosts.has(new URL(origin).host)) return "unreachable";
			if (found.paired.has(pairing.deviceId)) return "ok";
			if (stop === "welcome" || found.offered !== pairing.deviceId) return "refused";
			found.offered = null;
			found.paired.add(pairing.deviceId);
			return "ok";
		},
		ownKey: () => OWN_KEY,
		ownName: "mock-desktop",
		newId: () => `mock-computer-${++ids}`,
	});

	return {
		listComputers: () => computers.list(),
		addComputer: request => computers.add(request),
		renameComputer: request => computers.rename(request),
		removeComputer: request => computers.remove(request),
		checkComputer: request => computers.check(request),
		makeMockComputerLink(name, host) {
			const computer = other(name);
			const address = host ?? `192.168.1.${30 + [...others.keys()].indexOf(name)}`;
			const deviceId = b64url(bytes(++links + 100, 12));
			computer.hosts.add(`${address}:7420`);
			computer.offered = deviceId;
			return offerLink("http", address, 7420, { publicKey: computer.publicKey, deviceId, token: b64url(bytes(links + 200, 32)), desktopName: name, device: "computer" });
		},
		setMockComputerOff: (name, off) => void (other(name).off = off),
		revokeOnMockComputer: name => other(name).paired.clear(),
	};
}
