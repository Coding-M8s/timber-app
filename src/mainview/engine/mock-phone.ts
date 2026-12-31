import type { Engine } from "../../shared/engine";
import type { EmitEngineEvent } from "../../shared/engine-events";
import { offerLink } from "../../shared/phone/offer";
import type { SavedPhoneReport } from "../../shared/phone/reports";
import type { DeviceKind, PairedPhone, PhoneAsk, PhoneAway, PhoneBridgeStatus, PhonePermissions, PhoneTrigger } from "../../shared/phone/settings";

export interface PhoneControls {
	/** Pair a phone, or a computer, with this name, as if its offer was used. Answers its id. Connected at first. */
	pairMockPhone(name: string, device?: DeviceKind): string;
	/** Say whether a paired phone is connected now. */
	setMockPhoneConnected(id: string, connected: boolean): void;
	/** Make the next switch of the bridge fail with this problem, as the main process says it, or pass null to let it work. */
	failPhoneBridge(problem: string | null): void;
	/** Put the https address (`name:port`) up or take it down, with an optional note why it cannot be had, as Tailscale does in the main process. Tells status listeners. */
	setMockPhoneSecure(address: string | null, problem?: string | null): void;
	/** Say whether a paired phone has turned its notifications on, as its own page does. Tells phone listeners. */
	setMockPhonePush(id: string, on: boolean): void;
	/** A phone asks to be allowed (issue 1224), showing this check. Ignored while no code was made. Tells ask listeners. */
	askMockPhone(name: string, check: string): void;
	/** Say that no more phones may ask until New code. Tells ask listeners. */
	spendMockPhoneAsks(): void;
	/** Say how far this computer is with Tailscale, as the next `checkPhoneAway` answers. */
	setMockPhoneAway(away: PhoneAway): void;
	/** Save a problem report as if this phone sent it (issue 1188). Tells report listeners. */
	sendMockPhoneReport(phone: string, note: string): void;
}

const ADDRESS = "192.168.1.24:7420";
const FINGERPRINT = "7K3Q · M9XD · 2RT8";
const OFFER_LIFE_MS = 10 * 60 * 1000;

/** The phone bridge as the mock acts it out: an in-memory switch, fake offers, and phones that pair and go by hand. Nothing listens. */
export function createMockPhone(emit: EmitEngineEvent): Pick<Engine, "phoneBridgeStatus" | "setPhoneBridge" | "setPhoneNotify" | "setPhonePermission" | "testPhoneNotify" | "newPhoneOffer" | "endPhoneOffer" | "answerPhoneAsk" | "checkPhoneAway" | "listPhones" | "revokePhone" | "listPhoneReports"> & PhoneControls {
	let enabled = false;
	let problem: string | null = null;
	let failure: string | null = null;
	let phones: PairedPhone[] = [];
	let reports: SavedPhoneReport[] = [];
	let made = 0;
	let secureAddress: string | null = null;
	let secureProblem: string | null = null;
	/** Whether phones may ask: from a code being made until it is ended. */
	let asking = false;
	let asks: PhoneAsk[] = [];
	let asked = 0;
	let spent = false;
	let away: PhoneAway = { installed: false, signedIn: false, certificates: false, phoneOnline: false };
	const notifies: Record<PhoneTrigger, boolean> = { "needs-you": true, "done": true, "bell": false };
	const permissions: PhonePermissions = { conflicts: true, edit: true, repositories: true, issues: true, removal: true };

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
	const tellAsks = () => emit("phoneAsksChanged", structuredClone({ asks, spent }));
	const endOffer = () => {
		asking = false;
		asks = [];
		spent = false;
		tellAsks();
	};
	const pair = (name: string, kind: DeviceKind = "phone"): string => {
		const id = `mock-phone-${phones.length + 1}-${Date.now().toString(36)}`;
		change([...phones, { id, name, kind, connected: true, lastSeen: Date.now(), push: false }]);
		return id;
	};

	return {
		async phoneBridgeStatus() {
			return status();
		},
		async setPhoneBridge({ enabled: wanted }) {
			enabled = wanted;
			problem = wanted ? failure : null;
			// Like the main process: with the bridge off, no phone is connected.
			if (!wanted) {
				change(phones.map(phone => ({ ...phone, connected: false })));
				endOffer();
			}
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
		async newPhoneOffer(request) {
			if (!status().running) throw new Error("The phone bridge is not running. Turn on Let phones connect first.");
			made += 1;
			const bytes = (seed: number, length: number) => Uint8Array.from({ length }, (_, index) => (seed * 31 + index * 7) % 256);
			const secure = status().secureAddress;
			const data = {
				publicKey: bytes(1, 32), deviceId: btoa(String.fromCharCode(...bytes(made, 12))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
				token: btoa(String.fromCharCode(...bytes(made + 100, 32))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), desktopName: "mock-desktop",
				...(request?.device === "computer" && { device: "computer" as const }),
			};
			const wifiLink = offerLink("http", "192.168.1.24", 7420, data);
			const link = secure === null ? wifiLink : offerLink("https", secure.slice(0, secure.lastIndexOf(":")), Number(secure.slice(secure.lastIndexOf(":") + 1)), data);
			// As the bridge does: nothing asks while a computer is connected.
			if (request?.device === "computer") endOffer();
			else {
				asking = true;
				tellAsks();
			}
			return { link, wifiLink, expiresAt: Date.now() + OFFER_LIFE_MS };
		},
		async endPhoneOffer() {
			endOffer();
		},
		async answerPhoneAsk({ id, allow }) {
			const ask = asks.find(each => each.id === id);
			if (!ask) throw new Error("That request is gone. Press Connect on the phone again.");
			asks = asks.filter(each => each !== ask);
			tellAsks();
			if (allow) pair(ask.name);
		},
		async checkPhoneAway() {
			return { ...away };
		},
		askMockPhone(name, check) {
			if (!asking) return;
			asked += 1;
			asks = [...asks, { id: `mock-ask-${asked}`, name, check }];
			tellAsks();
		},
		spendMockPhoneAsks() {
			spent = true;
			tellAsks();
		},
		setMockPhoneAway(next) {
			away = { ...next };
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
		pairMockPhone: pair,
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
