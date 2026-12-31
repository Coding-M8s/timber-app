import type { Worktree } from "../shared/model";
import { type RemoteBranch, findRemoteBranch, unlistedWorktree, worktreesOfBranch } from "../shared/remote-branches";
import { remoteWebPage } from "../shared/review-link";
import { BRANCH_MENU_ENTRIES, type BranchViewId } from "./branch-menu-format";
import type { MenuEntry } from "./components/WorktreeMenu";
import { copyAndSay } from "./copy-and-say";
import type { AppStore } from "./store/store";

/*
 * The menus of the Changes view's Remotes section (issue 1618): those of a
 * remote branch and of a remote, and what each entry does. Nothing here runs
 * Timber or Git: Open in worktree switches to a worktree, or opens New
 * worktree, which asks before it creates anything.
 */

const DESCRIPTIONS: Record<BranchViewId, string> = {
	open: "Switches to this branch's worktree, or opens New worktree with it filled in. Nothing is created until you confirm there.",
	copy: "Puts the branch's name, without the remote, on the clipboard.",
	graph: "Shows this branch's commits in the graph.",
};

/** The entries of Branches' menu, in the same order, said of a remote branch. */
export const REMOTE_BRANCH_MENU_ENTRIES: readonly MenuEntry<BranchViewId>[] = BRANCH_MENU_ENTRIES.map(entry => ({ ...entry, description: DESCRIPTIONS[entry.id] }));

/** Do what Copy name or Show in graph does for a remote branch; Open in worktree is `openRemoteBranch`. */
export async function chooseFromRemoteBranchMenu(
	store: Pick<AppStore, "copyText" | "showToast" | "showBranchInGraph">,
	worktree: string,
	{ remote, name }: { remote: string; name: string },
	id: Exclude<BranchViewId, "open">,
): Promise<void> {
	if (id === "graph") return store.showBranchInGraph(worktree, `${remote}/${name}`, "remote");
	await copyAndSay(store, name);
}

export type RemoteMenuId = "copy-address" | "browser";

const entry = (id: RemoteMenuId, label: string, description: string): MenuEntry<RemoteMenuId> => ({ id, label, disabled: false, note: null, description });

/** A remote's menu: Copy address, and Open in browser when its address has a web page. */
export function remoteMenuEntries(url: string): MenuEntry<RemoteMenuId>[] {
	return [
		entry("copy-address", "Copy address", "Puts the remote's address, without credentials, on the clipboard."),
		...(remoteWebPage(url) === null ? [] : [entry("browser", "Open in browser", "Opens the repository's web page.")]),
	];
}

/** Do what the entry chosen in a remote's menu does. `url` has no credentials. */
export async function chooseFromRemoteMenu(store: Pick<AppStore, "copyText" | "showToast" | "openLink">, url: string, id: RemoteMenuId): Promise<void> {
	if (id === "copy-address") return copyAndSay(store, url);
	const page = remoteWebPage(url);
	if (page !== null) await store.openLink(page);
}

/** What New worktree says when the local branch filled in is not the remote branch's own, or null. */
export function describeOtherUpstream(remote: string, branch: Pick<RemoteBranch, "name" | "local" | "follows">): string | null {
	return branch.follows === null ? null : `Local branch ${branch.local} follows ${branch.follows}, not ${remote}/${branch.name}.`;
}

/** Several worktrees have the branch, so the person picks one. */
export type OpenPick = { pick: Worktree[] };

export type OpenRemoteBranchStore = Pick<AppStore, "readRemoteBranches" | "reloadRepository" | "revealWorktree" | "openDialog" | "showToast" | "getState">;

/**
 * Open a remote branch in a worktree, never making a second one for a branch
 * that has one. Git is read again first, so a worktree made since the section
 * was read is found. One worktree is switched to; several are answered, to
 * pick from; with none, New worktree opens on Existing branch with the local
 * branch's name filled in, or the remote's when there is no local branch.
 * `wanted` says whether the person still waits for this: once they moved on,
 * nothing happens.
 */
export async function openRemoteBranch(
	store: OpenRemoteBranchStore,
	{ repository, worktree }: { repository: string; worktree: string },
	remote: string,
	name: string,
	wanted: () => boolean,
): Promise<OpenPick | null> {
	const called = `${remote}/${name}`;
	const read = await store.readRemoteBranches(worktree);
	if (!wanted()) return null;
	if (read.outcome !== "read") {
		store.showToast(read.message, true);
		return null;
	}
	const branch = findRemoteBranch(read.remotes, remote, name);
	if (!branch) {
		store.showToast(`${called} is no longer there.`, true);
		return null;
	}
	const listed = () => store.getState().repositories.find(candidate => candidate.path === repository)?.worktrees ?? [];
	// The list may be older than a worktree, also one mid-rebase, for which Git names no branch.
	if (unlistedWorktree(branch, listed()) !== null || (branch.followers.length > 0 && worktreesOfBranch(branch, listed()).length === 0)) {
		await store.reloadRepository(repository);
		if (!wanted()) return null;
	}
	const missing = unlistedWorktree(branch, listed());
	const found = worktreesOfBranch(branch, listed());
	if (found.length > 1) return { pick: found };
	if (found[0]) store.revealWorktree(found[0].id);
	else if (missing !== null) store.showToast(`${called} has a worktree at ${missing}, which is not in the list. Nothing was opened.`, true);
	else {
		const note = describeOtherUpstream(remote, branch);
		store.openDialog({ kind: "new-worktree", repository, mode: "existing", selector: branch.local ?? called, ...(note === null ? {} : { note }) });
	}
	return null;
}
