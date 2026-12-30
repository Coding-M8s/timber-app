import { useMemo, useState } from "react";
import type { DiffSection } from "../../shared/file-changes";
import { shortCommit } from "../../shared/file-changes";
import type { Repository, Worktree } from "../../shared/model";
import { describeCommitDiffNotice } from "../commit-graph-format";
import type { ShownHunk, ShownSection } from "../diff-unchanged";
import { useStore } from "../store/react";
import type { CommitDiffTab as CommitDiffTabState } from "../store/state";
import { LineCounts } from "./LineCounts";
import { DiffSectionHeader, DiffText, markerOf, useDiffMarks } from "./DiffText";
import { UnchangedRow } from "./DiffView";
import { StepButtons } from "./StepButtons";
import { KindLetter } from "./KindLetter";

const NO_SECTIONS: readonly DiffSection[] = [];

/**
 * The lines of a commit's file, one column, colored as the Changes view's
 * diffs are. Read-only: no notes. A landing's review (issue 1538) draws with
 * it too, with the unchanged lines between hunks as `ShownSection`s, which
 * `onExpand` shows.
 */
export function CommitDiffLines({ path, sections, onExpand }: { path: string; sections: readonly (DiffSection | ShownSection)[]; onExpand?: (section: number, from: number) => void }) {
	const marks = useDiffMarks(path, sections);
	return (
		<>
			{sections.map((section, sectionIndex) => (
				<div key={sectionIndex} className="diff-section">
					<DiffSectionHeader lines={section.header} />
					{section.hunks.map((hunk, hunkIndex) => {
						const gap = "unchanged" in hunk ? (hunk as ShownHunk).unchanged : null;
						if (gap !== null && !gap.shown) return <UnchangedRow key={hunkIndex} count={gap.count} onExpand={() => onExpand?.(sectionIndex, gap.from)} />;
						return (
						<div key={hunkIndex} className={gap === null ? "diff-hunk" : "diff-hunk unchanged"}>
							{hunk.header !== "" && <div className="diff-hunk-header">{hunk.header}</div>}
							{hunk.lines.map((line, lineIndex) => (
								<div key={lineIndex} className={`diff-line ${line.kind}`}>
									<span className="diff-number">{line.oldLine ?? ""}</span>
									<span className="diff-number">{line.newLine ?? ""}</span>
									<span className="diff-marker" aria-hidden="true">{markerOf(line)}</span>
									<DiffText text={line.text} kind={line.kind} spans={marks.colors?.[sectionIndex]?.[hunkIndex]?.[lineIndex]} word={marks.words[sectionIndex]?.[hunkIndex]?.[lineIndex] ?? null} />
								</div>
							))}
						</div>
						);
					})}
				</div>
			))}
		</>
	);
}

/** The body of a commit's diff tab: reading, a failure, a notice, or the lines. */
function body(tab: CommitDiffTabState, sections: readonly DiffSection[]) {
	const result = tab.diff;
	if (result === null) return <p className="diff-reading" role="status">Reading the diff</p>;
	if (result.outcome !== "read") {
		return (
			<div className="sidebar-error diff-problem" role="alert">
				<p className="sidebar-error-title">Could not show the changes of {tab.file.path}</p>
				<p className="sidebar-error-text">{result.message}</p>
			</div>
		);
	}
	const notice = describeCommitDiffNotice(result.diff);
	return (
		<>
			{notice !== null && (
				<div className="diff-notice">
					<p className="empty-title">{notice.title}</p>
					<p className="empty-text">{notice.text}</p>
				</div>
			)}
			<CommitDiffLines path={tab.file.path} sections={sections} />
		</>
	);
}

/**
 * A commit's diff tab (issue 836): one file of a commit opened from the
 * Changes view's graph, against the commit's first parent. Its title line
 * has Previous file and Next file, which go through the commit's files
 * round at either end, the file, the commit's short hash and subject, its
 * counts, and Close. Read-only: no notes, no Viewed, one column.
 */
export function CommitDiffTab({ worktree, tab }: { repository: Repository; worktree: Worktree; tab: CommitDiffTabState }) {
	const store = useStore();
	const [stepped, setStepped] = useState("");
	const sections = useMemo(() => tab.diff?.outcome === "read" && tab.diff.diff.kind === "text" ? tab.diff.diff.sections : NO_SECTIONS, [tab.diff]);
	const several = tab.files.length > 1;
	const step = (by: 1 | -1) => void store.stepCommitFile(tab.id, by).then(file => {
		if (file === null) return;
		const at = tab.files.findIndex(candidate => candidate.path === file.path && candidate.previousPath === file.previousPath);
		setStepped(`${file.path}, file ${at + 1} of ${tab.files.length}`);
	});
	return (
		<section className="changes-diff commit-diff" data-layout="unified" aria-label={`Diff of ${tab.file.path} in commit ${shortCommit(tab.commit.hash)}`} data-worktree={worktree.id}>
			<span className="visually-hidden" role="status">{stepped}</span>
			<div className="diff-title">
				<StepButtons previous={several} next={several} onStep={step} />
				<KindLetter file={tab.file} />
				<span className="diff-path" title={tab.file.path}>
					{tab.file.previousPath !== null && <span className="diff-previous">{tab.file.previousPath} → </span>}
					{tab.file.path}
				</span>
				<span className="diff-area" title={tab.commit.subject}>
					<span className="commit-hash">{shortCommit(tab.commit.hash)}</span> {tab.commit.subject}
				</span>
				<LineCounts file={tab.file} />
				<span className="diff-actions">
					<button type="button" className="button quiet diff-close" title={`Close the diff of ${tab.file.path}`} onClick={() => store.closeCommitDiff(tab.id)}>Close</button>
				</span>
			</div>
			<div className="diff-body" tabIndex={0} aria-label={`Changes of ${tab.file.path}`}>
				{body(tab, sections)}
			</div>
		</section>
	);
}
