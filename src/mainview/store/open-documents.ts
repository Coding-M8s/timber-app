// Open documents (issue 1577): the file, diff, and commits' diff tabs, the files open in them, the tab each worktree
// shows, and the question about unsaved edits with the step it holds back. Unsaved text is never dropped unasked, and
// that rule is kept here: a new step that would drop it is added to `UnsavedFileStep` and `STEPS`. The one exception is
// Git's Discard (`discarded` in ./file-viewer.ts), which its own dialog asks about first. The Changes list and the
// editor's own state stay outside. The tab rule itself is in ./doc-tabs.ts.
import { type Comparison, sameFileChange } from "../../shared/file-changes";
import { diffFileToRead, diffMayHold, diffTabsOfFile, draftLostWith, hiddenFileAt, openFileAt, settleDiffFiles, withOwnTab } from "../diff-draft";
import { fileName, hasUnsavedEdits, settleTabs } from "../file-view-format";
import type { ListedFrom } from "../file-order";
import { type DocTabs, createDocTabs } from "./doc-tabs";
import type { createFileViewer } from "./file-viewer";
import { isOpenAlready, newFileView, reopened } from "./open-file";
import type { AppState, FilePlace, FileView } from "./state";
import type { AppStore } from "./store";

/** What would drop a file's unsaved edits, taken once they may go. It is plain data, held in the dialog. The last three drop those of a diff tab. */
export type UnsavedFileStep =
	| { kind: "close" }
	| { kind: "load" }
	| { kind: "close-diff"; tab: string }
	| { kind: "step"; by: 1 | -1 }
	| { kind: "compare"; compare: Comparison };

/** The store's own steps that a held-back step takes again. A step of another part of the store adds its action here. */
type StoreActions = Pick<AppStore, "closeDiff" | "stepChangedFile" | "compareChanges">;

/** What a held-back step can be taken with. */
type Resumes = StoreActions & Pick<OpenDocuments, "closeFile" | "loadFromDisk">;

interface Step<Then extends UnsavedFileStep> {
	/** What would drop the edits, as the question about them says it. */
	words(then: Then): string;
	/** Take the step, now that the edits may go. */
	resume(on: Resumes, file: string, then: Then): void;
}

/** Every step that asks first. */
const STEPS: { [Kind in UnsavedFileStep["kind"]]: Step<Extract<UnsavedFileStep, { kind: Kind }>> } = {
	close: { words: () => "Closing it", resume: (on, file) => on.closeFile(file) },
	load: { words: () => "Loading it from disk", resume: (on, file) => on.loadFromDisk(file) },
	"close-diff": { words: () => "Closing it", resume: (on, _file, then) => on.closeDiff(then.tab) },
	step: { words: then => (then.by === 1 ? "Opening the next file" : "Opening the previous file"), resume: (on, _file, then) => void on.stepChangedFile(then.by) },
	compare: { words: () => "Switching Compare with", resume: (on, _file, then) => void on.compareChanges(then.compare) },
};

/** The entry of `STEPS` for a step. */
const stepOf = (then: UnsavedFileStep) => STEPS[then.kind] as Step<UnsavedFileStep>;

/** The question about one file's unsaved edits, by what would drop them. */
export function describeUnsavedFileQuestion(path: string, then: UnsavedFileStep): { title: string; text: string } {
	return { title: `Save ${fileName(path)}?`, text: `${path} has edits that are not saved. ${stepOf(then).words(then)} drops them unless you save first.` };
}

/** What the store gives the module. `viewer` and `actions` are asked for when used, as the store makes both later. */
export interface OpenDocumentsHost {
	state(): AppState;
	update(patch: Partial<AppState>): void;
	/** The file tabs' reads and saves (see ./file-viewer.ts). */
	viewer(): Pick<ReturnType<typeof createFileViewer>, "save" | "load" | "discardEdits" | "changeDraft">;
	actions(): StoreActions;
}

/** A file to show in a file tab. `wanted` is the path that opens, or null when `path` does not open. */
export interface FileRequest {
	/** The worktree's identity. */
	worktree: string;
	repository: string;
	worktreePath: string;
	path: string;
	wanted: string | null;
	outside: boolean;
	place: FilePlace | null;
	from: ListedFrom | undefined;
	/** A double click: the tab is kept. */
	sticky: boolean;
	/** A tab that a step moves on. */
	into: string | undefined;
}

