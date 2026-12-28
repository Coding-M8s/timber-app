// File and diff tabs in a worktree's Workspace panes (issue 746): their chips in a pane's strip, and their panes.
import { useId, useState } from "react";
import type { Repository, Worktree } from "../../shared/model";
import type { FileOpensIn } from "../../shared/preferences";
import { diffTabLabel, diffTabTitle } from "../changes-panel-format";
import { commitDiffTabTitle } from "../commit-graph-format";
import { openFileAt } from "../diff-draft";
import { fileTabLabel, fileTabTitle, hasUnsavedEdits } from "../file-view-format";
import { iconFor } from "../file-icons";
import { useAppState, useStore } from "../store/react";
import { type AppState, type DiffTab as DiffTabState, type DocTab, docId } from "../store/state";
import type { AppStore } from "../store/store";
import { sessionChipId } from "../terminal-format";
import { middleClickCloses, onChipKey } from "./chip-events";
import { currentAppearance } from "../theme-apply";
import { beginDrag } from "../tiling/drag";
import { isPinned, tabClick } from "../tiling/layout-state";
import { tabMenuItems } from "../tiling/menus";
import { CommitDiffTab } from "./CommitDiffTab";
import { DiffTab } from "./DiffTab";
import { FileIcon } from "./FileIcon";
import { FileViewer } from "./FileViewer";
import { WorktreeMenu } from "./WorktreeMenu";

/** Closes a file or diff tab. A file with unsaved edits asks first (Save, Discard, Keep editing). */
export function closeDoc(store: AppStore, doc: DocTab): void {
	if (doc.kind === "file") store.closeFile(doc.view.id);
	else if (doc.kind === "commit") store.closeCommitDiff(doc.diff.id);
	else store.closeDiff(doc.diff.id);
}

/** What a file or diff tab's chip says: its name, whether it is a preview, unsaved, and its tooltip. A diff the file is edited in is unsaved with it. */
export function docChipLook(doc: DocTab, files: AppState["files"]): { name: string; title: string; preview: boolean; unsaved: boolean; diff: boolean } {
	if (doc.kind === "file") {
		const { view } = doc;
		return { name: fileTabLabel(view), title: fileTabTitle(view), preview: view.preview, unsaved: hasUnsavedEdits(view), diff: false };
	}
	if (doc.kind === "commit") return { name: diffTabLabel(doc.diff.file), title: commitDiffTabTitle(doc.diff), preview: doc.diff.preview, unsaved: false, diff: true };
	return { name: diffTabLabel(doc.diff.file), title: diffTabTitle(doc.diff.file), preview: doc.diff.preview, unsaved: doc.diff.file.area !== "base" && diffUnsaved(files, doc.diff), diff: true };
}

function diffUnsaved(files: AppState["files"], tab: DiffTabState): boolean {
	const view = openFileAt(files, tab.worktree, tab.file.path);
	return view !== null && hasUnsavedEdits(view);
}

/** What a preview's tooltip says of it: the next single click replaces it, unless each file opens in a tab of its own (issue 910). */
const PREVIEW_TITLE: Readonly<Record<FileOpensIn, string>> = {
	preview: ". Preview: the next file opened with one click replaces it. Double-click to keep it",
	tab: ". Preview. Double-click to keep it",
};

/** The tooltip of a doc chip: its own, then what a preview is, and the keys. */
export function chipTitle(look: ReturnType<typeof docChipLook>, opensIn: FileOpensIn): string {
	const preview = look.preview ? PREVIEW_TITLE[opensIn] : "";
	return `${look.title}${preview}. Delete closes.`;
}

/** The menu of a doc chip: the tiling entries, without Rename, whose name is the file's. */
function docMenuItems(id: string) {
	return tabMenuItems(id).filter(item => item.id !== "tiling:rename");
}

/**
 * The chip of a file or diff tab in a pane's strip. A preview tab's name is
 * in italics; a double click on it keeps it. A file with unsaved edits has
 * a dot after its name. It drags, splits, pins, and closes as a session's
 * chip does; a middle click or Delete closes it.
 */
