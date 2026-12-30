import { PLAN_LIMITS_RANGES, type PlanLimitsRange } from "../../../shared/plan-limits-colors";
import { PLAN_LIMITS_COLOR_LABELS, PLAN_LIMITS_THEME_COLORS, currentPlanLimitsColors } from "../../plan-limits-colors";
import { useAppState, useStore } from "../../store/react";
import { useShownTheme } from "../../tag-style";
import { pickerValue } from "../../theme-format";
import { ColorFields } from "./ColorFields";

export function PlanLimitsColorFields() {
	const store = useStore();
	const state = useAppState();
	const { ui } = useShownTheme();
	const colors = currentPlanLimitsColors(state);
	const pick = (range: PlanLimitsRange, color: string) => {
		const colors = currentPlanLimitsColors(store.getState());
		void store.setPlanLimitsColors({ ...colors, [range]: color });
	};
	const values = Object.fromEntries(PLAN_LIMITS_RANGES.map(range => [range, pickerValue(colors[range] ?? ui[PLAN_LIMITS_THEME_COLORS[range]])])) as Record<PlanLimitsRange, string>;
	return (
		<ColorFields
			legend="Usage colors"
			keys={PLAN_LIMITS_RANGES}
			labels={PLAN_LIMITS_COLOR_LABELS}
			values={values}
			reset={{ label: "Restore default colors", unchanged: Object.keys(colors).length === 0 }}
			problem={state.planLimitsColorsProblem === null ? null : `Could not save usage colors. ${state.planLimitsColorsProblem}`}
			onPick={pick}
			onReset={() => void store.setPlanLimitsColors({})}
		/>
	);
}
