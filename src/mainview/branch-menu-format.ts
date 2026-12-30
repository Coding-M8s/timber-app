import type { MenuEntry } from "./components/WorktreeMenu";
import { copyAndSay } from "./copy-and-say";
import type { AppStore } from "./store/store";

/*
 * The menu of a branch in the Changes view's Branches section (issue 1613):
 * its entries, and what each does. Nothing here runs Timber or Git: Open in
 * worktree only opens New worktree, which asks before it creates anything.
 */

export type BranchMenuId = "open" | "copy" | "graph";

const entry = (id: BranchMenuId, label: string, description: string): MenuEntry<BranchMenuId> => ({ id, label, disabled: false, note: null, description });

export const BRANCH_MENU_ENTRIES: readonly MenuEntry<BranchMenuId>[] = [
	entry("open", "Open in worktree", "Opens New worktree with this branch filled in. Nothing is created until you confirm there."),
	entry("copy", "Copy name", "Puts the full branch name on the clipboard."),
	entry("graph", "Show in graph", "Shows this branch's commits in the graph."),
];

/** The menu's name, for assistive technology. */
export const describeBranchMenu = (branch: string): string => `Actions for ${branch}`;

/** Do what the entry chosen in the menu of `branch` does, from the Changes view of a worktree of `repository`. */
export async function chooseFromBranchMenu(
	store: Pick<AppStore, "openDialog" | "copyText" | "showToast" | "showBranchInGraph">,
	{ repository, worktree }: { repository: string; worktree: string },
	branch: string,
	id: BranchMenuId,
): Promise<void> {
	if (id === "open") return store.openDialog({ kind: "new-worktree", repository, mode: "existing", selector: branch });
	if (id === "graph") return store.showBranchInGraph(worktree, branch);
	await copyAndSay(store, branch);
}
