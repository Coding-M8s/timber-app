import type { AnimationEvent } from "react";
import type { ShownStatus } from "../../shared/session-status";

/**
 * The shape of a session's status, so it is never told by color alone:
 * a ring of fading dots while working, a diamond when it needs the person (a raised
 * hand when what it needs is an answer to a question), a check
 * when done, a hollow circle when idle, a cross for an error, a crossed
 * circle when it crashed, a square once it stopped, and a dot while it runs
 * with no status. The color comes from the `status-<kind>` class, or a quiet
 * grey once the person has seen a Done, Error, or crash (`seen`). Hidden
 * from assistive technology: the words are always beside it or in a
 * description.
 */
/**
 * An agent not started (issue 554): a sleeping chip's, saved at the last quit
 * or put to sleep (issue 533). A moon in the quietest text color, the same
 * size as a state's shape, so the mark keeps its width once the agent starts.
 */
export function NotStartedGlyph() {
	return (
		<svg className="status-glyph not-started" aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
			<path d="M8.6 6.3A3.9 3.9 0 0 1 3.7 1.4a3.9 3.9 0 1 0 4.9 4.9z" />
		</svg>
	);
}

/** The working spinner: six dots in a ring, the head bright and its tail fading. Each step of the turn puts a dot where its neighbor was. */
const WORKING_DOTS = [[5, 1.3, 1], [1.8, 3.15, 0.85], [1.8, 6.85, 0.7], [5, 8.7, 0.55], [8.2, 6.85, 0.4], [8.2, 3.15, 0.3]] as const;

/**
 * Put a mark's turn on the one beat they all share, as if each had started with
 * the page. On Linux with DMA-BUF on, each step redraws the whole window, so
 * marks that start at different moments, each stepping on its own, multiply
 * the frames drawn (issue 1210). It runs again when the turn starts anew, as after `data-away`.
 */
function keepInStep(event: AnimationEvent<SVGSVGElement>): void {
	if (event.animationName !== "status-turn") return;
	for (const animation of event.currentTarget.getAnimations()) {
		if ((animation as CSSAnimation).animationName === "status-turn") animation.startTime = 0;
	}
}

export function StatusGlyph({ status, seen = false }: { status: ShownStatus; seen?: boolean }) {
	const { kind } = status;
	const question = status.kind === "needs-you" && status.reason === "question";
	return (
		<svg className={`status-glyph status-${kind}${seen ? " seen" : ""}`} aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" onAnimationStart={keepInStep}>
			{kind === "working" && WORKING_DOTS.map(([cx, cy, opacity]) => <circle key={`${cx} ${cy}`} cx={cx} cy={cy} r="1.25" fill="currentColor" strokeWidth="0" opacity={opacity} />)}
			{kind === "needs-you" && !question && <path d="M5 0.8 9.2 5 5 9.2 0.8 5Z" fill="currentColor" strokeWidth="1" />}
			{question && (
				// A raised hand: four fingers, the thumb, and the palm.
				<path
					className="status-hand"
					d="M3 5.4V2.6M4.7 4.9V1.4M6.4 4.9V1.8M8.1 5.4V3M3 5.4v.9a3 3 0 0 0 3 3h.1a2 2 0 0 0 2-2V5.4M3 6.6 1.6 5.2"
					strokeWidth="1.2"
				/>
			)}
			{kind === "done" && <path d="M1.5 5.3 4 7.8 8.5 2.4" />}
			{kind === "idle" && <circle cx="5" cy="5" r="3.4" />}
			{kind === "error" && <path d="M2 2 8 8M8 2 2 8" />}
			{kind === "crashed" && (
				<>
					<circle cx="5" cy="5" r="4" strokeWidth="1.2" />
					<path d="M3.3 3.3 6.7 6.7M6.7 3.3 3.3 6.7" strokeWidth="1.3" />
				</>
			)}
			{kind === "stopped" && <rect x="2" y="2" width="6" height="6" rx="0.8" fill="currentColor" strokeWidth="0" />}
			{kind === "unknown" && <circle cx="5" cy="5" r="3" fill="currentColor" strokeWidth="0" />}
		</svg>
	);
}
