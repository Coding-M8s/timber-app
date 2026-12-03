import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import nacl from "tweetnacl";
import { MAX_CODE_TRIES, OFFER_LIFE_MS, createPhonePairing, phoneFilePath } from "../src/bun/phone-pairing";
import { codeToken } from "../src/shared/phone/offer";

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
		expect(second.list()).toEqual([{ id: device!.id, name: "Pixel", lastSeen: clock }]);
		expect(second.device(device!.id)?.phoneKey).toEqual(device!.phoneKey);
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
		expect(store.offerTokenMatches(offer, token)).toBe(true);
		expect(store.offerTokenMatches(offer, offer.token)).toBe(true);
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
		expect(store.offerTokenMatches(offer, codeToken(wrong))).toBe(false);
		expect(store.acceptOffer(offer.deviceId, nacl.box.keyPair().publicKey, "x", codeToken(wrong))).toBeNull();
		expect(store.offerTokenMatches(offer, "garbage")).toBe(false);
	});

	test("after ten wrong tries the code is void for that offer, and the QR token still works", () => {
		const store = open();
		const offer = store.newOffer();
		for (let tries = 0; tries < MAX_CODE_TRIES; tries += 1) {
			expect(store.offerTokenMatches(offer, codeToken(offer.code))).toBe(true);
			store.offerMiss(offer);
		}
		expect(store.offerTokenMatches(offer, codeToken(offer.code))).toBe(false);
		expect(store.offerTokenMatches(offer, offer.token)).toBe(true);
		expect(store.acceptOffer(offer.deviceId, nacl.box.keyPair().publicKey, "x", codeToken(offer.code))).toBeNull();
	});

	test("a new offer starts the count again, and a miss on an old offer counts for nothing", () => {
		const store = open();
		const old = store.newOffer();
		const fresh = store.newOffer();
		for (let tries = 0; tries < MAX_CODE_TRIES; tries += 1) store.offerMiss(old);
		expect(store.offerTokenMatches(fresh, codeToken(fresh.code))).toBe(true);
		for (let tries = 0; tries < MAX_CODE_TRIES; tries += 1) store.offerMiss(fresh);
		expect(store.offerTokenMatches(fresh, codeToken(fresh.code))).toBe(false);
		const next = store.newOffer();
		expect(store.offerTokenMatches(next, codeToken(next.code))).toBe(true);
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
