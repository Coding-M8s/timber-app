import type { FileChange } from "../../shared/file-changes";
import { describeLineCounts } from "../changes-format";

/** A file's `+12 -3`, colored, or nothing when Git counted none. Only for the eye: the row's label says it. */
export function LineCounts({ file }: { file: Pick<FileChange, "added" | "removed"> }) {
	const counts = describeLineCounts(file);
	if (counts === null) return null;
	return (
		<span className="change-counts" aria-hidden="true">
			<span className="change-added">{counts.added}</span> <span className="change-removed">{counts.removed}</span>
		</span>
	);
}
