import { memo } from "react";
import type { SuggestedIssue } from "../../shared/issue-search";
import { LabelChips } from "../../mainview/components/IssueParts";
import { issueKeyLabel } from "../../mainview/issue-format";
import { detailsHere } from "../../mainview/issue-details-format";
import { BLOCKED_MARK } from "../../mainview/start-work-format";
import { webLink } from "../../shared/terminal";
import { OutArrow } from "../../mainview/components/WorktreeRow";
import { Chevron } from "./parts";

/** How many labels a row names before "+N". */
const ROW_LABELS = 3;

export interface IssueRowProps {
	issue: SuggestedIssue;
	/** Whether the status is named, where the column does not say it. */
	showStatus: boolean;
	githubRepository: string | null;
	onOpen: (issue: SuggestedIssue) => void;
}

/**
 * One issue of the column: its key, title, labels, who has it, and whether
 * it is blocked or has a worktree. A tap opens it here. An issue of another
 * GitHub repository is a link, since its details cannot be read here. Every
 * word is the tracker's, shown as text. Memoized: a list of 500 draws once.
 */
export const IssueRow = memo(function IssueRow({ issue, showStatus, githubRepository, onOpen }: IssueRowProps) {
	const inside = (
		<span className="row-text">
			<span className="issue-row-line">
				<span className="issue-row-key">{issueKeyLabel(issue.tracker, issue.key)}</span>
				{showStatus && <span className="row-detail">{issue.status.name}</span>}
				{issue.blocked === true && <span className="issue-row-blocked">{BLOCKED_MARK}</span>}
				{issue.worktree !== null && <span className="row-detail">Worktree</span>}
			</span>
			<span className="issue-row-title">{issue.title}</span>
			<RowLabels labels={issue.labels} />
			<span className="row-detail">{issue.assignee ?? "Unassigned"}</span>
		</span>
	);
	if (detailsHere(issue.tracker, issue.url, githubRepository)) {
		return <button type="button" className="row issue-row" data-issue={issue.key} onClick={() => onOpen(issue)}>{inside}<Chevron /></button>;
	}
	const href = webLink(issue.url);
	if (href === null) return <div className="row issue-row" data-issue={issue.key}>{inside}</div>;
	return <a className="row issue-row" data-issue={issue.key} href={href} target="_blank" rel="noopener noreferrer">{inside}<OutArrow /></a>;
});

/** The first labels, and how many more. Not buttons: the row is one. */
function RowLabels({ labels }: { labels: readonly string[] | null }) {
	if (labels === null || labels.length === 0) return null;
	const more = labels.length - ROW_LABELS;
	return (
		<span className="issue-row-labels">
			<LabelChips labels={labels.slice(0, ROW_LABELS)} />
			{more > 0 && <span className="row-detail">+{more}</span>}
		</span>
	);
}
