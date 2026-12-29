// What the seed decides (issue 1505; docs/test-choice.md): which cases a run
// uses, and in sealed runs the key its result files are encrypted with. The
// development seed is committed. The sealed seed is an input the person who
// judges a choice holds: it is never committed, printed, or written to a file.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export const DEVELOPMENT_SEED = "timber-app development cases";

export type Part = "development" | "sealed";

/** A number that depends on the seed and the case alone, so adding cases moves no other case. */
function draw(seed: string, id: string): number {
	return createHash("sha256").update(`${seed}\0${id}`).digest().readUInt32BE(0);
}

/**
 * Whether a case is one of a part's. The development part is half of all
 * cases, the same whatever the seed. The sealed part is two thirds of the
 * other half, so a third of all, chosen by the sealed seed. No development
 * run can show a sealed case.
 */
export function inPart(id: string, part: Part, seed: string): boolean {
	const development = draw(DEVELOPMENT_SEED, id) % 2 === 0;
	if (part === "development") return development;
	return !development && draw(seed, id) % 3 !== 0;
}

/** Sorting by this puts cases in the seed's order. */
export function seededOrder(seed: string, id: string): string {
	return createHash("sha256").update(`order\0${seed}\0${id}`).digest("hex");
}

/**
 * The seed a run uses. Result files are public and the split is committed, so
 * a sealed seed short enough to guess would give the cases away.
 */
export function seedFor(part: Part, given: string | undefined): string {
	const seed = given?.trim() ?? "";
	if (part === "development") return seed || DEVELOPMENT_SEED;
	if (!/^[0-9a-f]{32,}$/i.test(seed)) throw new Error("A sealed run needs its own seed: at least 32 random hex characters, as `openssl rand -hex 32` prints.");
	return seed;
}

const SEALED = "sealed:";

const keyOf = (seed: string) => createHash("sha256").update(`timber-app test choice key\0${seed}`).digest();

/** `text` encrypted with a key from the seed, for a result file of a sealed run. */
export function seal(text: string, seed: string): string {
	const iv = randomBytes(12);
	const cipher = createCipheriv("aes-256-gcm", keyOf(seed), iv);
	const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
	return SEALED + Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

/** A result file's text: as it is, or decrypted when it was sealed with this seed. */
export function unseal(text: string, seed: string): string {
	if (!text.startsWith(SEALED)) return text;
	const bytes = Buffer.from(text.slice(SEALED.length), "base64");
	const decipher = createDecipheriv("aes-256-gcm", keyOf(seed), bytes.subarray(0, 12));
	decipher.setAuthTag(bytes.subarray(12, 28));
	try {
		return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
	} catch {
		throw new Error("This result file was sealed with another seed.");
	}
}
