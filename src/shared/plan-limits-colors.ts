import { USAGE_WARNING_PERCENT } from "./agent-usage";

export const PLAN_LIMITS_RANGES = ["low", "medium", "high", "critical"] as const;
export type PlanLimitsRange = typeof PLAN_LIMITS_RANGES[number];
export type PlanLimitsColors = Partial<Record<PlanLimitsRange, string>>;

/** Overrides are opaque colors from the native picker, and may omit any range. */
export function readPlanLimitsColors(value: unknown): PlanLimitsColors | undefined {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
	const colors: PlanLimitsColors = {};
	for (const [range, color] of Object.entries(value)) {
		if (!(PLAN_LIMITS_RANGES as readonly string[]).includes(range) || typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color)) return undefined;
		colors[range as PlanLimitsRange] = color.toLowerCase();
	}
	return colors;
}

export function planLimitsRange(percent: number): PlanLimitsRange {
	if (percent >= 95) return "critical";
	if (percent >= USAGE_WARNING_PERCENT) return "high";
	if (percent >= 50) return "medium";
	return "low";
}
