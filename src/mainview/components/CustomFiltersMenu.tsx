import { useEffect, useId, useRef, useState } from "react";
import { BOARD_FILTER_LIMIT, type FilterRef } from "../../shared/board-filters";
import {
	BOARD_ONLY_NOTE, CUSTOM_FILTERS_LABEL, FILTER_LIMIT_NOTE, NO_BOARD_FILTERS, READING_FILTERS, SEARCH_FILTERS_LABEL,
	describeFiltersButton, describeFiltersNotRead, describeNoFilterMatch, matchingFilters,
} from "../issue-board-format";
import { type FilterMenu, type IssueBoard, filterDescription } from "../store/issue-board";
import { useStore } from "../store/react";

type Choices = Extract<FilterMenu, { kind: "choices" }>;

/** The line under the menu's filters: why there are none to show, or that no more can be ticked. Empty when there is nothing to say. */
export function filterMenuNote(menu: Choices, shown: number, text: string, ticked: number): string {
	if (menu.state === "reading") return READING_FILTERS;
	if (menu.state === "failed") return describeFiltersNotRead(menu.reason);
	if (menu.filters.length === 0) return NO_BOARD_FILTERS;
	if (shown === 0) return describeNoFilterMatch(text);
	return ticked >= BOARD_FILTER_LIMIT ? FILTER_LIMIT_NOTE : "";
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

function FilterChoice({ filter, checked, disabled, description, onToggle }: { filter: FilterRef; checked: boolean; disabled: boolean; description: string | null; onToggle: () => void }) {
	return (
		<li>
			<label className={disabled ? "board-filters-choice disabled" : "board-filters-choice"}>
				<input type="checkbox" checked={checked} disabled={disabled} onChange={onToggle} />
				<span className="board-filters-name">{filter.name}</span>
				{description !== null && <span className="board-filters-description">{description}</span>}
			</label>
		</li>
	);
}

/**
 * The menu itself: a search box, then a checkbox per filter in board
 * order. A tick reads the list at once, and the menu stays open.
 */
function FiltersPanel({ id, menu, board, ticked, onToggle }: { id: string; menu: Choices; board: IssueBoard; ticked: readonly FilterRef[]; onToggle: (filter: FilterRef) => void }) {
	const [text, setText] = useState("");
	const shown = matchingFilters(menu.filters, text);
	const note = filterMenuNote(menu, shown.length, text, ticked.length);
	const isTicked = (filter: FilterRef) => ticked.some(one => one.id === filter.id);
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
			{shown.length > 0 && (
				<ul className="board-filters-list">
					{shown.map(filter => (
						<FilterChoice
							key={filter.id}
							filter={filter}
							checked={isTicked(filter)}
							disabled={!isTicked(filter) && ticked.length >= BOARD_FILTER_LIMIT}
							description={filterDescription(board, filter.id)}
							onToggle={() => onToggle(filter)}
						/>
					))}
				</ul>
			)}
			<p className="board-filters-note" role="status">{note}</p>
			<p className="board-filters-note">{BOARD_ONLY_NOTE}</p>
		</div>
	);
}

/**
 * The issues board's Custom filters menu (issue 628): a button after the
 * toggles that names how many of the Jira board's custom filters are
 * ticked, and opens the menu under it. Hidden off Jira, with a Timber that
 * cannot list custom filters, and on a board without them set up.
 */
export function CustomFiltersMenu({ repository, menu, board, ticked }: { repository: string; menu: FilterMenu; board: IssueBoard; ticked: readonly FilterRef[] }) {
	const store = useStore();
	const [open, setOpen] = useState(false);
	const anchor = useRef<HTMLDivElement>(null);
	const button = useRef<HTMLButtonElement>(null);
	const menuId = useId();
	useDismiss(open, anchor, button, () => setOpen(false));
	if (menu.kind === "hidden") return null;
	return (
		<div ref={anchor} className="board-filters">
			<button
				ref={button}
				type="button"
				className={ticked.length > 0 ? "board-toggle board-filters-button on" : "board-toggle board-filters-button"}
				aria-label={describeFiltersButton(ticked.length)}
				aria-haspopup="dialog"
				aria-expanded={open}
				aria-controls={open ? menuId : undefined}
				onClick={() => setOpen(!open)}
			>
				{CUSTOM_FILTERS_LABEL}
				{ticked.length > 0 && <span className="board-filters-count" aria-hidden="true">{ticked.length}</span>}
				<svg className="board-filters-chevron" aria-hidden="true" width="9" height="9" viewBox="0 0 9 9" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
					<path d="M2 3.5l2.5 2.5L7 3.5" />
				</svg>
			</button>
			{open && <FiltersPanel id={menuId} menu={menu} board={board} ticked={ticked} onToggle={filter => void store.toggleBoardFilter(repository, filter)} />}
		</div>
	);
}
