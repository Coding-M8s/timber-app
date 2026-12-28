import { type MutableRefObject, type ReactNode, type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PhoneEngine } from "../../shared/phone/methods";
import { PERMISSION_REFUSED } from "../../shared/phone/settings";
import type { WorktreeFileRequest, WorktreeFileResult } from "../../shared/worktree-files";
import { type EditStart, baseOf, diskTextIn, draftAge, draftIsSaved, editProblem, startOfDraft } from "../edit-session";
import { LINE_HEIGHT } from "../file-blocks";
import type { FileDraft, FileDrafts } from "../file-drafts";
import type { OpenTarget, FileSteps } from "../../mainview/file-order";
import { type FileNotice, fileView } from "../files-format";
import type { BrowserClipboard } from "../clipboard";
import type { TerminalDevice } from "../platform";
import { useKeepPlace } from "../use-keep-place";
import { type OpenFile, useOpenFile } from "../use-open-file";
import { usePermissions } from "../use-permissions";
import { usePull } from "../use-pull";
import { FileEditor } from "./FileEditor";
import { FilePreview } from "./FilePreview";
import { Stepper } from "./Stepper";
import { Chevron, ConnectionStatus, HeaderButtons, PullStrip, type Status } from "./parts";

export interface FileScreenProps {
	engine: PhoneEngine;
	/** The repository's path and the worktree's, as Timber lists them. */
	repository: string;
	worktree: string;
	/** The file's path relative to the worktree. */
	path: string;
	/** The line to bring to the middle and tint, as a text search's result asks. */
	line?: number | null | undefined;
	/** Where the file is among the files of the list it was opened from, for Previous and Next. Null or absent for none. */
	steps?: FileSteps | null | undefined;
	onStep?: ((target: OpenTarget) => void) | undefined;
	/** The phone's clipboard, for Copy path. Without one the button is not drawn. */
	device?: TerminalDevice | undefined;
	/** Opens the file's diff, when it changed. Absent for a file that is not changed. */
	onDiff?: (() => void) | undefined;
	/** Whether the changes were read, so that no Diff button means the file is not changed. Absent: not known. */
	changesRead?: boolean | undefined;
	/** Where the pane was scrolled to, kept as it scrolls and put back when the screen is drawn again, as after the diff. Null: nothing kept yet, even for a place of 0. */
	top?: MutableRefObject<number | null> | undefined;
	onBack: () => void;
	/** Given when the app came back to this file by itself (issue 911): when the file is gone by now, this runs and nothing is said. Never while this phone keeps an edit of it. */
	onGone?: (() => void) | undefined;
	status: Status;
	/** Goes up whenever the app reads the workspace again, as after a reconnect. The file is read again with it. */
	reloadTick: number;
	/** Where this phone keeps edits that are not saved yet (issue 823). */
	drafts: FileDrafts;
	/** An edit was saved, so what says whether the file is changed is read again (issue 823). */
	onSaved?: (() => void) | undefined;
}

/** How long "Path copied" shows. */
const COPY_NOTE_MS = 3000;

/**
 * One file of the worktree (issue 822): the header, then its contents, or a line saying why there are none. Edit puts
 * the editor in place of the whole screen while it is open (issue 823), so Copy path, Diff, and Previous and Next are
 * not there while editing; an edit left unsaved is offered here on return. The read is kept here, so the editor
 * follows the file on disk too.
 */
export function FileScreen(props: FileScreenProps) {
	const { engine, repository, worktree, path, status, reloadTick, drafts, onSaved } = props;
	const place = useMemo(() => ({ repository, worktree, path }), [repository, worktree, path]);
	const file = useOpenFile(engine, place, status !== "not-connected", reloadTick);
	const permissions = usePermissions(engine, status !== "not-connected");
	const allowed = permissions === null ? null : permissions.edit;
	const [edit, setEdit] = useState<{ start: EditStart; line: number } | null>(null);
	if (edit !== null) {
		const close = () => {
			setEdit(null);
			file.load();
		};
		return <FileEditor engine={engine} place={place} start={edit.start} line={edit.line} read={file.read.result} saves={file.saves} reread={file.load} drafts={drafts} onSaved={onSaved} status={status} allowed={allowed} onClose={close} />;
	}
	return <FileReader {...props} place={place} file={file} allowed={allowed} onEdit={(start, line) => setEdit({ start, line })} />;
}

