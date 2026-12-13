import { useCallback, useEffect, useRef } from "react";
import type { DiffHunk, DiffSection, FileChangeTarget, FileChangesRequest } from "../../shared/file-changes";
import type { PhoneEngine } from "../../shared/phone/methods";
import { changedWords } from "../../mainview/diff-words";
import { type DiffView, diffView } from "../phone-format";
import { useKeepPlace } from "../use-keep-place";
import { useRead } from "../use-read";
import { Chevron, ConnectionStatus, Marks, type Status } from "./parts";

/** How long "No longer changed" shows before the screen goes back to the list. */
export const NO_LONGER_CHANGED_MS = 1500;

export interface DiffScreenProps {
	engine: PhoneEngine;
	request: FileChangesRequest;
	target: FileChangeTarget;
	onBack: () => void;
	/** The file is no longer changed: the list is read again. */
	onGone: () => void;
	status: Status;
	/** Goes up whenever the app reads the workspace again, as after a reconnect. The diff is read again with it. */
	reloadTick: number;
}

/** One file's diff, read only: header, then the lines on the pane, or one line saying why there are none. */
export function DiffScreen({ engine, request, target, onBack, onGone, status, reloadTick }: DiffScreenProps) {
	const run = useCallback(() => engine.readFileDiff({ ...request, file: target }), [engine, request, target]);
	const [read, load] = useRead(run);
	useEffect(load, [load, reloadTick]);

	const view = diffView(read.result, read.problem, target);
	const { gone } = view;
	useEffect(() => {
		if (!gone) return;
		const timer = setTimeout(onGone, NO_LONGER_CHANGED_MS);
		return () => clearTimeout(timer);
	}, [gone, onGone]);

	return (
		<main className="screen" data-screen="diff">
			<header className="header diff-header">
				<button type="button" className="back" aria-label="Back to Changes" onClick={onBack}>
					<Chevron back size={20} />
				</button>
				<div className="worktree-title">
					<h1 className="diff-path">{target.path}</h1>
					<span className="row-detail">Read-only<Marks marks={view.counts} /></span>
				</div>
				<ConnectionStatus status={status} />
			</header>
			{view.kept !== null && <p className="repository-problem" role="alert">{view.kept}</p>}
			{view.showing ? <DiffPane sections={view.sections} /> : <DiffNotice view={view} />}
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

/** The diff as plain text lines in the pane. No syntax colors, which keeps the editor's packages out of this page. */
function DiffPane({ sections }: { sections: DiffSection[] }) {
	const pane = useRef<HTMLDivElement>(null);
	useKeepPlace(pane);
	return (
		<div ref={pane} className="diff-pane" data-diff="text">
			<div className="diff-inner">
				{sections.map((section, index) => (
					<div key={index} className="diff-section">
						{section.header.map((line, each) => <div key={each} className="diff-hunk">{line}</div>)}
						{section.hunks.map((hunk, each) => <Hunk key={each} hunk={hunk} />)}
					</div>
				))}
			</div>
		</div>
	);
}

const MARKERS = { added: "+ ", removed: "− ", context: "  ", note: "  " } as const;

function Hunk({ hunk }: { hunk: DiffHunk }) {
	const words = changedWords(hunk.lines);
	return (
		<>
			<div className="diff-hunk" data-line="hunk">{hunk.header}</div>
			{hunk.lines.map((line, index) => {
				const range = words[index] ?? null;
				return (
					<div key={index} className={`diff-line ${line.kind}`} data-line={line.kind}>
						<span className="diff-marker" aria-hidden="true">{MARKERS[line.kind]}</span>
						<span className="diff-text">
							{range === null
								? line.text
								: <>{line.text.slice(0, range.from)}<span className={`diff-word ${line.kind}`}>{line.text.slice(range.from, range.to)}</span>{line.text.slice(range.to)}</>}
						</span>
					</div>
				);
			})}
		</>
	);
}
