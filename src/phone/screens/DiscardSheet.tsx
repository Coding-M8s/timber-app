import type { PhoneEngine } from "../../shared/phone/methods";
import { DISCARD_AGAIN_NOTE, DISCARD_LABEL, type DiscardSheetPlan, armedLabel } from "../discard-plan";
import { useDiscardTap } from "../use-discard-tap";

export interface DiscardSheetProps {
	engine: Pick<PhoneEngine, "discardFiles">;
	plan: DiscardSheetPlan;
	/** The plan whose discard runs now, which the sheet then keeps, or null once it ended without discarding. */
	onRunning: (plan: DiscardSheetPlan | null) => void;
	/** The files went: close and read the changes again. */
	onDiscarded: () => void;
	onCancel: () => void;
}

/**
 * The Discard sheet of one group of the Changes list (issue 458): every file that would be lost, the exact command,
 * and a button that needs a second tap. The first tap arms it and says how many files; the second sends the request
 * with the command shown. The sheet follows the list while it is open: a file that came, went, or changed disarms it. A
 * refusal, such as the desktop having Discard off or text of its own that is not saved, shows here in its own words.
 */
export function DiscardSheet({ engine, plan, onRunning, onDiscarded, onCancel }: DiscardSheetProps) {
	const { armed, running, problem, tap } = useDiscardTap(engine, plan, { onRunning, onDiscarded, onCancel });
	return (
		<div className="sheet-backdrop" data-sheet="discard">
			<div className="sheet" role="dialog" aria-label={plan.title}>
				<h2 className="sheet-title">{plan.title}</h2>
				{plan.notes.map((note, index) => <p key={index} className="sheet-note">{note}</p>)}
				<div className="commit-label">These changes will be lost</div>
				<ul className="removal-list" data-lost="true">
					{plan.files.map(file => (
						<li key={file.path} className="removal-item" data-lost-file={file.path}>
							<span className="removal-name">{file.path}</span>
							<span className="removal-kind">{file.kind}</span>
						</li>
					))}
				</ul>
				{plan.command !== null && (
					<>
						<div className="commit-label">Runs on the desktop</div>
						<pre className="commands" data-commands="sheet">{plan.command}</pre>
					</>
				)}
				{plan.warning !== null && <p className="sheet-note sheet-warning" role="alert" data-warning="drafts">{plan.warning}</p>}
				{plan.blocker !== null && <p className="commit-blocker" data-blocker="sheet">{plan.blocker}</p>}
				{problem !== null && <p className="repository-problem" role="alert" data-problem="discard">{problem}</p>}
				{armed && !running && <p className="sheet-note" data-note="tap-again">{DISCARD_AGAIN_NOTE}</p>}
				{plan.command !== null && plan.blocker === null && <DiscardButton armed={armed} running={running} count={plan.count} onTap={() => void tap()} />}
				<button type="button" className="button-second" data-action="cancel" disabled={running} onClick={onCancel}>Cancel</button>
			</div>
		</div>
	);
}

function DiscardButton({ armed, running, count, onTap }: { armed: boolean; running: boolean; count: number; onTap: () => void }) {
	return (
		<button type="button" className="button-second button-danger" data-action="discard" data-armed={armed ? "true" : "false"} disabled={running} onClick={onTap}>
			{running ? "Discarding…" : armed ? armedLabel(count) : DISCARD_LABEL}
		</button>
	);
}