interface FileReaderProps extends FileScreenProps {
	place: WorktreeFileRequest;
	file: OpenFile;
	/** Whether the desktop lets phones edit files, or null until it said so. */
	allowed: boolean | null;
	onEdit: (start: EditStart, line: number) => void;
}

/** The first line on screen, from 1, so the editor opens where the person was reading. */
const firstLine = (pane: RefObject<HTMLDivElement | null>): number => Math.floor((pane.current?.scrollTop ?? 0) / LINE_HEIGHT) + 1;

/** What the last read says: the answer shown, the one that counts for an edit (none from before the last save ended), its text, and why it cannot be edited. */
function readState(read: OpenFile["read"], saves: number) {
	const shown = read.result?.result ?? null;
	const current = read.result !== null && read.result.saves === saves ? read.result.result : null;
	return { current, disk: diskTextIn(shown), problem: editProblem(shown) };
}

/** Whether the file shown is a text that may be edited. */
const editable = (disk: string | null, problem: string | null): boolean => disk !== null && problem === null;

/** An edit that starts from what the file holds, or null when it holds no text. */
function startOfRead(current: WorktreeFileResult | null): EditStart | null {
	const text = diskTextIn(current);
	if (text === null) return null;
	const base = baseOf(text);
	return { text: base.text ?? "", base };
}

/**
 * The file as it is read: the header with Edit, the notes about editing, and the contents. The pane and its kept
 * place live here, so they start again with the pane each time the editor closes.
 */
function FileReader(props: FileReaderProps) {
	const { place, file, allowed, drafts, path, line, steps = null, onStep, device, onDiff, changesRead, top, onBack, onGone, status, onEdit } = props;
	const { current, disk, problem } = readState(file.read, file.saves.current);
	const { draft, discard } = useDraft(drafts, place, current);
	const gone = useGone(file.read.result?.result ?? null, onGone, draft !== null);
	const contents = useFileContents(file, top, gone);
	const [told, setTold] = useState(false);
	const canEdit = editable(disk, problem);
	const openEdit = () => {
		if (allowed === false) return setTold(true);
		const start = startOfRead(current);
		if (start !== null) onEdit(start, firstLine(contents.pane));
	};
	const edit = canEdit && draft === null ? { disabled: allowed === null || current === null, onEdit: openEdit } : null;
	return (
		<main className="screen" data-screen="file">
			<FileHeader path={path} status={status} onBack={onBack} readOnly={!canEdit || allowed !== true} edit={edit} actions={<FileActions path={path} clipboard={device?.clipboard} onDiff={onDiff} changesRead={changesRead} steps={steps} onStep={onStep} />} />
			<FileNotes off={told && allowed === false} problem={problem} changed={file.changed} />
			<KeptDraft draft={draft} current={current} onRestore={start => onEdit(start, 1)} onDiscard={discard} />
			<FileBody view={contents.view} path={path} line={line} center={!contents.restoring} pane={contents.pane} touch={contents.touch} reading={contents.reading} pull={contents.pull} />
		</main>
	);
}

/** The answers that say there is no such file now. A read that failed in another way says so, as always. */
const isGone = (answer: WorktreeFileResult | null): boolean => answer !== null && ["missing", "not-a-file", "outside", "not-listed"].includes(answer.outcome);

/**
 * Whether a file the app came back to turned out to be gone at its first answer, which `onGone` is then told. Never
 * while this phone keeps an edit of it (`drafted`): the edit is offered even then, so it is never dropped unsaid.
 */
function useGone(answer: WorktreeFileResult | null, onGone: (() => void) | undefined, drafted: boolean): boolean {
	const [unproven, setUnproven] = useState(onGone !== undefined && !drafted);
	const gone = unproven && onGone !== undefined && isGone(answer);
	useEffect(() => {
		if (gone) onGone?.();
		else if (answer !== null) setUnproven(false);
	}, [gone, answer]);
	return gone;
}

