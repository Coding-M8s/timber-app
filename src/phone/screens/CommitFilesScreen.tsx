import type { DiffImageResult, DiffImageSide } from "../../shared/diff-images";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CommitSummary } from "../../shared/commit-history";
import type { FileChange, FileChangeTarget, FileDiffResult } from "../../shared/file-changes";
import type { PhoneEngine } from "../../shared/phone/methods";
import { type CommitFilesView, NO_FILES_CHANGED, commitFileAsked, commitFilesView, commitLook } from "../commit-format";
import { MORE_CHANGED_NOTE, changedLabel } from "../phone-format";
import { type SpotKeeper, memorySpot } from "../places";
import { fileKey } from "../../mainview/changes-format";
import { LIST_PLACES, useHoldPlace } from "../use-hold-place";
import { useKeepPlace } from "../use-keep-place";
import { readFailed, useRead, useReadAgain } from "../use-read";
import { useSpot } from "../use-spot";
import { FileRow } from "./ChangesPanel";
import { DiffScreen } from "./DiffScreen";
import { Chevron, ConnectionStatus, HeaderButtons, type Status } from "./parts";

export interface CommitFilesScreenProps {
	engine: PhoneEngine;
	repository: string;
	worktree: string;
	/** The commit as the list has it. */
	commit: CommitSummary;
	status: Status;
	/** Goes up whenever the app reads the workspace again. A read that failed is tried again with it. */
	reloadTick: number;
	onBack: () => void;
}

const NOTHING = () => undefined;

/**
 * One commit and the files it changed, read only (issue 818), and the diff of one of them over it. Both are this
 * component, so going back from a diff finds the files as they were, at the same place.
 */
export function CommitFilesScreen({ engine, repository, worktree, commit, status, reloadTick, onBack }: CommitFilesScreenProps) {
	const view = useCommitFiles(engine, repository, worktree, commit.hash, reloadTick);
	const { files } = view;
	const diff = useCommitDiffRead(engine, repository, worktree, commit.hash, files);
	const [opened, setOpened] = useState<FileChangeTarget | null>(null);
	const [spot] = useState(memorySpot);
	const close = useCallback(() => setOpened(null), []);

	if (opened !== null) {
		return (
			<DiffScreen key={`${opened.path}\0${opened.previousPath ?? ""}`} engine={engine} request={diff.request} fixed={diff.fixed} backLabel="Back to files" target={opened} listed={files} onBack={close} onStep={setOpened} onGone={NOTHING} status={status} reloadTick={reloadTick} />
		);
	}
	return <CommitFiles commit={commit} view={view} spot={spot} status={status} onBack={onBack} onOpen={setOpened} />;
}

/** The commit's files, read when the screen opens. A commit cannot change, so they are read again only after a read that failed, with the workspace. */
function useCommitFiles(engine: PhoneEngine, repository: string, worktree: string, commit: string, reloadTick: number): CommitFilesView {
	const run = useCallback(() => engine.readCommitFiles({ repository, worktree, commit }), [engine, repository, worktree, commit]);
	const [read, load, loadQuiet] = useRead(run);
	useEffect(load, [load]);
	useReadAgain(reloadTick, readFailed(read) ? loadQuiet : NOTHING);
	return useMemo(() => commitFilesView(read), [read]);
}

/** The read of one file's diff of a commit, for a file of its list, with the worktree the Diff screen names. */
function useCommitDiffRead(engine: PhoneEngine, repository: string, worktree: string, commit: string, files: readonly FileChange[] | null) {
	const request = useMemo(() => ({ repository, worktree, compare: "base" as const }), [repository, worktree]);
	const read = useCallback(async (target: FileChangeTarget): Promise<FileDiffResult> => {
		const file = commitFileAsked(files, target);
		if (file === null) return { outcome: "failed", message: `This commit did not change ${target.path}.` };
		return engine.readCommitFileDiff({ repository, worktree, commit, file });
	}, [engine, repository, worktree, commit, files]);
	// The pictures of an image of the commit (issue 1528).
	const readImage = useCallback(async (target: FileChangeTarget, side: DiffImageSide): Promise<DiffImageResult> => {
		const file = commitFileAsked(files, target);
		if (file === null) return { outcome: "failed", message: `This commit did not change ${target.path}.` };
		return engine.readCommitImage({ repository, worktree, commit, file, side });
	}, [engine, repository, worktree, commit, files]);
	return { request, fixed: { diff: read, image: readImage } };
}

/** The commit's head, then its files as the Changes list draws them, or the line that stands in their place. */
function CommitFiles({ commit, view, spot, status, onBack, onOpen }: { commit: CommitSummary; view: CommitFilesView; spot: SpotKeeper; status: Status; onBack: () => void; onOpen: (file: FileChangeTarget) => void }) {
	const scroller = useRef<HTMLDivElement>(null);
	// The files are on screen again, as after a diff: back to where they were.
	useSpot(scroller, spot, view.files !== null, LIST_PLACES);
	useKeepPlace(scroller);
	useHoldPlace(scroller);
	const look = commitLook(commit, Date.now());
	return (
		<main className="screen" data-screen="commit-files" data-commit-hash={commit.hash}>
			<header className="header diff-header commit-head">
				<button type="button" className="back" aria-label="Back to Commit history" onClick={onBack}>
					<Chevron back size={20} />
				</button>
				<div className="worktree-title">
					<h1 className="commit-title" data-commit-subject="true">{look.subject}</h1>
					<span className="row-detail commit-facts" data-commit-facts="true">{look.author} · <span title={look.date}>{look.date}</span> · <span className="commit-hash">{look.hash}</span></span>
				</div>
				<HeaderButtons />
				<ConnectionStatus status={status} />
			</header>
			<div ref={scroller} className="scroller commit-file-list" data-panel="commit-files">
				{view.problem !== null && <p className="repository-problem" role="alert">{view.problem}</p>}
				{view.loading && <p className="empty" data-loading="true">Reading files…</p>}
				{view.files !== null && <CommitFileList files={view.files} more={view.more} onOpen={onOpen} />}
			</div>
		</main>
	);
}

function CommitFileList({ files, more, onOpen }: { files: FileChange[]; more: boolean; onOpen: (file: FileChangeTarget) => void }) {
	if (files.length === 0) return <p className="empty">{NO_FILES_CHANGED}</p>;
	return (
		<>
			<div className="repository-name" data-label="changed">{changedLabel(files.length, more)}</div>
			{files.map(file => <FileRow key={fileKey(file)} file={file} onOpen={onOpen} />)}
			{more && <p className="note">{MORE_CHANGED_NOTE}</p>}
		</>
	);
}
