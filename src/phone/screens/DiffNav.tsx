import type { FileChange, FileChangeTarget } from "../../shared/file-changes";
import { NEXT_FILE, PREVIOUS_FILE } from "../../mainview/changes-format";
import { type FileNeighbors, describePosition, targetOf } from "../diff-neighbors";
import { Chevron } from "./parts";

/** The diff header's Previous file and Next file, 44px each, with where the file is in the list between them. Drawn only for a list of more than one file. */
export function DiffNav({ neighbors, onStep }: { neighbors: FileNeighbors; onStep: (file: FileChangeTarget) => void }) {
	const step = (file: FileChange | null) => file === null ? undefined : () => onStep(targetOf(file));
	return (
		<nav className="diff-nav" aria-label="Files in the list">
			<button type="button" className="diff-step" data-step="previous" aria-label={PREVIOUS_FILE} disabled={neighbors.previous === null} onClick={step(neighbors.previous)}>
				<Chevron back size={20} />
			</button>
			<span className="diff-position" data-position="true">{describePosition(neighbors)}</span>
			<button type="button" className="diff-step" data-step="next" aria-label={NEXT_FILE} disabled={neighbors.next === null} onClick={step(neighbors.next)}>
				<Chevron size={20} />
			</button>
		</nav>
	);
}
