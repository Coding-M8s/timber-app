import { type RefObject, useEffect, useRef, useState } from "react";
import type { Comparison, FileChange } from "../../shared/file-changes";
import type { Worktree } from "../../shared/model";
import { terminalFontStack } from "../../shared/terminal-appearance";
import { NEXT_FILE, PREVIOUS_FILE, describeSteppedTo } from "../changes-format";
import { type EditorAction, OPEN_IN_EDITOR } from "../editor-format";
import { type FileSteps, fileSteps } from "../file-order";
import { canTickTasks, describeFilePathCopy, describeImageSize, hasUnsavedEdits, tickRefusal } from "../file-view-format";
import { COPY_PATH_LABEL } from "../folder-actions-format";
import { useAppState, useStore } from "../store/react";
import type { FileMode, FileView } from "../store/state";
import type { AppStore } from "../store/store";
import { terminalAppearance, watchTerminalAppearance } from "../terminal-look";
import { focusSteppedPane } from "../tiling/focus-doc";
import type { FileEditMemory } from "../text-editor-format";
import { type FileViewerLook, describeFileViewer, fileDiffEntry, fileViewerControls } from "./file-viewer-parts";
import { MarkdownView } from "./MarkdownView";
import { EditorIcon, useOpenInEditor } from "./OpenInEditor";
import { TextEditor } from "./TextEditor";
import { StepButtons } from "./StepButtons";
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
	/** The commit the worktree is at, for who last changed the cursor's line, or null when that is not shown. */
	blame: { head: string | null } | null;
	/** How the picture drew, for the picture that shows now, or null before it has. */
	drawn: Drawn | null;
	setDrawn: (drawn: Drawn) => void;
	/** Where the file is in the list it was opened from, or null when there is nothing to step to. */
	steps: FileSteps | null;
	/** The file's entry in the Changes view's list, which Diff opens, and the comparison listed, or null. */
	diff: { entry: FileChange; compared: Comparison | null } | null;
}

