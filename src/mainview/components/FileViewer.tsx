import { useEffect, useState } from "react";
import type { Worktree } from "../../shared/model";
import { terminalFontStack } from "../../shared/terminal-appearance";
import { type EditorAction, OPEN_IN_EDITOR } from "../editor-format";
import { hasUnsavedEdits } from "../file-view-format";
import { useStore } from "../store/react";
import type { FileMode, FileView } from "../store/state";
import type { AppStore } from "../store/store";
import { terminalAppearance, watchTerminalAppearance } from "../terminal-look";
import type { FileEditMemory } from "../text-editor-format";
import { type FileViewerLook, describeFileViewer, fileViewerControls } from "./file-viewer-parts";
import { MarkdownView } from "./MarkdownView";
import { EditorIcon, useOpenInEditor } from "./OpenInEditor";
import { TextEditor } from "./TextEditor";
import { ModeSwitch } from "./worktree-modes/ModeSwitch";

/** The terminal's font and size from Settings, Terminal, following every change. */
function useTerminalFont(): { fontFamily: string; fontSize: number } {
	const [appearance, setAppearance] = useState(terminalAppearance);
	useEffect(() => watchTerminalAppearance(setAppearance), []);
	return { fontFamily: terminalFontStack(appearance.fontFamily), fontSize: appearance.fontSize };
}

const MARKDOWN_MODES: readonly FileMode[] = ["rendered", "source", "edit"];
const MARKDOWN_LABELS = ["Rendered", "Source", "Edit"];
/** A Markdown file that cannot be edited here still shows rendered and as its source. */
const READ_ONLY_LABELS = MARKDOWN_LABELS.slice(0, 2);

interface FileViewerParts {
	store: AppStore;
	id: string;
	view: FileView;
	look: FileViewerLook;
	editor: { action: EditorAction; open: () => void };
	font: { fontFamily: string; fontSize: number };
	save: () => void;
}

function modeControls({ store, id, view, look }: FileViewerParts) {
	const controls = fileViewerControls(view, look);
	if (controls.modeSwitch) {
		return (
			<ModeSwitch
				labels={MARKDOWN_LABELS}
				selected={MARKDOWN_MODES.indexOf(look.mode)}
				disabled={view.saving}
				label={`How to show ${view.path}`}
				onSelect={index => {
					const next = MARKDOWN_MODES[index]!;
					if (next === "edit") store.editFile(id);
					else store.showFileAs(id, next);
				}}
			/>
		);
	}
	return controls.readOnly && (
		<>
			{look.markdown && (
				<ModeSwitch
					labels={READ_ONLY_LABELS}
					selected={look.mode === "source" ? 1 : 0}
					disabled={false}
					label={`How to show ${view.path}`}
					onSelect={index => store.showFileAs(id, index === 1 ? "source" : "rendered")}
				/>
			)}
			<span className="diff-area" title={look.refusal ?? undefined}>Read-only</span>
		</>
	);
}

/** Save, with Discard: always for a Markdown draft (Done when nothing changed), and for any other file while it holds edits. */
function saveButtons({ store, id, view, look }: FileViewerParts) {
	return fileViewerControls(view, look).save && (
		<>
			<button type="button" className="button primary diff-editor" disabled={!look.unsaved || view.saving} title="Save (Ctrl+S)" onClick={() => void store.saveFile(id)}>
				{view.saving ? "Saving" : "Save"}
			</button>
			{(look.markdown || look.unsaved) && (
				<button type="button" className="button quiet diff-editor" disabled={view.saving} onClick={() => store.discardEdits(id)}>
					{look.unsaved ? "Discard" : "Done"}
				</button>
			)}
		</>
	);
}

function titleBar(parts: FileViewerParts) {
	const { store, id, view, look, editor } = parts;
	return (
		<div className="diff-title file-viewer-title">
			<span className="diff-path" title={view.path}>{view.path}</span>
			{modeControls(parts)}
			{look.unsaved && <span className="file-unsaved">Unsaved</span>}
			{saveButtons(parts)}
			{view.result?.outcome === "read" && !view.outside && (
				<button
					type="button"
					className="button quiet diff-editor"
					title={editor.action.tooltip}
					aria-haspopup={editor.action.opensSettings ? "dialog" : undefined}
					disabled={!editor.action.available}
					onClick={editor.open}
				>
					<EditorIcon />
					{OPEN_IN_EDITOR}
				</button>
			)}
			<button type="button" className="button quiet diff-editor" onClick={() => store.closeFile(id)}>Close</button>
		</div>
	);
}

