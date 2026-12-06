import { PLAN_LIMITS_RANGES, type PlanLimitsRange } from "../../../shared/plan-limits-colors";
import { PLAN_LIMITS_COLOR_LABELS, PLAN_LIMITS_THEME_COLORS, currentPlanLimitsColors } from "../../plan-limits-colors";
import { useAppState, useStore } from "../../store/react";
import { useShownTheme } from "../../tag-style";
import { pickerValue } from "../../theme-format";

export function PlanLimitsColorFields() {
	const store = useStore();
	const state = useAppState();
	const { ui } = useShownTheme();
	const colors = currentPlanLimitsColors(state);
	const pick = (range: PlanLimitsRange, color: string) => {
		const colors = currentPlanLimitsColors(store.getState());
		void store.setPlanLimitsColors({ ...colors, [range]: color });
	};
	return (
		<fieldset className="settings-choice">
			<legend className="field-label">Usage colors</legend>
			{PLAN_LIMITS_RANGES.map(range => (
				<label key={range} className="plan-limits-color">
					<input className="theme-color-picker" type="color" value={pickerValue(colors[range] ?? ui[PLAN_LIMITS_THEME_COLORS[range]])} onInput={event => pick(range, event.currentTarget.value)} />
					<span className="field-label">{PLAN_LIMITS_COLOR_LABELS[range]}</span>
				</label>
			))}
			<button type="button" className="button" disabled={Object.keys(colors).length === 0} onClick={() => void store.setPlanLimitsColors({})}>Restore default colors</button>
			{state.planLimitsColorsProblem !== null && <p className="field-hint error" role="alert">Could not save usage colors. {state.planLimitsColorsProblem}</p>}
		</fieldset>
	);
}
