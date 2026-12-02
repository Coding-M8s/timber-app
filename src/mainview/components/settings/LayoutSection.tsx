import { useId, useState } from "react";
import { PLAN_LIMITS_PLACES, type PlanLimitsPlace, SIDEBAR_SIDES, type SidebarSide } from "../../../shared/preferences";
import { zoomChoices, zoomLabel } from "../../../shared/zoom";
import { FILES_IGNORED_LABEL } from "../../files-panel-format";
import { SIDEBAR_SIDE_LABELS } from "../../shell";
import { useAppState } from "../../store/react";
import { SettingsSection, useSectionSave } from "./SettingsSection";

/** The words of each place the plan limits can show. */
const PLAN_LIMITS_PLACE_LABELS: Record<PlanLimitsPlace, string> = { "title-bar": "In the title bar", sidebar: "At the foot of the sidebar" };

/** Where the window's parts go, what the Files view lists, and how large they are drawn: the side of the sidebar, where the plan limits show, ignored files, and the zoom. */
export function LayoutSection() {
	const { sidebarSide: savedSide, planLimitsPlace: savedPlace, showIgnoredFiles: savedIgnored, zoom: savedZoom } = useAppState().preferences;
	// Null follows what is saved, so a choice is only ever what the person picked.
	const [chosenSide, setChosenSide] = useState<SidebarSide | null>(null);
	const [chosenPlace, setChosenPlace] = useState<PlanLimitsPlace | null>(null);
	const [chosenZoom, setChosenZoom] = useState<number | null>(null);
	const [chosenIgnored, setChosenIgnored] = useState<boolean | null>(null);
	const side = chosenSide ?? savedSide;
	const showIgnored = chosenIgnored ?? savedIgnored;
	const place = chosenPlace ?? savedPlace;
	const zoom = chosenZoom ?? savedZoom;
	const placeHintId = useId();
	const { save, run, reset } = useSectionSave();
	const zoomId = useId();
	const zoomHintId = useId();
	const ignoredHintId = useId();

	const chooseSide = (next: SidebarSide) => {
		setChosenSide(next);
		reset();
	};
	const choosePlace = (next: PlanLimitsPlace) => {
		setChosenPlace(next);
		reset();
	};
	const chooseZoom = (next: number) => {
		setChosenZoom(next);
		reset();
	};
	const chooseIgnored = (next: boolean) => {
		setChosenIgnored(next);
		reset();
	};
	const onSave = async () => {
		if (await run({ sidebarSide: side, planLimitsPlace: place, showIgnoredFiles: showIgnored, zoom })) {
			setChosenSide(null);
			setChosenPlace(null);
			setChosenIgnored(null);
			setChosenZoom(null);
		}
	};

	return (
		<SettingsSection
			title="Layout"
			description="Where the sidebar sits in the window, where the plan limits show, whether the Files view lists ignored files, and how large everything is drawn. Each changes as soon as you save, and the app remembers them in its own settings file."
			save={save}
			canSave={side !== savedSide || place !== savedPlace || showIgnored !== savedIgnored || zoom !== savedZoom}
			onSave={() => void onSave()}
		>
			<fieldset className="settings-choice">
				<legend className="field-label">Sidebar side</legend>
				{SIDEBAR_SIDES.map(option => (
					<label key={option} className="check">
						<input type="radio" name="sidebar-side" value={option} checked={side === option} onChange={() => chooseSide(option)} />
						<span className="check-text">{SIDEBAR_SIDE_LABELS[option]}</span>
					</label>
				))}
			</fieldset>
			<fieldset className="settings-choice" aria-describedby={placeHintId}>
				<legend className="field-label">Plan limits</legend>
				{PLAN_LIMITS_PLACES.map(option => (
					<label key={option} className="check">
						<input type="radio" name="plan-limits-place" value={option} checked={place === option} onChange={() => choosePlace(option)} />
						<span className="check-text">{PLAN_LIMITS_PLACE_LABELS[option]}</span>
					</label>
				))}
				<span id={placeHintId} className="field-hint">Where each agent's 5-hour plan limit shows. Turn an agent's limits on or off in Agents.</span>
			</fieldset>
			<div className="field">
				<label className="check">
					<input type="checkbox" checked={showIgnored} aria-describedby={ignoredHintId} onChange={event => chooseIgnored(event.target.checked)} />
					<span className="check-text">{FILES_IGNORED_LABEL}</span>
				</label>
				<span id={ignoredHintId} className="field-hint">
					The Files view and quick open list what Git ignores, such as node_modules, dimmed and labeled Ignored. A folder is read only when you open it.
				</span>
			</div>
			<div className="field">
				<label className="field-label" htmlFor={zoomId}>Zoom</label>
				<select id={zoomId} className="field-input" aria-describedby={zoomHintId} value={String(zoom)} onChange={event => chooseZoom(Number(event.target.value))}>
					{zoomChoices(savedZoom).map(choice => <option key={choice} value={String(choice)}>{zoomLabel(choice)}</option>)}
				</select>
				<span id={zoomHintId} className="field-hint">
					Raise it when text is too small because the app does not follow the scale of your display, as can happen on Linux under Wayland.
				</span>
			</div>
		</SettingsSection>
	);
}
