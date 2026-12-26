import type { Reports } from "../use-reports";
import { SwitchRow } from "./SwitchRow";

export const REPORT_WORDS = { title: "Report a problem", note: "Sends the desktop what this page saw: its sizes, and what turned, opened and was touched in the last minute." };
export const BUTTON_WORDS = { title: "Report button on every screen", note: "To report a problem from the screen where it happens." };

/** "Report a problem" on the Settings screen (issue 1188), and the switch that puts its button on every screen. Nothing where no report can be made. */
export function ReportRows({ reports }: { reports: Pick<Reports, "open" | "button" | "waiting"> | undefined }) {
	if (reports === undefined) return null;
	const waiting = reports.waiting.length;
	return (
		<>
			<section className="push-row">
				<div className="push-line">
					<div className="push-text">
						<span className="push-title">{REPORT_WORDS.title}</span>
						<span className="push-note">{REPORT_WORDS.note}{waiting === 0 ? "" : ` ${waiting} waiting to be sent.`}</span>
					</div>
					<button type="button" className="button-small" data-action="report-problem" onClick={reports.open}>Report</button>
				</div>
			</section>
			<SwitchRow name="report-button" words={BUTTON_WORDS} on={reports.button.on} change={reports.button.change} />
		</>
	);
}
