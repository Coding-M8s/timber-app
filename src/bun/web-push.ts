import { createECDH, createHash, createCipheriv, createHmac, createPrivateKey, randomBytes, sign } from "node:crypto";
import type { PhonePushPayload, PushSubscriptionData } from "../shared/phone/push";
import { b64url, fromB64url } from "../shared/phone/secure-channel";

/**
 * Web push without a dependency (issue 460, see docs/phone.md): the desktop's
 * VAPID keys (RFC 8292), the message encryption a push service passes on
 * unread (RFC 8291, aes128gcm), and the one POST that sends it. Everything
 * but `sendPush`'s fetch is pure and takes its clock and randomness as
 * arguments, so it is tested against the RFC's own vector.
 */

/** The desktop's VAPID key pair, base64url: the 65-byte uncompressed P-256 point and the 32-byte private scalar. */
export interface VapidKeys {
	publicKey: string;
	privateKey: string;
}

/** Who the push service may write to about this sender. */
const VAPID_SUBJECT = "https://github.com/Coding-M8s/timber-app";

/** How long a signed claim holds, as RFC 8292 allows at most 24 hours. */
const VAPID_LIFE_SECONDS = 12 * 60 * 60;

/** The record size written into the body. One record carries the whole message. */
const RECORD_SIZE = 4096;

/** The longest message taken, so one record, with its padding and tag, never passes the record size. */
export const MAX_PUSH_BYTES = 3900;

/** How long the push service keeps a message for a phone that is off, in seconds. */
const TTL_SECONDS = 3600;

const hmac = (key: Uint8Array, ...parts: Uint8Array[]) => {
	const made = createHmac("sha256", key);
	for (const part of parts) made.update(part);
	return new Uint8Array(made.digest());
};

const text = (value: string) => new TextEncoder().encode(value);

/** A P-256 private scalar as exactly 32 bytes: Node's `getPrivateKey` drops leading zero bytes, so about 1 in 230 comes back short. */
export function scalar32(scalar: Uint8Array): Uint8Array {
	if (scalar.length >= 32) return scalar;
	const padded = new Uint8Array(32);
	padded.set(scalar, 32 - scalar.length);
	return padded;
}

/** A new VAPID key pair. */
export function makeVapidKeys(): VapidKeys {
	const pair = createECDH("prime256v1");
	pair.generateKeys();
	return { publicKey: b64url(new Uint8Array(pair.getPublicKey())), privateKey: b64url(scalar32(new Uint8Array(pair.getPrivateKey()))) };
}

/**
 * Whether these are VAPID keys: a 65-byte uncompressed point and a scalar that makes it. A scalar of fewer than
 * 32 bytes, as an earlier build wrote one that began with a zero byte, is read as padded to 32.
 */
export function validVapidKeys(keys: VapidKeys): boolean {
	const publicKey = fromB64url(keys.publicKey);
	const read = fromB64url(keys.privateKey);
	if (publicKey === null || read === null || publicKey.length !== 65 || read.length === 0 || read.length > 32) return false;
	const privateKey = scalar32(read);
	try {
		const pair = createECDH("prime256v1");
		pair.setPrivateKey(privateKey);
		return Buffer.from(pair.getPublicKey()).equals(Buffer.from(publicKey));
	} catch {
		return false;
	}
}

export interface EncryptOptions {
	/** 16 random bytes. Only a test sets it. */
	salt?: Uint8Array;
	/** The 32-byte private scalar of this message's own key. Only a test sets it. */
	senderPrivate?: Uint8Array;
}

/**
 * The request body for one push: `plaintext` encrypted to the phone's keys as one aes128gcm record
 * (RFC 8291, RFC 8188): salt, record size, the sender's key, then the sealed record.
 */
export function encryptPush(subscription: Pick<PushSubscriptionData, "p256dh" | "auth">, plaintext: Uint8Array, options: EncryptOptions = {}): Uint8Array<ArrayBuffer> {
	const uaPublic = fromB64url(subscription.p256dh);
	const auth = fromB64url(subscription.auth);
	if (uaPublic === null || uaPublic.length !== 65 || auth === null) throw new Error("The phone's push keys are not valid.");
	const sender = createECDH("prime256v1");
	if (options.senderPrivate) sender.setPrivateKey(scalar32(options.senderPrivate));
	else sender.generateKeys();
	const asPublic = new Uint8Array(sender.getPublicKey());
	const shared = new Uint8Array(sender.computeSecret(uaPublic));
	const salt = options.salt ?? new Uint8Array(randomBytes(16));
	const keyInfo = new Uint8Array([...text("WebPush: info\0"), ...uaPublic, ...asPublic, 1]);
	const ikm = hmac(hmac(auth, shared), keyInfo).slice(0, 32);
	const prk = hmac(salt, ikm);
	const key = hmac(prk, text("Content-Encoding: aes128gcm\0\x01")).slice(0, 16);
	const nonce = hmac(prk, text("Content-Encoding: nonce\0\x01")).slice(0, 12);
	const cipher = createCipheriv("aes-128-gcm", key, nonce);
	const sealed = Buffer.concat([cipher.update(new Uint8Array([...plaintext, 2])), cipher.final(), cipher.getAuthTag()]);
	const header = new Uint8Array(16 + 4 + 1);
	header.set(salt, 0);
	new DataView(header.buffer).setUint32(16, RECORD_SIZE);
	header[20] = asPublic.length;
	return new Uint8Array([...header, ...asPublic, ...sealed]);
}

