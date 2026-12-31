import { type KeyboardEvent, type ReactNode, type RefObject, useEffect, useId, useMemo, useRef, useState } from "react";
import {
	NOTHING_MATCHES, PALETTE_LABEL, PALETTE_PLACEHOLDER, type PaletteEntry, type PaletteIcon, type PaletteMatch, type PaletteScope, type PaletteView, describeHighlighted, describeScopeChip, paletteEntries,
	paletteScope, paletteView, rowTarget, type PointerAt,
} from "../palette";
import { runPaletteEntry } from "../palette-run";
import { useAppState, useStore } from "../store/react";
import type { AppState } from "../store/state";
import type { AppStore } from "../store/store";
import { type SidebarIcons, repositoryIcon } from "../../shared/sidebar-icons";
import { followPointer, groupStarts, paletteKeyAction, paletteRowLook } from "./command-palette-parts";
import { useDialogDismiss } from "./dialog-dismiss";
import { SidebarIconView } from "./SidebarIcon";
import { NotStartedGlyph, StatusGlyph } from "./StatusGlyph";
import { estimateTerminalSize } from "../terminal-look";
import { ListGroup } from "./search-box-parts";

/** The label with the letters the query matched marked. */
function Label({ match }: { match: PaletteMatch }) {
	const { label } = match.entry;
	if (match.positions.length === 0) return <>{label}</>;
	const marked = new Set(match.positions);
	return (
		<>
			{[...label].map((char, index) => marked.has(index) ? <mark key={index} className="palette-mark">{char}</mark> : char)}
		</>
	);
}

/** Stroke paths on a 24 by 24 grid, drawn in the row's text color. */
const ICON_PATHS: Record<Exclude<PaletteIcon, "worktree">, ReactNode> = {
	"terminal": <><path d="M4 17l6-5-6-5" /><path d="M12 19h8" /></>,
	"agent": <path d="M12 3l1.9 5.6 5.6 1.4-5.6 1.9-1.9 5.6-1.9-5.6-5.6-1.9 5.6-1.4z" />,
	"rebase": <><path d="M6 3v12" /><circle cx="18" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><path d="M18 9a9 9 0 0 1-9 9" /></>,
	"done": <path d="M20 6L9 17l-5-5" />,
	"editor": <><path d="M16 18l6-6-6-6" /><path d="M8 6l-6 6 6 6" /></>,
	"new": <><path d="M12 5v14" /><path d="M5 12h14" /></>,
	"branch": <><circle cx="6" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><path d="M6 9v6" /><path d="M15 6h3a2 2 0 0 1 2 2v7" /><circle cx="20" cy="18" r="2" /></>,
	"arena": <><path d="M5 4h4v16H5z" /><path d="M15 4h4v16h-4z" /></>,
	"fetch": <><path d="M12 4v12" /><path d="M7 11l5 5 5-5" /><path d="M5 20h14" /></>,
	"push": <><path d="M12 20V8" /><path d="M7 13l5-5 5 5" /><path d="M5 4h14" /></>,
	"clean-up": <><path d="M4 7h16" /><path d="M10 11v6" /><path d="M14 11v6" /><path d="M6 7l1 13h10l1-13" /><path d="M9 7V4h6v3" /></>,
	"next": <><path d="M5 12h14" /><path d="M13 6l6 6-6 6" /></>,
	"settings": <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" /></>,
	"changes": <><circle cx="7" cy="6" r="2" /><circle cx="7" cy="18" r="2" /><circle cx="17" cy="9" r="2" /><path d="M7 8v8M17 11c0 3-3 4-10 5" /></>,
	"files": <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
	"workflows": <><rect x="3" y="3" width="7" height="6" rx="1.5" /><rect x="14" y="15" width="7" height="6" rx="1.5" /><path d="M6.5 9v4a2.5 2.5 0 0 0 2.5 2.5h5M12 13l2 2.5-2 2.5" /></>,
	"containers": <><path d="M12 3l8 4v10l-8 4-8-4V7z" /><path d="M4 7l8 4 8-4M12 11v10" /></>,
	"bots": <><rect x="5" y="8" width="14" height="11" rx="2" /><path d="M12 4v4" /><circle cx="9.5" cy="13" r="1" /><circle cx="14.5" cy="13" r="1" /><path d="M10 16.5h4" /></>,
	"chops": <><path d="M8 6h12" /><path d="M8 12h12" /><path d="M8 18h12" /><path d="M4 6h.01" /><path d="M4 12h.01" /><path d="M4 18h.01" /></>,
	"search": <><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></>,
	"collapse": <><path d="M8 4h11a1 1 0 0 1 1 1v11" /><rect x="4" y="8" width="12" height="12" rx="1" /><path d="M7.5 14h5" /></>,
	"tag": <><path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z" /><circle cx="8" cy="8" r="1.5" /></>,
	"computer": <><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></>,
	"add-repository": <><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M12 10v6M9 13h6" /></>,
};

