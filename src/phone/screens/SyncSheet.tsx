import { type SyncOutcome, type SyncSheet as Sheet, toneClass } from "../commit-plan";

export interface SyncSheetProps {
	sheet: Sheet;
	/** How the last Run ended, when it did not work. It stays here so the person reads it. */
	outcome: SyncOutcome | null;
	running: boolean;
	onRun: () => void;
	onCancel: () => void;
}

/** A bottom sheet over the Commit screen: what Pull or Push would run on the desktop, and Run. */
export function SyncSheet({ sheet, outcome, running, onRun, onCancel }: SyncSheetProps) {
	return (
		<div className="sheet-backdrop" data-sheet="sync">
			<div className="sheet" role="dialog" aria-label={sheet.title}>
				<h2 className="sheet-title">{sheet.title}</h2>
				<div className="commit-label">Runs on the desktop</div>
				<pre className="commands" data-commands="sheet">{sheet.commands.join("\n")}</pre>
				{outcome !== null && outcome.text !== "" && <p className={toneClass(outcome.tone)} role="alert" data-outcome={outcome.tone}>{outcome.text}</p>}
				<button type="button" className="button-main" data-action="run" disabled={running} onClick={onRun}>{running ? "Running…" : "Run"}</button>
				<button type="button" className="button-second" data-action="cancel" disabled={running} onClick={onCancel}>Cancel</button>
			</div>
		</div>
	);
}