function saveProblem({ store, id, view }: FileViewerParts) {
	if (view.saveProblem === null) return null;
	return (
		<div className="file-save-problem" role="alert">
			<p>{view.saveProblem.message}</p>
			{view.saveProblem.kind === "changed" && (
				<p className="file-save-choices">
					<button type="button" className="button danger" disabled={view.saving} onClick={() => void store.saveFile(id, { overwrite: true })}>Save over it</button>
					<span>or</span>
					<button type="button" className="button quiet" disabled={view.saving} onClick={() => store.loadFromDisk(id)}>Load from disk</button>
					<span>to see the new text.</span>
				</p>
			)}
		</div>
	);
}

function diskChangeNote({ store, id, view, look }: FileViewerParts) {
	if (look.diskNote === null) return null;
	return (
		<div className="file-save-problem file-disk-change" role="status">
			<p>{look.diskNote}</p>
			<p className="file-save-choices">
				<button type="button" className="button quiet" disabled={view.saving} onClick={() => store.loadFromDisk(id)}>Load from disk</button>
				{view.diskChange === "changed" && (
					<button type="button" className="button danger" disabled={view.saving} onClick={() => void store.saveFile(id, { overwrite: true })}>Save over it</button>
				)}
			</p>
		</div>
	);
}

function fileNotices({ view, look }: FileViewerParts) {
	return (
		<>
			{look.refusal !== null && view.draft === null && <p className="file-edit-refusal">Read-only here. {look.refusal}</p>}
			{view.result === null && <p className="diff-reading" role="status">Reading {view.path}</p>}
			{look.notice !== null && (
				<div className="diff-notice" role="status">
					<p className="empty-title">{look.notice.title}</p>
					<p className="empty-text">{look.notice.text}</p>
				</div>
			)}
		</>
	);
}

function fileBody({ store, id, view, look, font, save }: FileViewerParts, memory: FileEditMemory | null) {
	const { text, mode } = look;
	if (text === null) return null;
	if (mode === "rendered") {
		return (
			<div className="file-viewer-body file-viewer-rendered" tabIndex={0} aria-label={`${view.path}, rendered`}>
				<MarkdownView text={text} path={view.path} onOpenLink={url => void store.openLink(url)} onOpenFile={path => store.openFile(id, path)} />
			</div>
		);
	}
	return memory !== null && (
		<TextEditor
			// Source and Edit are each their own editor; a new memory is a new one too.
			key={`${mode}:${memory.id}`}
			worktreeId={id}
			path={view.path}
			draft={text}
			base={look.onDisk ?? ""}
			editable={mode === "edit" && (look.editable || view.draft !== null)}
			saving={view.saving}
			font={font}
			goTo={view.goTo}
			onSave={save}
		/>
	);
}

/**
 * The File tab: one file of the worktree, in the terminal's font. Any text
 * file shows in the small editor (`TextEditor`), ready to type, or read-only
 * with the reason when it is outside the worktree or its line endings could
 * not be saved as they were. A Markdown file shows rendered first, with a
 * switch to its source, read-only, and to Edit when it can be edited. A file
 * outside the worktree shows its complete path above it, and has no Save and
 * no Open in editor, which opens only files of the worktree.
 */
export function FileViewer({ repository, worktree, view }: { repository: string; worktree: Worktree; view: FileView }) {
	const store = useStore();
	const font = useTerminalFont();
	const editor = useOpenInEditor(repository, worktree, view.path);
	const look = describeFileViewer(view);
	const id = worktree.id;
	// A new memory, after Discard or Load from disk, makes a new editor, from the file as it is now.
	const memory = look.text === null ? null : store.fileEditMemory(id, view.path);

	// Ctrl+S (Cmd+S on macOS) saves, as in an editor. The editor has put its text in the store first.
	const save = () => {
		const now = store.getState().files[id];
		if (now && hasUnsavedEdits(now) && !now.saving) void store.saveFile(id);
	};
	const parts: FileViewerParts = { store, id, view, look, editor, font, save };

	return (
		<section className="file-viewer" aria-label={`File ${view.path}`}>
			{titleBar(parts)}
			{saveProblem(parts)}
			{diskChangeNote(parts)}
			{fileNotices(parts)}
			{fileBody(parts, memory)}
		</section>
	);
}
