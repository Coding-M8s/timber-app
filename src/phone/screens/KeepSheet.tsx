import { toneClass } from "../commit-plan";
import type { KeepOutcome } from "../arena-view";

export interface KeepSheetProps {
	winner: string;
	arena: string;
	/** What the desktop's Keep says before it runs: the exact command and its sentences. */
	pick: { command: string; notes: readonly string[] };
	/** Why Keep is off, or null. */
	blocker: string | null;
	/** Discards this phone's edits that are not saved, when they are all that keeps Keep off. Null otherwise. */
	onDiscardEdits: (() => void) | null;
	/** How the last Keep ended, or null. */
	outcome: KeepOutcome | null;
	running: boolean;
	onKeep: () => void;
	onClose: () => void;
}

const TONES = { done: "done", failed: "failed", unknown: "failed" } as const;

/**
 * A bottom sheet over the Arena screen (issue 920): what keeping one attempt runs on the desktop, in the desktop's own
 * words, with the sessions it ends live; then Keep, or what it came to. A Keep with no answer says that what it did is
 * unknown, and offers no second Keep. One that failed can be pressed again, so what it would do now stays shown.
 */
export function KeepSheet({ winner, arena, pick, blocker, onDiscardEdits, outcome, running, onKeep, onClose }: KeepSheetProps) {
	const finished = outcome !== null && outcome.tone !== "failed";
	return (
		<div className="sheet-backdrop" data-sheet="keep">
			<div className="sheet" role="dialog" aria-label={`Keep ${winner}`}>
				<h2 className="sheet-title">{`Keep ${winner} in ${arena}`}</h2>
				{!finished && pick.notes.map((note, index) => <p key={index} className="sheet-note" data-keep-note="true">{note}</p>)}
				<div className="commit-label">Runs on the desktop</div>
				<pre className="commands" data-commands="sheet">{pick.command}</pre>
				{!finished && !running && blocker !== null && <p className="commit-blocker" data-blocker="sheet">{blocker}</p>}
				{!finished && !running && onDiscardEdits !== null && <button type="button" className="button-second button-danger" data-action="discard-edits" onClick={onDiscardEdits}>Discard these edits</button>}
				{outcome !== null && <KeepOutcomeView outcome={outcome} />}
				{!finished && <button type="button" className="button-main" data-action="keep" disabled={running || blocker !== null} onClick={onKeep}>{running ? "Keeping…" : "Keep"}</button>}
				<button type="button" className="button-second" data-action="cancel" disabled={running} onClick={onClose}>{finished ? "Close" : "Cancel"}</button>
			</div>
		</div>
	);
}

/** What a Keep came to: its title, Timber's reason, and what happened to each attempt. */
export function KeepOutcomeView({ outcome }: { outcome: KeepOutcome }) {
	return (
		<div className="sheet-outcome" data-outcome={outcome.tone} role={outcome.tone === "done" ? "status" : "alert"}>
			<h3 className="sheet-outcome-title" data-outcome-title="true">{outcome.title}</h3>
			{outcome.text !== null && <p className={toneClass(TONES[outcome.tone])}>{outcome.text}</p>}
			{outcome.lines.length > 0 && <ul className="keep-lines" data-keep-lines="true">{outcome.lines.map(line => <li key={line}>{line}</li>)}</ul>}
		</div>
	);
}
