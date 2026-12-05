import { useEffect, useId, useRef, useState } from "react";
import { BOARD_FILTER_LIMIT, type FilterRef } from "../../shared/board-filters";
import { SAVED_FILTER_LIMIT } from "../../shared/saved-filters";
import {
	BOARD_FILTERS_HEADING, BOARD_ONLY_NOTE, CUSTOM_FILTERS_LABEL, type FilterGroupNote, SAVED_FILTERS_HEADING, SEARCH_FILTERS_LABEL,
	describeFilterMenuNote, describeFiltersButton, describeSavedMarks, matchingFilters,
} from "../issue-board-format";
import { type FilterGroup, type FilterMenu, type IssueBoard, filterDescription, savedFilterMarks, savedFiltersCut } from "../store/issue-board";
import { useStore } from "../store/react";

type Choices = Extract<FilterMenu, { kind: "choices" }>;

/** The filters of a group that hold the searched text; none for a hidden group. */
export function shownInGroup(group: FilterGroup, text: string): FilterRef[] {
	return group.kind === "hidden" ? [] : matchingFilters(group.filters, text);
}

/** A group as the menu's note sees it, with how many show under the search and how many are ticked. */
export function groupNote(group: FilterGroup, shown: number, ticked: number, truncated = false): FilterGroupNote {
	return group.kind === "hidden" ? group : { kind: "choices", state: group.state, reason: group.reason, total: group.filters.length, shown, ticked, ...(truncated ? { truncated } : {}) };
}

/** Closes the menu on Escape, putting the keyboard back on its button, on a press outside it, and when the keyboard leaves it. */
function useDismiss(open: boolean, anchor: React.RefObject<HTMLDivElement | null>, button: React.RefObject<HTMLButtonElement | null>, close: () => void) {
	useEffect(() => {
		if (!open) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			event.preventDefault();
			close();
			button.current?.focus();
		};
		const onPress = (event: PointerEvent) => {
			if (event.target instanceof Node && anchor.current?.contains(event.target)) return;
			close();
		};
		const onLeave = (event: FocusEvent) => {
			// Null when the window itself lost focus: the menu stays for when it comes back.
			if (event.relatedTarget instanceof Node && !anchor.current?.contains(event.relatedTarget)) close();
		};
		const element = anchor.current;
		document.addEventListener("keydown", onKey);
		document.addEventListener("pointerdown", onPress);
		element?.addEventListener("focusout", onLeave);
		return () => {
			document.removeEventListener("keydown", onKey);
			document.removeEventListener("pointerdown", onPress);
			element?.removeEventListener("focusout", onLeave);
		};
	}, [open]);
}

function FilterChoice({ filter, checked, disabled, detail, onToggle }: { filter: FilterRef; checked: boolean; disabled: boolean; detail: string | null; onToggle: () => void }) {
	return (
		<li>
			<label className={disabled ? "board-filters-choice disabled" : "board-filters-choice"}>
				<input type="checkbox" checked={checked} disabled={disabled} onChange={onToggle} />
				<span className="board-filters-name">{filter.name}</span>
				{detail !== null && <span className="board-filters-description">{detail}</span>}
			</label>
		</li>
	);
}

/** One headed group of checkboxes; not drawn when none of its filters show. */
function FilterGroupList({ heading, shown, ticked, limit, detail, note, onToggle }: {
	heading: string;
	shown: readonly FilterRef[];
	ticked: readonly FilterRef[];
	limit: number;
	detail: (filter: FilterRef) => string | null;
	note: string | null;
	onToggle: (filter: FilterRef) => void;
}) {
	const headingId = useId();
	if (shown.length === 0) return null;
	const isTicked = (filter: FilterRef) => ticked.some(one => one.id === filter.id);
	return (
		<div className="board-filters-group" role="group" aria-labelledby={headingId}>
			<h3 id={headingId} className="board-filters-heading">{heading}</h3>
			<ul className="board-filters-list">
				{shown.map(filter => (
					<FilterChoice
						key={filter.id}
						filter={filter}
						checked={isTicked(filter)}
						disabled={!isTicked(filter) && ticked.length >= limit}
						detail={detail(filter)}
						onToggle={() => onToggle(filter)}
					/>
				))}
			</ul>
			{note !== null && <p className="board-filters-note">{note}</p>}
		</div>
	);
}

interface PanelProps {
	id: string;
	menu: Choices;
	board: IssueBoard;
	ticked: readonly FilterRef[];
	tickedSaved: readonly FilterRef[];
	command: string | null;
	onToggle: (filter: FilterRef) => void;
	onToggleSaved: (filter: FilterRef) => void;
}