export interface OpenDocuments extends DocTabs {
	/**
	 * What brings the tabs, the open files, and the question into agreement after a change, or null when they agree:
	 * tabs leave with their worktree, a file that only diff tabs showed goes with the last of them (or gets a tab of
	 * its own for its unsaved edits), and a question about a file that is gone closes.
	 */
	settle(): Partial<AppState> | null;
	/** The tab that shows a file, and whether the file must be read now. */
	showingFile(request: FileRequest): { id: string; patch: Partial<AppState>; read: boolean };
	/** The file behind the diff that shows, opened to be edited there (issue 1213), when it is not open yet. */
	openingDiffFile(): { id: string; patch: Partial<AppState> } | null;
	/** A preview tab becomes a normal one: double-clicked, edited, or dragged to another pane. */
	keepTab(id: string): void;
	/** Whether a file tab stays on its file when stepped from: it has unsaved edits, or a save under way. */
	staysOnFile(view: FileView): boolean;
	closeFile(id: string): void;
	loadFromDisk(id: string): void;
	/** The text typed in a file tab, or in its diff. */
	changeDraft(id: string, text: string): void;
	discardEdits(id: string): void;
	/** Whether diff tabs may close, or move to another file: asks first when the last tab with a file's unsaved edits is among them. */
	mayLeaveDiffs(tabs: readonly string[], then: UnsavedFileStep): boolean;
	/** What closing every diff tab of a worktree changes, as another comparison is read: their diffs are of the old list. */
	closedDiffs(worktreeId: string): Partial<AppState>;
	/**
	 * The diff tabs with one showing only what is staged, or both again. Null when nothing changes, or while its file
	 * holds unsaved edits, which would be out of sight.
	 */
	stagedOnlyDiffs(id: string, only: boolean): AppState["diffs"] | null;
	/** Answer the question about unsaved edits: save then go on, discard then go on, or keep editing. */
	answerUnsavedFile(answer: "save" | "discard" | "keep"): Promise<void>;
}

