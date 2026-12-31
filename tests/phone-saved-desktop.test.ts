import { describe, expect, test } from "bun:test";
import nacl from "tweetnacl";
import { anotherDesktop, engineKeys, newSavedDesktop, parseSavedDesktop, serializeSavedDesktop } from "../src/shared/phone/saved-desktop";

const offer = { publicKey: nacl.box.keyPair().publicKey, desktopName: "work-laptop", deviceId: "dev", token: "tok" };

describe("the saved desktop", () => {
	test("round trips, and the phone keypair is made again from its secret", () => {
		const saved = newSavedDesktop("http://192.168.1.20:7420", offer);
		expect(parseSavedDesktop(serializeSavedDesktop(saved))).toEqual(saved);
		const keys = engineKeys(saved);
		expect(keys.desktopKey).toEqual(offer.publicKey);
		expect(engineKeys(saved).phoneKeys.publicKey).toEqual(keys.phoneKeys.publicKey);
	});

	test("keeps the mark of an ask that showed its check, and no other value of it (issue 1224)", () => {
		const saved = newSavedDesktop("http://a:1", offer);
		expect(parseSavedDesktop(serializeSavedDesktop({ ...saved, asked: true }))).toEqual({ ...saved, asked: true });
		expect(parseSavedDesktop(JSON.stringify({ ...saved, asked: "yes" }))).toEqual(saved);
	});

	test("keeps a computer's name, and drops one that is not text (issue 1647)", () => {
		const saved = newSavedDesktop("http://a:1", offer);
		expect(parseSavedDesktop(serializeSavedDesktop({ ...saved, name: "Work laptop" }))?.name).toBe("Work laptop");
		expect(parseSavedDesktop(JSON.stringify({ ...saved, name: 3 }))).toEqual(saved);
	});

	test("each pairing makes its own phone key", () => {
		expect(newSavedDesktop("http://a:1", offer).phoneSecretKey).not.toBe(newSavedDesktop("http://a:1", offer).phoneSecretKey);
	});

	test("only a desktop of another key takes the place of the one saved, whose worktrees are not its own (issue 911)", () => {
		const origin = "http://a:1";
		const kept = newSavedDesktop(origin, offer);
		expect(anotherDesktop(null, kept)).toBe(false);
		expect(anotherDesktop(kept, kept)).toBe(false);
		// Paired again with a new code: a new device id, the same desktop.
		expect(anotherDesktop(kept, newSavedDesktop(origin, { ...offer, deviceId: "new" }))).toBe(false);
		expect(anotherDesktop(kept, newSavedDesktop(origin, { ...offer, deviceId: "new", publicKey: nacl.box.keyPair().publicKey }))).toBe(true);
	});

	test("anything missing, cut short, or not one the page made is null", () => {
		const saved = newSavedDesktop("http://192.168.1.20:7420", offer);
		expect(parseSavedDesktop(null)).toBeNull();
		expect(parseSavedDesktop("")).toBeNull();
		expect(parseSavedDesktop("not json")).toBeNull();
		expect(parseSavedDesktop("abc")).toBeNull();
		expect(parseSavedDesktop(JSON.stringify({ ...saved, desktopKey: "AAAA" }))).toBeNull();
		expect(parseSavedDesktop(JSON.stringify({ ...saved, phoneSecretKey: 5 }))).toBeNull();
		expect(parseSavedDesktop(JSON.stringify({ ...saved, deviceToken: "" }))).toBeNull();
		expect(parseSavedDesktop(JSON.stringify({ ...saved, origin: "ftp://x" }))).toBeNull();
		expect(parseSavedDesktop(JSON.stringify({ ...saved, origin: "nope" }))).toBeNull();
	});

	test("an https origin is kept, and a scheme that is neither http nor https is refused", () => {
		const saved = newSavedDesktop("https://desk.tail1234.ts.net:7420", offer);
		expect(parseSavedDesktop(serializeSavedDesktop(saved))).toEqual(saved);
		for (const origin of ["ws://x:1", "wss://x:1", "file:///x", "javascript:alert(1)"]) expect(parseSavedDesktop(JSON.stringify({ ...saved, origin }))).toBeNull();
	});

	test("an old token alone is not a saved desktop", () => {
		expect(parseSavedDesktop("A".repeat(43))).toBeNull();
	});
});
