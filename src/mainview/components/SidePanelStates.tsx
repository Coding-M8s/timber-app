import { type ReactNode, useEffect, useState } from "react";
import type { SidePanelView } from "../../shared/layout";
import { RAIL_ICONS } from "./SidePanelRail";

/*
 * What every view of the side panel shows in its body when it has no rows
 * to list (issue 757): grey rows while it reads, an empty state with the
 * one action that fills it, a red note with Retry when the read failed, and
 * the same empty state to pick a worktree. The view decides which; these
 * only draw them, alike in each view.
 */

/** How long a read runs before its grey rows show, so a quick read does not flash. */
export const LOADING_DELAY = 200;

const SEARCH_ICON = (
	<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
		<circle cx="7" cy="7" r="4.5" />
		<path d="M10.5 10.5 14 14" />
	</svg>
);

/** Grey rows while the view reads, after `LOADING_DELAY`; a screen reader hears that it reads at once. */
export function PanelLoading({ rows = 8, label }: { rows?: number; label: string }) {
	const [late, setLate] = useState(false);
	useEffect(() => {
		const timer = setTimeout(() => setLate(true), LOADING_DELAY);
		return () => clearTimeout(timer);
	}, []);
	return (
		<div className="side-panel-loading" role="status" aria-label={label}>
			{late && Array.from({ length: rows }, (_, index) => (
				<div key={index} className="side-panel-skeleton-row" aria-hidden="true">
					<span className="side-panel-skeleton" style={{ width: 14 }} />
					<span className="side-panel-skeleton" style={{ width: `${40 + ((index * 37) % 45)}%` }} />
				</div>
			))}
		</div>
	);
}

/** An empty view: its icon, a short heading, one sentence of what goes here, and the one action that fills it. */
export function PanelEmpty({ icon, title, text, action }: { icon: SidePanelView | "search"; title: string; text: ReactNode; action?: ReactNode }) {
	return (
		<div className="side-panel-empty">
			<span className="side-panel-empty-icon" aria-hidden="true">{icon === "search" ? SEARCH_ICON : RAIL_ICONS[icon]}</span>
			<h3>{title}</h3>
			<p>{text}</p>
			{action && <div className="side-panel-empty-actions">{action}</div>}
		</div>
	);
}

/** A failed read: what failed, the reason as given, and Retry, which takes the keyboard when the view is shown by its key. */
export function PanelError({ title, detail, onRetry, retryLabel = "Retry" }: { title: string; detail: string; onRetry: () => void; retryLabel?: string }) {
	return (
		<div className="side-panel-error" role="alert">
			<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
				<circle cx="8" cy="8" r="6" />
				<path d="M8 4.8v3.6M8 10.8v.2" />
			</svg>
			<div className="side-panel-error-text">
				<b>{title}</b>
				<span>{detail}</span>
			</div>
			<button type="button" className="button small quiet" data-side-panel-focus="state" onClick={onRetry}>{retryLabel}</button>
		</div>
	);
}

/** A filter in a view's toolbar, with its search icon and a button that clears it. Escape in it clears it too. */
export function PanelFilter({ label, value, onChange, disabled = false, focusTarget = false, className = "" }: { label: string; value: string; onChange: (value: string) => void; disabled?: boolean; focusTarget?: boolean; className?: string }) {
	return (
		<div className="side-panel-search">
			{SEARCH_ICON}
			<input
				type="search"
				className={`filter ${className}`.trim()}
				placeholder={label}
				aria-label={label}
				value={value}
				disabled={disabled}
				spellCheck={false}
				data-side-panel-focus={focusTarget ? "" : undefined}
				onChange={event => onChange(event.target.value)}
				onKeyDown={event => {
					if (event.key !== "Escape" || value === "") return;
					event.preventDefault();
					event.stopPropagation();
					onChange("");
				}}
			/>
			{value !== "" && (
				<button type="button" className="icon-button side-panel-search-clear" aria-label="Clear the filter" title="Clear the filter" onClick={() => onChange("")}>
					<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
						<path d="M4 4l8 8M12 4l-8 8" />
					</svg>
				</button>
			)}
		</div>
	);
}
