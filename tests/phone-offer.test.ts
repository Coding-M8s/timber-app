import { describe, expect, test } from "bun:test";
import nacl from "tweetnacl";
import { offerLink, readOffer, type OfferData } from "../src/shared/phone/offer";
import { b64, b64url } from "../src/shared/phone/secure-channel";

const offer = (): OfferData => ({
	publicKey: nacl.box.keyPair().publicKey,
	deviceId: b64url(nacl.randomBytes(12)),
	token: b64url(nacl.randomBytes(32)),
	desktopName: "work-laptop",
});

/** A link whose payload is made by hand, to put one bad field in it. */
function linkWith(host: string, change: Record<string, unknown>): string {
	const data = offer();
	const payload = { v: 1, endpoint: host, deviceToken: data.token, publicKeyB64: b64(data.publicKey), deviceId: data.deviceId, desktopName: data.desktopName, ...change };
	return `http://${host}/#${b64url(new TextEncoder().encode(JSON.stringify(payload)))}`;
}

describe("the pairing offer", () => {
	test("a link reads back as what made it", () => {
		const data = offer();
		const read = readOffer(offerLink("192.168.1.20", 7420, data));
		expect(read).toEqual({ ok: true, origin: "http://192.168.1.20:7420", offer: { ...data, endpoint: "192.168.1.20:7420" } });
	});

	test("the secret is after # and the link is plain http", () => {
		const link = offerLink("192.168.1.20", 7420, offer());
		expect(link.startsWith("http://192.168.1.20:7420/#")).toBe(true);
		expect(new URL(link).search).toBe("");
	});

	test("an IPv6 host goes in brackets", () => {
		const data = offer();
		const link = offerLink("fd00::5", 7420, data);
		expect(link.startsWith("http://[fd00::5]:7420/#")).toBe(true);
		const read = readOffer(link);
		expect(read.ok && read.offer.endpoint).toBe("[fd00::5]:7420");
		expect(read.ok && read.origin).toBe("http://[fd00::5]:7420");
		expect(offerLink("[fd00::5]", 7420, data)).toBe(link);
	});

	test("text that is not a link, or not http, is refused", () => {
		for (const text of ["", "hello", "https://192.168.1.20:7420/#x", "ftp://a/#x"]) {
			const read = readOffer(text);
			expect(read.ok).toBe(false);
		}
	});

	test("no code, or a cut short one, is refused", () => {
		expect(readOffer("http://192.168.1.20:7420/")).toEqual({ ok: false, reason: expect.stringContaining("no pairing code") });
		expect(readOffer("http://192.168.1.20:7420/#abc").ok).toBe(false);
		expect(readOffer("http://192.168.1.20:7420/#" + b64url(new TextEncoder().encode("[]"))).ok).toBe(false);
		const link = offerLink("192.168.1.20", 7420, offer());
		expect(readOffer(link.slice(0, -10)).ok).toBe(false);
	});

	test("each bad field is refused", () => {
		const host = "192.168.1.20:7420";
		const good = offer();
		const bad: Record<string, unknown>[] = [
			{ v: 2 },
			{ publicKeyB64: b64(nacl.randomBytes(31)) },
			{ publicKeyB64: "!!" },
			{ publicKeyB64: 5 },
			{ deviceId: b64url(nacl.randomBytes(11)) },
			{ deviceId: 3 },
			{ deviceToken: b64url(nacl.randomBytes(31)) },
			{ deviceToken: b64url(nacl.randomBytes(33)) },
			{ desktopName: "x".repeat(33) },
			{ desktopName: 1 },
			{ endpoint: 7 },
		];
		for (const change of bad) expect(readOffer(linkWith(host, change)).ok).toBe(false);
		expect(readOffer(linkWith(host, { desktopName: "x".repeat(32) })).ok).toBe(true);
		expect(readOffer(linkWith(host, {})).ok).toBe(true);
		expect(good.desktopName).toBe("work-laptop");
	});

	test("an endpoint that is not the link's host is refused", () => {
		const read = readOffer(linkWith("192.168.1.20:7420", { endpoint: "10.0.0.9:7420" }));
		expect(read).toEqual({ ok: false, reason: expect.stringContaining("not a pairing code Timber made") });
		expect(readOffer(linkWith("192.168.1.20:7420", { endpoint: "192.168.1.20:7421" })).ok).toBe(false);
	});
});
