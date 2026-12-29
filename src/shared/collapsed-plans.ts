/**
 * Which approved crew plans are collapsed to one line (issue 1513): for each repository, by the path of its primary
 * checkout, the id of the plan collapsed there. A plan approved later has another id, so it starts open, and a
 * repository has one entry at most. The window keeps its own, and each phone its own. Pure.
 */
export type CollapsedPlans = Readonly<Record<string, string>>;

export const planCollapsed = (plans: CollapsedPlans, repository: string, planId: string): boolean => plans[repository] === planId;

/** The collapsed plans with this one collapsed or open; an open one is not kept. The same object when nothing changes. */
export function withPlanCollapsed(plans: CollapsedPlans, repository: string, planId: string, collapsed: boolean): CollapsedPlans {
	if (planCollapsed(plans, repository, planId) === collapsed) return plans;
	const { [repository]: _before, ...others } = plans;
	return collapsed ? { ...others, [repository]: planId } : others;
}

/** The collapsed plans a saved value holds. What cannot be read is left out, so that plan shows open. */
export function readCollapsedPlans(value: unknown): Record<string, string> {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
	return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => entry[0] !== "" && typeof entry[1] === "string" && entry[1] !== ""));
}