/** The `Authorization` header for a push to `endpoint` (RFC 8292): a JWT for the push service's origin, signed ES256. */
export function vapidAuthorization(endpoint: string, keys: VapidKeys, now: number): string {
	const claims = { aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + VAPID_LIFE_SECONDS, sub: VAPID_SUBJECT };
	const signing = `${b64url(text(JSON.stringify({ typ: "JWT", alg: "ES256" })))}.${b64url(text(JSON.stringify(claims)))}`;
	const publicKey = fromB64url(keys.publicKey)!;
	const key = createPrivateKey({
		format: "jwk",
		key: { kty: "EC", crv: "P-256", d: b64url(scalar32(fromB64url(keys.privateKey)!)), x: b64url(publicKey.slice(1, 33)), y: b64url(publicKey.slice(33, 65)) },
	});
	// The raw r and s, 64 bytes: DER, the default, makes every push service answer 403.
	const signature = sign("sha256", text(signing), { key, dsaEncoding: "ieee-p1363" });
	return `vapid t=${signing}.${b64url(new Uint8Array(signature))}, k=${keys.publicKey}`;
}

/** The message as JSON bytes, its body and then its title cut short until it fits one record. */
export function payloadBytes(payload: PhonePushPayload): Uint8Array {
	let current = payload;
	let bytes = text(JSON.stringify(current));
	for (const field of ["body", "title"] as const) {
		while (bytes.length > MAX_PUSH_BYTES && current[field].length > 0) {
			const cut = Math.max(0, Math.min(current[field].length - 1, current[field].length - Math.ceil((bytes.length - MAX_PUSH_BYTES) / 4)));
			current = { ...current, [field]: current[field].slice(0, cut) };
			bytes = text(JSON.stringify(current));
		}
	}
	return bytes;
}

/** The Topic header: at most 32 base64url characters, so a newer message about one session replaces the one still waiting. */
export function pushTopic(topic: string): string {
	return b64url(new Uint8Array(createHash("sha256").update(topic).digest())).slice(0, 32);
}

export type PushOutcome = "sent" | "gone" | "refused" | { failed: string };

export interface SendPushOptions {
	subscription: PushSubscriptionData;
	payload: PhonePushPayload;
	keys: VapidKeys;
	/** What a newer message replaces, such as the session's id. */
	topic: string;
	now: number;
	fetch: typeof fetch;
	timeoutMs?: number;
}

/**
 * Send one push. "gone" when the push service no longer knows the subscription (404, 410), which should be dropped,
 * and "refused" when it refuses this desktop's key or token (403), which should not: a service answers it for a bad
 * or expired token too, as with a wrong clock here. Never throws, and what it
 * says never holds the endpoint, which is a capability.
 */
export async function sendPush(options: SendPushOptions): Promise<PushOutcome> {
	const { subscription, payload, keys, topic, now, timeoutMs = 15000 } = options;
	let url: URL;
	try {
		url = new URL(subscription.endpoint);
	} catch {
		return { failed: "The phone's push address is not a URL." };
	}
	if (url.protocol !== "https:") return { failed: "The phone's push address is not https." };
	try {
		const body = encryptPush(subscription, payloadBytes(payload));
		const response = await options.fetch(subscription.endpoint, {
			method: "POST",
			headers: {
				"TTL": String(TTL_SECONDS),
				"Urgency": "high",
				"Topic": pushTopic(topic),
				"Content-Encoding": "aes128gcm",
				"Content-Type": "application/octet-stream",
				"Authorization": vapidAuthorization(subscription.endpoint, keys, now),
			},
			body,
			redirect: "error",
			signal: AbortSignal.timeout(timeoutMs),
		});
		if (response.status >= 200 && response.status < 300) return "sent";
		if (response.status === 404 || response.status === 410) return "gone";
		// A key the subscription was not made with, or a token the service will not take, as with a wrong clock.
		if (response.status === 403) return "refused";
		return { failed: `The push service answered ${response.status}.` };
	} catch (error) {
		const name = error instanceof Error ? error.name : "";
		return { failed: name === "TimeoutError" || name === "AbortError" ? "The push service did not answer in time." : "The push service could not be reached." };
	}
}
