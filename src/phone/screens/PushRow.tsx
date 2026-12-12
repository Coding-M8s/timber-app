import type { PushRow as Row } from "../push-state";

/**
 * "Notify this phone" (issues 460 and 808): a switch where notifications can work, else the reason and the steps
 * that make them work, with no switch to look broken. It is the Settings screen's row.
 */
export function PushRow({ row, busy, error, onToggle }: { row: Row; busy: boolean; error: string | null; onToggle: () => void }) {
	if (row.kind !== "switch") {
		return (
			<section className="push-row" data-push={row.kind} aria-labelledby="push-title">
				<span className="push-title" id="push-title">Notify this phone</span>
				<span className="push-note">{row.reason}</span>
				{row.steps.length > 0 && <ol className="push-steps">{row.steps.map(step => <li key={step}>{step}</li>)}</ol>}
				{error !== null && <p className="push-error" role="alert">{error}</p>}
			</section>
		);
	}
	return (
		<section className="push-row" data-push={row.kind}>
			<div className="push-line">
				<div className="push-text">
					<span className="push-title" id="push-title">Notify this phone</span>
					{!row.ready && <span className="push-note">Waiting for the desktop to say whether it is on.</span>}
				</div>
				<button type="button" role="switch" className="switch" aria-labelledby="push-title" aria-checked={row.on} disabled={!row.ready || busy} onClick={onToggle} />
			</div>
			{error !== null && <p className="push-error" role="alert">{error}</p>}
		</section>
	);
}
