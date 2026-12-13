import type { Comparison, FileChangesResult } from "../../shared/file-changes";
import { COMPARISONS, COMPARISON_LABELS } from "../../mainview/changes-format";
import { comparedLine } from "../changes-compare";

export interface ChangesCompareProps {
	/** The comparison whose list is shown. */
	shown: Comparison;
	/** What the list was read as, for the line under the control. */
	result: FileChangesResult | null;
	/** Why Base was chosen and is not shown, said as a line of its own. */
	unavailable: string | null;
	onChoose: (comparison: Comparison) => void;
}

/** "Compare with": Base or Uncommitted, above the list, with what the list is compared with under it. */
export function ChangesCompare({ shown, result, unavailable, onChoose }: ChangesCompareProps) {
	const what = comparedLine(result);
	return (
		<div className="compare" data-compare="true">
			<span className="compare-title" id="compare-title">Compare with</span>
			<div className="compare-choices" role="group" aria-labelledby="compare-title">
				{COMPARISONS.map(comparison => (
					<button key={comparison} type="button" className="compare-choice" data-compare-choice={comparison} aria-pressed={shown === comparison} onClick={() => onChoose(comparison)}>
						{COMPARISON_LABELS[comparison]}
					</button>
				))}
			</div>
			{unavailable !== null && <p className="compare-note" role="status" data-compare-note="unavailable">{unavailable}</p>}
			{what !== null && <p className="compare-what" title={what.title} data-compared={result !== null && result.outcome === "read" ? result.compared : undefined}>{what.text}</p>}
		</div>
	);
}