/**
 * The menu itself: a search box over both groups, the board's custom
 * filters in board order, then the saved filters in Jira's order, and the
 * command the list is read with. A tick reads the list at once, and the
 * menu stays open.
 */
function FiltersPanel({ id, menu, board, ticked, tickedSaved, command, onToggle, onToggleSaved }: PanelProps) {
	const [text, setText] = useState("");
	const boardShown = shownInGroup(menu.board, text);
	const savedShown = shownInGroup(menu.saved, text);
	const note = describeFilterMenuNote(groupNote(menu.board, boardShown.length, ticked.length), groupNote(menu.saved, savedShown.length, tickedSaved.length, savedFiltersCut(board)), text);
	return (
		<div id={id} className="board-filters-menu" role="dialog" aria-label={CUSTOM_FILTERS_LABEL}>
			<input
				type="search"
				className="field-input board-filters-search"
				aria-label={SEARCH_FILTERS_LABEL}
				placeholder={SEARCH_FILTERS_LABEL}
				value={text}
				autoFocus
				onChange={event => setText(event.target.value)}
				// Enter does nothing here: a tick is a checkbox's.
				onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }}
			/>
			{(boardShown.length > 0 || savedShown.length > 0) && (
				<div className="board-filters-groups">
					<FilterGroupList
						heading={BOARD_FILTERS_HEADING}
						shown={boardShown}
						ticked={ticked}
						limit={BOARD_FILTER_LIMIT}
						detail={filter => filterDescription(board, filter.id)}
						note={BOARD_ONLY_NOTE}
						onToggle={onToggle}
					/>
					<FilterGroupList
						heading={SAVED_FILTERS_HEADING}
						shown={savedShown}
						ticked={tickedSaved}
						limit={SAVED_FILTER_LIMIT}
						detail={filter => describeSavedMarks(savedFilterMarks(board, filter.id))}
						note={null}
						onToggle={onToggleSaved}
					/>
				</div>
			)}
			<p className="board-filters-note" role="status">{note}</p>
			{command !== null && <code className="board-filters-command" title="The command the list is read with">{command}</code>}
		</div>
	);
}

/**
 * The issues board's Custom filters menu (issues 628 and 664): a button
 * after the toggles that names how many filters are ticked, and opens the
 * menu under it, with the Jira board's custom filters and the saved Jira
 * filters the login can see. Hidden off Jira, and when the Timber found
 * can list neither, or the board has no custom filters set up and saved
 * filters cannot be listed.
 */
export function CustomFiltersMenu({ repository, menu, board, ticked, tickedSaved, command }: {
	repository: string;
	menu: FilterMenu;
	board: IssueBoard;
	ticked: readonly FilterRef[];
	tickedSaved: readonly FilterRef[];
	/** The list's command with the filters that apply now, or null while no list is shown. */
	command: string | null;
}) {
	const store = useStore();
	const [open, setOpen] = useState(false);
	const anchor = useRef<HTMLDivElement>(null);
	const button = useRef<HTMLButtonElement>(null);
	const menuId = useId();
	useDismiss(open, anchor, button, () => setOpen(false));
	if (menu.kind === "hidden") return null;
	// Only the ticks of a group that is offered count: an older Timber's saved ticks stay remembered but apply to nothing.
	const count = (menu.board.kind === "hidden" ? 0 : ticked.length) + (menu.saved.kind === "hidden" ? 0 : tickedSaved.length);
	return (
		<div ref={anchor} className="board-filters">
			<button
				ref={button}
				type="button"
				className={count > 0 ? "board-toggle board-filters-button on" : "board-toggle board-filters-button"}
				aria-label={describeFiltersButton(count)}
				aria-haspopup="dialog"
				aria-expanded={open}
				aria-controls={open ? menuId : undefined}
				onClick={() => setOpen(!open)}
			>
				{CUSTOM_FILTERS_LABEL}
				{count > 0 && <span className="board-filters-count" aria-hidden="true">{count}</span>}
				<svg className="board-filters-chevron" aria-hidden="true" width="9" height="9" viewBox="0 0 9 9" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
					<path d="M2 3.5l2.5 2.5L7 3.5" />
				</svg>
			</button>
			{open && (
				<FiltersPanel
					id={menuId}
					menu={menu}
					board={board}
					ticked={ticked}
					tickedSaved={tickedSaved}
					command={command}
					onToggle={filter => void store.toggleBoardFilter(repository, filter)}
					onToggleSaved={filter => void store.toggleSavedFilter(repository, filter)}
				/>
			)}
		</div>
	);
}
