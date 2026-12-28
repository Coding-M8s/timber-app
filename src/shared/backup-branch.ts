/**
 * Backup branches: where commits only a branch has are kept before Sync base
 * (./base-ref.ts) or Align (./sync-actions.ts) moves the branch, and what
 * Undo puts the branch back from. Pure: the names, and the arguments of the
 * Git commands both share.
 */

/** The name of a branch's backup: `backup/<branch>-<YYYYMMDD-HHMMSS>`, in local time. */
export function backupBranchName(branch: string, at: Date): string {
	const two = (value: number) => String(value).padStart(2, "0");
	const day = `${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}`;
	const time = `${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}`;
	return `backup/${branch}-${day}-${time}`;
}

/** Whether a name is one `backupBranchName` makes for this branch. Only such a branch is made, or deleted by Undo. */
export function isBackupBranchOf(name: string, branch: string): boolean {
	return name.startsWith(`backup/${branch}-`) && /^\d{8}-\d{6}$/.test(name.slice(`backup/${branch}-`.length));
}

/** Keep a branch's commits on a new backup branch. Git refuses when the name is taken. */
export const makeBackupArguments = (backup: string, branch: string): string[] => ["branch", "--no-track", backup, `refs/heads/${branch}`];

/** Delete a backup branch, only while it is still at `commit`. */
export const deleteBackupArguments = (backup: string, commit: string): string[] => ["update-ref", "-d", `refs/heads/${backup}`, commit];

/** Move the branch checked out in a folder to a commit. Git refuses instead of losing a change that is not committed. */
export const moveCheckoutArguments = (to: string): string[] => ["reset", "--keep", to];
