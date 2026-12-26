import type { Engine } from "../../shared/engine";
import type { EmitEngineEvent } from "../../shared/engine-events";
import { formatCode, makeCode, offerLink } from "../../shared/phone/offer";
import type { SavedPhoneReport } from "../../shared/phone/reports";
import type { PairedPhone, PhoneBridgeStatus, PhonePermissions, PhoneTrigger } from "../../shared/phone/settings";

export interface PhoneControls {
	/** Pair a phone with this name, as if its offer was scanned. Answers its id. Connected at first. */
	pairMockPhone(name: string): string;
	/** Say whether a paired phone is connected now. */
	setMockPhoneConnected(id: string, connected: boolean): void;
	/** Make the next switch of the bridge fail with this problem, as the main process says it, or pass null to let it work. */
	failPhoneBridge(problem: string | null): void;
	/** Put the https address (`name:port`) up or take it down, with an optional note why it cannot be had, as Tailscale does in the main process. Tells status listeners. */
	setMockPhoneSecure(address: string | null, problem?: string | null): void;
	/** Say whether a paired phone has turned its notifications on, as its own page does. Tells phone listeners. */
	setMockPhonePush(id: string, on: boolean): void;
	/** Save a problem report as if this phone sent it (issue 1188). Tells report listeners. */
	sendMockPhoneReport(phone: string, note: string): void;
}

const ADDRESS = "192.168.1.24:7420";
const FINGERPRINT = "7K3Q · M9XD · 2RT8";
const OFFER_LIFE_MS = 10 * 60 * 1000;

/** The phone bridge as the mock acts it out: an in-memory switch, fake offers, and phones that pair and go by hand. Nothing listens. */
export function createMockPhone(emit: EmitEngineEvent): Pick<Engine, "phoneBridgeStatus" | "setPhoneBridge" | "setPhoneNotify" | "setPhonePermission" | "testPhoneNotify" | "newPhoneOffer" | "listPhones" | "revokePhone" | "listPhoneReports"> & PhoneControls {
	let enabled = false;
	let problem: string | null = null;
	let failure: string | null = null;
	let phones: PairedPhone[] = [];
	let reports: SavedPhoneReport[] = [];
	let made = 0;
	let secureAddress: string | null = null;
	let secureProblem: string | null = null;
	const notifies: Record<PhoneTrigger, boolean> = { "needs-you": false, "done": false, "bell": false };
	const permissions: PhonePermissions = { conflicts: false, edit: false, repositories: false, issues: false, wake: false, removal: false };

	const status = (): PhoneBridgeStatus => {
		const running = enabled && problem === null;
		return {
			enabled, running, address: running ? ADDRESS : null, problem, fingerprint: running ? FINGERPRINT : null,
			secureAddress: running ? secureAddress : null, secureProblem: running ? secureProblem : null,
			notify: notifies["needs-you"], notifyDone: notifies.done, notifyBell: notifies.bell, permissions: { ...permissions },
		};
	};
	const tell = () => {
		emit("phonesChanged", structuredClone(phones));
	};
	const change = (next: PairedPhone[]) => {
		phones = next;
		tell();
	};

	return {
		async phoneBridgeStatus() {
			return status();
		},
		async setPhoneBridge({ enabled: wanted }) {
			enabled = wanted;
			problem = wanted ? failure : null;
			// Like the main process: with the bridge off, no phone is connected.
			if (!wanted) change(phones.map(phone => ({ ...phone, connected: false })));
			return status();
		},
		async setPhoneNotify({ trigger, enabled: wanted }) {
			notifies[trigger] = wanted;
			return status();
		},
		async setPhonePermission({ permission, enabled: wanted }) {
			permissions[permission] = wanted;
			return status();
		},
		async testPhoneNotify({ id }) {
			const phone = phones.find(each => each.id === id);
			if (!phone || !phone.push) throw new Error("This phone has not turned on notifications.");
		},
		async newPhoneOffer() {
			if (!status().running) throw new Error("The phone bridge is not running. Turn on Let phones connect first.");
			made += 1;
			const bytes = (seed: number, length: number) => Uint8Array.from({ length }, (_, index) => (seed * 31 + index * 7) % 256);
			const secure = status().secureAddress;
			const data = {
				publicKey: bytes(1, 32), deviceId: btoa(String.fromCharCode(...bytes(made, 12))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
				token: btoa(String.fromCharCode(...bytes(made + 100, 32))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), desktopName: "mock-desktop",
			};
			const wifiLink = offerLink("http", "192.168.1.24", 7420, data);
			const link = secure === null ? wifiLink : offerLink("https", secure.slice(0, secure.lastIndexOf(":")), Number(secure.slice(secure.lastIndexOf(":") + 1)), data);
			return { link, wifiLink, code: formatCode(makeCode()), expiresAt: Date.now() + OFFER_LIFE_MS };
		},
		async listPhones() {
			return structuredClone(phones);
		},
		async listPhoneReports() {
			return structuredClone(reports);
		},
		sendMockPhoneReport(phone, note) {
			const at = Date.now();
			const id = `mock-report-${reports.length + 1}`;
			reports = [{ id, at, phone, note, path: `/home/mock/.config/timber-app/phone-reports/${id}/report.md`, screenshot: false }, ...reports];
			emit("phoneReportsChanged", structuredClone(reports));
		},
		async revokePhone({ id }) {
			change(phones.filter(phone => phone.id !== id));
			return structuredClone(phones);
		},
		setMockPhoneSecure(address, note = null) {
			secureAddress = address;
			secureProblem = note;
			emit("phoneStatusChanged", status());
		},
		pairMockPhone(name) {
			const id = `mock-phone-${phones.length + 1}-${Date.now().toString(36)}`;
			change([...phones, { id, name, connected: true, lastSeen: Date.now(), push: false }]);
			return id;
		},
		setMockPhoneConnected(id, connected) {
			change(phones.map(phone => phone.id === id ? { ...phone, connected, lastSeen: Date.now() } : phone));
		},
		setMockPhonePush(id, on) {
			change(phones.map(phone => phone.id === id ? { ...phone, push: on } : phone));
		},
		failPhoneBridge(next) {
			failure = next;
		},
	};
}
