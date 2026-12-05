import { describe, expect, test } from "bun:test";
import { createDecipheriv, createECDH, createHmac, createPublicKey, verify } from "node:crypto";
import { MAX_PUSH_BYTES, encryptPush, makeVapidKeys, payloadBytes, pushTopic, sendPush, validVapidKeys, vapidAuthorization } from "../src/bun/web-push";
import { b64url, fromB64url } from "../src/shared/phone/secure-channel";

// RFC 8291, Appendix A.
const VECTOR = {
	plaintext: "When I grow up, I want to be a watermelon",
	asPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
	uaPublic: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
	uaPrivate: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94",
	auth: "BTBZMqHH6r4Tts7J_aSIgg",
	salt: "DGv6ra1nlYgDCS1FRnbzlw",
	body: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};
const bytes = (value: string) => fromB64url(value)!;
const hmac = (key: Uint8Array, ...parts: Uint8Array[]) => {
	const made = createHmac("sha256", key);
	for (const part of parts) made.update(part);
	return new Uint8Array(made.digest());
};

/** What a phone does with a push body: the receiving half of RFC 8291, written apart from the sender's. */
function decrypt(body: Uint8Array, uaPrivate: Uint8Array, uaPublic: Uint8Array, auth: Uint8Array): string {
	const salt = body.slice(0, 16);
	expect(new DataView(body.buffer, body.byteOffset).getUint32(16)).toBe(4096);
	const idLength = body[20]!;
	const asPublic = body.slice(21, 21 + idLength);
	const sealed = body.slice(21 + idLength);
	const phone = createECDH("prime256v1");
	phone.setPrivateKey(uaPrivate);
	const shared = new Uint8Array(phone.computeSecret(asPublic));
	const info = new Uint8Array([...new TextEncoder().encode("WebPush: info\0"), ...uaPublic, ...asPublic, 1]);
	const ikm = hmac(hmac(auth, shared), info).slice(0, 32);
	const prk = hmac(salt, ikm);
	const key = hmac(prk, new TextEncoder().encode("Content-Encoding: aes128gcm\0\x01")).slice(0, 16);
	const nonce = hmac(prk, new TextEncoder().encode("Content-Encoding: nonce\0\x01")).slice(0, 12);
	const decipher = createDecipheriv("aes-128-gcm", key, nonce);
	decipher.setAuthTag(Buffer.from(sealed.slice(-16)));
	const padded = Buffer.concat([decipher.update(sealed.slice(0, -16)), decipher.final()]);
	expect(padded.at(-1)).toBe(2);
	return padded.subarray(0, -1).toString("utf8");
}

function phoneKeys() {
	const pair = createECDH("prime256v1");
	pair.generateKeys();
	return { pair, subscription: { endpoint: "https://push.example/send/abc", p256dh: b64url(new Uint8Array(pair.getPublicKey())), auth: b64url(new Uint8Array(Buffer.alloc(16, 7))) } };
}

describe("encryptPush", () => {
	test("matches the RFC 8291 vector", () => {
		const body = encryptPush({ p256dh: VECTOR.uaPublic, auth: VECTOR.auth }, new TextEncoder().encode(VECTOR.plaintext), { salt: bytes(VECTOR.salt), senderPrivate: bytes(VECTOR.asPrivate) });
		expect(b64url(body)).toBe(VECTOR.body);
	});

	test("the vector's phone key decrypts the vector", () => {
		const text = decrypt(bytes(VECTOR.body), bytes(VECTOR.uaPrivate), bytes(VECTOR.uaPublic), bytes(VECTOR.auth));
		expect(text).toBe(VECTOR.plaintext);
	});

	test("round trips with fresh keys and a fresh salt each time", () => {
		const { pair, subscription } = phoneKeys();
		const plaintext = new TextEncoder().encode("hello");
		const one = encryptPush(subscription, plaintext);
		const other = encryptPush(subscription, plaintext);
		expect(b64url(one)).not.toBe(b64url(other));
		const open = (body: Uint8Array) => decrypt(body, new Uint8Array(pair.getPrivateKey()), new Uint8Array(pair.getPublicKey()), bytes(subscription.auth));
		expect(open(one)).toBe("hello");
		expect(open(other)).toBe("hello");
	});
});

