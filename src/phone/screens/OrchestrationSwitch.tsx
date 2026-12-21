import { ORCHESTRATION_SWITCH_TEXT } from "../orchestration";

/**
 * "Orchestration" (issue 1093), the first row of the Settings screen: whether this phone shows the Orchestration row in
 * each repository. It is kept on this phone and changes nothing on the desktop, so it is saved at once. While the
 * desktop has Orchestration off (`desktop` is false, and not only unread) it says where to turn it on.
 */
export function OrchestrationSwitch({ on, desktop, onChange }: { on: boolean; desktop: boolean | null; onChange: (on: boolean) => void }) {
	return (
		<section className="push-row" data-orchestration-switch={on ? "on" : "off"}>
			<div className="push-line">
				<div className="push-text">
					<span className="push-title" id="orchestration-title">{ORCHESTRATION_SWITCH_TEXT.title}</span>
					<span className="push-note" id="orchestration-note">{ORCHESTRATION_SWITCH_TEXT.note}</span>
				</div>
				<button type="button" role="switch" className="bot-switch" aria-labelledby="orchestration-title" aria-describedby="orchestration-note" aria-checked={on} onClick={() => onChange(!on)}>
					<span className="switch" data-on={on} aria-hidden="true" />
				</button>
			</div>
			{desktop === false && <p className="push-note" role="status" data-orchestration-off="desktop">{ORCHESTRATION_SWITCH_TEXT.desktopOff}</p>}
		</section>
	);
}
