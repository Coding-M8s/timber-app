import { MERGE_TEXT, type MergeCard } from "../../shared/crew-merge";

/**
 * What the person sees of merging when ready (issue 1554): the plan's tick, on its card here and on the
 * phone, and where each of its workers stands, on the worker's card. Each surface passes its own classes.
 */

export interface MergeTickProps {
	checked: boolean;
	disabled: boolean;
	/** Why the app cannot merge in this repository, or nothing. */
	unavailable: string | undefined;
	noteClass: string;
	onChange: (on: boolean) => void;
}

export function MergeTick({ checked, disabled, unavailable, noteClass, onChange }: MergeTickProps) {
	// Where the app cannot merge, a tick that is off is not offered, and one that is on can still be turned off.
	const offered = unavailable === undefined || checked;
	return (
		<>
			{offered && (
				<label className="dispatch-race">
					<input type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
					{MERGE_TEXT.tick}
				</label>
			)}
			{offered && <p className={noteClass}>{MERGE_TEXT.means}</p>}
			{unavailable !== undefined && <p className={noteClass}>{unavailable}</p>}
		</>
	);
}

export interface MergeLineProps {
	card: MergeCard;
	/** The worker, as its card names it. */
	name: string;
	disabled: boolean;
	noteClass: string;
	commandClass: string;
	onHold: (held: boolean) => void;
}

export function MergeLine({ card, name, disabled, noteClass, commandClass, onHold }: MergeLineProps) {
	return (
		<>
			<p className={noteClass} role="status">{card.words}</p>
			{card.command !== undefined && <code className={commandClass}>{card.command}</code>}
			{!card.merged && (
				<label className="dispatch-race">
					<input type="checkbox" aria-label={`${MERGE_TEXT.hold}: ${name}`} checked={card.held} disabled={disabled} onChange={event => onHold(event.target.checked)} />
					{MERGE_TEXT.hold}
				</label>
			)}
		</>
	);
}

export interface MergeAddedProps {
	/** Whether more than one can be added by the press. */
	many?: boolean;
	held: boolean;
	noteClass: string;
	onHold: (held: boolean) => void;
}

/** Said where running workers are added to a plan that merges: an added one that is ready merges at once. */
export function MergeAdded({ many = false, held, noteClass, onHold }: MergeAddedProps) {
	return (
		<>
			<p className={noteClass}>{many ? MERGE_TEXT.addedMany : MERGE_TEXT.added}</p>
			<label className="dispatch-race">
				<input type="checkbox" checked={held} onChange={event => onHold(event.target.checked)} />
				{MERGE_TEXT.hold}
			</label>
		</>
	);
}
