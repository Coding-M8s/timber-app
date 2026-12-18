// Finding a worktree's file and diff tabs in the state, for tests (issue 746): the one that shows, else the last opened.
import { type AppState, type DiffTab, type FileView, docsOf } from "../../src/mainview/store/state";

type Tabs = Pick<AppState, "files" | "diffs" | "commitDiffs" | "shownDocs">;

function pick<T extends { id: string }>(state: Tabs, worktree: string, kind: "file" | "diff"): T | undefined {
	const tabs = docsOf(state, worktree).flatMap(doc => (doc.kind === kind ? [(doc.kind === "file" ? doc.view : doc.diff) as unknown as T] : []));
	return tabs.find(tab => tab.id === state.shownDocs[worktree]) ?? tabs.at(-1);
}

/** The file tab of a worktree that shows, else the one opened last. */
export const fileTabOf = (state: Tabs, worktree: string): FileView | undefined => pick<FileView>(state, worktree, "file");

/** The diff tab of a worktree that shows, else the one opened last. */
export const diffTabOf = (state: Tabs, worktree: string): DiffTab | undefined => pick<DiffTab>(state, worktree, "diff");

/** The id of `fileTabOf`, for the store's file actions. Throws when the worktree has no file tab. */
export function fileIdOf(state: Tabs, worktree: string): string {
	const view = fileTabOf(state, worktree);
	if (!view) throw new Error(`${worktree} has no file tab`);
	return view.id;
}

/** Whether a worktree's Workspace tab shows a file tab now. */
export const fileShows = (state: Tabs & Pick<AppState, "tab">, worktree: string): boolean => state.tab === "workspace" && state.files[state.shownDocs[worktree] ?? ""]?.worktree === worktree;

/** Whether a worktree's Workspace tab shows a diff tab now. */
export const diffShows = (state: Tabs & Pick<AppState, "tab">, worktree: string): boolean => state.tab === "workspace" && state.diffs[state.shownDocs[worktree] ?? ""]?.worktree === worktree;