/** The file's read as drawn, read again by a pull down, its pane, and where the pane was scrolled to before. A file that is `gone` shows as being read until it closes. */
function useFileContents(file: OpenFile, top: MutableRefObject<number | null> | undefined, gone: boolean) {
	const { read, load } = file;
	const pane = useRef<HTMLDivElement>(null);
	const { pull, touch } = usePull(pane, load);
	useKeepPlace(pane);
	const view = fileView(gone ? null : read.result?.result ?? null, read.problem);
	const restoring = useRef(top?.current ?? null);
	useKeptTop(pane, top, restoring.current, view.result !== null, read.reading);
	return { view, pane, pull, touch, reading: read.reading, restoring: restoring.current !== null };
}

/** The header: back, the path, whether it can be changed, Edit when it can be, the connection, and the file's actions. */
function FileHeader({ path, status, onBack, readOnly, edit, actions }: { path: string; status: Status; onBack: () => void; readOnly: boolean; edit: { disabled: boolean; onEdit: () => void } | null; actions: ReactNode }) {
	return (
		<header className="header diff-header file-header">
			<button type="button" className="back" aria-label="Back to Files" onClick={onBack}>
				<Chevron back size={20} />
			</button>
			<div className="worktree-title">
				<h1 className="diff-path">{path}</h1>
				{readOnly && <span className="row-detail">Read-only</span>}
			</div>
			{edit !== null && <button type="button" className="button-small file-edit" disabled={edit.disabled} onClick={edit.onEdit}>Edit</button>}
			<HeaderButtons />
			<ConnectionStatus status={status} />
			{actions}
		</header>
	);
}

/** The contents: the file, with a pull strip and a failed re-read above it, or the line that stands in place of it. */
function FileBody({ view, path, line, center, pane, touch, reading, pull }: { view: ReturnType<typeof fileView>; path: string; line: number | null | undefined; center: boolean; pane: RefObject<HTMLDivElement | null>; touch: ReturnType<typeof usePull>["touch"]; reading: boolean; pull: number }) {
	if (view.result === null) return <NothingRead notice={view.notice} />;
	const above = <><PullStrip refreshing={reading} pull={pull} />{view.kept !== null && <p className="repository-problem" role="alert">{view.kept}</p>}</>;
	return <FilePreview result={view.result} path={path} line={line} center={center} paneRef={pane} touch={touch} above={above} />;
}

/** The place still to be put back after it was put there once: none, unless a read is still going on. */
const owedAfter = (place: number, reading: boolean): number | null => reading ? place : null;

/**
 * Keeps where the pane is scrolled to in `top`, and puts it back once the contents are drawn, if it was kept before (a
 * kept place of 0 included). The file may show while it is read once more, with the strip above it: as the strip goes
 * the browser moves the place by its height, so the place is put back again then, unless the person scrolled meanwhile.
 */
function useKeptTop(pane: RefObject<HTMLDivElement | null>, top: MutableRefObject<number | null> | undefined, restoring: number | null, drawn: boolean, reading: boolean) {
	/** The place still to be put back, or null once a read has ended or the person scrolled. */
	const owed = useRef(restoring);
	useLayoutEffect(() => {
		const element = pane.current;
		if (!drawn || element === null || owed.current === null) return;
		element.scrollTop = owed.current;
		owed.current = owedAfter(owed.current, reading);
	}, [pane, drawn, reading]);
	useEffect(() => {
		const element = pane.current;
		if (!drawn || element === null || top === undefined) return;
		const kept = () => {
			if (element.scrollTop !== owed.current) owed.current = null;
			top.current = element.scrollTop;
		};
		element.addEventListener("scroll", kept, { passive: true });
		return () => element.removeEventListener("scroll", kept);
	}, [pane, top, drawn]);
}