export function createOpenDocuments(host: OpenDocumentsHost): OpenDocuments {
	const tabs = createDocTabs(() => host.state());
	const { newId, shown, showing, closed } = tabs;

	function settle(): Partial<AppState> | null {
		const state = host.state();
		const listed = settleTabs(state);
		const now = listed ? { ...state, ...listed } : state;
		const files = settleDiffFiles(now.files, now.diffs);
		const patch: Partial<AppState> = { ...listed, ...(files ? { files } : {}), ...closedQuestion(now.dialog, files ?? now.files) };
		return Object.keys(patch).length === 0 ? null : patch;
	}

	/** The question about a file that is gone closes: nothing is left to ask, and no other dialog could open over it. */
	function closedQuestion(dialog: AppState["dialog"], files: AppState["files"]): Partial<AppState> {
		return dialog?.kind === "unsaved-file" && files[dialog.file] === undefined ? { dialog: null } : {};
	}

	function showingFile({ worktree, repository, worktreePath, path, wanted, outside, place, from, sticky, into }: FileRequest): { id: string; patch: Partial<AppState>; read: boolean } {
		// Open in its diff already: that view gets the tab, so its unsaved edits and undo history are one.
		const inDiff = !outside && wanted !== null ? hiddenFileAt(host.state().files, worktree, wanted) : null;
		const { id, open, patch } = showing("files", {
			worktree,
			adopt: inDiff ?? undefined,
			// The file open already: its tab shows as it is, edits and all, without reading it again. A place to go to moves the caret there.
			same: candidate => isOpenAlready(candidate, wanted, outside, worktreePath),
			sticky,
			into,
			tab: ({ id, preview }, open) => {
				if (inDiff !== null) return { ...withOwnTab(inDiff, preview && !hasUnsavedEdits(inDiff)), ...reopened(inDiff, place), from };
				if (!open) return newFileView({ id, worktree, preview, repository, worktreePath, path, wanted, outside, place, from });
				const { goTo, mode } = reopened(open, place);
				// Opened from no list, the tab keeps the one it has.
				const list = from ?? open.from;
				return goTo !== open.goTo || mode !== open.mode || preview !== open.preview || list !== open.from ? { ...open, goTo, mode, preview, from: list } : open;
			},
		});
		return { id, patch, read: !open && inDiff === null && wanted !== null };
	}

	function openingDiffFile(): { id: string; patch: Partial<AppState> } | null {
		const state = host.state();
		const file = diffFileToRead(state);
		const changes = state.changes;
		if (file === null || changes === null) return null;
		const worktree = state.repositories.find(repository => repository.path === changes.repository)?.worktrees.find(candidate => candidate.id === changes.worktree);
		if (!worktree) return null;
		const id = newId();
		const view = newFileView({ id, worktree: changes.worktree, preview: false, repository: changes.repository, worktreePath: worktree.path, path: file.path, wanted: file.path, outside: false, place: null });
		return { id, patch: { files: { ...state.files, [id]: { ...view, diffOnly: true } } } };
	}

	/**
	 * Whether a step that would drop a file tab's draft may go ahead now.
	 * With unsaved edits it may not: the tab shows, and the person is
	 * asked, unless another dialog is open, when the step is just not taken.
	 */
	function mayDropDraft(id: string, then: UnsavedFileStep): boolean {
		const view = host.state().files[id];
		if (!view || !hasUnsavedEdits(view)) return true;
		if (host.state().dialog === null) host.update({ ...shown(view.worktree, tabOfFile(view)), dialog: { kind: "unsaved-file", file: id, then } });
		return false;
	}

	/** The tab that shows an open file: its own, or while it has none, a diff tab of it, the shown one first. */
	function tabOfFile(view: FileView): string {
		if (view.diffOnly !== true) return view.id;
		const { diffs, shownDocs } = host.state();
		const showingIt = diffTabsOfFile(diffs, view).map(tab => tab.id);
		return showingIt.find(tab => tab === shownDocs[view.worktree]) ?? showingIt[0] ?? view.id;
	}

	function mayLeaveDiffs(leaving: readonly string[], then: UnsavedFileStep): boolean {
		const lost = draftLostWith(host.state(), leaving);
		return lost === null || mayDropDraft(lost.id, then);
	}

	function keepTab(id: string): void {
		const patch = tabs.kept(id);
		if (patch) host.update(patch);
	}

	function closeFile(id: string): void {
		const state = host.state();
		const view = state.files[id];
		if (!view) return;
		// A diff tab of the file still shows it: it keeps the unsaved edits, so nothing is dropped.
		if (view.diffOnly !== true && diffMayHold(state, view)) {
			const { files, ...rest } = closed(id);
			host.update({ ...rest, files: { ...files, [id]: { ...view, preview: false, diffOnly: true } } });
			return;
		}
		if (!mayDropDraft(id, { kind: "close" })) return;
		host.update(closed(id));
	}

	function loadFromDisk(id: string): void {
		const view = host.state().files[id];
		if (!view || view.saving || !mayDropDraft(id, { kind: "load" })) return;
		host.viewer().load(id);
	}

	/** A preview tab that now holds unsaved edits becomes a normal one, so no open replaces it. */
	function changeDraft(id: string, text: string): void {
		host.viewer().changeDraft(id, text);
		const view = host.state().files[id];
		if (!view || !hasUnsavedEdits(view)) return;
		if (view.preview) keepTab(id);
		// The same for the diff tabs it can be edited in.
		for (const tab of diffTabsOfFile(host.state().diffs, view)) if (tab.preview) keepTab(tab.id);
	}

	/** Drop the draft of an open file. A diff tab that stayed only for it, its file no longer listed, closes. */
	function discardEdits(id: string): void {
		const view = host.state().files[id];
		host.viewer().discardEdits(id);
		if (view) closeUnlistedDiffs(view);
	}

	/** Close the diff tabs of a file with nothing unsaved that the list, as read, no longer has. */
	function closeUnlistedDiffs(view: FileView): void {
		const { changes, diffs } = host.state();
		const listed = changes?.worktree === view.worktree ? changes.files ?? null : null;
		if (listed === null) return;
		const gone = diffTabsOfFile(diffs, view).filter(tab => !listed.some(file => sameFileChange(file, tab.file)));
		if (gone.length > 0) host.update(closed(...gone.map(tab => tab.id)));
	}

	function closedDiffs(worktreeId: string): Partial<AppState> {
		return closed(...Object.values(host.state().diffs).filter(tab => tab.worktree === worktreeId).map(tab => tab.id));
	}

	function stagedOnlyDiffs(id: string, only: boolean): AppState["diffs"] | null {
		const { diffs, files } = host.state();
		const tab = diffs[id];
		if (!tab || (tab.stagedOnly === true) === only) return null;
		const file = openFileAt(files, tab.worktree, tab.file.path);
		if (file !== null && hasUnsavedEdits(file)) return null;
		const { stagedOnly: _was, ...rest } = tab;
		return { ...diffs, [id]: only ? { ...rest, stagedOnly: true as const } : rest };
	}

	async function answerUnsavedFile(answer: "save" | "discard" | "keep"): Promise<void> {
		const dialog = host.state().dialog;
		if (dialog?.kind !== "unsaved-file") return;
		const { file, then } = dialog;
		// Only the question answered closes, not one asked since.
		const close = () => {
			if (host.state().dialog === dialog) host.update({ dialog: null });
		};
		if (answer === "keep") return close();
		if (answer === "save") {
			// The question stays while saving. When the save did not write, it closes and the reason shows in a file tab.
			if (!await host.viewer().save(file)) return close();
		} else {
			discardEdits(file);
		}
		// The step is taken also when settling closed the question meanwhile, as when its file went with its last diff tab.
		close();
		stepOf(then).resume({ ...host.actions(), closeFile, loadFromDisk }, file, then);
	}

	return {
		newId,
		shown,
		showing,
		kept: tabs.kept,
		closed,
		settle,
		showingFile,
		openingDiffFile,
		keepTab,
		staysOnFile: view => view.saving || hasUnsavedEdits(view),
		closeFile,
		loadFromDisk,
		changeDraft,
		discardEdits,
		mayLeaveDiffs,
		closedDiffs,
		stagedOnlyDiffs,
		answerUnsavedFile,
	};
}
