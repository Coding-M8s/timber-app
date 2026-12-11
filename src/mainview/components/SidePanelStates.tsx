import { type KeyboardEvent as ReactKeyboardEvent, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { rowAfterKey } from "../palette";
import { type PanelMenuPlace, panelMenuPlace } from "../side-panel-format";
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

/** One entry of a view's ⋯ menu, with why it cannot act now when it cannot. */
export interface PanelMenuItem {
	label: string;
	onSelect: () => void;
	unavailable?: string | null;
}

/**
 * A view's ⋯ button and its menu, in the header before Close: what the view
 * offers that is not worth a button of its own. Up, Down, Home, and End move
 * through it; Escape or Tab closes it, and Escape gives the keyboard back to
 * the button.
 */
export function PanelMenu({ label, items, disabled = null, focusTarget = false }: { label: string; items: readonly PanelMenuItem[]; disabled?: string | null; focusTarget?: boolean }) {
	const [open, setOpen] = useState(false);
	const button = useRef<HTMLButtonElement>(null);
	const menu = useRef<HTMLDivElement>(null);
	const id = useId();
	const [place, setPlace] = useState<PanelMenuPlace | undefined>(undefined);
	// Placed in the window, not in the panel's body, so a scrolling list never cuts it: under its button, or over it with no room below.
	useLayoutEffect(() => {
		if (!open || !button.current || !menu.current) return;
		const frame = button.current.closest(".side-panel")?.getBoundingClientRect();
		setPlace(panelMenuPlace(button.current.getBoundingClientRect(), menu.current.offsetHeight, { width: window.innerWidth, height: window.innerHeight }, frame));
	}, [open]);
	useEffect(() => {
		if (open) menu.current?.querySelector<HTMLElement>("[role='menuitem']")?.focus();
	}, [open]);
	const close = (focusBack: boolean) => {
		setOpen(false);
		if (focusBack) button.current?.focus();
	};
	const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
		const entries = [...(menu.current?.querySelectorAll<HTMLElement>("[role='menuitem']") ?? [])];
		if (event.key === "Escape" || event.key === "Tab") {
			if (event.key === "Escape") event.preventDefault();
			event.stopPropagation();
			close(event.key === "Escape");
			return;
		}
		const next = rowAfterKey(entries.length, Math.max(entries.indexOf(document.activeElement as HTMLElement), 0), event.key);
		if (next === null) return;
		event.preventDefault();
		entries[next]?.focus();
	};
	return (
		<span className="side-panel-menu-anchor">
			<button
				ref={button}
				type="button"
				className="icon-button side-panel-more"
				data-side-panel-focus={focusTarget ? "" : undefined}
				aria-label={label}
				title={disabled === null ? label : `${label}. ${disabled}`}
				aria-haspopup="menu"
				aria-expanded={open}
				aria-controls={open ? id : undefined}
				aria-disabled={disabled !== null}
				onClick={() => {
					if (disabled === null) setOpen(value => !value);
				}}
			>
				<svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor">
					<circle cx="3.5" cy="8" r="1.2" />
					<circle cx="8" cy="8" r="1.2" />
					<circle cx="12.5" cy="8" r="1.2" />
				</svg>
			</button>
			{open && (
				<div
					ref={menu}
					id={id}
					className="session-menu side-panel-menu"
					style={place}
					role="menu"
					aria-label={label}
					onKeyDown={onKeyDown}
					onBlur={event => {
						if (!event.currentTarget.contains(event.relatedTarget as Node | null) && event.relatedTarget !== button.current) setOpen(false);
					}}
				>
					{items.map(item => (
						<button
							key={item.label}
							type="button"
							role="menuitem"
							className="session-menu-item"
							tabIndex={-1}
							aria-disabled={item.unavailable ? true : undefined}
							title={item.unavailable ?? undefined}
							onClick={() => {
								if (item.unavailable) return;
								close(false);
								item.onSelect();
							}}
						>
							{item.label}
						</button>
					))}
				</div>
			)}
		</span>
	);
}