/** Copy path, Diff, and Previous and Next, on the header's second line (the same line as the connection sideways). */
function FileActions({ path, clipboard, onDiff, changesRead, steps, onStep }: { path: string; clipboard: BrowserClipboard | undefined; onDiff: (() => void) | undefined; changesRead: boolean | undefined; steps: FileSteps | null; onStep: ((target: OpenTarget) => void) | undefined }) {
	const [note, setNote] = useState<string | null>(null);
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
	useEffect(() => () => {
		if (timer.current !== null) clearTimeout(timer.current);
	}, []);
	const copy = () => {
		if (clipboard === undefined) return;
		// Called inside the tap with nothing awaited before it.
		void clipboard.copy(path).then(copied => {
			setNote(copied ? "Path copied" : "The path could not be copied.");
			if (timer.current !== null) clearTimeout(timer.current);
			timer.current = setTimeout(() => setNote(null), COPY_NOTE_MS);
		});
	};
	const step = (target: OpenTarget | null) => target === null || onStep === undefined ? null : () => onStep(target);
	return (
		<div className="file-actions" data-changes={changesRead === undefined ? undefined : changesRead ? "read" : "reading"}>
			<span className="file-copy-note" role="status">{note}</span>
			{clipboard !== undefined && <button type="button" className="file-action" data-action="copy" aria-label="Copy path" onClick={copy}><CopyIcon /></button>}
			{onDiff !== undefined && <button type="button" className="file-action file-action-text" data-action="diff" onClick={onDiff}>Diff</button>}
			{steps !== null && onStep !== undefined && <Stepper previous={step(steps.previous)} next={step(steps.next)} position={`${steps.position} of ${steps.total}`} />}
		</div>
	);
}

function CopyIcon() {
	return (
		<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
			<rect x="7" y="7" width="9" height="10" rx="1.5" />
			<path d="M13 7V4.5A1.5 1.5 0 0 0 11.5 3h-6A1.5 1.5 0 0 0 4 4.5v8A1.5 1.5 0 0 0 5.5 14H7" />
		</svg>
	);
}

/** The offer of an edit this phone kept, once the file is read. */
function KeptDraft({ draft, current, onRestore, onDiscard }: { draft: FileDraft | null; current: WorktreeFileResult | null; onRestore: (start: EditStart) => void; onDiscard: () => void }) {
	if (draft === null || current === null) return null;
	return <DraftOffer draft={draft} onRestore={() => onRestore(startOfDraft(draft, current))} onDiscard={onDiscard} />;
}

/** Why the file cannot be edited now, and that it was read again. */
function FileNotes({ off, problem, changed }: { off: boolean; problem: string | null; changed: boolean }) {
	return (
		<>
			{off && <Note>{PERMISSION_REFUSED.edit}</Note>}
			{problem !== null && <Note>{problem}</Note>}
			{changed && <Note>This file changed on the desktop and was read again.</Note>}
		</>
	);
}

/** The edit kept for this file, once the file is read: none when the file already holds it, which is then dropped. */
function useDraft(drafts: FileDrafts, place: WorktreeFileRequest, current: WorktreeFileResult | null) {
	const [kept, setKept] = useState(() => drafts.read(place));
	const saved = kept !== null && current !== null && draftIsSaved(kept, current);
	useEffect(() => {
		if (saved) drafts.remove(place);
	}, [saved, drafts, place]);
	const discard = () => {
		drafts.remove(place);
		setKept(null);
	};
	return { draft: saved ? null : kept, discard };
}

function Note({ children }: { children: ReactNode }) {
	return <p className="edit-note" role="status">{children}</p>;
}

/** An edit this phone kept, offered before anything else is done with the file. */
function DraftOffer({ draft, onRestore, onDiscard }: { draft: FileDraft; onRestore: () => void; onDiscard: () => void }) {
	return (
		<div className="edit-note" role="status" data-label="draft">
			<p>This phone kept unsaved edits of this file from {draftAge(draft.at, Date.now())}.</p>
			<div className="edit-choices">
				<button type="button" className="button-small" onClick={onRestore}>Restore</button>
				<button type="button" className="button-small" onClick={onDiscard}>Discard</button>
			</div>
		</div>
	);
}

/** Stands in for the contents before the first answer: that the file is being read, or why it could not be. */
function NothingRead({ notice }: { notice: FileNotice | null }) {
	const failed = notice?.failed === true;
	return (
		<div className="file-pane file-notice" data-file="notice">
			<p className={failed ? "repository-problem" : "empty"} role={failed ? "alert" : undefined}>{notice?.text ?? "Reading file…"}</p>
		</div>
	);
}
