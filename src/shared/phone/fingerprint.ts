import nacl from "tweetnacl";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/**
 * A short name for a public key, to compare by eye: the first 60 bits of its
 * SHA-512 hash (nacl.hash) in Crockford base32, as "XXXX · XXXX · XXXX".
 */
export function fingerprint(publicKey: Uint8Array): string {
	const hash = nacl.hash(publicKey);
	let bits = 0n;
	for (let i = 0; i < 8; i++) bits = (bits << 8n) | BigInt(hash[i] ?? 0);
	bits >>= 4n;
	let text = "";
	for (let i = 11; i >= 0; i--) text += ALPHABET[Number((bits >> BigInt(i * 5)) & 31n)];
	return `${text.slice(0, 4)} · ${text.slice(4, 8)} · ${text.slice(8, 12)}`;
}
