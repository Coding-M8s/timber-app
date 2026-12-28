import { NEXT_FILE, PREVIOUS_FILE } from "../changes-format";

/** The arrow of Previous file (up) and Next file. */
function StepIcon({ up }: { up: boolean }) {
	return (
		<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
			<path d={up ? "m18 15-6-6-6 6" : "m6 9 6 6 6-6"} />
		</svg>
	);
}

/** Previous file and Next file at the start of a title line, as a diff tab and a file tab draw them. */
export function StepButtons({ previous, next, onStep, titles = [PREVIOUS_FILE, NEXT_FILE], shortcuts }: {
	/** Whether there is a file to step to each way. */
	previous: boolean;
	next: boolean;
	onStep: (by: 1 | -1) => void;
	/** The tooltips of Previous and Next. */
	titles?: readonly [string, string];
	/** Their keys, as `aria-keyshortcuts`, when they have any. */
	shortcuts?: readonly [string, string];
}) {
	return (
		<span className="diff-steps">
			<button type="button" className="icon-button" aria-label={PREVIOUS_FILE} title={titles[0]} aria-keyshortcuts={shortcuts?.[0]} disabled={!previous} onClick={() => onStep(-1)}>
				<StepIcon up />
			</button>
			<button type="button" className="icon-button" aria-label={NEXT_FILE} title={titles[1]} aria-keyshortcuts={shortcuts?.[1]} disabled={!next} onClick={() => onStep(1)}>
				<StepIcon up={false} />
			</button>
		</span>
	);
}
