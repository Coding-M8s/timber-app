import { useCallback, useEffect, useRef } from "react";
import { type FileChange, type FileChangeTarget, type FileChangesRequest, type FileDiff, type FileDiffResult, unchangedReadable } from "../../shared/file-changes";
import type { PhoneEngine } from "../../shared/phone/methods";
import { fileNeighbors } from "../diff-neighbors";
import { steadyResult } from "../diff-same";
import { type DiffView, diffView } from "../phone-format";
import { useRead, useReadAgain } from "../use-read";
import { useUnchangedLines } from "../use-unchanged-lines";
import { DiffNav } from "./DiffNav";
import { DiffPane } from "./DiffPane";
import { Chevron, ConnectionStatus, Marks, type Status } from "./parts";

/** How long "No longer changed" shows before the screen goes back to the list. */
const NO_LONGER_CHANGED_MS = 1500;

export interface DiffScreenProps {
	engine: PhoneEngine;
	/** The list's request: its `compare` is the comparison the list answered, so the diff is that comparison's. */
	request: FileChangesRequest;
	target: FileChangeTarget;
	/** The files on the list now, for Previous file and Next file and for telling whether the file's unchanged lines can be read. Null before the list is read. */
	listed: readonly FileChange[] | null;
	onBack: () => void;
	/** Open another file of the list in place of this one. Absent when the diff was opened from the File screen: there is no stepping. */
	onStep?: ((file: FileChangeTarget) => void) | undefined;
	/** The label of the Back button. Default: Back to Changes. */
	backLabel?: string | undefined;
	/** The file is no longer changed: the list is read again. */
	onGone: () => void;
	status: Status;
	/** Goes up whenever the app reads the workspace again, as after a reconnect. The diff is read again with it. */
	reloadTick: number;
}

/** The diff that was read, if any, and whether its unchanged lines can be read: the file on disk is its new side. */
function foldingOf(result: FileDiffResult | null, listed: readonly FileChange[] | null): { diff: FileDiff | null; foldable: boolean } {
	if (result === null || result.outcome !== "read") return { diff: null, foldable: false };
	return { diff: result.diff, foldable: result.file !== null && listed !== null && unchangedReadable(result.file, listed) };
}

/** The diff, read when the screen opens and again, quietly, with the workspace and at each edit the desktop tells of, and its answer kept steady. */
function useDiffRead(engine: PhoneEngine, request: FileChangesRequest, target: FileChangeTarget, reloadTick: number) {
	const run = useCallback(() => engine.readFileDiff({ ...request, file: target }), [engine, request, target]);
	const [read, load, loadQuiet] = useRead(run);
	useEffect(load, [load]);
	// The workspace was read again, as after a reconnect, or the desktop says this worktree's files were edited: no strip, no jump.
	useReadAgain(reloadTick, loadQuiet);
	useEffect(() => engine.onWorktreeEdited(edited => {
		if (edited.repository === request.repository && edited.worktree === request.worktree) loadQuiet();
	}), [engine, request.repository, request.worktree, loadQuiet]);
	// A diff read again with nothing changed stays the same object, so what is kept on it, and its colors, stay.
	const steady = useRef(read.result);
	steady.current = steadyResult(steady.current, read.result);
	return { read, load, result: steady.current };
}

/** One file's diff, read only: header, then the lines on the pane, or one line saying why there are none. */
export function DiffScreen({ engine, request, target, listed, onBack, onStep, backLabel = "Back to Changes", onGone, status, reloadTick }: DiffScreenProps) {
	const { read, load, result } = useDiffRead(engine, request, target, reloadTick);

	const view = diffView(result, read.problem, target);
	const { gone } = view;
	useEffect(() => {
		if (!gone) return;
		const timer = setTimeout(onGone, NO_LONGER_CHANGED_MS);
		return () => clearTimeout(timer);
	}, [gone, onGone]);

	const { diff, foldable } = foldingOf(result, listed);
	const unchanged = useUnchangedLines({ engine, request, target, result, diff, reread: load });
	const neighbors = onStep === undefined ? null : fileNeighbors(listed, target);

	return (
		<main className="screen" data-screen="diff">
			<header className="header diff-header">
				<button type="button" className="back" aria-label={backLabel} onClick={onBack}>
					<Chevron back size={20} />
				</button>
				<div className="worktree-title">
					<h1 className="diff-path">{target.path}</h1>
					<span className="row-detail">Read-only<Marks marks={view.counts} /></span>
				</div>
				<ConnectionStatus status={status} />
				{neighbors !== null && onStep !== undefined && <DiffNav neighbors={neighbors} onStep={onStep} />}
			</header>
			{view.kept !== null && <p className="repository-problem" role="alert">{view.kept}</p>}
			{unchanged.problem !== null && <p className="repository-problem diff-fold-problem" role="alert" data-problem="unchanged">{unchanged.problem}</p>}
			{view.showing ? <DiffPane path={target.path} sections={view.sections} foldable={foldable} unchanged={unchanged} /> : <DiffNotice view={view} />}
		</main>
	);
}

/** The one line that stands where the lines would be. */
function DiffNotice({ view }: { view: DiffView }) {
	return (
		<div className="diff-pane diff-notice">
			{view.loading
				? <p className="empty">Reading diff…</p>
				: <p className={view.failed ? "repository-problem" : "empty"} role={view.role}>{view.notice}</p>}
		</div>
	);
}
