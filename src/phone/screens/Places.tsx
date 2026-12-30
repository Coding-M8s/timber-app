import { NEW_AGENT, type PromptPlaces } from "../agent-places";

/** "Send to" on a sheet: the worktree's running agents and a new one, for a prompt chop and for a review's decisions. */
export function Places({ id, places, disabled, onTap }: { id: string; places: PromptPlaces; disabled: boolean; onTap: (place: string) => void }) {
	return (
		<>
			<div className="commit-label" id={id}>Send to</div>
			<div className="chips" role="group" aria-labelledby={id}>
				{places.choices.map(choice => (
					<button key={choice.id} type="button" className="chip chip-start" data-place={choice.id === NEW_AGENT ? "new" : choice.id} aria-pressed={places.chosen === choice.id} disabled={disabled || choice.blocked !== null} onClick={() => onTap(choice.id)}>{choice.label}</button>
				))}
			</div>
			{places.choices.map(choice => choice.blocked !== null && choice.blocked !== places.blocker && <p key={choice.id} className="commit-blocker">{choice.blocked}</p>)}
			{places.warning !== null && <p className="commit-blocker" role="alert" data-warning="waits">{places.warning}</p>}
		</>
	);
}
