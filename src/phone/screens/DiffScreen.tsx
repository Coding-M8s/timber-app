import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import type { DiffImageResult, DiffImageSide } from "../../shared/diff-images";
import { type FileChange, type FileChangeTarget, type FileChangesRequest, type FileDiff, type FileDiffResult, unchangedReadable } from "../../shared/file-changes";
import type { PhoneEngine } from "../../shared/phone/methods";
import { type FileNeighbors, fileNeighbors } from "../diff-neighbors";
import { steadyResult } from "../diff-same";
import { type DiffView, diffView } from "../phone-format";
import type { SpotKeeper } from "../places";
import { readFailed, useRead, useReadAgain } from "../use-read";
import { useUnchangedLines } from "../use-unchanged-lines";
import { DiffNav } from "./DiffNav";
import { DiffPictures, type DiffPicturesProps } from "./DiffPictures";
import { DiffPane } from "./DiffPane";
import { Chevron, ConnectionStatus, HeaderButtons, Marks, type Status } from "./parts";

/** How long "No longer changed" shows before the screen goes back to the list. */
const NO_LONGER_CHANGED_MS = 1500;

/** The reads of a diff that cannot change. Each the same function for as long as the diff is the same. */
export interface FixedDiff {
	diff: (target: FileChangeTarget) => Promise<FileDiffResult>;
	/** One side of its picture (issue 1528). */
	image: (target: FileChangeTarget, side: DiffImageSide) => Promise<DiffImageResult>;
}

export interface DiffScreenProps {
	engine: PhoneEngine;
	/** The list's request: its `compare` is the comparison the list answered, so the diff is that comparison's. */
	request: FileChangesRequest;
	target: FileChangeTarget;
	/**
	 * The reads of a diff that cannot change, a commit's (issue 818), in place of the desktop's reads of the list's
	 * comparison. It is read again only after a read that failed,
	 * and its unchanged lines do not open, since its answer names no file on disk.
	 */
	fixed?: FixedDiff | undefined;
	/** The files on the list now, for Previous file and Next file and for telling whether the file's unchanged lines can be read. Null before the list is read. */
	listed: readonly FileChange[] | null;
	onBack: () => void;
	/** Open another file of the list in place of this one. Absent when the diff was opened from the File screen: there is no stepping. */
	onStep?: ((file: FileChangeTarget) => void) | undefined;
	/** The label of the Back button. Default: Back to Changes. */
	backLabel?: string | undefined;
	/** The file is no longer changed: the list is read again. */
	onGone: () => void;
	/**
	 * Where the person left off in it (issue 911): where it is scrolled to, and whether the app came back to it, so that
	 * when it is gone by now `onGone` runs at once and nothing is said. Absent means not kept, as for a file's own diff.
	 */
	kept?: { spot: SpotKeeper; restored: boolean } | undefined;
	status: Status;
	/** Goes up whenever the app reads the workspace again, as after a reconnect. The diff is read again with it. */
	reloadTick: number;
	/** A control for the header, such as the comparison's switch between two attempts. */
	switcher?: ReactNode;
	/** The line of the new file to show first, when a review's finding opened the diff (issue 1520). */
	line?: number | null | undefined;
	/** The files before and after this one, when they are not those of `listed`: the comparison's list joins two. Null shows no step buttons. */
	neighbors?: FileNeighbors | null | undefined;
}

/** The diff that was read, if any, and whether its unchanged lines can be read: the file on disk is its new side. */
function foldingOf(result: FileDiffResult | null, listed: readonly FileChange[] | null): { diff: FileDiff | null; foldable: boolean } {
	if (result === null || result.outcome !== "read") return { diff: null, foldable: false };
	return { diff: result.diff, foldable: result.file !== null && listed !== null && unchangedReadable(result.file, listed) };
}

const NOTHING = () => undefined;

/**
 * The diff, read when the screen opens and again, quietly, with the workspace and at each edit the desktop tells of, and
 * its answer kept steady. A `fixed` one is read again only with the workspace, after a read that failed.
 */
