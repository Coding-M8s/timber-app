import type { AppStore } from "./store/store";
import { isFolderActionId } from "./folder-actions-format";

/**
 * Do what a folder entry of a worktree's menu says (issue 336), for that
 * worktree: copy its path, show it in the file manager, or start a shell in
 * it and show it, selecting the worktree as the palette's Open terminal does.
 * Answers whether the entry was one of them.
 */
export function folderActionChosen(store: Pick<AppStore, "copyWorktreePath" | "showInFileManager" | "openTerminalIn">, repository: string, worktreePath: string, id: string): boolean {
	if (!isFolderActionId(id)) return false;
	if (id === "copy-path") void store.copyWorktreePath(repository, worktreePath);
	else if (id === "show-in-file-manager") void store.showInFileManager(repository, worktreePath);
	else store.openTerminalIn(repository, worktreePath);
	return true;
}