function Icon({ icon, current }: { icon: PaletteIcon; current: boolean }) {
	if (icon === "worktree") return <span className={`palette-dot${current ? " current" : ""}`} aria-hidden="true" />;
	return (
		<svg className="palette-icon" aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
			{ICON_PATHS[icon]}
		</svg>
	);
}

/** What the palette's pieces need from it: its scope, its list, and the handlers that change them. */
interface PaletteParts {
	icons: SidebarIcons;
	id: string;
	context: PaletteScope | null;
	scoped: boolean;
	view: PaletteView;
	current: number;
	query: string;
	input: RefObject<HTMLInputElement | null>;
	pointer: RefObject<PointerAt | null>;
	rowId: (index: number) => string;
	widen: () => void;
	choose: (match: PaletteMatch | undefined) => void;
	setActive: (index: number) => void;
	onQuery: (query: string) => void;
	onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
}

/** The chip in the box that names the scope, and widens it when pressed. */
function scopeChip({ icons, context, widen }: { icons: SidebarIcons; context: PaletteScope; widen: () => void }) {
	return (
		<button
			type="button"
			className="palette-scope"
			title={describeScopeChip(context)}
			aria-label={`Searching ${context.repositoryName} only. Search every repository`}
			onClick={widen}
		>
			<SidebarIconView icon={repositoryIcon(icons, context.repository)} className="palette-repository-icon" size={12} />
			<span>{context.repositoryName}</span>
			<span className="palette-scope-slash" aria-hidden="true">/</span>
			<span className="palette-scope-worktree">{context.worktreeName}</span>
			<svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M2 2l6 6M8 2l-6 6" /></svg>
		</button>
	);
}

/** The box to type in, with the scope chip before it while the palette is scoped. */
function searchBox({ icons, id, context, scoped, view, current, query, input, rowId, widen, onQuery, onKeyDown }: PaletteParts) {
	return (
		<div className="palette-search">
			{scoped && context && scopeChip({ icons, context, widen })}
			<input
				ref={input}
				className="palette-input"
				type="text"
				role="combobox"
				aria-expanded="true"
				aria-controls={`${id}-list`}
				aria-activedescendant={view.options.length > 0 ? rowId(current) : undefined}
				aria-describedby={`${id}-hint`}
				aria-autocomplete="list"
				aria-label={PALETTE_LABEL}
				placeholder={PALETTE_PLACEHOLDER}
				autoFocus
				autoComplete="off"
				spellCheck={false}
				value={query}
				onChange={event => onQuery(event.target.value)}
				onKeyDown={onKeyDown}
			/>
		</div>
	);
}

