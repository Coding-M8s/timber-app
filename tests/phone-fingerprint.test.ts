import { createHash } from "node:crypto";
import { describe, expect, test } from "bun:test";
import nacl from "tweetnacl";
import { fingerprint } from "../src/shared/phone/fingerprint";

const FORMAT = /^[0-9A-HJKMNP-TV-Z]{4} · [0-9A-HJKMNP-TV-Z]{4} · [0-9A-HJKMNP-TV-Z]{4}$/;
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** The same value from node:crypto, a bit string at a time. */
function expected(key: Uint8Array): string {
	const hash = createHash("sha512").update(key).digest();
	const bits = [...hash.subarray(0, 8)].map(byte => byte.toString(2).padStart(8, "0")).join("").slice(0, 60);
	let text = "";
	for (let i = 0; i < 60; i += 5) text += ALPHABET[Number.parseInt(bits.slice(i, i + 5), 2)];
	return `${text.slice(0, 4)} · ${text.slice(4, 8)} · ${text.slice(8, 12)}`;
}

describe("the key fingerprint", () => {
	test("has the format of three groups of four", () => {
		for (let i = 0; i < 20; i++) expect(fingerprint(nacl.randomBytes(32))).toMatch(FORMAT);
	});

	test("matches an independent SHA-512 computation", () => {
		const key = Uint8Array.from({ length: 32 }, (_, i) => i);
		expect(fingerprint(key)).toBe(expected(key));
		for (let i = 0; i < 20; i++) {
			const random = nacl.randomBytes(32);
			expect(fingerprint(random)).toBe(expected(random));
		}
	});

	test("is stable, and differs for another key", () => {
		const key = Uint8Array.from({ length: 32 }, (_, i) => i);
		expect(fingerprint(key)).toBe(fingerprint(new Uint8Array(key)));
		expect(fingerprint(key)).not.toBe(fingerprint(Uint8Array.from({ length: 32 }, (_, i) => i + 1)));
	});
});
