import nacl from "tweetnacl";
import type { CommandStyle } from "../command-style";
import { readJson } from "./protocol";

/**
 * The encrypted framing between the phone page and the desktop (see
 * docs/phone.md). Pure: no DOM, no node imports, so the bridge and the page
 * share it. The phone pins the desktop's long-term key from the QR offer. Each
 * connection uses fresh session keys on both sides, so a counter nonce never
 * repeats under one key.
 *
 * The phone's hello and the desktop's answer are clear JSON holding one box
 * made from the long-term keys. After that every frame is `{ n, b }`, a box
 * under the session keys with a counter nonce.
 */

export const PROTOCOL_VERSION = 1;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function b64(bytes: Uint8Array): string {
	let text = "";
	for (const byte of bytes) text += String.fromCharCode(byte);
	return btoa(text);
}

export function fromB64(text: string): Uint8Array | null {
	if (!/^[A-Za-z0-9+/]*={0,2}$/.test(text) || text.length % 4 !== 0) return null;
	try {
		const raw = atob(text);
		const bytes = new Uint8Array(raw.length);
		for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
		return bytes;
	} catch {
		return null;
	}
}

export function b64url(bytes: Uint8Array): string {
	return b64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromB64url(text: string): Uint8Array | null {
	if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null;
	const standard = text.replace(/-/g, "+").replace(/_/g, "/");
	return fromB64(standard + "=".repeat((4 - (standard.length % 4)) % 4));
}

/** An ephemeral keypair for one connection. */
export type SessionKeys = nacl.BoxKeyPair;

/** The inside of the phone's hello. */
export interface HelloInner {
	token: string;
	name: string;
	build: string;
	/** The phone's session public key. */
	session: Uint8Array;
	/** The phone has no code: it asks to be allowed on the desktop (issue 1224). */
	ask: boolean;
}

/** What the desktop reads off the clear hello frame, before any crypto. */
export interface HelloFrame {
	deviceId: string;
	phoneKey: Uint8Array;
	nonce: Uint8Array;
	box: Uint8Array;
}

/** What the phone learns from the desktop's answer to hello. */
export type WelcomeRead =
	/** `commit` answers a phone that asked: the desktop's commitment to its part of the check (./check.ts). */
	| { t: "welcome"; build: string; stale: boolean; commands: CommandStyle; session: Uint8Array; commit?: Uint8Array }
	| { t: "refused"; revoked: boolean };

export function makeSessionKeys(): SessionKeys {
	return nacl.box.keyPair();
}

function sealJson(inner: unknown, theirPublic: Uint8Array, mySecret: Uint8Array): { nonce: Uint8Array; box: Uint8Array } {
	const nonce = nacl.randomBytes(nacl.box.nonceLength);
	return { nonce, box: nacl.box(encoder.encode(JSON.stringify(inner)), nonce, theirPublic, mySecret) };
}

function openJson(nonceText: unknown, boxText: unknown, theirPublic: Uint8Array, mySecret: Uint8Array): Record<string, unknown> | null {
	if (typeof nonceText !== "string" || typeof boxText !== "string") return null;
	const nonce = fromB64(nonceText);
	const box = fromB64(boxText);
	if (nonce === null || box === null || nonce.length !== nacl.box.nonceLength) return null;
	const plain = nacl.box.open(box, nonce, theirPublic, mySecret);
	return plain === null ? null : readJson(decoder.decode(plain));
}

/** The phone's first frame, and the session keys it made for this connection. */
export function makeHello(input: {
	desktopKey: Uint8Array;
	phoneKeys: nacl.BoxKeyPair;
	deviceId: string;
	token: string;
	name: string;
	build: string;
	/** Ask to be allowed: the token is then the phone's own and no code holds it. */
	ask?: boolean;
}): { frame: string; session: SessionKeys } {
	const session = makeSessionKeys();
	const { nonce, box } = sealJson(
		{ t: "hello", token: input.token, name: input.name, build: input.build, session: b64(session.publicKey), ...(input.ask === true ? { ask: true } : {}) },
		input.desktopKey,
		input.phoneKeys.secretKey,
	);
	const frame = JSON.stringify({ v: PROTOCOL_VERSION, deviceId: input.deviceId, phoneKey: b64(input.phoneKeys.publicKey), nonce: b64(nonce), box: b64(box) });
	return { frame, session };
}

/** The shape of a hello frame, or null. No crypto: the desktop looks the device up before it opens the box. */
export function readHelloFrame(text: string): HelloFrame | null {
	const value = readJson(text);
	if (value === null || value.v !== PROTOCOL_VERSION) return null;
	const { deviceId } = value;
	if (typeof deviceId !== "string" || deviceId === "" || deviceId.length > 64) return null;
	if (typeof value.phoneKey !== "string" || typeof value.nonce !== "string" || typeof value.box !== "string") return null;
	const phoneKey = fromB64(value.phoneKey);
	const nonce = fromB64(value.nonce);
	const box = fromB64(value.box);
	if (phoneKey === null || nonce === null || box === null) return null;
	if (phoneKey.length !== nacl.box.publicKeyLength || nonce.length !== nacl.box.nonceLength) return null;
	return { deviceId, phoneKey, nonce, box };
}

/** Opens the hello box with the desktop's secret key, or null when it does not open or is not a hello. */
export function openHello(frame: HelloFrame, desktopSecret: Uint8Array): HelloInner | null {
	const plain = nacl.box.open(frame.box, frame.nonce, frame.phoneKey, desktopSecret);
	if (plain === null) return null;
	const inner = readJson(decoder.decode(plain));
	if (inner === null || inner.t !== "hello") return null;
	const { token, name, build } = inner;
	if (typeof token !== "string" || typeof name !== "string" || typeof build !== "string" || typeof inner.session !== "string") return null;
	const session = fromB64(inner.session);
	if (session === null || session.length !== nacl.box.publicKeyLength) return null;
	return { token, name, build, session, ask: inner.ask === true };
}

/** The desktop's answer to a good hello, and its session keys. `echo` is the phone's session public key. */
export function makeWelcome(input: {
	phoneKey: Uint8Array;
	desktopSecret: Uint8Array;
	echo: Uint8Array;
	build: string;
	stale: boolean;
	/** How the desktop writes the commands it shows. POSIX when left out. */
	commands?: CommandStyle;
	commit?: Uint8Array;
}): { frame: string; session: SessionKeys } {
	const session = makeSessionKeys();
	const { nonce, box } = sealJson(
		{ t: "welcome", echo: b64(input.echo), session: b64(session.publicKey), build: input.build, stale: input.stale, commands: input.commands ?? "posix", ...(input.commit ? { ask: b64(input.commit) } : {}) },
		input.phoneKey,
		input.desktopSecret,
	);
	return { frame: JSON.stringify({ nonce: b64(nonce), box: b64(box) }), session };
}

/** The desktop's refusal, which only the holder of the phone's secret key can open. */
export function makeRefusal(input: { phoneKey: Uint8Array; desktopSecret: Uint8Array; echo: Uint8Array; revoked: boolean }): string {
	const inner: Record<string, unknown> = { t: "refused", echo: b64(input.echo) };
	if (input.revoked) inner.revoked = true;
	const { nonce, box } = sealJson(inner, input.phoneKey, input.desktopSecret);
	return JSON.stringify({ nonce: b64(nonce), box: b64(box) });
}

/**
 * Opens the desktop's answer with the pinned desktop key. Null when it does
 * not open, echoes another session, or is anything but a welcome or a refusal.
 */
export function openWelcome(text: string, desktopKey: Uint8Array, phoneSecret: Uint8Array, ownSession: SessionKeys): WelcomeRead | null {
	const value = readJson(text);
	if (value === null) return null;
	const inner = openJson(value.nonce, value.box, desktopKey, phoneSecret);
	if (inner === null || typeof inner.echo !== "string") return null;
	const echo = fromB64(inner.echo);
	if (echo === null || !nacl.verify(echo, ownSession.publicKey)) return null;
	if (inner.t === "refused") return { t: "refused", revoked: inner.revoked === true };
	if (inner.t !== "welcome" || typeof inner.build !== "string" || typeof inner.stale !== "boolean" || typeof inner.session !== "string") return null;
	const session = fromB64(inner.session);
	if (session === null || session.length !== nacl.box.publicKeyLength) return null;
	const commit = typeof inner.ask === "string" ? fromB64(inner.ask) : null;
	return { t: "welcome", build: inner.build, stale: inner.stale, commands: inner.commands === "powershell" ? "powershell" : "posix", session, ...(commit === null ? {} : { commit }) };
}

/** A sealed and opened side of one connection. `open` answers null when the socket must close. */
export interface Channel {
	seal(payload: unknown): string;
	open(text: string): unknown | null;
}

const DIRECTION = { phone: 1, desktop: 2 } as const;

function nonceFor(direction: number, n: number): Uint8Array {
	const nonce = new Uint8Array(nacl.box.nonceLength);
	nonce[0] = direction;
	new DataView(nonce.buffer).setBigUint64(16, BigInt(n), false);
	return nonce;
}

/**
 * The frames after hello: `{ n, b }`. Each side counts from 0, and a frame
 * whose n is not exactly the last one plus one, or that does not open, is
 * refused, so nothing is replayed, dropped, or reordered unseen.
 */
export function createChannel(ownSession: SessionKeys, otherSessionPub: Uint8Array, side: "phone" | "desktop"): Channel {
	const shared = nacl.box.before(otherSessionPub, ownSession.secretKey);
	const sendDirection = DIRECTION[side];
	const receiveDirection = side === "phone" ? DIRECTION.desktop : DIRECTION.phone;
	let sent = 0;
	let received = -1;
	return {
		seal(payload: unknown): string {
			const n = sent++;
			const b = nacl.box.after(encoder.encode(JSON.stringify(payload)), nonceFor(sendDirection, n), shared);
			return JSON.stringify({ n, b: b64(b) });
		},
		open(text: string): unknown | null {
			const value = readJson(text);
			if (value === null || typeof value.n !== "number" || !Number.isSafeInteger(value.n) || typeof value.b !== "string") return null;
			if (value.n !== received + 1) return null;
			const box = fromB64(value.b);
			if (box === null) return null;
			const plain = nacl.box.open.after(box, nonceFor(receiveDirection, value.n), shared);
			if (plain === null) return null;
			try {
				const payload: unknown = JSON.parse(decoder.decode(plain));
				received = value.n;
				return payload;
			} catch {
				return null;
			}
		},
	};
}
