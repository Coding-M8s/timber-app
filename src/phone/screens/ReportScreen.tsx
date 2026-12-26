import { useRef } from "react";
import { MAX_NOTE_LENGTH, reportBody } from "../../shared/phone/reports";
import { useBackCloses } from "../use-back-closes";
import { useKeepPlace } from "../use-keep-place";
import type { Reports, ReportDraft } from "../use-reports";
import { keepFocus } from "./KeyBar";
import { Chevron } from "./parts";

export const PRIVACY_WORDS = "It holds no text you typed into the app, no terminal output, file contents, keys, or tokens.";
export const DEMO_WORDS = "The demo has no desktop, so nothing is sent.";

export interface ReportScreenProps {
	reports: Pick<Reports, "note" | "pick" | "unpick" | "send" | "discard" | "close" | "waiting">;
	draft: ReportDraft;
	/** The paired desktop's name, or null in the demo. */
	desktop: string | null;
}

/** "Report a problem" (issue 1188), over the screen it was opened from: what went wrong, a screenshot, and everything that will be sent. */
export function ReportScreen({ reports, draft, desktop }: ReportScreenProps) {
	const scroller = useRef<HTMLDivElement>(null);
	useKeepPlace(scroller);
	useBackCloses(true, () => {
		reports.close();
		return true;
	});
	return (
		<div className="screen report-screen" data-screen="report" role="dialog" aria-modal="true" aria-label="Report a problem">
			<header className="header diff-header">
				<button type="button" className="back" aria-label="Back" onClick={reports.close}>
					<Chevron back size={20} />
				</button>
				<h1>Report a problem</h1>
			</header>
			<div ref={scroller} className="scroller report-body">
				{draft.sent === null ? <Form reports={reports} draft={draft} desktop={desktop} /> : (
					<>
						<p className="note" role="status">{draft.sent}</p>
						<button type="button" className="button-main" data-action="close-report" onClick={reports.close}>Close</button>
					</>
				)}
				<Waiting reports={reports} />
			</div>
		</div>
	);
}

function Form({ reports, draft, desktop }: ReportScreenProps) {
	const image = draft.shot === null ? null : `data:image/jpeg;base64,${draft.shot}`;
	return (
		<>
			<label className="push-title" htmlFor="report-note">What went wrong (optional)</label>
			<textarea id="report-note" className="report-note" rows={3} maxLength={MAX_NOTE_LENGTH} value={draft.note} onChange={event => reports.note(event.target.value)} />
			{image === null ? (
				<label className="button-small report-pick">
					{draft.busy ? "Preparing…" : "Add a screenshot"}
					<input type="file" accept="image/*" className="visually-hidden" disabled={draft.busy} onChange={event => {
						const file = event.target.files?.[0];
						if (file !== undefined) reports.pick(file);
						event.target.value = "";
					}} />
				</label>
			) : (
				<div className="report-shot">
					<img src={image} alt="The screenshot to send" />
					<button type="button" className="button-small" onClick={reports.unpick}>Remove screenshot</button>
				</div>
			)}
			<h2 className="report-heading">What will be sent</h2>
			<p className="push-note">{desktop === null ? DEMO_WORDS : `Sent only to ${desktop}. ${PRIVACY_WORDS}`}{image === null ? "" : " The screenshot above goes with it, so look at what it shows."}</p>
			<pre className="report-preview" tabIndex={0}>{reportBody(draft.note, draft.text)}</pre>
			{draft.problem !== null && <p className="push-error" role="alert">{draft.problem}</p>}
			<button type="button" className="button-main" data-action="send-report" disabled={desktop === null || draft.busy} onClick={reports.send}>Send</button>
		</>
	);
}

/** The reports the desktop does not have yet: each with its reason, and Discard. */
function Waiting({ reports }: Pick<ReportScreenProps, "reports">) {
	if (reports.waiting.length === 0) return null;
	return (
		<>
			<h2 className="report-heading">Waiting to be sent</h2>
			<ul className="report-waiting">
				{reports.waiting.map(report => (
					<li key={report.id} className="push-line">
						<div className="push-text">
							<span className="push-title">{report.note.trim() === "" ? "No description" : report.note}</span>
							<span className="push-note">{new Date(report.at).toLocaleString()}{report.problem === undefined ? "" : ` · ${report.problem}`}</span>
						</div>
						<button type="button" className="button-small" data-action="discard-report" onClick={() => reports.discard(report.id)}>Discard</button>
					</li>
				))}
			</ul>
		</>
	);
}

/** The button the switch in Settings puts on every screen. It keeps the focus where it was, so the report tells of the keyboard as it stood. */
export function ReportButton({ onOpen }: { onOpen: () => void }) {
	return (
		<button type="button" className="report-button" data-action="report-problem" aria-label="Report a problem" onPointerDown={keepFocus} onClick={onOpen}>
			<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
				<path d="M4 21V4h13l-2.5 4.5L17 13H4" />
			</svg>
		</button>
	);
}
