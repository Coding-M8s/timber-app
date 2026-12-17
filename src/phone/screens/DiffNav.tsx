import type { FileChange, FileChangeTarget } from "../../shared/file-changes";
import { type FileNeighbors, describePosition, targetOf } from "../diff-neighbors";
import { Stepper } from "./Stepper";

/** The diff header's Previous file and Next file, 44px each, with where the file is in the list between them. Drawn only for a list of more than one file. */
export function DiffNav({ neighbors, onStep }: { neighbors: FileNeighbors; onStep: (file: FileChangeTarget) => void }) {
	const step = (file: FileChange | null) => file === null ? null : () => onStep(targetOf(file));
	return <Stepper previous={step(neighbors.previous)} next={step(neighbors.next)} position={describePosition(neighbors)} />;
}
