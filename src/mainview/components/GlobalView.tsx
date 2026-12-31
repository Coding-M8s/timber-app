/*
 * The parts of a view of every repository (issue 1654): its sidebar row, the
 * header with a tab for the dashboard and one for each repository, and a
 * repository's card on the dashboard. Orchestration is one; they know
 * nothing of it, so another view can use them.
 */
import { type ReactNode, type Ref, useEffect, useRef } from "react";
import { headerColor } from "../../shared/worktree-tags";
import { useAppState } from "../store/react";
import { useTagStyle } from "../tag-style";

/** How many wait, or nothing at zero. `label` says the number in words. */
export function CountBadge({ count, label }: { count: number; label: string }) {
	return count > 0 ? <span className="count-badge" title={label} aria-label={label}>{count}</span> : null;
}

export interface GlobalRowProps {
	name: string;
	icon: ReactNode;
	title: string;
	/** What the row says at its right. */
	badge: ReactNode;
	selected: boolean;
	onClick: () => void;
}

/** A sidebar row for every repository, above the filter. */
export function GlobalRow({ name, icon, title, badge, selected, onClick }: GlobalRowProps) {
	return (
		<button type="button" className={selected ? "row global-row selected" : "row global-row"} aria-current={selected} title={title} onClick={onClick}>
			<span className="row-line">
				{icon}
				<span className="row-name">{name}</span>
				{badge}
			</span>
		</button>
	);
}

/**
 * The chosen tab's button, which takes the keyboard when `shown` changes and
 * what was pressed to get there is gone, as a card's Open board is.
 */
export function useTabFocus(shown: unknown): Ref<HTMLButtonElement> {
	const current = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		if (document.activeElement === document.body) current.current?.focus();
	}, [shown]);
	return current;
}

export interface GlobalTab {
	/** The repository's path, or null for the dashboard. */
	id: string | null;
	name: string;
	count: number;
}

export interface GlobalHeaderProps {
	title: string;
	summary: string;
	/** What the tabs choose between, for a screen reader. */
	tabsLabel: string;
	tabs: readonly GlobalTab[];
	current: string | null;
	countLabel: (count: number) => string;
	onPick: (id: string | null) => void;
	/** The chosen tab's button, so it can take the keyboard. */
	currentRef?: Ref<HTMLButtonElement>;
	/** Buttons at the right of the title. */
	actions?: ReactNode;
}

export function GlobalHeader({ title, summary, tabsLabel, tabs, current, countLabel, onPick, currentRef, actions }: GlobalHeaderProps) {
	return (
		<header className="orchestration-header">
			<div className="orchestration-heading">
				<h2>{title}</h2>
				<p className="orchestration-summary" role="status">{summary}</p>
				{actions !== undefined && <span className="global-actions">{actions}</span>}
			</div>
			<div className="global-tabs" role="group" aria-label={tabsLabel}>
				{tabs.map(tab => (
					<button key={tab.id ?? ""} type="button" ref={tab.id === current ? currentRef : undefined} className="global-tab" aria-pressed={tab.id === current} onClick={() => onPick(tab.id)}>
						<span className="global-tab-name">{tab.name}</span>
						<CountBadge count={tab.count} label={countLabel(tab.count)} />
					</button>
				))}
			</div>
		</header>
	);
}

export interface RepositoryCardProps {
	/** The path of the repository, whose header color the card's bar takes. */
	repository: string;
	name: string;
	summary: string;
	count: number;
	countLabel: string;
	openText: string;
	openLabel: string;
	onOpen: () => void;
	children: ReactNode;
}

/** A repository on a dashboard: a header that opens its board, and its rows. */
export function RepositoryCard({ repository, name, summary, count, countLabel, openText, openLabel, onOpen, children }: RepositoryCardProps) {
	const color = useTagStyle(headerColor(useAppState().sidebarTags, { kind: "repository", path: repository }));
	return (
		<section className={count > 0 ? "repository-card waiting" : "repository-card"} aria-label={name} style={color}>
			<button type="button" className="repository-card-head" aria-label={count > 0 ? `${openLabel}. ${countLabel}` : openLabel} onClick={onOpen}>
				<span className="repository-card-bar" aria-hidden="true" />
				<span className="repository-card-name">{name}</span>
				<span className="repository-card-summary">{summary}</span>
				<CountBadge count={count} label={countLabel} />
				<span className="repository-card-open">{openText}</span>
			</button>
			{children}
		</section>
	);
}
