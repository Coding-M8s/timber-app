/** How two changes of space are put together. Pure. */

/**
 * Space that only changes how a file looks: the changed side wins. When both
 * changed it differently, the longer one, then the later by text order, so
 * that swapping the sides gives the same.
 */
export function mergeSpace(base: string, ours: string, theirs: string): string {
	if (ours === theirs || theirs === base) return ours;
	if (ours === base) return theirs;
	if (ours.length !== theirs.length) return ours.length > theirs.length ? ours : theirs;
	return ours > theirs ? ours : theirs;
}
