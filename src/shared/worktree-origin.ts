import type { Worktree } from "./model";

/**
 * Whether a worktree was not created with Timber (issue 324): a linked
 * worktree with no saved base. Timber records nothing about which tool made a
 * worktree. Its only trace is the base `timber new` always saves, so a
 * worktree from `git worktree add` or another tool has none. A Timber
 * worktree whose base was cleared with `timber base --clear` reads the same,
 * because Timber cannot tell the two apart. The primary checkout never has a
 * saved base and is never marked. A record that does not say (`base` null,
 * from a Timber before the field) is not "no base", so it is not marked.
 */
export function notFromTimber(worktree: Pick<Worktree, "primary" | "base">): boolean {
	return !worktree.primary && worktree.base?.kind === "unassigned";
}
