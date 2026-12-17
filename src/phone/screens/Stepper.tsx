import { NEXT_FILE, PREVIOUS_FILE } from "../../mainview/changes-format";
import { Chevron } from "./parts";

/**
 * Previous file and Next file, 44px each, with where the file is in its list between them (such as "2 of 7"), as the
 * diff's header and the File screen's draw them. A step that is null is disabled: the list does not go round.
 */
export function Stepper({ previous, next, position }: { previous: (() => void) | null; next: (() => void) | null; position: string }) {
	return (
		<nav className="diff-nav" aria-label="Files in the list">
			<button type="button" className="diff-step" data-step="previous" aria-label={PREVIOUS_FILE} disabled={previous === null} onClick={previous ?? undefined}>
				<Chevron back size={20} />
			</button>
			<span className="diff-position" data-position="true">{position}</span>
			<button type="button" className="diff-step" data-step="next" aria-label={NEXT_FILE} disabled={next === null} onClick={next ?? undefined}>
				<Chevron size={20} />
			</button>
		</nav>
	);
}
