import type { MenuEntry } from "./components/WorktreeMenu";
import { copyAndSay } from "./copy-and-say";
import type { AppStore } from "./store/store";

/*
 * The menu of a branch in the Changes view's Branches section (issue 1613):
 * its entries, and what each does. Nothing here runs Timber or Git: Open in
 * worktree only opens New worktree, and Delete branch its own dialog (issue
 * 1614), and both ask before anything runs.
 */

/** What a branch can be asked that changes nothing, which a remote branch's menu offers too. */
export type BranchViewId = "open" | "copy" | "graph";
export type BranchMenuId = BranchViewId | "delete";

const entry = <Id extends BranchMenuId>(id: Id, label: string, description: string): MenuEntry<Id> => ({ id, label, disabled: false, note: null, description });

export const BRANCH_MENU_ENTRIES: readonly MenuEntry<BranchViewId>[] = [
	entry("open", "Open in worktree", "Opens New worktree with this branch filled in. Nothing is created until you confirm there."),
	entry("copy", "Copy name", "Puts the full branch name on the clipboard."),
	entry("graph", "Show in graph", "Shows this branch's commits in the graph."),
];

/**
 * The menu of a local branch: those, and Delete branch set apart from them.
 * `whyNoDelete` turns it off and says why, or is null (see `whyNoBranchDelete`).
 */
export const branchMenuEntries = (whyNoDelete: string | null): readonly MenuEntry<BranchMenuId>[] => [
	...BRANCH_MENU_ENTRIES.map(item => (item.id === "graph" ? { ...item, separatorAfter: true } : item)),
	{ ...entry("delete", "Delete branch\u2026", "Deletes the local branch. You confirm first."), danger: true, disabled: whyNoDelete !== null, note: whyNoDelete },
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
	if (id === "delete") return store.openDialog({ kind: "delete-branch", repository, branch });
	await copyAndSay(store, branch);
}
