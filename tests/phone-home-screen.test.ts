import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import nacl from "tweetnacl";
import { APP_EMPTY_NOTE, APP_LOST_REASON, BROWSER_EMPTY_NOTE, LEFT_NOTE, NO_STORAGE_REASON, UNREADABLE_REASON, appAddress, appManifest, appOpening, emptyWhy, refusedWhy, wantsAppCode } from "../src/phone/home-screen";
import { secretSlot } from "../src/phone/secret-slot";
import { offerLink } from "../src/shared/phone/offer";
import { b64, b64url } from "../src/shared/phone/secure-channel";

/* The home-screen app's decisions (issue 860), without a browser. */

const origin = "http://192.168.1.20:7420";
const desktopKey = nacl.box.keyPair().publicKey;
const code = { deviceId: b64url(nacl.randomBytes(12)), token: b64url(nacl.randomBytes(32)) };
const address = appAddress({ origin, desktopKey: b64(desktopKey), desktopName: "desk" }, code);

test("a refused pairing says the desktop's reason when someone pressed Pair, else why this phone left, else that the code is spent", () => {
	const refusal = { asked: false, reason: "refused", left: null, ownApp: true, used: "used" };
	expect(refusedWhy({ ...refusal, asked: true, left: LEFT_NOTE })).toBe("refused");
	expect(refusedWhy({ ...refusal, left: LEFT_NOTE })).toBe(LEFT_NOTE);
	expect(refusedWhy(refusal)).toBe(APP_LOST_REASON);
	expect(refusedWhy({ ...refusal, ownApp: false })).toBe("used");
});

test("only a connected iPhone tab with no manifest asks for the app's code, and once", () => {
	const tab = { connected: true, asked: false, separateApp: true, linked: false };
	expect(wantsAppCode(tab)).toBe(true);
	expect(wantsAppCode({ ...tab, connected: false })).toBe(false);
	expect(wantsAppCode({ ...tab, asked: true })).toBe(false);
	expect(wantsAppCode({ ...tab, separateApp: false })).toBe(false);
	expect(wantsAppCode({ ...tab, linked: true })).toBe(false);
});

describe("the app's address", () => {
	test("holds the desktop, the key this phone pinned, and the code, all after #", () => {
		expect(address.slice(0, address.indexOf("#"))).toBe(`${origin}/`);
		expect(appOpening(address, origin, false, true)).toEqual({ pair: { origin, offer: { endpoint: "192.168.1.20:7420", publicKey: desktopKey, ...code, desktopName: "desk" } } });
	});

	test("pairs an unpaired app at once, asks first in a tab, and only connects a paired one", () => {
		expect(appOpening(address, origin, false, true)).toHaveProperty("pair");
		expect(appOpening(address, origin, false, false)).toHaveProperty("confirm");
		expect(appOpening(address, origin, true, true)).toBe("saved");
		expect(appOpening(address, origin, true, false)).toBe("saved");
	});

	test("says why when it is cut short or another desktop's, and leaves every other address alone", () => {
		expect(appOpening(address.slice(0, -20), origin, false, true)).toEqual({ reason: APP_LOST_REASON });
		expect(appOpening(address, "http://192.168.1.21:7420", false, true)).toEqual({ reason: APP_LOST_REASON });
		const scanned = offerLink("http", "192.168.1.20", 7420, { publicKey: desktopKey, ...code, desktopName: "desk" });
		expect(appOpening(scanned, origin, false, true)).toBeNull();
		expect(appOpening(`${origin}/`, origin, false, true)).toBeNull();
	});
});

test("the app's manifest is the page's own with the app's address, whole addresses, and nothing to ask of a server", () => {
	const plain = JSON.parse(readFileSync(join(import.meta.dirname, "..", "src/phone/public/manifest.webmanifest"), "utf8")) as Record<string, unknown> & { icons: { src: string }[] };
	const link = appManifest(plain, `${origin}/`, address);
	expect(link).toStartWith("data:application/manifest+json,");
	const made = JSON.parse(decodeURIComponent(link.slice(link.indexOf(",") + 1)));
	expect(made).toEqual({ ...plain, start_url: address, scope: `${origin}/`, icons: plain.icons.map(icon => ({ ...icon, src: `${origin}/${icon.src}` })) });
});

test("Welcome says why nothing is saved: storage refused, a record it cannot read, or nothing there, in the app and in a tab", () => {
	expect(emptyWhy({ readable: false, text: null, ownApp: false, left: null })).toEqual({ reason: NO_STORAGE_REASON, note: null });
	expect(emptyWhy({ readable: true, text: "{", ownApp: true, left: null })).toEqual({ reason: UNREADABLE_REASON, note: null });
	expect(emptyWhy({ readable: true, text: null, ownApp: true, left: null })).toEqual({ reason: null, note: APP_EMPTY_NOTE });
	expect(emptyWhy({ readable: true, text: null, ownApp: false, left: null })).toEqual({ reason: null, note: BROWSER_EMPTY_NOTE });
	expect(emptyWhy({ readable: true, text: null, ownApp: false, left: LEFT_NOTE })).toEqual({ reason: null, note: LEFT_NOTE });
});

describe("what the phone keeps", () => {
	test("a value the browser keeps is read back from it, and cleared", () => {
		const kept = new Map<string, string>();
		const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) };
		const slot = secretSlot(() => storage, "a");
		expect(slot.set("one")).toBe(true);
		kept.set("a", "two");
		expect(slot.get()).toBe("two");
		slot.clear();
		expect([slot.get(), slot.readable()]).toEqual([null, true]);
	});

	test("a value the browser refuses lasts while the page is open, and the slot says it was not kept", () => {
		const full = { getItem: () => null, setItem: () => { throw new Error("quota"); }, removeItem: () => undefined };
		const slot = secretSlot(() => full, "a");
		expect(slot.set("one")).toBe(false);
		expect(slot.get()).toBe("one");
		slot.clear();
		expect(slot.get()).toBeNull();
		expect(secretSlot(() => null, "a").readable()).toBe(false);
	});
});
