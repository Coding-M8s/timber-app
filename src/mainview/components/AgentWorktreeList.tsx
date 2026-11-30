import { type ReactNode, useId } from "react";
import type { Worktree } from "../../shared/model";
import type { AgentListRows } from "../agent-worktree-rows";
import type { AgentListLook } from "./agent-worktrees-parts";
import { StatusGlyph } from "./StatusGlyph";

export interface AgentWorktreeListProps {
	list: AgentListRows;
	look: AgentListLook;
	/** Open or collapse the list, and remember it. */
	onToggle: () => void;
	/** The row of one agent worktree, which never moves. */
	render: (worktree: Worktree) => ReactNode;
}

/**
 * The agent worktrees a session made, under the row of the worktree it ran
 * in (issue 503): a toggle line naming their count, collapsed by default,
 * which while collapsed sums up their agents' states in the most urgent
 * one's color and mark, and when open their rows, one step in.
 */
export function AgentWorktreeList({ list, look, onToggle, render }: AgentWorktreeListProps) {
	const descriptionId = useId();
	return (
		<div className="agent-list">
			<button
				type="button"
				className="agent-list-toggle"
				aria-expanded={list.open}
				aria-describedby={descriptionId}
				title={look.title}
				onClick={onToggle}
			>
				<svg className={list.open ? "chevron open" : "chevron"} aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
					<path d="M3.5 2 6.5 5 3.5 8" />
				</svg>
				<span className="agent-list-label">{look.label}</span>
				{look.urgent !== null && (
					// Its words are the button's description too.
					<span className={`agent-list-status status-${look.urgent.kind}`} aria-hidden="true">
						<StatusGlyph status={look.urgent} />
						<span className="agent-list-summary">{look.summary}</span>
					</span>
				)}
			</button>
			<span id={descriptionId} hidden>{look.description}</span>
			{list.open && (
				<ul className="rows agent-rows">
					{list.shown.map(worktree => <li key={worktree.id}>{render(worktree)}</li>)}
				</ul>
			)}
		</div>
	);
}
