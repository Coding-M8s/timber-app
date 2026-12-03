import { describe, expect, test } from "bun:test";
import nacl from "tweetnacl";
import { CODE_LENGTH, OFFER_PATH, codeOfToken, codeToken, formatCode, makeCode, offerLink, publicOffer, readCode, readOffer, readPublicOffer, type OfferData } from "../src/shared/phone/offer";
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
		const read = readOffer(offerLink("http", "192.168.1.20", 7420, data));
		expect(read).toEqual({ ok: true, origin: "http://192.168.1.20:7420", offer: { ...data, endpoint: "192.168.1.20:7420" } });
	});

	test("the secret is after # and the link is plain http", () => {
		const link = offerLink("http", "192.168.1.20", 7420, offer());
		expect(link.startsWith("http://192.168.1.20:7420/#")).toBe(true);
		expect(new URL(link).search).toBe("");
	});

	test("an IPv6 host goes in brackets", () => {
		const data = offer();
		const link = offerLink("http", "fd00::5", 7420, data);
		expect(link.startsWith("http://[fd00::5]:7420/#")).toBe(true);
		const read = readOffer(link);
		expect(read.ok && read.offer.endpoint).toBe("[fd00::5]:7420");
		expect(read.ok && read.origin).toBe("http://[fd00::5]:7420");
		expect(offerLink("http", "[fd00::5]", 7420, data)).toBe(link);
	});

	test("an https link reads back with its https origin", () => {
		const data = offer();
		const link = offerLink("https", "desk.tail1234.ts.net", 7420, data);
		expect(link.startsWith("https://desk.tail1234.ts.net:7420/#")).toBe(true);
		expect(readOffer(link)).toEqual({ ok: true, origin: "https://desk.tail1234.ts.net:7420", offer: { ...data, endpoint: "desk.tail1234.ts.net:7420" } });
	});

	test("text that is not a link, or not http or https, is refused", () => {
		for (const text of ["", "hello", "https://192.168.1.20:7420/", "ftp://a/#x"]) {
			const read = readOffer(text);
			expect(read.ok).toBe(false);
		}
	});

	test("no code, or a cut short one, is refused", () => {
		expect(readOffer("http://192.168.1.20:7420/")).toEqual({ ok: false, reason: expect.stringContaining("no pairing code") });
		expect(readOffer("http://192.168.1.20:7420/#abc").ok).toBe(false);
		expect(readOffer("http://192.168.1.20:7420/#" + b64url(new TextEncoder().encode("[]"))).ok).toBe(false);
		const link = offerLink("http", "192.168.1.20", 7420, offer());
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

describe("the short code", () => {
	test("is 8 Crockford base32 characters and shown as XXXX-XXXX", () => {
		const code = makeCode();
		expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
		expect(code).toHaveLength(CODE_LENGTH);
		expect(formatCode("ABCD2345")).toBe("ABCD-2345");
		expect(makeCode(() => new Uint8Array(5))).toBe("00000000");
		expect(makeCode(() => new Uint8Array(5).fill(255))).toBe("ZZZZZZZZ");
	});

	test("typing is forgiving: case, spaces, dashes, O as 0, I and L as 1", () => {
		expect(readCode("abcd-2345")).toBe("ABCD2345");
		expect(readCode(" ab cd 2345 ")).toBe("ABCD2345");
		expect(readCode("O0IL-0011")).toBe("00110011");
		expect(readCode(formatCode("7K3QM9XD"))).toBe("7K3QM9XD");
	});

	test("anything else is not a code", () => {
		for (const text of ["", "ABCD", "ABCD-2345-6", "ABCD234U", "http://192.168.1.20:7420/#x", "ABCD 234!"]) expect(readCode(text)).toBeNull();
	});

	test("a token made from a code gives the code back, and no other token does", () => {
		const code = makeCode();
		const token = codeToken(code);
		expect(token.startsWith(`${code}.`)).toBe(true);
		expect(codeOfToken(token)).toBe(code);
		expect(codeToken(code)).not.toBe(token);
		expect(codeOfToken(b64url(nacl.randomBytes(32)))).toBeNull();
		expect(codeOfToken(`${code}.short`)).toBeNull();
		expect(codeOfToken(`${code}.${b64url(nacl.randomBytes(33))}`)).toBeNull();
		expect(codeOfToken(`abcdefgh.${b64url(nacl.randomBytes(32))}`)).toBeNull();
	});
});

describe("the public offer", () => {
	test("holds the key, device id, and name, and neither a token nor a code", () => {
		const data = offer();
		const shown = publicOffer(data);
		expect(OFFER_PATH).toBe("/offer");
		expect(Object.keys(shown).sort()).toEqual(["desktopName", "deviceId", "publicKeyB64", "v"]);
		expect(JSON.stringify(shown)).not.toContain(data.token);
		const read = readPublicOffer(JSON.parse(JSON.stringify(shown)));
		expect(read).toEqual({ publicKey: data.publicKey, deviceId: data.deviceId, desktopName: data.desktopName });
	});

	test("what is not a public offer is refused", () => {
		const good = publicOffer(offer());
		for (const value of [null, 3, "x", {}, { ...good, v: 2 }, { ...good, publicKeyB64: b64(nacl.randomBytes(31)) }, { ...good, deviceId: "x" }, { ...good, desktopName: "x".repeat(33) }, { ...good, desktopName: 1 }]) {
			expect(readPublicOffer(value)).toBeNull();
		}
	});
});
