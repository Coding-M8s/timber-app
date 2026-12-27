import { type FormEvent, type PointerEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { PERMISSION_REFUSED } from "../../shared/phone/settings";
import { describeMatches } from "../../mainview/text-editor-format";
import { EDIT_CHARACTERS, editState, lineAsked, maySave, savingOn } from "../edit-session";
import type { PhoneEditor } from "../file-editor";
import { keyboardMark } from "../keyboard";
import { type FileEdit, type FileEditOptions, conflictText, lostText, useFileEdit } from "../use-file-edit";
import { useKeyboardInset } from "../use-keyboard-inset";
import { Chevron, ConnectionStatus, HeaderButtons, type Status } from "./parts";

export interface FileEditorProps extends FileEditOptions {
	status: Status;
	/** Whether the desktop lets phones edit files (the `edit` phone permission). Null until it said so. */
	allowed: boolean | null;
	/** Back to the file as it is read. What is not saved stays on this phone as a draft. */
	onClose: () => void;
}

/** Which bar shows under the header. */
type Bar = "find" | "line" | null;

/** A press on a button leaves the keyboard with the text, so the phone's keyboard stays up. */
const keepFocus = (event: PointerEvent) => event.preventDefault();

/**
 * A file being edited (issue 823): the header with Save, the buttons for what
 * a phone has no keys for, the text, and a row of the characters a phone
 * keyboard hides. The screen ends where the phone's keyboard begins.
 */
export function FileEditor(props: FileEditorProps) {
	const { place, status, allowed, onClose } = props;
	const edit = useFileEdit(props);
	const keyboard = useKeyboardInset();
	const [bar, setBar] = useState<Bar>(null);
	const { editor, ready, report } = edit;
	const toggle = (wanted: Exclude<Bar, null>) => {
		if (bar === "find") editor.current?.find(null);
		setBar(bar === wanted ? null : wanted);
		if (bar === wanted) editor.current?.focus();
	};
	const close = () => {
		editor.current?.find(null);
		setBar(null);
		editor.current?.focus();
	};
	const canSave = savingOn(allowed, status !== "not-connected");
	const saveOn = maySave({ ready, dirty: report.dirty, saving: edit.saving, troubled: edit.trouble !== null }, canSave);
	return (
		<main className="screen" data-screen="file-editor" data-keyboard={keyboardMark(keyboard)} style={{ height: `calc(100dvh - ${keyboard}px)` }}>
			<header className="header diff-header">
				<button type="button" className="back" aria-label="Stop editing" onClick={() => {
					// Kept before the file's screen reads the draft, which happens before this screen is gone.
					edit.keep();
					onClose();
				}}>
					<Chevron back size={20} />
				</button>
				<div className="worktree-title">
					<h1 className="diff-path">{place.path}</h1>
					<span className="row-detail" role="status" data-label="edit-state">{ready ? editState({ dirty: report.dirty, saving: edit.saving, saved: edit.saved }) : "Opening the editor…"}</span>
				</div>
				<button type="button" className="button-small file-save" onPointerDown={keepFocus} disabled={!saveOn} onClick={edit.save}>Save</button>
				<HeaderButtons />
				<ConnectionStatus status={status} />
			</header>
			<EditNotes edit={edit} path={place.path} allowed={allowed} canSave={canSave} onClose={onClose} />
			<div className="edit-tools" role="toolbar" aria-label="Editing">
				<ToolButton label="Undo" disabled={!report.canUndo} onPress={() => editor.current?.undo()} />
				<ToolButton label="Redo" disabled={!report.canRedo} onPress={() => editor.current?.redo()} />
				<ToolButton label="Find" disabled={!ready} pressed={bar === "find"} onPress={() => toggle("find")} />
				<ToolButton label="Go to line" disabled={!ready} pressed={bar === "line"} onPress={() => toggle("line")} />
			</div>
			{bar === "find" && <FindBar editor={editor} found={report.found} onClose={close} />}
			{bar === "line" && <LineBar editor={editor} lines={report.lines} onClose={close} />}
			<div ref={edit.host} className="file-editor-host" />
			<EditKeys editor={editor} disabled={!ready} />
		</main>
	);
}

function ToolButton({ label, disabled, pressed, onPress }: { label: string; disabled: boolean; pressed?: boolean; onPress: () => void }) {
	return <button type="button" className="edit-tool" disabled={disabled} aria-pressed={pressed} onPointerDown={keepFocus} onClick={onPress}>{label}</button>;
}

/** What stands between the edit and a save: the file changed or is gone, saving is off, or the last save failed. */
export function EditNotes({ edit, path, allowed, canSave, onClose }: { edit: FileEdit; path: string; allowed: boolean | null; canSave: boolean; onClose: () => void }) {
	const { trouble, problem, reloaded } = edit;
	return (
		<>
			{allowed === false && <p className="edit-note" role="status">{PERMISSION_REFUSED.edit}</p>}
			{trouble?.kind === "conflict" && (
				<div className="edit-note" role="alert" data-label="conflict">
					<p>{conflictText(path)}</p>
					<div className="edit-choices">
						<button type="button" className="button-small" onPointerDown={keepFocus} onClick={() => {
							if (!edit.takeDisk()) onClose();
						}}>Load the desktop's</button>
						<button type="button" className="button-small" onPointerDown={keepFocus} disabled={!canSave || edit.saving} onClick={edit.saveOver}>Save mine over it</button>
					</div>
				</div>
			)}
			{trouble?.kind === "lost" && <p className="edit-note" role="alert">{lostText(trouble.why)}</p>}
			{problem !== null && <p className="edit-note edit-problem" role="alert">{problem}</p>}
			{reloaded && <p className="edit-note" role="status">This file changed on the desktop and was read again.</p>}
		</>
	);
}

type EditorRef = { readonly current: PhoneEditor | null };

/** A bar with one field, which takes the keyboard when it opens, and what follows it. */
function FieldBar({ label, numeric = false, text, onText, onSubmit, children }: { label: string; numeric?: boolean; text: string; onText: (text: string) => void; onSubmit: () => void; children: ReactNode }) {
	const field = useRef<HTMLInputElement>(null);
	useEffect(() => field.current?.focus(), []);
	const submitted = (event: FormEvent) => {
		event.preventDefault();
		onSubmit();
	};
	return (
		<form className="edit-bar" onSubmit={submitted}>
			<input ref={field} id="edit-field" className="edit-field" type="text" inputMode={numeric ? "numeric" : "search"} aria-label={label} placeholder={label} value={text} autoCapitalize="off" autoComplete="off" autoCorrect="off" spellCheck={false} onChange={event => onText(event.currentTarget.value)} />
			{children}
		</form>
	);
}

function FindBar({ editor, found, onClose }: { editor: EditorRef; found: { count: number; current: number } | null; onClose: () => void }) {
	const [text, setText] = useState("");
	const none = found === null || found.count === 0;
	const typed = (next: string) => {
		setText(next);
		editor.current?.find(next);
	};
	return (
		<FieldBar label="Find in this file" text={text} onText={typed} onSubmit={() => editor.current?.findNext("next")}>
			<span className="edit-count" role="status">{found === null ? "" : describeMatches(text, found.count, found.current)}</span>
			<button type="button" className="edit-tool" aria-label="Previous match" disabled={none} onPointerDown={keepFocus} onClick={() => editor.current?.findNext("previous")}>↑</button>
			<button type="button" className="edit-tool" aria-label="Next match" disabled={none} onPointerDown={keepFocus} onClick={() => editor.current?.findNext("next")}>↓</button>
			<button type="button" className="edit-tool" onPointerDown={keepFocus} onClick={onClose}>Done</button>
		</FieldBar>
	);
}

function LineBar({ editor, lines, onClose }: { editor: EditorRef; lines: number; onClose: () => void }) {
	const [text, setText] = useState("");
	const line = lineAsked(text, lines);
	const go = () => {
		if (line === null) return;
		onClose();
		editor.current?.goToLine(line);
	};
	return (
		<FieldBar label={`Line, 1 to ${lines}`} numeric text={text} onText={setText} onSubmit={go}>
			<button type="submit" className="edit-tool" disabled={line === null} onPointerDown={keepFocus}>Go</button>
			<button type="button" className="edit-tool" onPointerDown={keepFocus} onClick={onClose}>Cancel</button>
		</FieldBar>
	);
}

const ARROWS = [["left", "←"], ["down", "↓"], ["up", "↑"], ["right", "→"]] as const;

/** Tab, the arrows, and the characters a phone keyboard hides, in a row that scrolls sideways. */
function EditKeys({ editor, disabled }: { editor: EditorRef; disabled: boolean }) {
	const key = (name: string, label: string, onPress: () => void) => (
		<button key={name} type="button" className="key" data-key={name} aria-label={name} disabled={disabled} onPointerDown={keepFocus} onClick={onPress}>{label}</button>
	);
	return (
		<div className="key-bar edit-keys">
			<div className="key-row" role="toolbar" aria-label="Keys">
				{key("Tab", "Tab", () => editor.current?.indent())}
				{ARROWS.map(([way, label]) => key(`Move ${way}`, label, () => editor.current?.move(way)))}
				{EDIT_CHARACTERS.map(character => key(character, character, () => editor.current?.insert(character)))}
			</div>
		</div>
	);
}
