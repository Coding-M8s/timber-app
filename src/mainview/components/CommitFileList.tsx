import { type ReactNode, useState, useSyncExternalStore } from "react";
import type { FileChange } from "../../shared/file-changes";
import { splitPath } from "../changes-format";
import { iconFor } from "../file-icons";
import type { ShownCommitFile, ShownFilesResult } from "../store/state";
import { currentAppearance, onAppearanceChange } from "../theme-apply";
import { FileIcon } from "./FileIcon";
import { KindLetter } from "./KindLetter";
import { LineCounts } from "./LineCounts";

/** A file's letter: a stash's untracked file has the Uncommitted list's, though its commit added it. */
export const listedKind = (file: ShownCommitFile): Pick<FileChange, "kind"> => (file.from === undefined ? file : { kind: "untracked" });

/** The row opened, by `key`, and its files once read. */
export type OpenedRow = { key: string; files: ShownFilesResult | null } | null;

/**
 * The row whose files are open under it, one at a time: a commit of the graph,
 * or a stash (issue 1609). Opening reads them, and only the newest read counts.
 */
export function useOpenedFiles() {
	const [opened, setOpened] = useState<OpenedRow>(null);
	const toggle = async (key: string, read: () => Promise<ShownFilesResult>) => {
		if (opened?.key === key) return setOpened(null);
		const reading = { key, files: null };
		setOpened(reading);
		const files = await read();
		setOpened(now => (now === reading ? { key, files } : now));
	};
	return { opened, toggle };
}

/** The files of a commit or a stash, each opening its diff: a click in the preview tab, a double click in a tab of its own. */
export function CommitFileList({ files, label, onOpen }: { files: readonly ShownCommitFile[]; label: string; onOpen: (file: ShownCommitFile, sticky: boolean) => void }) {
	const appearance = useSyncExternalStore(onAppearanceChange, currentAppearance, currentAppearance);
	return (
		<ul className="graph-files" aria-label={label}>
			{files.map(file => {
				const { name, folder } = splitPath(file.path);
				return (
					<li key={`${file.from ?? ""}>${file.previousPath ?? ""}>${file.path}`}>
						<button
							type="button"
							className="change-file graph-file"
							title={file.previousPath === null ? file.path : `${file.previousPath} → ${file.path}`}
							// As the changed files do.
							onClick={() => onOpen(file, false)}
							onDoubleClick={() => onOpen(file, true)}
						>
							<FileIcon className="change-file-icon" icon={iconFor(name, "file", false, appearance)} />
							<span className="change-file-name">{name}</span>
							{folder !== "" && <span className="change-file-folder">{folder}</span>}
							<LineCounts file={file} />
							<KindLetter file={listedKind(file)} />
						</button>
					</li>
				);
			})}
		</ul>
	);
}

/** What an opened row says in place of its files: that they are being read, or why they were not. */
export function openedNote(files: ShownFilesResult | null, reading: string): ReactNode {
	if (files === null) return <p className="graph-opened-note" role="status">{reading}</p>;
	if (files.outcome !== "read") return <p className="graph-opened-note problem" role="alert">{files.message}</p>;
	return null;
}
