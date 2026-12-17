import { type MutableRefObject, type ReactNode, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { WorktreeFileRequest, WorktreeFileResult } from "../../shared/worktree-files";
import type { OpenTarget, FileSteps } from "../file-order";
import { type FileNotice, fileView } from "../files-format";
import type { BrowserClipboard } from "../clipboard";
import type { TerminalDevice } from "../platform";
import { useKeepPlace } from "../use-keep-place";
import { usePull } from "../use-pull";
import { useRead } from "../use-read";
import { FilePreview } from "./FilePreview";
import { Stepper } from "./Stepper";
import { Chevron, ConnectionStatus, PullStrip, type Status } from "./parts";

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
	status: Status;
	/** Goes up whenever the app reads the workspace again, as after a reconnect. The file is read again with it. */
	reloadTick: number;
}

/**
 * The text read of a file, and for a file that is a picture the read of the
 * picture too, so one answer is what the file shows: the picture's when there
 * is one, else the text's.
 */
async function readFile(engine: PhoneEngine, request: WorktreeFileRequest): Promise<WorktreeFileResult> {
	const answer = await engine.readWorktreeFile(request);
	if (answer.outcome !== "read" || answer.image === undefined) return answer;
	return engine.readImageFile(request);
}

/** How long "Path copied" shows. */
const COPY_NOTE_MS = 3000;

/** One file of the worktree, read only (issue 822): the header, then its contents, or a line saying why there are none. */
export function FileScreen({ engine, repository, worktree, path, line, steps = null, onStep, device, onDiff, changesRead, top, onBack, status, reloadTick }: FileScreenProps) {
	const contents = useFileContents({ engine, repository, worktree, path, reloadTick, top });
	return (
		<main className="screen" data-screen="file">
			<FileHeader path={path} status={status} onBack={onBack} actions={<FileActions path={path} clipboard={device?.clipboard} onDiff={onDiff} changesRead={changesRead} steps={steps} onStep={onStep} />} />
			<FileBody view={contents.view} path={path} line={line} center={!contents.restoring} pane={contents.pane} touch={contents.touch} reading={contents.reading} pull={contents.pull} />
		</main>
	);
}

/** The file's read, read again with the workspace and by a pull down, its pane, and where the pane was scrolled to before. */
function useFileContents({ engine, repository, worktree, path, reloadTick, top }: Pick<FileScreenProps, "engine" | "repository" | "worktree" | "path" | "reloadTick" | "top">) {
	const run = useCallback(() => readFile(engine, { repository, worktree, path }), [engine, repository, worktree, path]);
	const [read, load] = useRead(run);
	useEffect(load, [load, reloadTick]);
	const pane = useRef<HTMLDivElement>(null);
	const { pull, touch } = usePull(pane, load);
	useKeepPlace(pane);
	const view = fileView(read.result, read.problem);
	const restoring = useRef(top?.current ?? null);
	useKeptTop(pane, top, restoring, view.result !== null);
	return { view, pane, pull, touch, reading: read.reading, restoring: restoring.current !== null };
}

function FileHeader({ path, status, onBack, actions }: { path: string; status: Status; onBack: () => void; actions: ReactNode }) {
	return (
		<header className="header diff-header file-header">
			<button type="button" className="back" aria-label="Back to Files" onClick={onBack}>
				<Chevron back size={20} />
			</button>
			<div className="worktree-title">
				<h1 className="diff-path">{path}</h1>
				<span className="row-detail">Read-only</span>
			</div>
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

/** Keeps where the pane is scrolled to in `top`, and puts it back once the contents are drawn, if it was kept before (a kept place of 0 included). */
function useKeptTop(pane: RefObject<HTMLDivElement | null>, top: MutableRefObject<number | null> | undefined, restoring: MutableRefObject<number | null>, drawn: boolean) {
	useLayoutEffect(() => {
		const element = pane.current;
		if (!drawn || element === null || restoring.current === null) return;
		element.scrollTop = restoring.current;
	}, [pane, restoring, drawn]);
	useEffect(() => {
		const element = pane.current;
		if (!drawn || element === null || top === undefined) return;
		const kept = () => {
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

/** Stands in for the contents before the first answer: that the file is being read, or why it could not be. */
function NothingRead({ notice }: { notice: FileNotice | null }) {
	const failed = notice?.failed === true;
	return (
		<div className="file-pane file-notice" data-file="notice">
			<p className={failed ? "repository-problem" : "empty"} role={failed ? "alert" : undefined}>{notice?.text ?? "Reading file…"}</p>
		</div>
	);
}
