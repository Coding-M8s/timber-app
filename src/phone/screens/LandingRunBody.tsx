import type { Landing } from "../../shared/landing";
import type { LandingView } from "../../shared/preferences";
import { LandingGroup, type Selection } from "../../mainview/components/LandingBits";
import { BranchRows, LandingSteps, PlanningConflicts } from "../../mainview/components/LandingRun";
import { LANDING_TEXT } from "../../mainview/landing-format";
import type { LandingDraft } from "../../mainview/store/landing-reads";
import { RunSquares } from "./LandingSquares";

/** Run on the phone (issue 1549): the branches as the window's rows or its Cards, then the steps and the last failed check. */
export function LandingRunBody({ landing, view, started, selection }: {
	landing: Landing;
	view: LandingView;
	/** What the start was asked with, which the landing does not say while it plans. */
	started: LandingDraft["started"];
	selection: Selection;
}) {
	return (
		<>
			{view === "cards"
				? <RunSquares landing={landing} started={started} selection={selection} />
				: <BranchRows landing={landing} picked={started?.branches ?? []} selection={selection} />}
			{landing.phase === "planning" && started !== undefined && started.conflicts.length > 0 && <PlanningConflicts conflicts={started.conflicts} />}
			<LandingGroup title={LANDING_TEXT.steps}>
				<LandingSteps steps={landing.steps} />
			</LandingGroup>
			{landing.output !== null && (
				<LandingGroup title={LANDING_TEXT.output}>
					<pre className="landing-output" tabIndex={0}>{landing.output}</pre>
				</LandingGroup>
			)}
		</>
	);
}
