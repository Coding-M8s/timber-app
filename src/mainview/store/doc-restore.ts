// Kept file and diff tabs opened again after a restart (issue 909). Pure: the store opens them and reads their files.
import { sameFileChange } from "../../shared/file-changes";
import { type DocRef, isDocRef, refKey, tabsOfPanes } from "../../shared/saved-panes";
import { normalCompletePath } from "../../shared/worktree-files";
import type { Worktree } from "../../shared/model";
import { openFileAt, withOwnTab } from "../diff-draft";
import { pathInWorktree } from "../file-view-format";
import { isOpenAlready, newFileView } from "./open-file";
import type { RestoreJob } from "./restore";
import { type AppState, type DiffTab, type FileView, fileTabsOf } from "./state";

/** What opening the kept file and diff tabs of the saved worktrees changes. */
export interface DocsRestored {
	/** The file and diff tabs with those opened, and the one each worktree shows when a file or diff tab showed there. */
	patch: Partial<Pick<AppState, "files" | "diffs" | "commitDiffs" | "shownDocs">>;
	/** The id of the tab a kept tab of a worktree's layout stands for now, or null when it did not open. */
	idOf(worktree: string, doc: DocRef): string | null;
	/** The file tabs opened, to read, in job order: the selected worktree's first. */
	opened: string[];
}

/**
 * Where a kept file tab opens, by the same steps as a file asked for by
 * name: a path inside the worktree as one relative to it, a file outside
 * it by its complete path. Null when the path does not lead where it was
 * kept as leading, such as a relative path that steps out.
 */
export function keptFileTarget(worktree: Pick<Worktree, "path" | "canonicalPath">, doc: { file: string; outside?: true }): { path: string; outside: boolean } | null {
	const relative = pathInWorktree(worktree, doc.file);
	if (doc.outside !== true) return relative === null ? null : { path: relative, outside: false };
	const complete = relative === null ? normalCompletePath(doc.file) : null;
	return complete === null ? null : { path: complete, outside: true };
}

type DocsState = Pick<AppState, "repositories" | "files" | "diffs" | "commitDiffs" | "shownDocs" | "shownSessions">;

/** The file and diff tabs as they are being opened, and the file tabs opened so far. */
interface Opening {
	files: Record<string, FileView>;
	diffs: Record<string, DiffTab>;
	opened: string[];
	newId: () => string;
}

/** The id of a kept file tab of a worktree, opened now or open already, or null when its path does not open. */
function openFileTab(at: Opening, job: RestoreJob, worktree: Worktree, doc: { file: string; outside?: true }): string | null {
	const target = keptFileTarget(worktree, doc);
	if (target === null) return null;
	const open = fileTabsOf(at, job.worktreeId).find(candidate => isOpenAlready(candidate, target.path, target.outside, worktree.path));
	if (open) return open.id;
	const inDiff = target.outside ? null : openFileAt(at.files, job.worktreeId, target.path);
	if (inDiff !== null) {
		at.files[inDiff.id] = withOwnTab(inDiff);
		return inDiff.id;
	}
	const id = at.newId();
	at.files[id] = newFileView({ id, worktree: job.worktreeId, preview: false, repository: job.repository, worktreePath: worktree.path, path: target.path, wanted: target.path, outside: target.outside, place: null });
	at.opened.push(id);
	return id;
}

/** The id of a kept diff tab of a worktree, opened now or open already. */
function openDiffTab(at: Opening, job: RestoreJob, file: DiffTab["file"]): string {
	const open = Object.values(at.diffs).find(candidate => candidate.worktree === job.worktreeId && sameFileChange(candidate.file, file));
	if (open) return open.id;
	const id = at.newId();
	at.diffs[id] = { id, worktree: job.worktreeId, file, preview: false };
	return id;
}

/** The tabs a saved worktree's kept file and diff tabs opened as, by `refKey`. */
function openJobDocs(at: Opening, job: RestoreJob, worktree: Worktree): Map<string, string> {
	const byKey = new Map<string, string>();
	for (const doc of job.panes === undefined ? [] : tabsOfPanes(job.panes).filter(isDocRef)) {
		const id = "file" in doc ? openFileTab(at, job, worktree, doc) : openDiffTab(at, job, doc.diff);
		if (id !== null) byKey.set(refKey(doc), id);
	}
	return byKey;
}

/** The id of the file or diff tab that showed in a saved worktree, when it opened. */
function shownDocId(job: RestoreJob, byKey: ReadonlyMap<string, string>): string | null {
	const shown = job.panes?.shownDoc;
	return shown !== undefined && isDocRef(shown) ? byKey.get(refKey(shown)) ?? null : null;
}

/**
 * The kept file and diff tabs of the saved worktrees, opened as kept tabs
 * with new ids (`newId`), in the order their layout has them. A tab open
 * already in this run, as after another copy of the app handed its
 * sessions over, is that tab, not a second one. Unsaved edits were never
 * kept. A worktree shows the file or diff tab that showed, unless the
 * person chose what it shows already.
 */
export function restoredDocs(jobs: readonly RestoreJob[], state: DocsState, newId: () => string): DocsRestored {
	const at: Opening = { files: { ...state.files }, diffs: { ...state.diffs }, opened: [], newId };
	const shownDocs = { ...state.shownDocs };
	const ids = new Map<string, Map<string, string>>();
	for (const job of jobs) {
		const worktree = state.repositories.find(repository => repository.path === job.repository)?.worktrees.find(candidate => candidate.id === job.worktreeId);
		if (job.panes === undefined || worktree === undefined) continue;
		const byKey = openJobDocs(at, job, worktree);
		ids.set(job.worktreeId, byKey);
		const shownId = shownDocId(job, byKey);
		const chosen = Object.hasOwn(state.shownDocs, job.worktreeId) || Object.hasOwn(state.shownSessions, job.worktreeId);
		if (shownId !== null && !chosen) shownDocs[job.worktreeId] = shownId;
	}
	return {
		patch: { files: at.files, diffs: at.diffs, shownDocs },
		idOf: (worktree, doc) => ids.get(worktree)?.get(refKey(doc)) ?? null,
		opened: at.opened,
	};
}
