import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useState } from "react";
import type { Worktree } from "../../shared/model";
import type { WorktreeFilesResult } from "../../shared/worktree-file-list";
import { iconFor } from "../file-icons";
import { nameOrder } from "../file-order";
import { MAX_FILTERED_FILES, describeNoFilteredFiles, filteredFileRows } from "../files-panel-format";
import { worktreeLabel } from "../format";
import { filteredListKey } from "../side-panel-format";
import type { currentAppearance } from "../theme-apply";
import { useStore } from "../store/react";
import type { AppStore } from "../store/store";
import { FileIcon } from "./FileIcon";
import { treeIndent } from "./files-panel-parts";
import { PanelEmpty, PanelError, PanelLoading } from "./SidePanelStates";

/*
 * Filter files (issue 757): the files of the selected worktree whose name
 * holds the text, with their folders open, read from the same list quick
 * open uses, since the tree reads a folder only as it opens. Read once per
 * worktree while the filter has text, and again with Retry.
 */

/** The filter's text and the worktree's file list it is matched against. */
export interface FileFilter {
	text: string;
	setText: (text: string) => void;
	listing: WorktreeFilesResult | null;
	retry: () => void;
}

export function useFileFilter(store: AppStore, worktreeId: string | null): FileFilter {
	const [text, setText] = useState("");
	const [listing, setListing] = useState<WorktreeFilesResult | null>(null);
	const [attempt, setAttempt] = useState(0);
	const active = text.trim() !== "" && worktreeId !== null;
	// Another worktree: its own list and an empty filter.
	useEffect(() => {
		setText("");
		setListing(null);
	}, [worktreeId]);
	useEffect(() => {
		if (!active || worktreeId === null) return;
		let current = true;
		void store.listWorktreeFiles(worktreeId).then(result => {
			if (current) setListing(result);
		});
		return () => {
			current = false;
		};
	}, [store, worktreeId, active, attempt]);
	return {
		text,
		setText: next => {
			setText(next);
			if (next.trim() === "") setListing(null);
		},
		listing,
		retry: () => {
			setListing(null);
			setAttempt(value => value + 1);
		},
	};
}

/** Up, Down, Home, and End move through the rows; Enter opens a file. */
function onListKey(event: ReactKeyboardEvent<HTMLUListElement>, open: (path: string) => void) {
	const rows = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-filtered-row]")];
	const at = rows.indexOf(document.activeElement as HTMLElement);
	const action = filteredListKey(event.key, at, rows.length, rows[at]?.dataset.folder === "true");
	if (action === null) return;
	event.preventDefault();
	if (action.kind === "open") open(rows[at]!.dataset.filteredRow!);
	else rows[action.to]!.focus();
}

/** The matching files in place of the tree. */
export function FilteredFiles({ filter, worktree, openPath, appearance }: { filter: FileFilter; worktree: Worktree; openPath: string | null; appearance: ReturnType<typeof currentAppearance> }) {
	const store = useStore();
	const { listing } = filter;
	if (listing === null) return <PanelLoading label="Reading the files" />;
	if (listing.outcome !== "listed") return <PanelError title="Could not list the files" detail={listing.message} onRetry={filter.retry} />;
	const { rows, more } = filteredFileRows(listing.files, filter.text);
	const name = worktreeLabel(worktree);
	if (rows.length === 0) return <PanelEmpty icon="search" title="No files match" text={describeNoFilteredFiles(name, filter.text)} />;
	const order = nameOrder(rows.filter(row => !row.folder));
	const open = (path: string) => store.openFile(worktree.id, path, undefined, undefined, { from: { order, path } });
	const first = rows.find(row => !row.folder)?.path;
	return (
		<>
			{more && <p className="dialog-note files-marks-note">{`The first ${MAX_FILTERED_FILES} files that match. Type more to narrow it.`}</p>}
			<ul className="files-tree files-filtered" aria-label={`Files of ${name} that match`} onKeyDown={event => onListKey(event, open)}>
				{rows.map(row => (
					<li
						key={row.path}
						data-filtered-row={row.path}
						data-folder={row.folder ? "true" : undefined}
						tabIndex={row.path === first ? 0 : -1}
						className={["files-tree-row", row.ignored ? "ignored" : "", row.path === openPath ? "current" : ""].filter(Boolean).join(" ")}
						style={{ paddingInlineStart: `${treeIndent(row.level)}px` }}
						title={row.path}
						aria-current={row.path === openPath ? "true" : undefined}
						onClick={() => {
							if (!row.folder) open(row.path);
						}}
					>
						<span className="files-tree-mark" aria-hidden="true" />
						<FileIcon className="files-tree-icon" icon={iconFor(row.name, row.folder ? "folder" : "file", row.folder, appearance)} />
						<span className="files-tree-name">{row.name}</span>
					</li>
				))}
			</ul>
		</>
	);
}