export function DocChip({ doc, selected, ids, onMenu }: { doc: DocTab; selected: boolean; ids: readonly string[]; onMenu: (name: string) => void }) {
	const store = useStore();
	const id = docId(doc);
	const state = useAppState();
	const look = docChipLook(doc, state.files);
	const opensIn = state.preferences.fileOpensIn;
	const descriptionId = useId();
	const [menuAt, setMenuAt] = useState<{ left: number; top: number } | null>(null);
	const close = () => closeDoc(store, doc);
	const path = doc.kind === "file" ? doc.view.path : doc.diff.file.path;
	return (
		<span
			className={`session-chip doc-chip${selected ? " selected" : ""}${look.preview ? " preview" : ""}`}
			role="presentation"
			data-chip={id}
			{...middleClickCloses(close)}
			onContextMenu={event => {
				event.preventDefault();
				setMenuAt({ left: event.clientX, top: event.clientY });
			}}
		>
			<button
				type="button"
				role="tab"
				id={sessionChipId(id)}
				className="session-chip-tab"
				aria-selected={selected}
				aria-describedby={descriptionId}
				aria-keyshortcuts="Delete"
				tabIndex={selected ? 0 : -1}
				title={menuAt === null ? chipTitle(look, opensIn) : undefined}
				// A press activates on pointer up, unless it became a drag.
				onPointerDown={event => beginDrag(event, id, look.name, () => tabClick(id))}
				onClick={event => {
					// The pointer already acted on release; a click from the keyboard (no pointer) acts here.
					if (event.detail === 0) tabClick(id);
				}}
				onDoubleClick={() => store.keepTab(id)}
				onKeyDown={event => onChipKey(event, store, id, ids, close)}
			>
				{look.diff
					? <span className="tab-kind" aria-hidden="true">diff</span>
					: <FileIcon className="session-kind doc-icon" icon={iconFor(look.name, "file", false, currentAppearance())} />}
				<span className="session-name">{look.diff && <span className="visually-hidden">Diff of </span>}{look.name}</span>
				{look.unsaved && (
					<>
						<span className="tab-unsaved" aria-hidden="true">●</span>
						<span className="visually-hidden"> (unsaved)</span>
					</>
				)}
				{isPinned(id) && <span className="session-exit" title="Pinned">📌</span>}
				<span id={descriptionId} hidden>{`${look.preview ? "Preview tab. " : ""}${path}`}</span>
			</button>
			<button type="button" className="session-chip-close" tabIndex={-1} aria-label={`Close ${look.name}`} title={`Close ${path}`} onClick={close}>
				<span aria-hidden="true">×</span>
			</button>
			{menuAt !== null && (
				<WorktreeMenu
					label={`Actions for ${look.name}`}
					items={docMenuItems(id)}
					at={menuAt}
					onClose={backToChip => {
						setMenuAt(null);
						if (backToChip) document.getElementById(sessionChipId(id))?.focus();
					}}
					onChoose={choice => {
						if (choice.startsWith("tiling:")) onMenu(choice.slice("tiling:".length));
					}}
				/>
			)}
		</span>
	);
}

/** The pane of a file or diff tab: its file viewer, or its diff. `data-doc` is how the tiling finds it for the keyboard. */
export function DocPane({ doc, repository, worktree }: { doc: DocTab; repository: Repository; worktree: Worktree }) {
	const id = docId(doc);
	return (
		<section className="doc-pane" data-doc={id} role="tabpanel" aria-labelledby={sessionChipId(id)}>
			{doc.kind === "file"
				// A preview tab that shows another file is a new viewer, from that file.
				? <FileViewer key={`${id} ${doc.view.path}`} repository={repository.path} worktree={worktree} view={doc.view} />
				: doc.kind === "commit"
					? <CommitDiffTab key={id} repository={repository} worktree={worktree} tab={doc.diff} />
					: <DiffTab key={id} repository={repository} worktree={worktree} tab={doc.diff} />}
		</section>
	);
}
