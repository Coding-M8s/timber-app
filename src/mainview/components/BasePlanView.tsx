import type { RebasePlan } from "../rebase-format";

/**
 * The branch, an arrow, and the base, with how many commits each has that the
 * other does not, over the same in a sentence. For Rebase the arrow points to
 * the base the branch moves onto; for Merge in, from the base to the branch.
 */
export function BasePlanView({ label, plan, arrow }: { label: string; plan: RebasePlan; arrow: "to-base" | "to-branch" }) {
	const { base, counts, sentence } = plan;
	return (
		<div className="rebase-plan">
			{/* The sentence says it all, so assistive technology hears only that. */}
			<div className="rebase-plan-picture" aria-hidden="true">
				<span className="rebase-plan-end" title={label}>
					<span className="rebase-plan-name">{label}</span>
					{counts !== null && counts.ahead > 0 && <span className="rebase-plan-ahead">+{counts.ahead}</span>}
				</span>
				<span className="rebase-plan-arrow">{arrow === "to-base" ? "\u2192" : "\u2190"}</span>
				<span className="rebase-plan-end" title={base ?? undefined}>
					<span className="rebase-plan-name">{base ?? "Timber's choice"}</span>
					{counts !== null && counts.behind > 0 && <span className="rebase-plan-behind">+{counts.behind}</span>}
				</span>
			</div>
			<p className="dialog-note">{sentence}</p>
		</div>
	);
}