/** A worktree row's session marks, when it has sessions. */
function rowSessions(entry: PaletteEntry) {
	return entry.sessions && entry.sessions.length > 0 && (
		<span className="palette-sessions" title={entry.sessionWords}>
			{entry.sessions.map(mark => mark.asleep ? <NotStartedGlyph key={mark.id} /> : <StatusGlyph key={mark.id} status={mark.status} seen={mark.seen} />)}
		</span>
	);
}

/** The repository a row belongs to, with its icon, when the row names one. */
function rowRepository(entry: PaletteEntry, target: string | null, icons: SidebarIcons) {
	return target !== null && (
		<span className="palette-repository">
			{entry.repository !== null && <SidebarIconView icon={repositoryIcon(icons, entry.repository)} className="palette-repository-icon" size={12} />}
			{target}
		</span>
	);
}

/** The end of a row: Current, its detail, and its shortcut, each when it has one. */
function rowDetails(entry: PaletteEntry) {
	return (
		<>
			{entry.current && <span className="palette-detail">Current</span>}
			{entry.detail !== "" && <span className="palette-detail">{entry.detail}</span>}
			{entry.shortcut !== undefined && <kbd className="palette-shortcut">{entry.shortcut}</kbd>}
		</>
	);
}

/** One option of the list, numbered `index` across the headings. */
function paletteRow(parts: PaletteParts, match: PaletteMatch, index: number, headed: boolean) {
	const { icons, context, scoped, current, pointer, rowId, choose, setActive } = parts;
	const { entry } = match;
	const look = paletteRowLook(entry, index === current);
	const target = rowTarget(entry, context, scoped, headed);
	return (
		<li
			key={entry.id}
			id={rowId(index)}
			role="option"
			aria-selected={index === current}
			aria-disabled={look.disabled}
			className={look.className}
			onMouseMove={event => {
				if (followPointer(pointer, event)) setActive(index);
			}}
			onClick={() => choose(match)}
		>
			<Icon icon={entry.icon} current={entry.current === true} />
			<span className={look.labelClassName}><Label match={match} /></span>
			{rowSessions(entry)}
			{rowRepository(entry, target, icons)}
			{rowDetails(entry)}
		</li>
	);
}

/** The list of results in its sections, or why there are none, and the line naming what was left out. */
function resultsList(parts: PaletteParts) {
	const { id, view } = parts;
	const starts = groupStarts(view.groups);
	return (
		<ul className="palette-list" id={`${id}-list`} role="listbox" aria-label="Results">
			{view.groups.map((group, groupIndex) => (
				<ListGroup key={groupIndex} heading={group.heading}>
					{group.matches.map((match, matchIndex) => paletteRow(parts, match, starts[groupIndex]! + matchIndex, group.heading !== null))}
				</ListGroup>
			))}
			{view.options.length === 0 && <li className="palette-empty" role="presentation">{NOTHING_MATCHES}</li>}
			{view.unavailable !== null && <li className="palette-unavailable" role="presentation">{view.unavailable}</li>}
		</ul>
	);
}

/** The line under the list: what the highlighted entry does, or why it cannot run. */
function paletteFooter({ id, scoped, view, current }: PaletteParts) {
	const highlighted = view.options[current]?.entry;
	return (
		<div className={`palette-footer${highlighted?.disabledReason ? " reason" : ""}${highlighted?.showsCommand ? " command" : ""}`}>
			<span className="palette-hint" id={`${id}-hint`}>{describeHighlighted(highlighted)}</span>
			{scoped && <span className="palette-keys">Backspace: all repositories</span>}
		</div>
	);
}

/** Opened as a modal, so the rest of the window is inert and focus stays inside. */
function useModalPalette(dialog: RefObject<HTMLDialogElement | null>, input: RefObject<HTMLInputElement | null>) {
	useEffect(() => {
		const element = dialog.current;
		if (element && !element.open) element.showModal();
		// showModal focuses the first control, which is the scope chip, so the box takes focus back.
		input.current?.focus();
		return () => element?.close();
	}, []);
}

