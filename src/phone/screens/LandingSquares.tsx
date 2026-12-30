import type { Landing } from "../../shared/landing";
import type { LandingDraft } from "../../mainview/store/landing-reads";
import { LandingCards, LandingGrid } from "../../mainview/components/LandingCards";
import type { Selection } from "../../mainview/components/LandingBits";
import { describePickSquares, pickSquares } from "../../mainview/components/LandingPick";
import { LANDING_TEXT } from "../../mainview/landing-format";
import { branchStates, describeEnded, describeRun, endedStates, stepCards } from "../../mainview/landing-states";

/*
 * Cards on the phone (issue 1549): the window's own tiles, legend, and row of
 * steps, in the one place the phone draws them. Their colors and layout are
 * Landing.css's, which lays them out for a narrow panel by itself.
 */

/** Pick's tiles: one a worktree, which a tap ticks. */
export function PickSquares({ pick, selection, onToggle }: { pick: Parameters<typeof pickSquares>[0]; selection: Selection; onToggle: (branch: string) => void }) {
	return <LandingGrid label={LANDING_TEXT.finished} summary={describePickSquares(pick)} squares={pickSquares(pick)} selection={selection} onToggle={onToggle} />;
}

/** Review, Approve, and the opened pull request: each branch once, in the state it ended in. */
export function EndedSquares({ landing, label, selection }: { landing: Landing; label: string; selection: Selection }) {
	return <LandingGrid label={label} summary={`${describeEnded(landing)}.`} squares={endedStates(landing)} selection={selection} />;
}

/** Run: the row of steps, and under it each branch once. */
export function RunSquares({ landing, started, selection }: { landing: Landing; started: LandingDraft["started"]; selection: Selection }) {
	const picked = started?.branches ?? [];
	return <LandingCards cards={stepCards(landing, { picked, plan: started ?? null })} squares={branchStates(landing, { picked })} summary={describeRun(landing)} selection={selection} />;
}