describe("VAPID", () => {
	test("makes a 65-byte public and a 32-byte private key that belong together", () => {
		const keys = makeVapidKeys();
		expect(bytes(keys.publicKey).length).toBe(65);
		expect(bytes(keys.publicKey)[0]).toBe(4);
		expect(bytes(keys.privateKey).length).toBe(32);
		expect(validVapidKeys(keys)).toBe(true);
		expect(validVapidKeys({ ...keys, privateKey: makeVapidKeys().privateKey })).toBe(false);
		expect(validVapidKeys({ publicKey: "x", privateKey: "y" })).toBe(false);
	});

	test("signs a JWT of the origin with a raw 64-byte signature that verifies", () => {
		const keys = makeVapidKeys();
		const now = 1_700_000_000_000;
		const header = vapidAuthorization("https://push.example/send/abc?x=1", keys, now);
		const match = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(header)!;
		expect(match[4]).toBe(keys.publicKey);
		expect(JSON.parse(Buffer.from(match[1]!, "base64url").toString())).toEqual({ typ: "JWT", alg: "ES256" });
		const claims = JSON.parse(Buffer.from(match[2]!, "base64url").toString());
		expect(claims).toEqual({ aud: "https://push.example", exp: 1_700_000_000 + 12 * 3600, sub: "https://github.com/Coding-M8s/timber-app" });
		const signature = bytes(match[3]!);
		expect(signature.length).toBe(64);
		const point = bytes(keys.publicKey);
		const publicKey = createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: b64url(point.slice(1, 33)), y: b64url(point.slice(33, 65)) } });
		expect(verify("sha256", new TextEncoder().encode(`${match[1]}.${match[2]}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, signature)).toBe(true);
	});
});

/** A key pair whose private scalar begins with a zero byte, which Node's getPrivateKey would hand back as 31 bytes. */
function zeroLeadingKeys() {
	const scalar = new Uint8Array(32).map((_, index) => index + 1);
	scalar[0] = 0;
	const pair = createECDH("prime256v1");
	pair.setPrivateKey(scalar);
	expect(pair.getPrivateKey().length).toBe(31);
	return { scalar, keys: { publicKey: b64url(new Uint8Array(pair.getPublicKey())), privateKey: b64url(scalar) } };
}

describe("a scalar with a leading zero byte", () => {
	test("makeVapidKeys always gives 32 bytes, however many are made", () => {
		for (let each = 0; each < 300; each++) {
			const keys = makeVapidKeys();
			expect(bytes(keys.privateKey).length).toBe(32);
			expect(validVapidKeys(keys)).toBe(true);
		}
	});

	test("validates, a shorter one an earlier build wrote reads as padded, and signs", () => {
		const { scalar, keys } = zeroLeadingKeys();
		expect(validVapidKeys(keys)).toBe(true);
		expect(validVapidKeys({ ...keys, privateKey: b64url(scalar.slice(1)) })).toBe(true);
		expect(validVapidKeys({ ...keys, privateKey: b64url(new Uint8Array(33)) })).toBe(false);
		for (const stored of [keys, { ...keys, privateKey: b64url(scalar.slice(1)) }]) {
			const header = vapidAuthorization("https://push.example/send/abc", stored, 1_700_000_000_000);
			const match = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=/.exec(header)!;
			const point = bytes(keys.publicKey);
			const publicKey = createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: b64url(point.slice(1, 33)), y: b64url(point.slice(33, 65)) } });
			expect(verify("sha256", new TextEncoder().encode(`${match[1]}.${match[2]}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, bytes(match[3]!))).toBe(true);
		}
	});

	test("encryptPush takes a sender scalar without its leading zero", () => {
		const { scalar } = zeroLeadingKeys();
		const phone = phoneKeys();
		const options = { salt: new Uint8Array(16).fill(3) };
		const full = encryptPush(phone.subscription, new Uint8Array([1, 2, 3]), { ...options, senderPrivate: scalar });
		const short = encryptPush(phone.subscription, new Uint8Array([1, 2, 3]), { ...options, senderPrivate: scalar.slice(1) });
		expect(b64url(short)).toBe(b64url(full));
	});
});

