import { useMemo, useState } from "react";
import type { LandingMergeSide } from "../../shared/landing";
import { fileLines, shownSections } from "../diff-unchanged";
import { LANDING_TEXT } from "../landing-format";
import { CommitDiffLines } from "./CommitDiffTab";
import { LineCounts } from "./LineCounts";

/**
 * One side of a resolved conflict, or its result (issue 1538), drawn with the
 * app's diff lines, its unchanged lines behind the diff's own rows.
 */
export function LandingDiff({ title, path, side }: { title: string; path: string; side: LandingMergeSide }) {
	const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
	const lines = useMemo(() => side.text === null ? null : fileLines(side.text), [side.text]);
	// The gaps are told apart by their section and first line.
	const sections = useMemo(() => side.diff.kind !== "text" ? [] : side.diff.sections.flatMap((section, at) =>
		shownSections({ kind: "text", sections: [section] }, lines, gap => open.has(`${at}:${gap.from}`))), [side.diff, lines, open]);
	const nothing = side.diff.kind === "unchanged" ? LANDING_TEXT.removedSide : side.diff.kind === "text" ? null : LANDING_TEXT.noMergeText;
	return (
		<section className="changes-diff landing-diff" data-layout="unified" aria-label={title}>
			<div className="diff-title">
				<span className="diff-path" title={title}>{title}</span>
				<LineCounts file={side} />
			</div>
			<div className="diff-body" tabIndex={0} aria-label={`Changes of ${path}: ${title}`}>
				{nothing === null
					? <CommitDiffLines path={path} sections={sections} onExpand={(section, from) => setOpen(before => new Set(before).add(`${section}:${from}`))} />
					: <p className="diff-reading">{nothing}</p>}
			</div>
		</section>
	);
}
