import { describe, expect, test } from "bun:test";
import nacl from "tweetnacl";
import { checkCode, commitment, commitmentHolds, formatCheck, makeCheckNonce } from "../src/shared/phone/check";

const bytes = (seed: number) => new Uint8Array(32).fill(seed);

describe("the check both screens show before Allow (issue 1224)", () => {
	const parts = { desktopKey: bytes(1), phoneKey: bytes(2), phoneNonce: bytes(3), desktopNonce: bytes(4) };

	test("is six digits, the same for the same parts", () => {
		expect(checkCode(parts)).toMatch(/^\d{6}$/);
		expect(checkCode(parts)).toBe(checkCode({ ...parts }));
	});

	test("changes with any one part", () => {
		for (const name of Object.keys(parts) as (keyof typeof parts)[]) {
			expect(checkCode({ ...parts, [name]: bytes(9) })).not.toBe(checkCode(parts));
		}
	});

	test("keeps its leading zeros", () => {
		const codes = Array.from({ length: 200 }, (_, seed) => checkCode({ ...parts, phoneNonce: nacl.hash(Uint8Array.of(seed)).slice(0, 32) }));
		expect(codes.every(code => code.length === 6)).toBe(true);
		expect(codes.some(code => code.startsWith("0"))).toBe(true);
	});

	test("refuses a part of the wrong length, so parts cannot run into each other", () => {
		expect(() => checkCode({ ...parts, phoneNonce: new Uint8Array(31) })).toThrow();
		expect(() => checkCode({ ...parts, desktopKey: new Uint8Array(33) })).toThrow();
	});

	test("is shown in two groups", () => {
		expect(formatCheck("004815")).toBe("004 815");
	});

	test("the desktop's commitment holds only for its own nonce and that phone's key", () => {
		const nonce = makeCheckNonce();
		const made = commitment(bytes(2), nonce);
		expect(nonce).toHaveLength(32);
		expect(made).toHaveLength(32);
		expect(commitmentHolds(made, bytes(2), nonce)).toBe(true);
		expect(commitmentHolds(made, bytes(5), nonce)).toBe(false);
		expect(commitmentHolds(made, bytes(2), makeCheckNonce())).toBe(false);
		expect(commitmentHolds(made.slice(0, 16), bytes(2), nonce)).toBe(false);
	});
});