describe("payloadBytes and pushTopic", () => {
	test("a long body is cut to fit, and a short one is kept", () => {
		const short = { v: 1 as const, title: "T", body: "B", session: "s" };
		expect(JSON.parse(new TextDecoder().decode(payloadBytes(short)))).toEqual(short);
		const long = { ...short, body: "x".repeat(10_000), title: "y".repeat(5000) };
		const cut = payloadBytes(long);
		expect(cut.length).toBeLessThanOrEqual(MAX_PUSH_BYTES);
		expect(JSON.parse(new TextDecoder().decode(cut)).session).toBe("s");
		const huge = payloadBytes({ ...short, title: "é".repeat(5000), body: "" });
		expect(huge.length).toBeLessThanOrEqual(MAX_PUSH_BYTES);
	});

	test("the topic is at most 32 base64url characters and stable", () => {
		expect(pushTopic("session one")).toMatch(/^[A-Za-z0-9_-]{32}$/);
		expect(pushTopic("session one")).toBe(pushTopic("session one"));
		expect(pushTopic("session two")).not.toBe(pushTopic("session one"));
	});
});

describe("sendPush", () => {
	const keys = makeVapidKeys();
	const payload = { v: 1 as const, title: "Claude needs you", body: "In feature", session: "s1" };

	function send(status: number, extra: Partial<Parameters<typeof sendPush>[0]> = {}) {
		const { subscription } = phoneKeys();
		const seen: { url: string; init: RequestInit }[] = [];
		const fake = (async (url: string, init: RequestInit) => {
			seen.push({ url, init });
			return new Response(null, { status });
		}) as unknown as typeof fetch;
		return { seen, subscription, result: sendPush({ subscription, payload, keys, topic: "s1", now: 1_700_000_000_000, fetch: fake, ...extra }) };
	}

	test("posts the encrypted body with the push headers", async () => {
		const { seen, result } = send(201);
		expect(await result).toBe("sent");
		const { init } = seen[0]!;
		expect(init.method).toBe("POST");
		expect(init.redirect).toBe("error");
		const headers = init.headers as Record<string, string>;
		expect(headers.TTL).toBe("3600");
		expect(headers.Urgency).toBe("high");
		expect(headers["Content-Encoding"]).toBe("aes128gcm");
		expect(headers["Content-Type"]).toBe("application/octet-stream");
		expect(headers.Topic).toBe(pushTopic("s1"));
		expect(headers.Authorization).toStartWith("vapid t=");
		expect(init.body).toBeInstanceOf(Uint8Array);
	});

	test("404 and 410 mean gone, 403 refused; other statuses fail without the endpoint", async () => {
		for (const status of [404, 410]) expect(await send(status).result).toBe("gone");
		expect(await send(403).result).toBe("refused");
		const failed = await send(500).result;
		expect(failed).toEqual({ failed: "The push service answered 500." });
	});

	test("a network error or timeout fails without the endpoint", async () => {
		const { subscription } = phoneKeys();
		const throwing = (async () => {
			throw new Error(`connect to ${subscription.endpoint} failed`);
		}) as unknown as typeof fetch;
		const result = await sendPush({ subscription, payload, keys, topic: "s1", now: 0, fetch: throwing });
		expect(JSON.stringify(result)).not.toContain("push.example");
		expect(result).toEqual({ failed: "The push service could not be reached." });
		const slow = ((_: string, init: RequestInit) => new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason)))) as unknown as typeof fetch;
		expect(await sendPush({ subscription, payload, keys, topic: "s1", now: 0, fetch: slow, timeoutMs: 10 })).toEqual({ failed: "The push service did not answer in time." });
	});

	test("refuses an endpoint that is not https, without fetching", async () => {
		const { subscription } = phoneKeys();
		let called = false;
		const fake = (async () => {
			called = true;
			return new Response(null, { status: 201 });
		}) as unknown as typeof fetch;
		const result = await sendPush({ subscription: { ...subscription, endpoint: "http://push.example/x" }, payload, keys, topic: "t", now: 0, fetch: fake });
		expect(result).toEqual({ failed: "The phone's push address is not https." });
		expect(called).toBe(false);
	});
});