/** The palette's scope and what it lists for the query: the selected worktree's repository until the scope is widened. */
function usePaletteView(state: AppState, query: string, widened: boolean) {
	const mac = typeof navigator !== "undefined" && /Mac/.test(navigator.platform);
	const context = useMemo(() => paletteScope(state), [state]);
	const scoped = context !== null && !widened;
	const entries = useMemo(() => paletteEntries(state, mac), [state, mac]);
	const view = useMemo(() => paletteView(entries, query, context, scoped), [entries, query, context, scoped]);
	return { context, scoped, view };
}

/** The highlighted row stays in view as the arrows move it. Headings sit between rows, so rows are found by id. */
function useRowInView(current: number, rowId: (index: number) => string) {
	useEffect(() => {
		if (current >= 0) document.getElementById(rowId(current))?.scrollIntoView?.({ block: "nearest" });
	}, [current]);
}

/** What the palette's controls do: widen the scope, run an entry, follow the keys in the box, and take what is typed. */
function paletteHandlers({ store, input, options, current, query, scoped, setQuery, setActive, setWidened }: {
	store: AppStore;
	input: RefObject<HTMLInputElement | null>;
	options: PaletteMatch[];
	current: number;
	query: string;
	scoped: boolean;
	setQuery: (query: string) => void;
	setActive: (index: number) => void;
	setWidened: (widened: boolean) => void;
}) {
	const widen = () => {
		setWidened(true);
		setActive(0);
		input.current?.focus();
	};
	const choose = (match: PaletteMatch | undefined) => {
		if (match) runPaletteEntry(store, match.entry, () => estimateTerminalSize(document.getElementById("workspace-panel")));
	};
	const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
		const action = paletteKeyAction(event.key, { query, scoped, rows: options.length, current });
		if (action === null) return;
		event.preventDefault();
		if (action.kind === "choose") choose(options[current]);
		else if (action.kind === "widen") widen();
		else setActive(action.next);
	};
	const onQuery = (next: string) => {
		setQuery(next);
		setActive(0);
	};
	return { widen, choose, onKeyDown, onQuery };
}

/**
 * The command palette: one box to type in, and under it the worktrees and
 * actions the typing finds, in sections. With a worktree selected it is
 * scoped to that worktree's repository, shown as a chip in the box;
 * Backspace in the empty box, or the chip's button, widens it to every
 * repository. It adds no way of doing anything: choosing an entry runs what
 * the button for it runs (see ../palette-run.ts). The line under the list
 * says what the highlighted entry does, or why it cannot run.
 */
export function CommandPalette() {
	const store = useStore();
	const state = useAppState();
	const dialog = useRef<HTMLDialogElement>(null);
	const input = useRef<HTMLInputElement>(null);
	const pointer = useRef<PointerAt | null>(null);
	const [query, setQuery] = useState("");
	const [active, setActive] = useState(0);
	const [widened, setWidened] = useState(false);
	const id = useId();
	const { context, scoped, view } = usePaletteView(state, query, widened);
	const { options } = view;
	const current = Math.min(active, options.length - 1);
	const rowId = (index: number) => `${id}-row-${index}`;

	useModalPalette(dialog, input);
	useRowInView(current, rowId);
	const dismiss = useDialogDismiss(() => store.closeDialog(), { picker: true });

	const { widen, choose, onKeyDown, onQuery } = paletteHandlers({ store, input, options, current, query, scoped, setQuery, setActive, setWidened });
	const parts: PaletteParts = { icons: state.sidebarIcons, id, context, scoped, view, current, query, input, pointer, rowId, widen, choose, setActive, onQuery, onKeyDown };
	return (
		<dialog
			ref={dialog}
			className="dialog palette"
			aria-label={PALETTE_LABEL}
			{...dismiss}
		>
			{searchBox(parts)}
			{resultsList(parts)}
			{paletteFooter(parts)}
		</dialog>
	);
}
