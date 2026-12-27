import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createECDH } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import nacl from "tweetnacl";
import { MAX_CODE_TRIES, MAX_HANDOVERS, OFFER_LIFE_MS, createPhonePairing, phoneFilePath, phonesNotified, setNotifyFor, setPermissionFor } from "../src/bun/phone-pairing";
import { codeToken } from "../src/shared/phone/offer";
import { PHONE_PERMISSIONS } from "../src/shared/phone/settings";
import type { PushSubscriptionData } from "../src/shared/phone/push";
import { b64url } from "../src/shared/phone/secure-channel";

let folder: string;
let file: string;
let clock: number;
beforeEach(() => {
	folder = mkdtempSync(join(tmpdir(), "timber-app-phone-pairing-"));
	file = phoneFilePath(join(folder, "settings.json"));
	clock = 1_000_000;
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const open = () => createPhonePairing({ file, now: () => clock, desktopName: "desk" });

/** Pairs a phone through the store, as the bridge does. */
function pair(store: ReturnType<typeof open>, name = "iPhone") {
	const offer = store.newOffer();
	const phoneKey = nacl.box.keyPair().publicKey;
	return { offer, phoneKey, device: store.acceptOffer(offer.deviceId, phoneKey, name, offer.token) };
}

/** Every switch a new install has on (issue 1223), turned off, for a test that starts from none. */
function allOff(store: ReturnType<typeof open>) {
	store.setNotify(false);
	store.setNotifyDone(false);
	for (const permission of PHONE_PERMISSIONS) store.setPermission(permission, false);
}

const NONE = { conflicts: false, edit: false, repositories: false, issues: false, removal: false };
const ALL = { conflicts: true, edit: true, repositories: true, issues: true, removal: true };

describe("the switches turned on (issue 1223)", () => {
	const states = (store: ReturnType<typeof open>) => [store.notify(), store.notifyDone(), store.notifyBell(), store.enabled()];
	const old = { v: 1, enabled: false, secretKey: null, devices: [], revoked: [], notify: false, notifyDone: false, notifyBell: false, permissions: NONE };
	const write = (value: object) => writeFileSync(file, JSON.stringify(value), { mode: 0o600 });

	test("are on in a new install, with the bell and Let phones connect off", () => {
		const store = open();
		expect([store.permissions(), states(store)]).toEqual([ALL, [true, true, false, false]]);
	});

	test("are on once for a file from before, which saved each as off, and the next save marks the file", () => {
		write(old);
		const store = open();
		expect([store.permissions(), states(store)]).toEqual([ALL, [true, true, false, false]]);
		store.setEnabled(true);
		expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({ turnedOn: 1, notify: true, notifyDone: true, permissions: ALL });
	});

	test("stay off once turned off", () => {
		write(old);
		allOff(open());
		const store = open();
		expect([store.permissions(), states(store)]).toEqual([NONE, [false, false, false, false]]);
	});

	test("a marked file reads as it says, a key it lacks as off", () => {
		write({ ...old, turnedOn: 1, permissions: { edit: true } });
		expect([open().permissions(), open().notify()]).toEqual([{ ...NONE, edit: true }, false]);
	});

	test("are all off while the file cannot be used", () => {
		for (const text of ["not json", JSON.stringify({ ...old, permissions: { edit: "yes" } })]) {
			writeFileSync(file, text, { mode: 0o600 });
			const store = open();
			expect(store.problem()).not.toBeNull();
			expect([store.permissions(), states(store)]).toEqual([NONE, [false, false, false, false]]);
		}
	});
});

describe("the phone file", () => {
	test("starts with phones off, no file written, and keeps nothing unread", () => {
		const store = open();
		expect(store.enabled()).toBe(false);
		expect(store.problem()).toBeNull();
		expect(store.list()).toEqual([]);
		expect(readdirSync(folder)).toEqual([]);
	});

	test("is written for this user only, with no temporary file left", () => {
		const store = open();
		store.setEnabled(true);
		if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
		expect(readdirSync(folder)).toEqual(["phone.json"]);
	});

	test("a wider file is tightened when it is read", () => {
		if (process.platform === "win32") return;
		open().setEnabled(true);
		chmodSync(file, 0o644);
		open();
		expect(statSync(file).mode & 0o777).toBe(0o600);
	});

	test("keeps its switch, key, and phones across a restart", () => {
		const first = open();
		first.setEnabled(true);
		const { device } = pair(first, "Pixel");
		const key = first.publicKey();
		const second = open();
		expect(second.enabled()).toBe(true);
		expect(second.publicKey()).toEqual(key);
		expect(second.fingerprint()).toBe(first.fingerprint());
		expect(second.list()).toEqual([{ id: device!.id, name: "Pixel", lastSeen: clock, push: false }]);
		expect(second.device(device!.id)?.phoneKey).toEqual(device!.phoneKey);
	});

	test("a file that still holds the wake permission, which is gone, loads with the rest (issue 1221)", () => {
		writeFileSync(file, JSON.stringify({ v: 1, enabled: true, secretKey: null, devices: [], revoked: [], permissions: { wake: true, edit: true } }), { mode: 0o600 });
		const store = open();
		expect([store.problem(), store.permissions().edit, Object.keys(store.permissions())]).toEqual([null, true, expect.not.arrayContaining(["wake"])]);
	});

	test("an unreadable file is a problem, the bridge cannot be switched, and the file is never overwritten", () => {
		for (const text of ["not json", "{}", JSON.stringify({ v: 2, enabled: true, secretKey: null, devices: [], revoked: [] }), JSON.stringify({ v: 1, enabled: true, secretKey: "x", devices: [], revoked: [] })]) {
			writeFileSync(file, text, { mode: 0o600 });
			const store = open();
			expect(store.problem()).toContain("phone.json");
			store.setEnabled(true);
			store.newOffer();
			expect(readFileSync(file, "utf8")).toBe(text);
		}
	});

	test("holds no raw token, and no list or status shape carries a secret", () => {
		const store = open();
		const { offer, device } = pair(store);
		const text = readFileSync(file, "utf8");
		expect(text).not.toContain(offer.token);
		const stored = JSON.parse(text) as { devices: { tokenHash: string }[] };
		expect(stored.devices[0]!.tokenHash).toMatch(/^[0-9a-f]{64}$/);
		const shown = JSON.stringify(store.list());
		expect(shown).not.toContain(offer.token);
		expect(shown).not.toContain("tokenHash");
		expect(shown).not.toContain("secretKey");
		expect(shown).not.toContain("phoneKey");
		expect(store.tokenMatches(device!.id, offer.token)).toBe(true);
		expect(store.tokenMatches(device!.id, `${offer.token}x`)).toBe(false);
	});
});

describe("the offer", () => {
	test("works once", () => {
		const store = open();
		const { offer, device } = pair(store);
		expect(device).not.toBeNull();
		expect(store.offerFor(offer.deviceId)).toBeNull();
		expect(store.acceptOffer(offer.deviceId, nacl.box.keyPair().publicKey, "again", offer.token)).toBeNull();
		expect(store.list()).toHaveLength(1);
	});

	test("a wrong token does not spend it", () => {
		const store = open();
		const offer = store.newOffer();
		expect(store.acceptOffer(offer.deviceId, nacl.box.keyPair().publicKey, "x", "wrong")).toBeNull();
		expect(store.offerFor(offer.deviceId)).not.toBeNull();
	});

	test("ends after ten minutes by the clock", () => {
		const store = open();
		const offer = store.newOffer();
		expect(offer.expiresAt).toBe(clock + OFFER_LIFE_MS);
		clock += OFFER_LIFE_MS - 1;
		expect(store.offerFor(offer.deviceId)).not.toBeNull();
		clock += 1;
		expect(store.offerFor(offer.deviceId)).toBeNull();
		expect(store.acceptOffer(offer.deviceId, nacl.box.keyPair().publicKey, "x", offer.token)).toBeNull();
	});

	test("a new one voids the old one", () => {
		const store = open();
		const old = store.newOffer();
		const fresh = store.newOffer();
		expect(fresh.deviceId).not.toBe(old.deviceId);
		expect(store.offerFor(old.deviceId)).toBeNull();
		expect(store.offerFor(fresh.deviceId)).not.toBeNull();
	});

	test("a restart voids it, and it is never on disk", () => {
		const store = open();
		const offer = store.newOffer();
		expect(readFileSync(file, "utf8")).not.toContain(offer.deviceId);
		expect(open().offerFor(offer.deviceId)).toBeNull();
	});
});

describe("removing a phone", () => {
	test("deletes it, remembers only its id and key, and says so for a second try", () => {
		const store = open();
		const { device, offer } = pair(store);
		expect(store.revoke(device!.id)).toBe(true);
		expect(store.revoke(device!.id)).toBe(false);
		expect(store.device(device!.id)).toBeNull();
		expect(store.list()).toEqual([]);
		expect(store.revokedDevice(device!.id)?.phoneKey).toEqual(device!.phoneKey);
		const text = readFileSync(file, "utf8");
		expect(text).not.toContain(offer.token);
		expect(JSON.parse(text).revoked).toEqual([{ id: device!.id, phoneKey: expect.any(String) }]);
		expect(open().revokedDevice(device!.id)).not.toBeNull();
	});

	test("lastSeen moves only for a phone that is there", () => {
		const store = open();
		const { device } = pair(store);
		clock += 5000;
		store.touch(device!.id);
		expect(store.list()[0]!.lastSeen).toBe(clock);
		store.revoke(device!.id);
		store.touch(device!.id);
		expect(store.list()).toEqual([]);
	});
});

describe("pairing with the short code", () => {
	test("each offer has its own code", () => {
		const store = open();
		const one = store.newOffer();
		expect(one.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
		expect(store.newOffer().code).not.toBe(one.code);
		expect(store.currentOffer()?.code).not.toBe(one.code);
	});

	test("a token made from the code pairs, and the whole token is what is hashed", () => {
		const store = open();
		const offer = store.newOffer();
		const token = codeToken(offer.code);
		expect(store.canPair(offer.deviceId, token)).toBe(true);
		expect(store.canPair(offer.deviceId, offer.token)).toBe(true);
		const device = store.acceptOffer(offer.deviceId, nacl.box.keyPair().publicKey, "iPhone", token);
		expect(device).not.toBeNull();
		const text = readFileSync(file, "utf8");
		expect(text).not.toContain(token);
		expect(text).not.toContain(offer.code);
		expect(store.tokenMatches(device!.id, token)).toBe(true);
		expect(store.tokenMatches(device!.id, codeToken(offer.code))).toBe(false);
		expect(store.tokenMatches(device!.id, offer.code)).toBe(false);
	});

	test("a wrong code does not pair", () => {
		const store = open();
		const offer = store.newOffer();
		const wrong = offer.code === "00000000" ? "11111111" : "00000000";
		expect(store.canPair(offer.deviceId, codeToken(wrong))).toBe(false);
		expect(store.acceptOffer(offer.deviceId, nacl.box.keyPair().publicKey, "x", codeToken(wrong))).toBeNull();
		expect(store.canPair(offer.deviceId, "garbage")).toBe(false);
	});

	test("after ten wrong tries the code is void for that offer, and the QR token still works", () => {
		const store = open();
		const offer = store.newOffer();
		for (let tries = 0; tries < MAX_CODE_TRIES; tries += 1) {
			expect(store.canPair(offer.deviceId, codeToken(offer.code))).toBe(true);
			store.offerMiss(offer);
		}
		expect(store.canPair(offer.deviceId, codeToken(offer.code))).toBe(false);
		expect(store.canPair(offer.deviceId, offer.token)).toBe(true);
		expect(store.acceptOffer(offer.deviceId, nacl.box.keyPair().publicKey, "x", codeToken(offer.code))).toBeNull();
	});

	test("a new offer starts the count again, and a miss on an old offer counts for nothing", () => {
		const store = open();
		const old = store.newOffer();
		const fresh = store.newOffer();
		for (let tries = 0; tries < MAX_CODE_TRIES; tries += 1) store.offerMiss(old);
		expect(store.canPair(fresh.deviceId, codeToken(fresh.code))).toBe(true);
		for (let tries = 0; tries < MAX_CODE_TRIES; tries += 1) store.offerMiss(fresh);
		expect(store.canPair(fresh.deviceId, codeToken(fresh.code))).toBe(false);
		const next = store.newOffer();
		expect(store.canPair(next.deviceId, codeToken(next.code))).toBe(true);
	});

	test("the current offer is gone once expired or used", () => {
		const store = open();
		expect(store.currentOffer()).toBeNull();
		const offer = store.newOffer();
		expect(store.currentOffer()).toBe(offer);
		clock += OFFER_LIFE_MS;
		expect(store.currentOffer()).toBeNull();
		const used = store.newOffer();
		store.acceptOffer(used.deviceId, nacl.box.keyPair().publicKey, "x", used.token);
		expect(store.currentOffer()).toBeNull();
	});
});

/** A subscription that the phone's own reader accepts. */
function subscription(endpoint = "https://push.example/one"): PushSubscriptionData {
	const pair = createECDH("prime256v1");
	pair.generateKeys();
	return { endpoint, p256dh: b64url(new Uint8Array(pair.getPublicKey())), auth: b64url(new Uint8Array(16).fill(5)) };
}

describe("notifications in the phone file (issue 460)", () => {
	const write = (value: object) => writeFileSync(file, JSON.stringify(value));
	const base = { v: 1, enabled: true, secretKey: null, devices: [], revoked: [] };

	test("a marked file without them reads, with notifications off, no keys, and no push", () => {
		const first = open();
		const { device } = pair(first);
		const stored = JSON.parse(readFileSync(file, "utf8"));
		delete stored.notify;
		delete stored.vapid;
		for (const each of stored.devices) delete each.push;
		write(stored);
		const store = open();
		expect(store.problem()).toBeNull();
		expect(store.notify()).toBe(false);
		expect(store.pushTargets()).toEqual([]);
		expect(store.list()).toEqual([{ id: device!.id, name: "iPhone", lastSeen: clock, push: false }]);
	});

	test("Done and bell switches persist on their own, and a marked file without them reads off (issue 825)", () => {
		const first = open();
		allOff(first);
		expect([first.notify(), first.notifyDone(), first.notifyBell()]).toEqual([false, false, false]);
		first.setNotifyDone(true);
		expect([open().notify(), open().notifyDone(), open().notifyBell()]).toEqual([false, true, false]);
		first.setNotifyBell(true);
		first.setNotifyDone(false);
		first.setNotify(true);
		const second = open();
		expect([second.notify(), second.notifyDone(), second.notifyBell()]).toEqual([true, false, true]);
		const stored = JSON.parse(readFileSync(file, "utf8"));
		delete stored.notifyDone;
		delete stored.notifyBell;
		write(stored);
		expect([open().problem(), open().notifyDone(), open().notifyBell()]).toEqual([null, false, false]);
	});

	test("one permission is kept once set, and a marked file without it or a malformed one gives none (issue 817)", () => {
		const first = open();
		allOff(first);
		expect(first.permissions()).toEqual({ conflicts: false, edit: false, repositories: false, issues: false, removal: false });
		expect(setPermissionFor(first, "conflicts", true)).toBe(true);
		expect(open().permissions()).toEqual({ conflicts: true, edit: false, repositories: false, issues: false, removal: false });
		// Editing files is its own permission, also off until chosen (issue 823).
		expect(setPermissionFor(first, "edit", true)).toBe(true);
		expect(open().permissions()).toEqual({ conflicts: true, edit: true, repositories: false, issues: false, removal: false });
		expect(setPermissionFor(first, "conflicts", false)).toBe(true);
		expect(open().permissions()).toEqual({ conflicts: false, edit: true, repositories: false, issues: false, removal: false });
		const stored = JSON.parse(readFileSync(file, "utf8"));
		write({ ...stored, permissions: undefined });
		expect([open().problem(), open().permissions()]).toEqual([null, { conflicts: false, edit: false, repositories: false, issues: false, removal: false }]);
		for (const bad of [{ conflicts: "yes" }, { edit: 1 }, [], "all", null]) {
			write({ ...stored, permissions: bad });
			expect(open().problem()).not.toBeNull();
			expect(open().permissions()).toEqual({ conflicts: false, edit: false, repositories: false, issues: false, removal: false });
			expect(setPermissionFor(open(), "conflicts", true)).toBe(false);
		}
		expect(() => setPermissionFor(first, "toString" as never, true)).toThrow("not something phones can be allowed");
		expect(() => setPermissionFor(first, "conflicts", "yes" as never)).toThrow("not something phones can be allowed");
	});

	test("adding and removing repositories is a permission of its own, and reads off in a marked file without it (issue 914)", () => {
		const first = open();
		allOff(first);
		expect(setPermissionFor(first, "repositories", true)).toBe(true);
		expect(open().permissions()).toEqual({ conflicts: false, edit: false, repositories: true, issues: false, removal: false });
		const stored = JSON.parse(readFileSync(file, "utf8"));
		write({ ...stored, permissions: { conflicts: true, edit: true } });
		expect([open().problem(), open().permissions()]).toEqual([null, { conflicts: true, edit: true, repositories: false, issues: false, removal: false }]);
		write({ ...stored, permissions: { repositories: "yes" } });
		expect(open().problem()).not.toBeNull();
		expect(open().permissions().repositories).toBe(false);
	});

	test("Done and Discard are a permission of their own, and read off in a marked file without it (issue 458)", () => {
		const first = open();
		allOff(first);
		expect(setPermissionFor(first, "removal", true)).toBe(true);
		expect(open().permissions()).toEqual({ conflicts: false, edit: false, repositories: false, issues: false, removal: true });
		const stored = JSON.parse(readFileSync(file, "utf8"));
		write({ ...stored, permissions: { conflicts: true, edit: true, repositories: true } });
		expect([open().problem(), open().permissions()]).toEqual([null, { conflicts: true, edit: true, repositories: true, issues: false, removal: false }]);
		write({ ...stored, permissions: { removal: "yes" } });
		expect(open().problem()).not.toBeNull();
		expect(open().permissions().removal).toBe(false);
	});

	test("a permission whose save throws is off in memory, whether it was being turned on or off, and is saved when asked again (issue 914)", () => {
		const store = open();
		allOff(store);
		store.setPermission("conflicts", true);
		// The folder is gone, so the file cannot be written.
		rmSync(folder, { recursive: true, force: true });
		expect(() => store.setPermission("repositories", true)).toThrow();
		expect(() => store.setPermission("conflicts", false)).toThrow();
		expect(store.permissions()).toEqual({ conflicts: false, edit: false, repositories: false, issues: false, removal: false });
		// Asked again it is not taken as done, so it throws again, and reaches the file once that can be written.
		expect(() => store.setPermission("conflicts", false)).toThrow();
		mkdirSync(folder, { recursive: true });
		store.setPermission("conflicts", false);
		expect(existsSync(file)).toBe(true);
		expect(open().permissions()).toEqual({ conflicts: false, edit: false, repositories: false, issues: false, removal: false });
	});

	test("setNotifyFor sets one trigger's switch and no other, and an unknown trigger throws and changes nothing (issue 825)", () => {
		const store = open();
		allOff(store);
		const states = () => [store.notify(), store.notifyDone(), store.notifyBell()];
		setNotifyFor(store, "needs-you", true);
		expect(states()).toEqual([true, false, false]);
		setNotifyFor(store, "done", true);
		expect(states()).toEqual([true, true, false]);
		setNotifyFor(store, "bell", true);
		setNotifyFor(store, "needs-you", false);
		expect(states()).toEqual([false, true, true]);
		setNotifyFor(store, "done", false);
		expect(states()).toEqual([false, false, true]);
		setNotifyFor(store, "bell", false);
		expect(states()).toEqual([false, false, false]);
		store.setNotifyDone(true);
		expect(states()).toEqual([false, true, false]);
		const before = readFileSync(file, "utf8");
		for (const bad of ["other", "", "Bell"]) expect(() => setNotifyFor(store, bad as never, true)).toThrow("That is not a trigger phones are notified for.");
		expect(states()).toEqual([false, true, false]);
		expect(readFileSync(file, "utf8")).toBe(before);
	});

	test("setNotifyFor changes nothing while phone.json is unreadable, and still refuses an unknown trigger", () => {
		writeFileSync(file, "{ not json");
		const store = open();
		expect(store.problem()).not.toBeNull();
		expect(setNotifyFor(store, "bell", true)).toBe(false);
		expect(store.notifyBell()).toBe(false);
		expect(() => setNotifyFor(store, "other" as never, true)).toThrow("That is not a trigger");
		expect(readFileSync(file, "utf8")).toBe("{ not json");
	});

	test("phonesNotified needs Let phones connect and any one trigger", () => {
		const store = open();
		allOff(store);
		expect(phonesNotified(store)).toBe(false);
		store.setEnabled(true);
		expect(phonesNotified(store)).toBe(false);
		for (const set of [() => store.setNotify(true), () => store.setNotifyDone(true), () => store.setNotifyBell(true)]) {
			set();
			expect(phonesNotified(store)).toBe(true);
			store.setNotify(false);
			store.setNotifyDone(false);
			store.setNotifyBell(false);
		}
		store.setNotifyBell(true);
		store.setEnabled(false);
		expect(phonesNotified(store)).toBe(false);
	});

	test("the switch and the keys persist, and the keys are made once", () => {
		const first = open();
		allOff(first);
		expect(first.notify()).toBe(false);
		first.setNotify(true);
		const keys = first.vapidKeys();
		expect(first.vapidKeys()).toEqual(keys);
		const second = open();
		expect(second.notify()).toBe(true);
		expect(second.vapidKeys()).toEqual(keys);
		if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
		expect(readdirSync(folder)).toEqual(["phone.json"]);
	});

	test("keys whose scalar begins with a zero byte survive a restart, also as an earlier build wrote them", () => {
		const scalar = new Uint8Array(32).map((_, index) => index + 1);
		scalar[0] = 0;
		const ecdh = createECDH("prime256v1");
		ecdh.setPrivateKey(scalar);
		const publicKey = b64url(new Uint8Array(ecdh.getPublicKey()));
		const full = { publicKey, privateKey: b64url(scalar) };
		write({ ...base, notify: true, vapid: full });
		const kept = open();
		expect(kept.problem()).toBeNull();
		expect(kept.vapidKeys()).toEqual(full);
		kept.setNotify(false);
		expect(open().vapidKeys()).toEqual(full);
		write({ ...base, notify: true, vapid: { publicKey, privateKey: b64url(scalar.slice(1)) } });
		const earlier = open();
		expect(earlier.problem()).toBeNull();
		expect(earlier.vapidKeys()).toEqual(full);
	});

	test("a malformed new field makes the file unreadable and it is not overwritten", () => {
		for (const bad of [{ notify: "yes" }, { notifyDone: 1 }, { notifyBell: "on" }, { vapid: { publicKey: "x", privateKey: "y" } }, { vapid: 3 }]) {
			write({ ...base, ...bad });
			const text = readFileSync(file, "utf8");
			const store = open();
			expect(store.problem()).toBe("phone.json is not one this version of Timber can read.");
			store.setNotify(true);
			expect(readFileSync(file, "utf8")).toBe(text);
		}
		rmSync(file);
		const store = open();
		const { device } = pair(store);
		const stored = JSON.parse(readFileSync(file, "utf8"));
		stored.devices[0].push = { endpoint: "http://push.example/x", p256dh: "a", auth: "b" };
		write(stored);
		expect(open().problem()).toBe("phone.json is not one this version of Timber can read.");
		expect(device).not.toBeNull();
	});

	test("the same subscription again writes nothing", () => {
		const store = open();
		const { device } = pair(store);
		const one = subscription();
		store.setPush(device!.id, one);
		rmSync(file);
		expect(store.setPush(device!.id, { ...one })).toBe(true);
		expect(readdirSync(folder)).toEqual([]);
		expect(store.setPush(device!.id, subscription())).toBe(true);
		expect(readdirSync(folder)).toEqual(["phone.json"]);
	});

	test("a subscription is kept for a device, persists, and shows in the list", () => {
		const first = open();
		const { device } = pair(first);
		const one = subscription();
		expect(first.setPush(device!.id, one)).toBe(true);
		expect(first.setPush("nobody", one)).toBe(false);
		expect(first.pushTargets()).toEqual([{ id: device!.id, subscription: one }]);
		const second = open();
		expect(second.pushTargets()).toEqual([{ id: device!.id, subscription: one }]);
		expect(second.list()[0]!.push).toBe(true);
		expect(second.setPush(device!.id, null)).toBe(true);
		expect(open().pushTargets()).toEqual([]);
		expect(open().list()[0]!.push).toBe(false);
	});

	test("the same endpoint moves to the newest device, so a phone paired again is not pushed twice", () => {
		const store = open();
		const old = pair(store, "Old").device!;
		const fresh = pair(store, "New").device!;
		const other = pair(store, "Other").device!;
		store.setPush(old.id, subscription("https://push.example/shared"));
		store.setPush(other.id, subscription("https://push.example/other"));
		store.setPush(fresh.id, subscription("https://push.example/shared"));
		expect(store.pushTargets().map(target => target.id).sort()).toEqual([fresh.id, other.id].sort());
		expect(open().pushTargets().map(target => target.id).sort()).toEqual([fresh.id, other.id].sort());
	});

	test("revoking a device drops its push", () => {
		const store = open();
		const { device } = pair(store);
		store.setPush(device!.id, subscription());
		store.revoke(device!.id);
		expect(store.pushTargets()).toEqual([]);
		expect(open().pushTargets()).toEqual([]);
	});
});

describe("a handover code (issue 860)", () => {
	const key = () => nacl.box.keyPair().publicKey;

	test("pairs the app once as a phone of its own, and the phone it came from, and the QR code on offer, stay as they are", () => {
		const store = open();
		const { device } = pair(store);
		const offer = store.newOffer();
		const code = store.newHandover(device!.id)!;
		expect(code.expiresIn).toBe(OFFER_LIFE_MS);
		const app = store.acceptOffer(code.deviceId, key(), "iPhone app", code.token);
		expect(app?.name).toBe("iPhone app");
		expect(store.acceptOffer(code.deviceId, key(), "iPhone app", code.token)).toBeNull();
		expect(store.list().map(phone => phone.name)).toEqual(["iPhone", "iPhone app"]);
		expect(store.currentOffer()).toBe(offer);
		store.revoke(device!.id);
		expect(store.device(app!.id)).not.toBeNull();
	});

	test("is refused when old, with a wrong token, with the QR code's short code, and after a restart", () => {
		const store = open();
		const { device } = pair(store);
		const offer = store.newOffer();
		const code = store.newHandover(device!.id)!;
		expect(store.canPair(code.deviceId, b64url(nacl.randomBytes(32)))).toBe(false);
		expect(store.canPair(code.deviceId, codeToken(offer.code))).toBe(false);
		expect(open().canPair(code.deviceId, code.token)).toBe(false);
		clock += OFFER_LIFE_MS - 1;
		expect(store.canPair(code.deviceId, code.token)).toBe(true);
		clock += 1;
		expect(store.acceptOffer(code.deviceId, key(), "iPhone app", code.token)).toBeNull();
	});

	test("is made only for a paired phone, and is void once that phone is revoked", () => {
		const store = open();
		expect(store.newHandover("nobody")).toBeNull();
		const one = pair(store).device!;
		const two = pair(store).device!;
		const code = store.newHandover(one.id)!;
		const other = store.newHandover(two.id)!;
		store.revoke(one.id);
		expect(store.newHandover(one.id)).toBeNull();
		expect(store.acceptOffer(code.deviceId, key(), "iPhone app", code.token)).toBeNull();
		expect(store.canPair(other.deviceId, other.token)).toBe(true);
	});

	test("only the newest few of one phone work, and none is ever on disk", () => {
		const store = open();
		const { device } = pair(store);
		const codes = Array.from({ length: MAX_HANDOVERS + 1 }, () => store.newHandover(device!.id)!);
		expect(codes.map(code => store.canPair(code.deviceId, code.token))).toEqual([false, ...Array.from({ length: MAX_HANDOVERS }, () => true)]);
		const text = readFileSync(file, "utf8");
		for (const code of codes) expect(text).not.toContain(code.token);
	});

	test("the app keeps which phone added it across a restart, and adds no app of its own", () => {
		const store = open();
		const { device } = pair(store);
		const code = store.newHandover(device!.id)!;
		const app = store.acceptOffer(code.deviceId, key(), "iPhone app", code.token)!;
		expect(app.from).toEqual({ id: device!.id, name: "iPhone" });
		expect(store.device(device!.id)?.from).toBeNull();
		const again = open();
		expect(again.device(app.id)?.from).toEqual({ id: device!.id, name: "iPhone" });
		expect(again.list().map(phone => [phone.name, phone.addedFrom])).toEqual([["iPhone", undefined], ["iPhone app", "iPhone"]]);
		expect(again.newHandover(app.id)).toBeNull();
		expect(again.newHandover(device!.id)).not.toBeNull();
	});

	test("a file from before it, with no origin on its phones, still loads, and a malformed origin is refused", () => {
		const store = open();
		const { device } = pair(store);
		const saved = JSON.parse(readFileSync(file, "utf8")) as { devices: Record<string, unknown>[] };
		expect(saved.devices[0]).not.toHaveProperty("from");
		const older = open();
		expect(older.problem()).toBeNull();
		expect(older.device(device!.id)?.from).toBeNull();
		writeFileSync(file, JSON.stringify({ ...saved, devices: [{ ...saved.devices[0], from: { id: 7 } }] }), { mode: 0o600 });
		expect(open().problem()).not.toBeNull();
	});
});
