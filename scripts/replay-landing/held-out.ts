// Which cases are held out from whoever writes the merge (issue 1537): a third of them, chosen by a salt that
// only the person scoring has.
export function isHeldOut(id: string, salt: string): boolean {
	const hash = new Bun.CryptoHasher("sha256").update(salt + id).digest("hex");
	return BigInt(`0x${hash}`) % 3n === 0n;
}
