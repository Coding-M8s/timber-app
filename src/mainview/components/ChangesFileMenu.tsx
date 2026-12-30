import { type ReactNode, useState } from "react";
import type { FileChange, FileChangeTarget } from "../../shared/file-changes";
import { fileKey } from "../changes-format";
import { NO_SELECTION, describeSelection, selectFile, settleSelection } from "../changes-selection";
import { type OpenRowMenu, openRowMenu } from "../worktree-menu-format";
import { type AppState, type ChangesView, writesWait } from "../store/state";
import type { AppStore } from "../store/store";
import { type FileMenuId, fileMenu } from "./changes-file-menu-parts";
import { underBox } from "./ChopsPanel";
import { WorktreeMenu } from "./WorktreeMenu";

/** Files as a request names them. */
const targets = (files: readonly FileChange[]): FileChangeTarget[] => files.map(({ area, path, previousPath }) => ({ area, path, previousPath }));

/** Stage, unstage, or mark resolved: nothing while another write runs. */
export function writeFiles(store: AppStore, view: ChangesView, action: "stage" | "unstage", files: readonly FileChange[]): void {
	if (writesWait(store.getState(), view) || files.length === 0) return;
	void store.writeIndex(action, files);
}

/** Ask before discarding `files`: nothing while another write runs. */
export function askDiscard(store: AppStore, view: ChangesView, files: readonly FileChange[]): void {
	if (writesWait(store.getState(), view) || files.length === 0) return;
	store.openDialog({ kind: "discard-files", repository: view.repository, worktree: view.worktree, files: targets(files) });
}

/** Open the Stash dialog for `files`: nothing while another write runs. */
export function askStash(store: AppStore, view: ChangesView, files: readonly FileChange[]): void {
	if (writesWait(store.getState(), view) || files.length === 0) return;
	store.openDialog({ kind: "stash-files", repository: view.repository, worktree: view.worktree, files: targets(files) });
}

/**
 * The files selected in a worktree's Changes list (../changes-selection.ts).
 * Kept over the list, which goes while the filter matches nothing. Only
 * Uncommitted has a selection: Base has nothing to do to its files.
 */
export function useFileSelection(view: ChangesView | null, shown: readonly FileChange[] | null) {
	const [kept, setKept] = useState(NO_SELECTION);
	const listed = view?.files == null ? null : view.compared === "uncommitted" ? view.files.map(fileKey) : [];
	const now = settleSelection(kept, listed, view?.selected ? fileKey(view.selected) : null);
	// Set while rendering, as React allows for state that follows props.
	if (now !== kept) setKept(now);
	/** The selected files, only those the filter shows: a hidden one is never acted on. */
	const files = (shown ?? []).filter(file => now.keys.includes(fileKey(file)));
	return {
		files,
		spoken: describeSelection(files.length),
		has: (file: FileChange) => (files.length === 0 ? null : now.keys.includes(fileKey(file))),
		select: (order: readonly FileChange[], file: FileChange, by: "toggle" | "range") => setKept(selectFile(now, order.map(fileKey), fileKey(file), by)),
		/** Shift with a moving key, from the file the keyboard is on to the one it goes to. */
		extend: (order: readonly FileChange[], from: FileChange, to: FileChange) => setKept(selectFile({ ...now, anchor: now.anchor ?? fileKey(from) }, order.map(fileKey), fileKey(to), "range")),
		all: (order: readonly FileChange[]) => setKept({ ...now, keys: order.map(fileKey) }),
		/** No file is selected any more, and the next range starts at `anchor`. */
		clear: (anchor: FileChange | null = null) => setKept({ ...now, keys: [], anchor: anchor === null ? null : fileKey(anchor) }),
		/** The keyboard moved without selecting: the next range starts there. */
		moved: (file: FileChange) => setKept({ ...now, anchor: fileKey(file) }),
	};
}

export type FileSelecting = ReturnType<typeof useFileSelection>;

interface MenuOf {
	/** The file's key, which tells the menus apart. */
	name: string;
	button: HTMLElement;
	files: readonly FileChange[];
}

/** Do what an entry of the files' menu says. */
export function chooseFromFileMenu(store: AppStore, view: ChangesView, files: readonly FileChange[], id: FileMenuId, clear: () => void): void {
	const { stage, unstage, resolve, stash, discard } = fileMenu(files, view).actions;
	switch (id) {
		case "open": return void store.selectChangedFile(files[0]!);
		case "stage": return writeFiles(store, view, "stage", stage);
		case "resolve": return writeFiles(store, view, "stage", resolve);
		case "unstage": return writeFiles(store, view, "unstage", unstage);
		case "stash": return askStash(store, view, stash);
		case "discard": return askDiscard(store, view, discard);
		case "clear": return clear();
	}
}

/** The menu of a file or of the selected ones, drawn beside the panel's body, so the list does not cut it. */
export function useFileMenu(store: AppStore, view: AppState["changes"], selection: Pick<FileSelecting, "clear">) {
	const [open, setOpen] = useState<OpenRowMenu<MenuOf> | null>(null);
	const show = (of: MenuOf, at: OpenRowMenu<MenuOf>["at"] | null) => setOpen(now => openRowMenu(now, of, at, underBox(of.button.getBoundingClientRect())));
	const look = open === null || view === null ? null : fileMenu(open.row.files, view);
	const menu: ReactNode = open !== null && view !== null && look !== null && (
		<WorktreeMenu
			label={look.label}
			items={look.items}
			at={open.at}
			onClose={focusBack => {
				setOpen(null);
				if (focusBack) open.row.button.focus();
			}}
			onChoose={id => chooseFromFileMenu(store, view, open.row.files, id, selection.clear)}
		/>
	);
	return { show, menu };
}

export type FileMenu = ReturnType<typeof useFileMenu>;