function useDiffRead({ engine, request, target, fixed, reloadTick }: Pick<DiffScreenProps, "engine" | "request" | "target" | "fixed" | "reloadTick">) {
	const readFixed = fixed?.diff;
	const run = useCallback(() => readFixed === undefined ? engine.readFileDiff({ ...request, file: target }) : readFixed(target), [engine, request, target, readFixed]);
	const [read, load, loadQuiet] = useRead(run);
	useEffect(load, [load]);
	// The workspace was read again, as after a reconnect, or the desktop says this worktree's files were edited: no strip, no jump.
	const live = fixed === undefined;
	useReadAgain(reloadTick, live || readFailed(read) ? loadQuiet : NOTHING);
	useEffect(() => live ? engine.onWorktreeEdited(edited => {
		if (edited.repository === request.repository && edited.worktree === request.worktree) loadQuiet();
	}) : undefined, [engine, live, request.repository, request.worktree, loadQuiet]);
	// A diff read again with nothing changed stays the same object, so what is kept on it, and its colors, stay.
	const steady = useRef(read.result);
	steady.current = steadyResult(steady.current, read.result);
	return { read, load, result: steady.current };
}

/** Whether a diff the app came back to turned out, at its first answer, not to be there any more: no longer changed, or in a worktree no longer listed. A read that failed says so, as always. */
function useGone(restored: boolean, answer: FileDiffResult | null): boolean {
	const [unproven, setUnproven] = useState(restored);
	const gone = unproven && answer !== null && (answer.outcome === "not-listed" || (answer.outcome === "read" && answer.diff.kind === "unchanged"));
	useEffect(() => {
		if (answer !== null && !gone) setUnproven(false);
	}, [answer, gone]);
	return gone;
}

/** What the diff shows, and, once the file is no longer changed, `onGone`: at once and unsaid for one the app came back to, else after the line that says so was up a moment. */
function useShownDiff(result: FileDiffResult | null, problem: string | null, target: FileChangeTarget, restored: boolean, onGone: () => void): DiffView {
	const lost = useGone(restored, result);
	const view = diffView(lost ? null : result, problem, target);
	const gone = lost || view.gone;
	useEffect(() => {
		if (!gone) return;
		if (lost) return onGone();
		const timer = setTimeout(onGone, NO_LONGER_CHANGED_MS);
		return () => clearTimeout(timer);
	}, [gone, lost, onGone]);
	return view;
}

/** One file's diff, read only: header, then the lines on the pane, or one line saying why there are none. */
export function DiffScreen({ engine, request, target, fixed, listed, onBack, onStep, backLabel = "Back to Changes", onGone, kept, status, reloadTick, switcher, neighbors, line }: DiffScreenProps) {
	const { read, load, result } = useDiffRead({ engine, request, target, fixed, reloadTick });
	const view = useShownDiff(result, read.problem, target, kept?.restored === true, onGone);
	const { diff, foldable } = foldingOf(result, listed);
	const unchanged = useUnchangedLines({ engine, request, target, result, diff, reread: load });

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
				<HeaderButtons />
				<ConnectionStatus status={status} />
				{switcher}
				<Steps listed={listed} target={target} neighbors={neighbors} onStep={onStep} />
			</header>
			<DiffProblems kept={view.kept} unchanged={unchanged.problem} />
			{view.showing
				? <DiffPane path={target.path} sections={view.sections} foldable={foldable} unchanged={unchanged} spot={kept?.spot} line={line} />
				: <NoLines binary={diff?.kind === "binary"} view={view} engine={engine} request={request} target={target} listed={listed} result={result} fixedImage={fixed?.image} reloadTick={reloadTick} />}
		</main>
	);
}

/** Above the lines: why the latest read failed while the diff before it shows, and why a row of unchanged lines opened nothing. */
function DiffProblems({ kept, unchanged }: { kept: DiffView["kept"]; unchanged: string | null }) {
	return (
		<>
			{kept !== null && <p className="repository-problem" role="alert">{kept}</p>}
			{unchanged !== null && <p className="repository-problem diff-fold-problem" role="alert" data-problem="unchanged">{unchanged}</p>}
		</>
	);
}

/** Previous file and Next file, when there is a list to step through: the neighbors given, or else those of `listed`. */
function Steps({ listed, target, neighbors: given, onStep }: Pick<DiffScreenProps, "listed" | "target" | "neighbors" | "onStep">) {
	if (onStep === undefined) return null;
	const neighbors = given === undefined ? fileNeighbors(listed, target) : given;
	return neighbors === null ? null : <DiffNav neighbors={neighbors} onStep={onStep} />;
}

/** What fills the screen when there are no lines: the pictures of a binary file that is an image (issue 1528), else one line. */
function NoLines({ binary, view, ...pictures }: Omit<DiffPicturesProps, "fallback"> & { binary: boolean; view: DiffView }) {
	const notice = <DiffNotice view={view} />;
	return binary ? <DiffPictures {...pictures} fallback={notice} /> : notice;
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
