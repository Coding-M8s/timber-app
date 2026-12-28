// The file and diff tabs of the worktrees' panes (issues 746, 1401): which tab shows a document, keeping and closing
// tabs, and what a worktree shows afterwards. The three tab maps change together here. Pure but for the id counter and
// the panes' layouts, read through ./panes.ts: every change comes back as a patch for the store to apply.
import { sameFileChange } from "../../shared/file-changes";
import { holdsDraft } from "../diff-draft";
import { hasUnsavedEdits } from "../file-view-format";
import { focusedTabs, shownAfterClose, visibleTabs } from "./panes";
import { type AppState, type DiffTab, type DocTab, chipId, chipsOf, docById, docId, docsOf, selectionFor } from "./state";

/** The state's three maps of tabs, by id. */
export type DocMap = "files" | "diffs" | "commitDiffs";
type TabIn<Map extends DocMap> = AppState[Map][string];

/** A document to show in a tab of one kind. */
export interface DocRequest<Map extends DocMap> {
	/** The worktree's identity. */
	worktree: string;
	/** Whether a tab of the worktree shows this document already. */
	same(tab: TabIn<Map>): boolean;
	/** A double click: the tab is kept. */
	sticky: boolean;
	/** A tab of this kind that a step moves on. It stays kept or a preview, as it was. */
	into?: string | undefined;
	/** A document held without a tab, as a file edited in its diff: it gets the tab under its own id, in place of the one used otherwise. */
	adopt?: TabIn<Map> | undefined;
	/** The tab as it shows the document. `open` is the tab that shows it already; returning it unchanged changes no map. */
	tab(place: { id: string; preview: boolean }, open: TabIn<Map> | undefined): TabIn<Map>;
}

export interface DocTabs {
	/** An id for a new tab (`doc-1`, `doc-2`): the number is the order they opened in. */
	newId(): string;
	/** What shows a tab of a worktree: the worktree selected, its Workspace tab, and the tab as the one shown there. */
	shown(worktreeId: string, id: string): Partial<AppState>;
	/**
	 * Show a document in a tab: the one that shows it already, else `into`,
	 * else the preview tab a single click replaces (never one with unsaved
	 * edits or one saving), else a new one. A double
	 * click, or the setting Opening a file set to a new tab (issue 910), keeps
	 * the tab, but not one stepped into. A kept tab stays kept. `open` is the
	 * tab that showed the document before, if one did.
	 */
	showing<Map extends DocMap>(map: Map, request: DocRequest<Map>): { id: string; open: TabIn<Map> | undefined; patch: Partial<AppState> };
	/** What makes a preview tab a normal one (double-clicked, edited, or dragged to another pane), or null for any other. */
	kept(id: string): Partial<AppState> | null;
	/** What closing tabs changes (see `closedDocsIn`). */
	closed(...ids: string[]): Partial<AppState>;
}

export function createDocTabs(state: () => AppState): DocTabs {
	let count = 0;
	const newId = () => `doc-${++count}`;

	function shown(worktreeId: string, id: string): Partial<AppState> {
		const selection = selectionFor(state().repositories, worktreeId);
		return { ...(selection ? { selection, main: null } : {}), tab: "workspace", shownDocs: { ...state().shownDocs, [worktreeId]: id } };
	}

	/**
	 * The preview tab a single-click open replaces: the one of the pane that
	 * last had the keyboard, the shown one first, never one with unsaved
	 * edits. Null when that pane has none.
	 */
	function previewToReplace(worktreeId: string): string | null {
		const tabs = focusedTabs(worktreeId, docsOf(state(), worktreeId).map(docId));
		const current = state().shownDocs[worktreeId];
		const order = current !== undefined && tabs.includes(current) ? [current, ...tabs.filter(tab => tab !== current)] : tabs;
		return order.find(id => replaceable(docById(state(), id), state().files)) ?? null;
	}

	/** The rule `showing` follows: the tab to use, whether it is a preview, and the tab that showed the document before. */
	function pick<Map extends DocMap>(tabs: Readonly<Record<string, TabIn<Map>>>, { worktree, same, sticky, into, adopt }: DocRequest<Map>): { id: string; replaced: string | null; preview: boolean; open: TabIn<Map> | undefined } {
		// Files are searched in the order they opened. No two diff or commit tabs show the same file, so order does not matter there.
		const open = docsOf(state(), worktree).map(docId).flatMap(id => tabs[id] ?? []).find(same);
		const stepsInto = into !== undefined && tabs[into] !== undefined;
		const keep = sticky || (!stepsInto && state().preferences.fileOpensIn === "tab");
		const replaced = open?.id ?? (stepsInto ? into : null) ?? (keep ? null : previewToReplace(worktree));
		const id = adopt?.id ?? replaced ?? newId();
		return { id, replaced, preview: !(keep || (open ?? tabs[replaced ?? id])?.preview === false), open };
	}

	function showing<Map extends DocMap>(map: Map, request: DocRequest<Map>): { id: string; open: TabIn<Map> | undefined; patch: Partial<AppState> } {
		const tabs = state()[map] as Readonly<Record<string, TabIn<Map>>>;
		const { id, replaced, preview, open } = pick(tabs, request);
		const now = request.tab({ id, preview }, open);
		const patch = shown(request.worktree, id);
		if (now === tabs[id]) return { id, open, patch };
		// The tab keeps its place in its own map: the Changes view reads the first diff tab in sight.
		const rest = replaced === null || replaced === id ? state() : withoutDocIn(state(), replaced);
		return { id, open, patch: { ...patch, ...withoutDocIn(rest, id), [map]: { ...(rest === state() ? tabs : rest[map]), [id]: now } } };
	}

	function kept(id: string): Partial<AppState> | null {
		const view = state().files[id];
		if (view?.preview) return { files: { ...state().files, [id]: { ...view, preview: false } } };
		const diff = state().diffs[id];
		if (diff?.preview) return { diffs: { ...state().diffs, [id]: { ...diff, preview: false } } };
		const commit = state().commitDiffs[id];
		return commit?.preview ? { commitDiffs: { ...state().commitDiffs, [id]: { ...commit, preview: false } } } : null;
	}

	return { newId, shown, showing, kept, closed: (...ids) => closedDocsIn(state(), ids) };
}

/** Whether a single-click open may put another document in this tab. */
function replaceable(doc: DocTab | null, files: AppState["files"]): boolean {
	if (doc === null || (doc.kind === "diff" && holdsDraft(files, doc.diff))) return false;
	return doc.kind === "file" ? doc.view.preview && !doc.view.saving && !hasUnsavedEdits(doc.view) : doc.diff.preview;
}

/** The file and diff tabs without `id`, each the same object when it did not hold it. */
function withoutDocIn(from: Pick<AppState, "files" | "diffs" | "commitDiffs">, id: string): Pick<AppState, "files" | "diffs" | "commitDiffs"> {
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
function closedDocsIn(from: AppState, ids: readonly string[]): Partial<AppState> {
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
