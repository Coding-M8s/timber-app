import { type ComponentProps, Fragment, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { MenuCount } from "../changes-sections-format";
import { onMenuKey } from "./menu-keys";
import { MenuCheck, MenuCountMark, fixedOrigin } from "./WorktreeMenu";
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

/** An empty view: its icon, a short heading, one sentence of what goes here, and the one action that fills it. A search that found nothing may be only the heading and the action. */
export function PanelEmpty({ icon, title, text, action }: { icon?: SidePanelView | "search"; title: string; text?: ReactNode; action?: ReactNode }) {
	return (
		<div className="side-panel-empty">
			{icon && <span className="side-panel-empty-icon" aria-hidden="true">{icon === "search" ? SEARCH_ICON : RAIL_ICONS[icon]}</span>}
			<h3>{title}</h3>
			{text && <p>{text}</p>}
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

/** What a view gives the input of its filter besides the text. */
export type PanelFilterInput = Pick<ComponentProps<"input">, "ref" | "onKeyDown" | "onFocus" | "onBlur" | "aria-controls" | "aria-activedescendant">;

interface PanelFilterProps {
	label: string;
	/** What it says while empty, when that is not its label. */
	placeholder?: string;
	value: string;
	onChange: (value: string) => void;
	disabled?: boolean;
	focusTarget?: boolean;
	className?: string;
	/** Whether it has a button that clears it. */
	clearButton?: boolean;
	/** What else the view gives its input. A key `onKeyDown` takes, by `preventDefault`, is not the filter's. */
	input?: PanelFilterInput;
	/** Buttons at its end, after the one that clears it. */
	children?: ReactNode;
}

/** Whether a key in a filter clears it: Escape, with something typed, that the view did not take. */
export function clearsFilter(event: { key: string; defaultPrevented: boolean }, value: string): boolean {
	return event.key === "Escape" && !event.defaultPrevented && value !== "";
}

/** A filter in a view's toolbar, with its search icon and a button that clears it. Escape in it clears it too. */
export function PanelFilter({ label, placeholder = label, value, onChange, disabled = false, focusTarget = false, className = "", clearButton = true, input, children }: PanelFilterProps) {
	return (
		<div className="side-panel-search">
			{SEARCH_ICON}
			<input
				{...input}
				type="search"
				className={`filter ${className}`.trim()}
				placeholder={placeholder}
				aria-label={label}
				value={value}
				disabled={disabled}
				spellCheck={false}
				data-side-panel-focus={focusTarget ? "" : undefined}
				onChange={event => onChange(event.target.value)}
				onKeyDown={event => {
					input?.onKeyDown?.(event);
					if (!clearsFilter(event, value)) return;
					event.preventDefault();
					event.stopPropagation();
					onChange("");
				}}
			/>
			{clearButton && value !== "" && (
				<button type="button" className="icon-button side-panel-search-clear" aria-label="Clear the filter" title="Clear the filter" onClick={() => onChange("")}>
					<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
						<path d="M4 4l8 8M12 4l-8 8" />
					</svg>
				</button>
			)}
			{children}
		</div>
	);
}

/** One entry of a view's ⋯ menu, with why it cannot act now when it cannot. */
export interface PanelMenuItem {
	label: string;
	onSelect: () => void;
	unavailable?: string | null;
	/** Set for an entry that is on or off, such as a section of the view: whether it is on. */
	checked?: boolean;
	count?: MenuCount;
	/** Set for an entry the menu draws a line after. */
	separatorAfter?: boolean;
}

/** An entry's words, then what it counts, then its check mark. A screen reader hears the check from the entry's role. */
function PanelMenuItemText({ item }: { item: PanelMenuItem }) {
	return (
		<>
			<span className="session-menu-label">{item.label}</span>
			<MenuCountMark count={item.count} />
			{item.checked && <MenuCheck />}
		</>
	);
}

/** One entry's attributes and what choosing it does. An entry that is on or off leaves the menu open, so several can be changed in one go; any other closes it. */
export function PanelMenuEntry({ item, close }: { item: PanelMenuItem; close: () => void }) {
	const toggles = item.checked !== undefined;
	return (
		<button
			type="button"
			role={toggles ? "menuitemcheckbox" : "menuitem"}
			aria-checked={item.checked}
			className="session-menu-item"
			tabIndex={-1}
			aria-disabled={item.unavailable ? true : undefined}
			title={item.unavailable ?? undefined}
			onClick={() => {
				if (item.unavailable) return;
				if (!toggles) close();
				item.onSelect();
			}}
		>
			{toggles ? <PanelMenuItemText item={item} /> : item.label}
		</button>
	);
}

/** The box a fixed menu is placed in: the panel's, in an engine where it holds fixed boxes (see `fixedOrigin`), else undefined, for the window. */
function fixedFrame(menu: HTMLElement): DOMRect | undefined {
	return fixedOrigin(menu).top === 0 ? undefined : menu.closest(".side-panel")?.getBoundingClientRect();
}

/**
 * A view's ⋯ button and its menu, in the header before Close: what the view
 * offers that is not worth a button of its own. Up, Down, Home, and End move
 * through it. An entry that is on or off leaves it open. Escape, Tab, the
 * button, or a press outside closes it, and Escape gives the keyboard back to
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
		setPlace(panelMenuPlace(button.current.getBoundingClientRect(), menu.current.offsetHeight, { width: window.innerWidth, height: window.innerHeight }, fixedFrame(menu.current)));
	}, [open]);
	useEffect(() => {
		if (open) menu.current?.querySelector<HTMLElement>("[role^='menuitem']")?.focus();
	}, [open]);
	const close = (focusBack: boolean) => {
		setOpen(false);
		if (focusBack) button.current?.focus();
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
					onKeyDown={event => onMenuKey(event, false, close)}
					onMouseDown={event => {
						// A press on a line or an edge of the menu keeps the keyboard in it, so the menu stays.
						if (!(event.target as Element).closest("button")) event.preventDefault();
					}}
					onBlur={event => {
						if (!event.currentTarget.contains(event.relatedTarget as Node | null) && event.relatedTarget !== button.current) setOpen(false);
					}}
				>
					{items.map(item => (
						<Fragment key={item.label}>
							<PanelMenuEntry item={item} close={() => close(false)} />
							{item.separatorAfter && <div className="session-menu-separator" role="separator" />}
						</Fragment>
					))}
				</div>
			)}
		</span>
	);
}
