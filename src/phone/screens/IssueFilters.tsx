import type { SuggestedIssue } from "../../shared/issue-search";
import type { IssueTrackers } from "../../shared/issue-trackers";
import type { IssueTracker } from "../../shared/model";
import { type QuickFilters, hasQuickFilters, knowsBlocked, knowsLabels, labelChoices, noQuickFilters, personChoices, togglePerson } from "../../shared/quick-filters";
import { boardTrackerChoices, boardTrackerOption } from "../../mainview/issue-board-format";
import { QUICK_FILTERS_TEXT as TEXT, personTitle } from "../../mainview/quick-filter-format";
import { ISSUES_TEXT } from "../issue-screen-format";

export interface IssueFiltersProps {
	quick: QuickFilters;
	/** The issues the choices are made from. */
	issues: readonly SuggestedIssue[];
	trackers: IssueTrackers | undefined;
	tracker: IssueTracker | null;
	onQuick: (quick: QuickFilters) => void;
	onTracker: (tracker: IssueTracker) => void;
	onClose: () => void;
}

/** The desktop's quick filters in a sheet: Tracker when there are two, Label, Blocked, and people. Each applies at once. */
export function IssueFilters({ quick, issues, trackers, tracker, onQuick, onTracker, onClose }: IssueFiltersProps) {
	const set = (change: Partial<QuickFilters>) => onQuick({ ...quick, ...change });
	const choices = boardTrackerChoices(trackers);
	const labelsKnown = knowsLabels(issues) || quick.label !== null;
	const blockedKnown = knowsBlocked(issues) || quick.blocked;
	const person = (name: string | null) => (
		<button key={name ?? ""} type="button" className="chip chip-start" aria-pressed={quick.people.includes(name)} aria-label={personTitle(name)} onClick={() => set({ people: togglePerson(quick.people, name) })}>
			<span className="issue-person">{name ?? TEXT.unassigned}</span>
		</button>
	);
	return (
		<div className="sheet-backdrop" data-sheet="issue-filters" onClick={event => event.target === event.currentTarget && onClose()}>
			<div className="sheet" role="dialog" aria-label={ISSUES_TEXT.filters}>
				<h2 className="sheet-title">{ISSUES_TEXT.filters}</h2>
				{choices.length > 0 && (
					<label className="issue-field">
						<span className="commit-label">Tracker</span>
						<select id="issue-tracker" className="sheet-input" value={tracker ?? ""} onChange={event => onTracker(event.target.value as IssueTracker)}>
							{choices.map(choice => <option key={choice} value={choice}>{boardTrackerOption(trackers, choice)}</option>)}
						</select>
					</label>
				)}
				<label className="issue-field">
					<span className="commit-label">{TEXT.label}</span>
					<select id="issue-label" className="sheet-input" value={quick.label ?? ""} disabled={!labelsKnown} onChange={event => set({ label: event.target.value === "" ? null : event.target.value })}>
						<option value="">{TEXT.anyLabel}</option>
						{labelChoices(issues, quick.label).map(label => <option key={label} value={label}>{label}</option>)}
					</select>
				</label>
				{!labelsKnown && <p className="sheet-note">{TEXT.labelsUnknown}</p>}
				<label className="switch-row" data-switch="blocked">
					<input type="checkbox" checked={quick.blocked} disabled={!blockedKnown} onChange={event => set({ blocked: event.target.checked })} />
					<span>{TEXT.blocked}</span>
				</label>
				<p className="sheet-note">{blockedKnown ? TEXT.blockedHint : TEXT.blockedUnknown}</p>
				<div className="issue-field" role="group" aria-label={TEXT.people}>
					<span className="commit-label">{TEXT.people}</span>
					<div className="chips">{personChoices(issues, quick.people).map(person)}{person(null)}</div>
				</div>
				{hasQuickFilters(quick) && <button type="button" className="button-second" data-action="clear" onClick={() => onQuick(noQuickFilters())}>{TEXT.clear}</button>}
				<button type="button" className="button-main" data-action="done" onClick={onClose}>{ISSUES_TEXT.done}</button>
			</div>
		</div>
	);
}
