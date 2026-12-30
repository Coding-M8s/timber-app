import type { Landing, LandingChangeRequest } from "../shared/landing";
import { LANDING_TEXT, describeApproveButton } from "./landing-format";
import { isRunning } from "./landing-states";
import type { LandingPage as Page } from "./store/landing-reads";

/*
 * Which page a landing is on and which buttons it has, as the window and the
 * phone show it (issue 1549). Pure: no React and no store.
 */

/** What the screen shows: Pick with no landing, else Run, and past the check where the person is. */
export function landingPage(landing: Landing | null | undefined, place: { id: string; view: Page } | undefined): Page | "reading" | "pick" {
	if (landing === undefined) return "reading";
	if (landing === null) return "pick";
	if (landing.phase === "opening" || landing.phase === "opened") return "approve";
	return landing.phase === "ready" && place?.id === landing.id ? place.view : "run";
}

/** One button of the header. */
export interface Action {
	name: string;
	label: string;
	run: () => void;
	primary?: boolean;
	disabled?: boolean;
}

/** The header's buttons, of the landing as the page shows it. */
export function landingActions(landing: Landing | null | undefined, page: ReturnType<typeof landingPage>, on: {
	change: (action: LandingChangeRequest["action"]) => void;
	show: (view: Page) => void;
	/** A request was refused, as when main moved: a way to land anew stays beside the reason. */
	refused?: boolean;
}): Action[] {
	if (!landing) return [];
	const change = (action: LandingChangeRequest["action"], label: string): Action => ({ name: action, label, run: () => on.change(action) });
	const forget = change("forget", LANDING_TEXT.forget);
	const again = change("again", LANDING_TEXT.again);
	if (page === "approve") {
		if (landing.phase === "opened") return [{ ...forget, label: LANDING_TEXT.newLanding }];
		return [...(on.refused && landing.phase === "ready" ? [again] : []), { name: "back", label: LANDING_TEXT.back, run: () => on.show("review"), disabled: landing.phase === "opening" }];
	}
	if (page === "review") {
		return [again, forget, { name: "approve", label: `${describeApproveButton(landing.landed.length)}\u2026`, run: () => on.show("approve"), primary: true, disabled: landing.check === "" }];
	}
	if (isRunning(landing)) return [change("stop", LANDING_TEXT.stop)];
	if (landing.phase === "ready") return [again, forget, { name: "review", label: LANDING_TEXT.review, run: () => on.show("review"), primary: true }];
	return landing.phase === "stopped" ? [change("continue", LANDING_TEXT.continue), again, forget] : [again, forget];
}
