import { useCallback, useEffect, useRef } from "react";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { WorktreeFileRequest, WorktreeFileResult } from "../../shared/worktree-files";
import { type FileNotice, fileView } from "../files-format";
import { useKeepPlace } from "../use-keep-place";
import { usePull } from "../use-pull";
import { useRead } from "../use-read";
import { FilePreview } from "./FilePreview";
import { Chevron, ConnectionStatus, PullStrip, type Status } from "./parts";

export interface FileScreenProps {
	engine: PhoneEngine;
	/** The repository's path and the worktree's, as Timber lists them. */
	repository: string;
	worktree: string;
	/** The file's path relative to the worktree. */
	path: string;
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

/** One file of the worktree, read only (issue 822): the header, then its contents, or a line saying why there are none. */
export function FileScreen({ engine, repository, worktree, path, onBack, status, reloadTick }: FileScreenProps) {
	const run = useCallback(() => readFile(engine, { repository, worktree, path }), [engine, repository, worktree, path]);
	const [read, load] = useRead(run);
	useEffect(load, [load, reloadTick]);
	const pane = useRef<HTMLDivElement>(null);
	const { pull, touch } = usePull(pane, load);
	useKeepPlace(pane);
	const view = fileView(read.result, read.problem);
	return (
		<main className="screen" data-screen="file">
			<header className="header diff-header">
				<button type="button" className="back" aria-label="Back to Files" onClick={onBack}>
					<Chevron back size={20} />
				</button>
				<div className="worktree-title">
					<h1 className="diff-path">{path}</h1>
					<span className="row-detail">Read-only</span>
				</div>
				<ConnectionStatus status={status} />
			</header>
			{view.result === null
				? <NothingRead notice={view.notice} />
				: <FilePreview result={view.result} path={path} paneRef={pane} touch={touch} above={<><PullStrip refreshing={read.reading} pull={pull} />{view.kept !== null && <p className="repository-problem" role="alert">{view.kept}</p>}</>} />}
		</main>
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
