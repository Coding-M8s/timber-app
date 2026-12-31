import { createHash, timingSafeEqual } from "node:crypto";
import { closeSync, openSync, renameSync, rmSync, writeSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import nacl from "tweetnacl";
import { isRecord } from "../shared/agent-usage";
import { fingerprint } from "../shared/phone/fingerprint";
import { type AppCode, type OfferData, isDeviceId, isDeviceToken } from "../shared/phone/offer";
import { readJson } from "../shared/phone/protocol";
import { type PushSubscriptionData, readPushSubscription } from "../shared/phone/push";
import { b64, b64url, fromB64, fromB64url } from "../shared/phone/secure-channel";
import { PHONE_PERMISSIONS, type DeviceKind, type PairedPhone, type PhonePermission, type PhonePermissions, type PhoneTrigger } from "../shared/phone/settings";
import { type SecretFile, type SecretKeeper, type SecretSlot, createSecretKeeper } from "./secret-store";
import { type VapidKeys, makeVapidKeys, scalar32, validVapidKeys } from "./web-push";

/**
 * What the desktop keeps about its phones (see docs/phone.md): phone.json
 * beside the settings file, with this desktop's long-term key pair, whether
 * phones may connect, the paired phones, and the removed ones. It imports
 * nothing of Electrobun. The file is made for this user only, and its two
 * private keys are kept in the system keyring when there is a usable one
 * (./secret-store.ts). A device token
 * is kept as its SHA-256 hash, never as is. The one pairing offer and the
 * handover codes (issue 860) live in memory only, so a restart voids them.
 * A phone the person allows (issue 1224) is saved like any other, with the
 * token it made itself.
 */

export const PHONE_FILE = "phone.json";

/** How long a pairing offer works. */
export const OFFER_LIFE_MS = 10 * 60 * 1000;

export function phoneFilePath(settingsFile: string): string {
	return join(dirname(settingsFile), PHONE_FILE);
}

interface StoredDevice {
	id: string;
	name: string;
	/** Base64 public key. */
	phoneKey: string;
	/** Hex SHA-256 of the device token. */
	tokenHash: string;
	pairedAt: number;
	lastSeen: number | null;
	/** The phone's web push subscription (issue 460). Absent in a file from before it. */
	push?: PushSubscriptionData | null;
	/** The paired phone whose handover code made this one, a home-screen app (issue 860), by its id and its name then. Absent for a phone paired by the desktop's offer, and in a file from before it. */
	from?: DeviceOrigin;
	/** A computer, paired by a link made for one (issue 1647). Absent for a phone, and in a file from before it. */
	kind?: "computer";
}

/** Which paired phone a home-screen app was added from (issue 860). */
export interface DeviceOrigin {
	id: string;
	name: string;
}

interface StoredRevoked {
	id: string;
	phoneKey: string;
}

interface StoredFile {
	v: 1;
	/** The mark that the switches of issue 1223 were turned on here. Absent in a file from before it, whose saved ones are then not read. */
	turnedOn?: 1;
	enabled: boolean;
	secretKey: string | null;
	devices: StoredDevice[];
	revoked: StoredRevoked[];
	/** Whether to push a phone when an agent needs the person. Absent in a file from before issue 460. */
	notify?: boolean;
	/** Whether to push a phone when an agent finishes (issue 825). Absent in a file from before it, which reads as off. */
	notifyDone?: boolean;
	/** Whether to push a phone when a terminal rings its bell (issue 825). Absent in a file from before it, which reads as off. */
	notifyBell?: boolean;
	/** What phones may do once chosen (issue 817). Absent in a file from before it; a permission that is absent reads as off. */
	permissions?: Partial<PhonePermissions>;
	/** The desktop's VAPID keys, made the first time they are needed. Absent in a file from before issue 460. */
	vapid?: VapidKeys | null;
}

/** A paired phone as the bridge reads it. */
export interface PhoneDevice {
	id: string;
	name: string;
	phoneKey: Uint8Array;
	pairedAt: number;
	lastSeen: number | null;
	/** The phone it was added from by a handover code, or null when it paired by the desktop's offer. */
	from: DeviceOrigin | null;
}

/** Handover codes one phone may have unused at once. One more drops its oldest. */
export const MAX_HANDOVERS = 4;

/**
 * A handover code in memory (issue 860): what a paired phone's browser gives the home-screen app it makes, so the app
 * pairs as a phone of its own. Apart from the offer: using it leaves the QR code as it is.
 */
interface Handover extends Pick<AppCode, "deviceId" | "token"> {
	expiresAt: number;
	/** The paired phone that asked for it. Revoking that phone voids it. */
	from: string;
	/** That phone's name when it asked, kept with the app it makes. */
	fromName: string;
}

/** The pairing offer in memory. */
export interface PendingOffer extends OfferData {
	expiresAt: number;
}

export interface PhonePairing {
	/** The file's private keys in the keyring: loaded at start, forgotten on uninstall. */
	readonly secrets: SecretFile;
	/** Why phone.json cannot be used, or null. While it is set, nothing is written and the bridge stays off. */
	problem(): string | null;
	enabled(): boolean;
	setEnabled(enabled: boolean): void;
	publicKey(): Uint8Array;
	secretKey(): Uint8Array;
	fingerprint(): string;
	/** What phones call this computer. */
	readonly desktopName: string;
	/** Make an offer, voiding the one before. What uses one made for a computer is saved as a computer. */
	newOffer(device?: DeviceKind): PendingOffer;
	/** Void the offer on offer. */
	endOffer(): void;
	/** A handover code for the home-screen app of this paired phone, or null when it is not paired. */
	newHandover(from: string): AppCode | null;
	/** Whether a token could pair this device id now: a handover code's own, or the offer's own. */
	canPair(deviceId: string, token: string): boolean;
	/** Whether a phone may ask with this id and token: the right sizes, and an id no device, removed device, offer, or handover code holds. */
	canAsk(deviceId: string, token: string): boolean;
	/** The person allowed a phone that asked: it becomes a device, and no code is used. Null when `canAsk` no longer holds, so no saved device is ever replaced. */
	acceptAsk(deviceId: string, phoneKey: Uint8Array, name: string, token: string): PhoneDevice | null;
	device(id: string): PhoneDevice | null;
	/** A removed phone: its id and key. */
	revokedDevice(id: string): { id: string; phoneKey: Uint8Array } | null;
	/** Whether the token is the one this device paired with. */
	tokenMatches(id: string, token: string): boolean;
	/** Use the offer or a handover code: the phone becomes a device, and that code alone is gone. Null when it is used, voided, or expired. */
	acceptOffer(deviceId: string, phoneKey: Uint8Array, name: string, token: string): PhoneDevice | null;
	touch(id: string): void;
	/** Remove a device and remember its key, so its next hello is told it was removed. False when there is no such device. */
	revoke(id: string): boolean;
	list(): Omit<PairedPhone, "connected">[];
	/** Whether the desktop pushes phones when an agent needs the person (issue 460). On until turned off (issue 1223). */
	notify(): boolean;
	setNotify(notify: boolean): void;
	/** Whether the desktop pushes phones when an agent finishes (issue 825). On until turned off (issue 1223). */
	notifyDone(): boolean;
	setNotifyDone(notify: boolean): void;
	/** Whether the desktop pushes phones when a terminal rings its bell (issue 825). Off until chosen. */
	notifyBell(): boolean;
	setNotifyBell(notify: boolean): void;
	/** What paired phones may do beyond the rest (issue 817). Each is on until turned off (issue 1223). */
	permissions(): PhonePermissions;
	/** Throws when phone.json cannot be written. One that was being turned on is then off again; one that was being turned off stays off. */
	setPermission(permission: PhonePermission, enabled: boolean): void;
	/** The desktop's VAPID keys, made and saved the first time they are asked for. */
	vapidKeys(): VapidKeys;
	/** Keep a subscription for a device, or with null drop it. The same endpoint is dropped from every other device. The one already kept writes nothing. False when there is no such device. */
	setPush(id: string, subscription: PushSubscriptionData | null): boolean;
	/** The subscription of every device that has one. */
	pushTargets(): { id: string; subscription: PushSubscriptionData }[];
}

/** The switches phones are pushed by: Let phones connect, and each of the three triggers. */
export type PhoneSwitches = Pick<PhonePairing, "enabled" | "notify" | "notifyDone" | "notifyBell">;

/**
 * Whether phones are pushed about anything: Let phones connect is on with any of the three triggers (issue 825).
 * One answer for `readPush`, so a phone can subscribe, and for the pusher, so nothing is sent without it.
 */
export function phonesNotified(pairing: PhoneSwitches): boolean {
	return pairing.enabled() && (pairing.notify() || pairing.notifyDone() || pairing.notifyBell());
}

/**
 * Set one trigger's switch and no other. Throws, changing nothing, for a trigger that is not one of the three, even
 * while phone.json cannot be used. Answers false, changing nothing, while it cannot be used.
 */
export function setNotifyFor(pairing: Pick<PhonePairing, "problem" | "setNotify" | "setNotifyDone" | "setNotifyBell">, trigger: PhoneTrigger, enabled: boolean): boolean {
	const setters: Record<PhoneTrigger, (enabled: boolean) => void> = { "needs-you": pairing.setNotify, "done": pairing.setNotifyDone, "bell": pairing.setNotifyBell };
	if (!Object.hasOwn(setters, trigger)) throw new Error("That is not a trigger phones are notified for.");
	if (pairing.problem() !== null) return false;
	setters[trigger](enabled);
	return true;
}

/**
 * Set one permission and no other. Throws, changing nothing, for one that does not exist. Answers false, changing
 * nothing, while phone.json cannot be used.
 */
export function setPermissionFor(pairing: Pick<PhonePairing, "problem" | "setPermission">, permission: PhonePermission, enabled: boolean): boolean {
	if (!PHONE_PERMISSIONS.includes(permission) || typeof enabled !== "boolean") throw new Error("That is not something phones can be allowed.");
	if (pairing.problem() !== null) return false;
	pairing.setPermission(permission, enabled);
	return true;
}

const sha256 = (text: string) => createHash("sha256").update(text).digest();

function same(one: Uint8Array, other: Uint8Array): boolean {
	return one.length === other.length && timingSafeEqual(one, other);
}

function isKey(text: unknown): text is string {
	return typeof text === "string" && fromB64(text)?.length === nacl.box.publicKeyLength;
}

const KEY_HASH = /^[0-9a-f]{64}$/;

/** A stored phone, or null when a field is missing or of the wrong kind. */
function storedDevice(each: unknown): StoredDevice | null {
	if (typeof each !== "object" || each === null) return null;
	const { id, name, phoneKey, tokenHash, pairedAt, lastSeen } = each as Record<string, unknown>;
	if (typeof id !== "string" || typeof name !== "string" || !isKey(phoneKey)) return null;
	if (typeof tokenHash !== "string" || !KEY_HASH.test(tokenHash) || typeof pairedAt !== "number") return null;
	if (lastSeen !== null && typeof lastSeen !== "number") return null;
	const push = storedPush((each as Record<string, unknown>).push);
	if (push === undefined) return null;
	const device: StoredDevice = push === null ? { id, name, phoneKey, tokenHash, pairedAt, lastSeen } : { id, name, phoneKey, tokenHash, pairedAt, lastSeen, push };
	// Any other value reads as a phone: one odd row must not make the whole file unreadable.
	return (each as Record<string, unknown>).kind === "computer" ? { ...device, kind: "computer" } : device;
}

/** A stored device, with the phone it was added from when it has one. Null when either is malformed. */
function storedDeviceWithOrigin(each: unknown): StoredDevice | null {
	const device = storedDevice(each);
	if (device === null) return null;
	const from = storedOrigin((each as Record<string, unknown>).from);
	if (from === undefined) return null;
	return from === null ? device : { ...device, from };
}

/** A stored origin (issue 860), null when there is none, as in a file from before it, or undefined when it is malformed. */
function storedOrigin(value: unknown): DeviceOrigin | null | undefined {
	if (value === undefined) return null;
	const { id, name } = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
	return typeof id === "string" && typeof name === "string" ? { id, name } : undefined;
}

/** A stored subscription, null when there is none, or undefined when it is malformed. */
function storedPush(value: unknown): PushSubscriptionData | null | undefined {
	if (value === undefined || value === null) return null;
	try {
		return readPushSubscription(value);
	} catch {
		return undefined;
	}
}

/** Stored VAPID keys, null when there are none, or undefined when they are malformed. */
function storedVapid(value: unknown): VapidKeys | null | undefined {
	if (value === undefined || value === null) return null;
	const { publicKey, privateKey } = (typeof value === "object" ? value : {}) as Record<string, unknown>;
	if (typeof publicKey !== "string" || typeof privateKey !== "string") return undefined;
	if (!validVapidKeys({ publicKey, privateKey })) return undefined;
	// A scalar an earlier build wrote without its leading zero bytes is padded to its full 32 in memory; the file keeps the short form until the next save.
	return { publicKey, privateKey: b64url(scalar32(fromB64url(privateKey)!)) };
}

/** Whether two subscriptions are the same, both null counting. */
export function sameSubscription(a: PushSubscriptionData | null | undefined, b: PushSubscriptionData | null | undefined): boolean {
	if (a == null || b == null) return a == null && b == null;
	return a.endpoint === b.endpoint && a.p256dh === b.p256dh && a.auth === b.auth && (a.clears === true) === (b.clears === true);
}

/** A stored revoked phone, or null when a field is missing or of the wrong kind. */
function storedRevoked(each: unknown): StoredRevoked | null {
	if (typeof each !== "object" || each === null) return null;
	const { id, phoneKey } = each as Record<string, unknown>;
	return typeof id === "string" && isKey(phoneKey) ? { id, phoneKey } : null;
}

/** Every item read, or null when one cannot be. */
function readAll<T>(items: unknown[], read: (item: unknown) => T | null): T[] | null {
	const kept: T[] = [];
	for (const item of items) {
		const one = read(item);
		if (one === null) return null;
		kept.push(one);
	}
	return kept;
}

/** A switch in the file: true, false, or absent. */
const isOptionalBoolean = (value: unknown) => value === undefined || typeof value === "boolean";

/**
 * The switches that shipped off and are now on (issue 1223): what a new
 * install has, and what a file without the `turnedOn` mark reads as, once.
 * Every permission is named, so one added later does not turn itself on.
 */
const turnedOn = () => ({ notify: true, notifyDone: true, permissions: { conflicts: true, edit: true, repositories: true, issues: true, removal: true } satisfies PhonePermissions });

/** The stored permissions, each off unless it is there as true, or undefined when one is malformed. */
function storedPermissions(value: unknown): PhonePermissions | undefined {
	if (value !== undefined && (typeof value !== "object" || value === null || Array.isArray(value))) return undefined;
	const stored = (value ?? {}) as Record<string, unknown>;
	if (!PHONE_PERMISSIONS.every(name => isOptionalBoolean(stored[name]))) return undefined;
	return allowedOf(stored);
}

/** Each permission, allowed only where it is there as true. */
function allowedOf(stored: Partial<Record<string, unknown>> | undefined): PhonePermissions {
	return Object.fromEntries(PHONE_PERMISSIONS.map(name => [name, stored?.[name] === true])) as PhonePermissions;
}

/** The switches of a file whose values are checked: what it says when it has the mark, else what a new install has. */
function storedSwitches(file: Record<string, unknown>, permissions: PhonePermissions) {
	return file.turnedOn === undefined ? turnedOn() : { notify: file.notify === true, notifyDone: file.notifyDone === true, permissions };
}

/** The file read as data, or the reason it cannot be used. */
function parseFile(text: string): { ok: true; file: StoredFile } | { ok: false; reason: string } {
	const bad = { ok: false as const, reason: "phone.json is not one this version of Timber can read." };
	const value = readJson(text);
	if (value === null) return bad;
	const { v, enabled, secretKey, devices, revoked } = value;
	if (v !== 1 || typeof enabled !== "boolean" || !Array.isArray(devices) || !Array.isArray(revoked)) return bad;
	if (secretKey !== null && !isKey(secretKey)) return bad;
	const kept = readAll(devices as unknown[], storedDeviceWithOrigin);
	const removed = readAll(revoked as unknown[], storedRevoked);
	if (kept === null || removed === null) return bad;
	const { notify, notifyDone, notifyBell } = value;
	if (![notify, notifyDone, notifyBell].every(isOptionalBoolean)) return bad;
	const vapid = storedVapid(value.vapid);
	if (vapid === undefined) return bad;
	const permissions = storedPermissions(value.permissions);
	if (permissions === undefined) return bad;
	const switches = storedSwitches(value, permissions);
	return { ok: true, file: { v: 1, turnedOn: 1, enabled, secretKey: secretKey as string | null, devices: kept, revoked: removed, ...switches, notifyBell: notifyBell === true, vapid } };
}

export interface PhonePairingOptions {
	file: string;
	now?: () => number;
	/** Shown on the phone when pairing. The computer's name by default. */
	desktopName?: string;
	/** Keeps the private keys in the system keyring. None, and they stay in the file, by default. */
	keeper?: SecretKeeper;
}

/** Where the file holds keys: the desktop's secret key and its push private key. */
function phoneSlots(file: Record<string, unknown>): SecretSlot[] {
	const secretKey = { id: "secretKey", holder: file, field: "secretKey" };
	return isRecord(file.vapid) ? [secretKey, { id: "vapid", holder: file.vapid, field: "privateKey" }] : [secretKey];
}

/** By temporary file and rename, for this user only. Throws when it cannot be written; a folder that is gone is not made again. */
function writePhoneFile(file: string, text: string): void {
	const temporary = `${file}.${b64url(nacl.randomBytes(6))}.tmp`;
	const descriptor = openSync(temporary, "wx", 0o600);
	try {
		writeSync(descriptor, text);
	} catch (error) {
		closeSync(descriptor);
		rmSync(temporary, { force: true });
		throw error;
	}
	closeSync(descriptor);
	renameSync(temporary, file);
}

export function createPhonePairing(options: PhonePairingOptions): PhonePairing {
	const { file, now = Date.now } = options;
	const desktopName = (options.desktopName ?? hostname()).slice(0, 32);
	const secrets = (options.keeper ?? createSecretKeeper(null)).file(file, { slots: phoneSlots, accepts: text => parseFile(text).ok, again: "pair the phones again", write: writePhoneFile });
	/** With everything off, which is what holds while the file cannot be used. */
	const empty = (): StoredFile => ({ v: 1, turnedOn: 1, enabled: false, secretKey: null, devices: [], revoked: [], notify: false, notifyDone: false, notifyBell: false, permissions: {}, vapid: null });
	let data = empty();
	let problem: string | null = null;
	let offer: PendingOffer | null = null;
	/** The unused handover codes, oldest first. */
	let handovers: Handover[] = [];
	/** Whether the last change of a permission reached the file. */
	let permissionsSaved = true;

	function save(): void {
		if (problem !== null) return;
		secrets.write(`${JSON.stringify(data, null, "\t")}\n`);
	}

	function readFile(): void {
		data = empty();
		problem = null;
		try {
			const text = secrets.read();
			const read = text === null ? null : parseFile(text);
			if (read === null) data = { ...empty(), ...turnedOn() };
			else if (read.ok) data = read.file;
			else problem = read.reason;
		} catch (error) {
			problem = secrets.blocked() ?? `phone.json cannot be read: ${error instanceof Error ? error.message : String(error)}`;
		}
	}
	readFile();
	secrets.onLoad(readFile);

	function keys(): nacl.BoxKeyPair {
		if (data.secretKey === null) {
			const made = nacl.box.keyPair();
			data.secretKey = b64(made.secretKey);
			save();
			return made;
		}
		return nacl.box.keyPair.fromSecretKey(fromB64(data.secretKey)!);
	}

	const toDevice = (stored: StoredDevice): PhoneDevice => ({
		id: stored.id, name: stored.name, phoneKey: fromB64(stored.phoneKey)!, pairedAt: stored.pairedAt, lastSeen: stored.lastSeen, from: stored.from ?? null,
	});

	function usableOffer(deviceId: string): PendingOffer | null {
		if (offer === null || offer.deviceId !== deviceId) return null;
		if (now() >= offer.expiresAt) {
			offer = null;
			return null;
		}
		return offer;
	}

	/** The handover code for this device id while it is unused, in time, and its phone is still paired. */
	function usableHandover(deviceId: string): Handover | null {
		handovers = handovers.filter(each => now() < each.expiresAt);
		return handovers.find(each => each.deviceId === deviceId) ?? null;
	}

	/** What spends the code this token is for, or null when it is for none. */
	function spender(deviceId: string, token: string): (() => void) | null {
		const handover = usableHandover(deviceId);
		if (handover !== null) {
			return same(sha256(handover.token), sha256(token)) ? () => void (handovers = handovers.filter(each => each !== handover)) : null;
		}
		const pending = usableOffer(deviceId);
		return pending !== null && same(sha256(pending.token), sha256(token)) ? () => void (offer = null) : null;
	}

	function canAsk(deviceId: string, token: string): boolean {
		if (!isDeviceId(deviceId) || !isDeviceToken(token)) return false;
		if (data.devices.some(each => each.id === deviceId) || data.revoked.some(each => each.id === deviceId)) return false;
		return usableOffer(deviceId) === null && usableHandover(deviceId) === null;
	}

	/** Save a new device in place of any row of its id. A failed write leaves the lists as they were and throws. */
	function addDevice(stored: StoredDevice): PhoneDevice {
		const { devices, revoked } = data;
		data.devices = [...devices.filter(each => each.id !== stored.id), stored];
		data.revoked = revoked.filter(each => each.id !== stored.id);
		try {
			save();
		} catch (error) {
			data.devices = devices;
			data.revoked = revoked;
			throw error;
		}
		return toDevice(stored);
	}

	const newDevice = (deviceId: string, phoneKey: Uint8Array, name: string, token: string): StoredDevice =>
		({ id: deviceId, name, phoneKey: b64(phoneKey), tokenHash: sha256(token).toString("hex"), pairedAt: now(), lastSeen: now() });

	return {
		secrets,
		problem: () => problem,
		enabled: () => data.enabled,
		setEnabled(enabled) {
			if (data.enabled === enabled) return;
			data.enabled = enabled;
			save();
		},
		publicKey: () => keys().publicKey,
		secretKey: () => keys().secretKey,
		fingerprint: () => fingerprint(keys().publicKey),
		newOffer(device) {
			offer = {
				publicKey: keys().publicKey,
				deviceId: b64url(nacl.randomBytes(12)),
				token: b64url(nacl.randomBytes(32)),
				desktopName,
				expiresAt: now() + OFFER_LIFE_MS,
				...(device === "computer" && { device }),
			};
			return offer;
		},
		endOffer() {
			offer = null;
		},
		desktopName,
		newHandover(from) {
			const asking = data.devices.find(each => each.id === from);
			// A home-screen app made by a handover adds no more (issue 860): only a phone paired by the desktop's offer does.
			if (asking === undefined || asking.from !== undefined) return null;
			const made: Handover = { from, fromName: asking.name, deviceId: b64url(nacl.randomBytes(12)), token: b64url(nacl.randomBytes(32)), expiresAt: now() + OFFER_LIFE_MS };
			const own = handovers.filter(each => each.from === from && now() < each.expiresAt);
			const dropped = own.slice(0, Math.max(0, own.length - MAX_HANDOVERS + 1));
			handovers = [...handovers.filter(each => now() < each.expiresAt && !dropped.includes(each)), made];
			return { deviceId: made.deviceId, token: made.token, expiresIn: OFFER_LIFE_MS };
		},
		canPair: (deviceId, token) => spender(deviceId, token) !== null,
		device(id) {
			const stored = data.devices.find(each => each.id === id);
			return stored ? toDevice(stored) : null;
		},
		revokedDevice(id) {
			const stored = data.revoked.find(each => each.id === id);
			return stored ? { id: stored.id, phoneKey: fromB64(stored.phoneKey)! } : null;
		},
		tokenMatches(id, token) {
			const stored = data.devices.find(each => each.id === id);
			return stored !== undefined && same(Buffer.from(stored.tokenHash, "hex"), sha256(token));
		},
		acceptOffer(deviceId, phoneKey, name, token) {
			const spend = spender(deviceId, token);
			if (spend === null) return null;
			// The token matched, so a handover for this id is the code it used: the app keeps which phone added it.
			const handover = usableHandover(deviceId);
			// A handover's app is always a phone, since only an iPhone or iPad makes one.
			const computer = handover === null && usableOffer(deviceId)?.device === "computer";
			const made: StoredDevice = { ...newDevice(deviceId, phoneKey, name || (computer ? "Computer" : "Phone"), token), ...(computer && { kind: "computer" as const }) };
			// The code is spent only once the device is saved, so a failed write leaves the code to try again.
			const device = addDevice(handover === null ? made : { ...made, from: { id: handover.from, name: handover.fromName } });
			spend();
			return device;
		},
		canAsk,
		acceptAsk: (deviceId, phoneKey, name, token) => canAsk(deviceId, token) ? addDevice(newDevice(deviceId, phoneKey, name, token)) : null,
		touch(id) {
			const stored = data.devices.find(each => each.id === id);
			if (!stored) return;
			stored.lastSeen = now();
			save();
		},
		revoke(id) {
			const stored = data.devices.find(each => each.id === id);
			if (!stored) return false;
			data.devices = data.devices.filter(each => each !== stored);
			data.revoked = [...data.revoked, { id: stored.id, phoneKey: stored.phoneKey }];
			handovers = handovers.filter(each => each.from !== id);
			save();
			return true;
		},
		// Only an app added from another phone says so, so the rows of the others stay as they were.
		list: () => data.devices.map(stored => ({ id: stored.id, name: stored.name, kind: stored.kind ?? "phone", lastSeen: stored.lastSeen, push: stored.push != null, ...(stored.from === undefined ? {} : { addedFrom: stored.from.name }) })),
		notify: () => data.notify === true,
		setNotify(notify) {
			if (data.notify === notify) return;
			data.notify = notify;
			save();
		},
		notifyDone: () => data.notifyDone === true,
		setNotifyDone(notify) {
			if (data.notifyDone === notify) return;
			data.notifyDone = notify;
			save();
		},
		notifyBell: () => data.notifyBell === true,
		setNotifyBell(notify) {
			if (data.notifyBell === notify) return;
			data.notifyBell = notify;
			save();
		},
		permissions: () => allowedOf(data.permissions),
		setPermission(permission, enabled) {
			const before = data.permissions ?? {};
			// One turned off that did not reach the file is saved again when it is asked again, and not taken as done.
			if (permissionsSaved && (before[permission] === true) === enabled) return;
			data.permissions = { ...before, [permission]: enabled };
			permissionsSaved = false;
			try {
				save();
				permissionsSaved = true;
			} catch (error) {
				// What did not reach the file must not stay on in memory. Off holds until the app ends, saved or not.
				if (enabled) data.permissions = before;
				throw error;
			}
		},
		vapidKeys() {
			if (data.vapid == null) {
				data.vapid = makeVapidKeys();
				save();
			}
			return data.vapid;
		},
		setPush(id, subscription) {
			const stored = data.devices.find(each => each.id === id);
			if (!stored) return false;
			// The same subscription again (every connect sends it, since endpoints rotate) writes nothing.
			if (sameSubscription(stored.push, subscription)) return true;
			// A phone paired again is a new device with the same push endpoint: only the newest is pushed.
			const others = data.devices.filter(each => each !== stored && subscription !== null && each.push?.endpoint === subscription.endpoint);
			const before = others.map(each => each.push ?? null);
			for (const each of others) each.push = null;
			const earlier = stored.push ?? null;
			stored.push = subscription;
			try {
				save();
			} catch (error) {
				stored.push = earlier;
				others.forEach((each, index) => (each.push = before[index] ?? null));
				throw error;
			}
			return true;
		},
		pushTargets: () => data.devices.flatMap(stored => (stored.push ? [{ id: stored.id, subscription: stored.push }] : [])),
	};
}
