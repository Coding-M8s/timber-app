import { LANDING_LABEL, LANDING_TEXT, describeSeen } from "../landing-format";
import { landingShown, onScreen } from "../on-screen";
import { useAppState, useStore } from "../store/react";
import { StatusGlyph } from "./StatusGlyph";

/** Two branches that join. */
function LandingIcon() {
	return (
		<svg className="landing-row-icon" aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
			<circle cx="6" cy="5" r="2.2" />
			<circle cx="6" cy="19" r="2.2" />
			<circle cx="18" cy="12" r="2.2" />
			<path d="M6 7.2v9.6M6 7.5c0 3.5 4 4.5 9.8 4.5" />
		</svg>
	);
}

/**
 * The Landing row in the sidebar (issue 1538), while Settings shows Landing.
 * It is marked only when its landing wants the person: ready, failed, or stopped.
 */
export function LandingRow({ repository }: { repository: string }) {
	const store = useStore();
	const state = useAppState();
	const selected = landingShown(onScreen(state)) === repository;
	const phase = state.landings[repository]?.phase;
	const wants = phase === "ready" || phase === "failed" || phase === "stopped";
	const words = wants ? `${LANDING_LABEL} ${phase === "stopped" ? "is stopped" : describeSeen(phase)}` : "";
	return (
		<button type="button" className={selected ? "row landing-row selected" : "row landing-row"} aria-current={selected} title={LANDING_TEXT.rowTitle} onClick={() => store.openLanding(repository)}>
			<span className="row-line">
				<LandingIcon />
				<span className="row-name">{LANDING_LABEL}</span>
				{wants && (
					<span className="landing-row-mark" title={words} aria-label={words} role="img">
						<StatusGlyph status={phase === "failed" ? { kind: "error" } : { kind: "needs-you", reason: null }} />
					</span>
				)}
			</span>
		</button>
	);
}
