/** Characters a POSIX shell reads as themselves. */
const SAFE = /^[A-Za-z0-9_@%+=:,./-]+$/;

/** A path as a POSIX shell word: as it is when it is plain, otherwise in single quotes. */
export function shellQuote(path: string): string {
	if (SAFE.test(path)) return path;
	return `'${path.replaceAll("'", `'\\''`)}'`;
}
