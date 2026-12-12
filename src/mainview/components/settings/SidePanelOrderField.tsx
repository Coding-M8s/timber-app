import { useId, useState } from "react";
import { SIDE_PANEL_RAIL_ORDER, type SidePanelView } from "../../../shared/layout";
import { sameSidePanelOrder, stepSidePanelView } from "../../../shared/side-panel-order";
import { RESET_SIDE_PANEL_ORDER_LABEL, SIDE_PANEL_ORDER_LABEL, describeRailMove } from "../../rail-order";
import { SIDE_PANEL_VIEW_LABELS } from "../../side-panel-format";
import { useAppState, useStore } from "../../store/react";
import { offeredSidePanelViews, shownSidePanelOrder } from "../../store/state";
import { RAIL_ICONS } from "../SidePanelRail";

/** One view's up or down button. At the end of the list it stays there, held, so the keyboard does not lose it. */
function StepButton({ views, view, step, onMove }: { views: readonly SidePanelView[]; view: SidePanelView; step: -1 | 1; onMove: (view: SidePanelView, views: SidePanelView[]) => void }) {
	const moved = stepSidePanelView(views, view, step);
	const label = `Move ${SIDE_PANEL_VIEW_LABELS[view]} ${step === -1 ? "up" : "down"}`;
	return (
		<button type="button" className="icon-button" aria-label={label} title={label} aria-disabled={moved === null} onClick={() => moved !== null && onMove(view, moved)}>
			<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
				<path d={step === -1 ? "M4 10l4-4 4 4" : "M4 6l4 4 4-4"} />
			</svg>
		</button>
	);
}

/**
 * Side panel order: the rail's buttons, top to bottom, each with a button to
 * move it up or down, and Reset to default (issue 832). Saved at once, as
 * dragging on the rail and the rail's menu save it, so all are the one
 * setting.
 */
export function SidePanelOrderField() {
	const store = useStore();
	const state = useAppState();
	const hintId = useId();
	const [said, setSaid] = useState("");
	const views = offeredSidePanelViews(state);
	const isDefault = sameSidePanelOrder(shownSidePanelOrder(state), SIDE_PANEL_RAIL_ORDER);
	const move = (view: SidePanelView, moved: SidePanelView[]) => {
		setSaid(describeRailMove(moved, view));
		void store.arrangeSidePanel(moved);
	};
	const reset = () => {
		if (isDefault) return;
		setSaid("The default order is back");
		void store.resetSidePanelOrder();
	};
	return (
		<fieldset className="settings-choice" aria-describedby={hintId}>
			<legend className="field-label">{SIDE_PANEL_ORDER_LABEL}</legend>
			<ol className="settings-panel-order">
				{views.map(view => (
					<li key={view} data-order-view={view}>
						{RAIL_ICONS[view]}
						<span>{SIDE_PANEL_VIEW_LABELS[view]}</span>
						<StepButton views={views} view={view} step={-1} onMove={move} />
						<StepButton views={views} view={view} step={1} onMove={move} />
					</li>
				))}
			</ol>
			<button type="button" className="button settings-panel-order-reset" aria-disabled={isDefault} onClick={reset}>{RESET_SIDE_PANEL_ORDER_LABEL}</button>
			<span id={hintId} className="field-hint">
				The strip's buttons, top to bottom. You can also drag a button on the strip, or right-click it. Applied at once.
				{!views.includes("chops") && " Chops is off and keeps its place for when you turn it on."}
			</span>
			<span className="visually-hidden" role="status" aria-live="polite">{said}</span>
		</fieldset>
	);
}