/** How a picture drew: its size in pixels, or that it could not be drawn. `address` names the picture, so a new one starts again. */
interface Drawn {
	address: string;
	width: number;
	height: number;
	broken: boolean;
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

/** Previous file and Next file through the list the file was opened from, with its place there in the tooltips. */
function stepControls({ store, id, steps }: FileViewerParts) {
	if (steps === null) return null;
	const place = `(${steps.position} of ${steps.total})`;
	return <StepButtons previous={steps.previous !== null} next={steps.next !== null} titles={[`${PREVIOUS_FILE} ${place}`, `${NEXT_FILE} ${place}`]} onStep={by => store.stepFile(id, by)} />;
}

function diffButton({ store, diff }: FileViewerParts) {
	if (diff === null) return null;
	return (
		<button type="button" className="button quiet diff-editor" data-diff title={diff.compared === "base" ? "Show its changes since the base" : "Show its uncommitted changes"} onClick={() => void store.selectChangedFile(diff.entry)}>
			Diff
		</button>
	);
}

/**
 * After a step showed this tab, once its file is read: the keyboard goes into
 * it, where the clicked button was lost with the file before, and a screen
 * reader hears which file and where it is.
 */
function useSteppedTo(store: AppStore, view: FileView, steps: FileSteps | null): { pane: RefObject<HTMLElement | null>; stepped: string } {
	const pane = useRef<HTMLElement>(null);
	const [stepped, setStepped] = useState("");
	useEffect(() => {
		// Not before the file is read: what takes the keyboard is not drawn yet.
		if (view.result === null || !store.takeFileStep(view.id)) return;
		setStepped(steps === null ? "" : describeSteppedTo(view, steps.position, steps.total));
		focusSteppedPane(pane.current!);
	});
	return { pane, stepped };
}

/** The path as the tab holds it: relative to the worktree, or complete for a file outside it. */
async function copyPath(store: AppStore, path: string): Promise<void> {
	const copied = await store.copyText(path);
	store.showToast(describeFilePathCopy(path, copied), !copied);
}

function titleBar(parts: FileViewerParts) {
	const { store, id, view, look, editor } = parts;
	return (
		<div className="diff-title file-viewer-title">
			{stepControls(parts)}
			<span className="diff-path" title={view.path}>{view.path}</span>
			{modeControls(parts)}
			{look.image !== null && <span className="diff-area file-image-size">{describeImageSize(look.image.bytes, parts.drawn?.broken === false ? parts.drawn : null)}</span>}
			{look.unsaved && <span className="file-unsaved">Unsaved</span>}
			{saveButtons(parts)}
			{diffButton(parts)}
			<button type="button" className="button quiet diff-editor" title={`Copy the path ${view.path}`} onClick={() => void copyPath(store, view.path)}>{COPY_PATH_LABEL}</button>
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

/**
 * An image, fit into the panel and never drawn larger than it is, centered
 * on a checkerboard so a transparent one stays readable in any theme. Only
 * ever an `<img>` of its bytes, so an SVG's scripts never run and it loads
 * nothing from elsewhere.
 */
function imageBody({ view, look, drawn, setDrawn }: FileViewerParts) {
	const { image } = look;
	if (image === null) return null;
	const { address } = image;
	return (
		<div className="file-viewer-body file-image" tabIndex={0} aria-label={`${view.path}, picture`}>
			{drawn?.broken ? (
				<div className="diff-notice" role="status">
					<p className="empty-title">Could not show the picture</p>
					<p className="empty-text">{view.path} could not be drawn. It may still be being written, or be damaged; it shows again once it changes on disk.</p>
				</div>
			) : (
				<img
					src={address}
					alt={view.path}
					draggable={false}
					onLoad={event => setDrawn({ address, width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight, broken: false })}
					onError={() => setDrawn({ address, width: 0, height: 0, broken: true })}
				/>
			)}
		</div>
	);
}

function fileBody({ store, id, view, look, font, save, blame }: FileViewerParts, memory: FileEditMemory | null) {
	const { text, mode } = look;
	if (text === null) return null;
	if (mode === "rendered") {
		return (
			<div className="file-viewer-body file-viewer-rendered" tabIndex={0} aria-label={`${view.path}, rendered`}>
				<MarkdownView
					text={text}
					path={view.path}
					onOpenLink={url => void store.openLink(url)}
					onOpenFile={path => store.openFile(view.worktree, path)}
					onToggleTask={canTickTasks(view) ? (task, done) => void store.toggleTask(id, task, done) : undefined}
					taskRefusal={tickRefusal(view)}
				/>
			</div>
		);
	}
	return memory !== null && (
		<TextEditor
			// Source and Edit are each their own editor; a new memory is a new one too.
			key={`${mode}:${memory.id}`}
			tab={view}
			path={view.path}
			draft={text}
			base={look.onDisk ?? ""}
			editable={mode === "edit" && (look.editable || view.draft !== null)}
			saving={view.saving}
			font={font}
			goTo={view.goTo}
			blame={blame}
			onSave={save}
		/>
	);
}

/**
 * A file tab: one file of the worktree, in the terminal's font. Any text
 * file shows in the small editor (`TextEditor`), ready to type, or read-only
 * with the reason when it is outside the worktree or its line endings could
 * not be saved as they were. A Markdown file shows rendered first, with a
 * switch to its source, read-only, and to Edit when it can be edited; its
 * task boxes, rendered, tick a task and save the file at once. A file
 * outside the worktree shows its complete path above it, and has no Save and
 * no Open in editor, which opens only files of the worktree. Copy path, in
 * the title, copies the path the title shows. Diff shows while the Changes
 * view lists the file, and Previous file and Next file while the tab was opened
 * from a list with more files (issue 1419). An image shows
 * as a picture, view-only, with its size in pixels and on disk.
 */
export function FileViewer({ repository, worktree, view }: { repository: string; worktree: Worktree; view: FileView }) {
	const store = useStore();
	const font = useTerminalFont();
	const editor = useOpenInEditor(repository, worktree, view.path);
	const look = describeFileViewer(view);
	const id = view.id;
	// A new memory, after Discard or Load from disk, makes a new editor, from the file as it is now.
	const memory = look.text === null ? null : store.fileEditMemory(id, view.path);

	// Ctrl+S (Cmd+S on macOS) saves, as in an editor. The editor has put its text in the store first.
	const save = () => {
		const now = store.getState().files[id];
		if (now && hasUnsavedEdits(now) && !now.saving) void store.saveFile(id);
	};
	const [drawnAs, setDrawn] = useState<Drawn | null>(null);
	// What drew is of the picture that shows now only: a new one, as after the file changed on disk, starts again.
	const drawn = drawnAs !== null && drawnAs.address === look.image?.address ? drawnAs : null;
	const { preferences, changes } = useAppState();
	const blame = preferences.showLineBlame && !view.outside ? { head: worktree.head } : null;
	const steps = view.from === undefined ? null : fileSteps(view.from.order, view.from.path);
	const entry = fileDiffEntry(changes, view);
	const diff = entry === null ? null : { entry, compared: changes?.compared ?? null };
	const { pane, stepped } = useSteppedTo(store, view, steps);
	const parts: FileViewerParts = { store, id, view, look, editor, font, save, blame, drawn, setDrawn, steps, diff };

	return (
		<section ref={pane} className="file-viewer" aria-label={`File ${view.path}`}>
			<span className="visually-hidden" role="status">{stepped}</span>
			{titleBar(parts)}
			{saveProblem(parts)}
			{diskChangeNote(parts)}
			{fileNotices(parts)}
			{fileBody(parts, memory)}
			{imageBody(parts)}
		</section>
	);
}
