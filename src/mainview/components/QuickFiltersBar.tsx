import { type ReactNode, useRef } from "react";
import type { SuggestedIssue } from "../../shared/issue-search";
import { type QuickFilters, hasQuickFilters, knowsBlocked, knowsLabels, labelChoices, noQuickFilters, personChoices, togglePerson } from "../../shared/quick-filters";
import { initialsOf } from "../issue-view-format";
import { QUICK_FILTERS_TEXT as TEXT, personTitle } from "../quick-filter-format";

/**
 * The issues board's quick filters, one toolbar after the toggles: search,
 * Label, the Milestone filter, Blocked, a button per assignee and
 * Unassigned, and Clear filters. They narrow the list already read; the
 * choices come from it. The Milestone filter is apart: it reads the list
 * again (./MilestoneSelect.tsx), and Clear filters clears it too. Every one
 * is a native control, so each is reached with Tab.
 */
export function QuickFiltersBar({ filters, issues, onChange, milestone, milestoneSet = false, onClearMilestone, waiting = false }: {
	filters: QuickFilters;
	/** The issues the choices are made from: the list read. */
	issues: readonly SuggestedIssue[];
	onChange: (filters: QuickFilters) => void;
	/** The Milestone filter, after Label. */
	milestone?: ReactNode;
	/** Whether a milestone narrows the list, so Clear filters shows and clears it. */
	milestoneSet?: boolean;
	onClearMilestone?: () => void;
	/** No list is read yet under the milestone picked, so the issues' labels and blocks are not known to be missing, only not here yet. */
	waiting?: boolean;
}) {
	const labels = labelChoices(issues, filters.label);
	const people = personChoices(issues, filters.people);
	const labelsKnown = waiting || knowsLabels(issues) || filters.label !== null;
	const blockedKnown = waiting || knowsBlocked(issues) || filters.blocked;
	const search = useRef<HTMLInputElement>(null);
	const set = (change: Partial<QuickFilters>) => onChange({ ...filters, ...change });
	return (
		<div className="quick-filters" role="group" aria-label={TEXT.toolbar}>
			<label className="quick-search">
				<svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
					<circle cx="7" cy="7" r="4.5" />
					<path d="m10.5 10.5 3 3" />
				</svg>
				<span className="visually-hidden">{TEXT.search}</span>
				<input ref={search} type="search" className="quick-search-input" value={filters.text} placeholder={TEXT.searchPlaceholder} maxLength={200} onChange={event => set({ text: event.target.value })} />
			</label>
			<label className="quick-label" title={labelsKnown ? undefined : TEXT.labelsUnknown}>
				<span className="visually-hidden">{TEXT.label}</span>
				<select
					className={filters.label === null ? "field-input" : "field-input on"}
					value={filters.label ?? ""}
					disabled={!labelsKnown}
					onChange={event => set({ label: event.target.value === "" ? null : event.target.value })}
				>
					<option value="">{TEXT.anyLabel}</option>
					{labels.map(label => <option key={label} value={label}>{label}</option>)}
				</select>
			</label>
			{milestone}
			<button
				type="button"
				className={filters.blocked ? "board-toggle on" : "board-toggle"}
				aria-pressed={filters.blocked}
				disabled={!blockedKnown}
				title={blockedKnown ? TEXT.blockedHint : TEXT.blockedUnknown}
				onClick={() => set({ blocked: !filters.blocked })}
			>
				<svg className="board-toggle-mark" aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.3">
					<rect x="1" y="1" width="10" height="10" rx="2.5" />
					{filters.blocked && <path d="M3.5 6.2l1.8 1.8 3.2-3.6" strokeLinecap="round" strokeLinejoin="round" />}
				</svg>
				{TEXT.blocked}
			</button>
			<div className="quick-people" role="group" aria-label={TEXT.people}>
				{people.map(name => (
					<button key={name} type="button" className="quick-person" aria-pressed={filters.people.includes(name)} aria-label={personTitle(name)} title={personTitle(name)} onClick={() => set({ people: togglePerson(filters.people, name) })}>
						{initialsOf(name)}
					</button>
				))}
				<button type="button" className="quick-person quick-unassigned" aria-pressed={filters.people.includes(null)} title={personTitle(null)} onClick={() => set({ people: togglePerson(filters.people, null) })}>
					{TEXT.unassigned}
				</button>
			</div>
			{(hasQuickFilters(filters) || milestoneSet) && <button type="button" className="button quiet quick-clear" onClick={() => {
				// The button leaves once nothing is set, so the keyboard goes to the search box and not to the page.
				if (hasQuickFilters(filters)) onChange(noQuickFilters());
				if (milestoneSet) onClearMilestone?.();
				search.current?.focus();
			}}>{TEXT.clear}</button>}
		</div>
	);
}
