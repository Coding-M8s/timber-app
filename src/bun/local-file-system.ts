import { statfs } from "node:fs/promises";

/**
 * The `statfs` types of Linux file systems whose watches (inotify) report every
 * change made on this machine: ext2/3/4, btrfs, xfs, tmpfs, zfs, f2fs, bcachefs.
 */
const LINUX_TYPES: ReadonlySet<number> = new Set([
	0xEF53, 0x9123683E, 0x58465342, 0x01021994, 0x2FC12FC1, 0xF2F52010, 0xCA451A4E,
]);

/**
 * Whether a file system of this `statfs` type reports every change made on this machine to a watch.
 *
 * - Linux: only the types listed above. Network folders (NFS, SMB), FUSE and 9p
 *   (WSL's /mnt) do not report changes made elsewhere, and overlayfs may not
 *   report writes to its lower layers. Anything else is not known to.
 * - macOS and Windows: no, since the watch was not measured there. Events still
 *   show edits there, and the periodic check stays as the backup.
 */
export function hearsEveryChangeOn(platform: string, type: number | bigint): boolean {
	// Some systems answer a 32-bit magic number as a negative number.
	return platform === "linux" && LINUX_TYPES.has(Number(BigInt(type) & 0xFFFFFFFFn));
}

/** Whether a watch of `path` hears every change made on this machine. A `statfs` that fails says no. */
export async function hearsEveryChange(path: string): Promise<boolean> {
	if (process.platform !== "linux") return false;
	try {
		return hearsEveryChangeOn(process.platform, (await statfs(path)).type);
	} catch {
		return false;
	}
}
