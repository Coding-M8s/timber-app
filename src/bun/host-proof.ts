import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/*
 * How the session host proves it holds the token before the app sends it
 * (issue 1589). On Windows a pipe's name belongs to whoever takes it first,
 * so the app sends `prove` with a fresh nonce, and only a host that answers
 * the nonce's HMAC under the token gets the app's hello. A program that took
 * the name learns only the nonce.
 */

/** A fresh nonce for `prove`: 32 random bytes as hex. */
export function newNonce(): string {
	return randomBytes(32).toString("hex");
}

/** The host's answer to `prove`. */
export function proofOf(token: string, nonce: string): string {
	return createHmac("sha256", token).update(`timber-app-host-proof\n${nonce}`).digest("hex");
}

/** Whether `proof` answers `nonce` under `token`, compared in constant time. */
export function provesToken(token: string, nonce: string, proof: string): boolean {
	const expected = Buffer.from(proofOf(token, nonce));
	const given = Buffer.from(proof);
	return given.length === expected.length && timingSafeEqual(given, expected);
}
