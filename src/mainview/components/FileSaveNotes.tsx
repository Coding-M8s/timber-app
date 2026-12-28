import type { FileView } from "../store/state";
import type { AppStore } from "../store/store";

/*
 * What a file tab (./FileViewer.tsx) and a diff that is edited
 * (./DiffEditing.tsx) say when a save did not go through, or the file
 * changed on disk while it held unsaved edits, with the ways out.
 */

interface SaveNoteProps {
	store: AppStore;
	view: FileView;
	/** Save the file as it is typed now over the one on disk. */
	onSaveOver: () => void;
}

export function SaveProblem({ store, view, onSaveOver }: SaveNoteProps) {
	if (view.saveProblem === null) return null;
	return (
		<div className="file-save-problem" role="alert">
			<p>{view.saveProblem.message}</p>
			{view.saveProblem.kind === "changed" && (
				<p className="file-save-choices">
					<button type="button" className="button danger" disabled={view.saving} onClick={onSaveOver}>Save over it</button>
					<span>or</span>
					<button type="button" className="button quiet" disabled={view.saving} onClick={() => store.loadFromDisk(view.id)}>Load from disk</button>
					<span>to see the new text.</span>
				</p>
			)}
		</div>
	);
}

/** `note` is `fileViewerDiskNote`'s, or null for nothing to say. */
export function DiskChangeNote({ store, view, onSaveOver, note }: SaveNoteProps & { note: string | null }) {
	if (note === null) return null;
	return (
		<div className="file-save-problem file-disk-change" role="status">
			<p>{note}</p>
			<p className="file-save-choices">
				<button type="button" className="button quiet" disabled={view.saving} onClick={() => store.loadFromDisk(view.id)}>Load from disk</button>
				{view.diskChange === "changed" && (
					<button type="button" className="button danger" disabled={view.saving} onClick={onSaveOver}>Save over it</button>
				)}
			</p>
		</div>
	);
}
