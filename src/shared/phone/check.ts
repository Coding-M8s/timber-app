import nacl from "tweetnacl";

/**
 * The short check a phone and the desktop show before Allow (issue 1224, see
 * docs/phone.md), for a phone that asks to pair without a code. Pure, and on
 * `nacl.hash`, since a plain http page has no `crypto.subtle`.
 *
 * The desktop commits to its nonce before it sees the phone's, and shows it
 * only after it has listed the ask. So whoever sits between the two cannot try
 * values until the two checks match: each try is one in a million, and the
 * desktop lists each one.
 */

const NONCE_BYTES = 32;
const encoder = new TextEncoder();

export const makeCheckNonce = (): Uint8Array => nacl.randomBytes(NONCE_BYTES);

/** The hash of a label and parts of 32 bytes each, so no part can run into the next. */
function hashOf(label: string, parts: readonly Uint8Array[]): Uint8Array {
	if (parts.some(part => part.length !== NONCE_BYTES)) throw new Error("A part of the pairing check has the wrong length.");
	const named = encoder.encode(label);
	const all = new Uint8Array(named.length + parts.length * NONCE_BYTES);
	all.set(named);
	parts.forEach((part, at) => all.set(part, named.length + at * NONCE_BYTES));
	return nacl.hash(all);
}

/** What the desktop sends first, bound to the phone it is for. */
export const commitment = (phoneKey: Uint8Array, desktopNonce: Uint8Array): Uint8Array =>
	hashOf("timber-phone-commit", [phoneKey, desktopNonce]).slice(0, NONCE_BYTES);

/** Whether the nonce the desktop showed is the one it committed to. */
export function commitmentHolds(committed: Uint8Array, phoneKey: Uint8Array, desktopNonce: Uint8Array): boolean {
	if (committed.length !== NONCE_BYTES || desktopNonce.length !== NONCE_BYTES) return false;
	return nacl.verify(committed, commitment(phoneKey, desktopNonce));
}

export interface CheckParts {
	desktopKey: Uint8Array;
	phoneKey: Uint8Array;
	phoneNonce: Uint8Array;
	desktopNonce: Uint8Array;
}

/** Six digits from both keys and both nonces. */
export function checkCode({ desktopKey, phoneKey, phoneNonce, desktopNonce }: CheckParts): string {
	const hash = hashOf("timber-phone-check", [desktopKey, phoneKey, phoneNonce, desktopNonce]);
	const number = new DataView(hash.buffer, hash.byteOffset).getBigUint64(0, false) % 1_000_000n;
	return number.toString().padStart(6, "0");
}

/** The check as both screens show it: `482 915`. */
export const formatCheck = (code: string): string => `${code.slice(0, 3)} ${code.slice(3)}`;
