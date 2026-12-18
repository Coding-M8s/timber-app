// What closing a file or diff tab of a worktree's panes changes (issue 746). Pure but for the panes' layouts, read
// through ./panes.ts.
import { sameFileChange } from "../../shared/file-changes";
import { shownAfterClose, visibleTabs } from "./panes";
import { type AppState, type DiffTab, chipId, chipsOf, docById, docId, docsOf } from "./state";

/** The file and diff tabs without `id`, each the same object when it did not hold it. */
export function withoutDocIn(from: Pick<AppState, "files" | "diffs" | "commitDiffs">, id: string): Pick<AppState, "files" | "diffs" | "commitDiffs"> {
	const { [id]: _file, ...files } = from.files;
	const { [id]: _diff, ...diffs } = from.diffs;
	const { [id]: _commit, ...commitDiffs } = from.commitDiffs;
	return { files: id in from.files ? files : from.files, diffs: id in from.diffs ? diffs : from.diffs, commitDiffs: id in from.commitDiffs ? commitDiffs : from.commitDiffs };
}

/** Whether the review note on its way into view is in a diff tab's file. */
function noteInDiff(from: Pick<AppState, "noteInView" | "reviews">, tab: DiffTab): boolean {
	const inView = from.noteInView;
	if (inView === null || inView.worktree !== tab.worktree) return false;
	const note = from.reviews[inView.worktree]?.find(candidate => candidate.id === inView.id);
	return note === undefined || sameFileChange(note.file, tab.file);
}

/**
 * The tab a worktree shows once its shown tab, `shown`, closes with `gone`:
 * the tab of its pane used before it; else, when that pane is left with
 * nothing, a file or diff tab another pane shows, then the chosen chip when
 * the worktree has sessions, then its newest open tab; else nothing, and its
 * chip shows.
 */
function nextShown(from: AppState, rest: Pick<AppState, "files" | "diffs" | "commitDiffs">, worktreeId: string, shown: string, gone: readonly string[]): string | null {
	const after = shownAfterClose(worktreeId, shown, gone);
	if (after !== null) return after;
	const left = docsOf(rest, worktreeId).map(docId);
	const seen = visibleTabs(worktreeId).find(id => left.includes(id));
	if (seen !== undefined) return seen;
	return chipsOf(from, worktreeId).length > 0 ? null : left.at(-1) ?? null;
}

/**
 * What closing file or diff tabs changes: they go, and where one showed, the
 * tab `nextShown` picks shows, a file or diff through `shownDocs` and a
 * session through `shownSessions`. Closing several at once picks past all of
 * them, as the panes' layout is not changed between them. A review note on
 * its way into view in a closed diff is let go.
 */
export function closedDocsIn(from: AppState, ids: readonly string[]): Partial<AppState> {
	const docs = ids.flatMap(id => docById(from, id) ?? []);
	if (docs.length === 0) return {};
	let rest: Pick<AppState, "files" | "diffs" | "commitDiffs"> = from;
	for (const doc of docs) rest = withoutDocIn(rest, docId(doc));
	const noteGone = docs.some(doc => doc.kind === "diff" && noteInDiff(from, doc.diff)) ? { noteInView: null } : {};
	let shown: Pick<AppState, "shownDocs" | "shownSessions"> = from;
	for (const worktreeId of new Set(docs.map(doc => (doc.kind === "file" ? doc.view.worktree : doc.diff.worktree)))) shown = shownAfter(from, rest, worktreeId, ids, shown);
	return { ...rest, ...noteGone, shownDocs: shown.shownDocs, ...(shown.shownSessions === from.shownSessions ? {} : { shownSessions: shown.shownSessions }) };
}

/** What a worktree shows once `ids` close, from `now`: unchanged unless its shown tab is one of them. */
function shownAfter(from: AppState, rest: Pick<AppState, "files" | "diffs" | "commitDiffs">, worktreeId: string, ids: readonly string[], now: Pick<AppState, "shownDocs" | "shownSessions">): Pick<AppState, "shownDocs" | "shownSessions"> {
	const shown = from.shownDocs[worktreeId];
	if (shown === undefined || !ids.includes(shown)) return now;
	const after = nextShown(from, rest, worktreeId, shown, ids);
	const { [worktreeId]: _shown, ...shownDocs } = now.shownDocs;
	if (after !== null && docById(rest, after) !== null) return { shownDocs: { ...shownDocs, [worktreeId]: after }, shownSessions: now.shownSessions };
	const chip = after !== null && chipsOf(from, worktreeId).some(candidate => chipId(candidate) === after);
	return { shownDocs, shownSessions: chip ? { ...now.shownSessions, [worktreeId]: after } : now.shownSessions };
}

/** What closing one file or diff tab changes (see `closedDocsIn`). */
export const closedDocIn = (from: AppState, id: string): Partial<AppState> => closedDocsIn(from, [id]);
