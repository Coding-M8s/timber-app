import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import type { SavedComputer } from "../../shared/computers";
import { type ComputerPhase, type ComputerWatch, watchComputer } from "../computer-watch";
import { openComputerView, placeViewsAgain } from "../computer-view";
import { ADD_AGAIN_TEXT, CANNOT_REACH_TEXT, COMPUTERS_SETTINGS_LABEL, SWITCH_BACK_LABEL, TRYING_AGAIN, cannotReach, connectingTo, lostConnection, noLongerTakes } from "../computers-format";
import { useAppState, useStore } from "../store/react";

/**
 * The workspace's place in the window, and another computer's Timber over it while the window shows that one (issue
 * 1649). This computer's own work stays where it is underneath, out of reach, so its terminals keep their state.
 */

const schedule = (run: () => void, milliseconds: number) => {
	const timer = setTimeout(run, milliseconds);
	return () => clearTimeout(timer);
};

/**
 * The page of this computer in `place`, while it is the one shown, and where it stands. `place` stays in the document
 * after switching away: a page whose native view is still being made has to be there until it is.
 */
function useComputerPage(computer: SavedComputer | undefined, place: RefObject<HTMLDivElement | null>, covered: boolean): ComputerPhase {
	const store = useStore();
	const [heard, setHeard] = useState<{ id: string; phase: ComputerPhase } | null>(null);
	const watch = useRef<ComputerWatch | null>(null);
	const id = computer?.id;
	const name = computer?.name ?? "";
	const latest = useRef({ covered, name });
	latest.current = { covered, name };
	useEffect(() => {
		const parent = place.current;
		if (id === undefined || parent === null) return;
		const made = watchComputer({
			check: at => store.checkComputer(at === null ? { id } : { id, at }),
			open: (origin, events) => openComputerView(parent, { id, name: latest.current.name, origin, zoom: () => store.getState().preferences.zoom }, events),
			visible: () => document.visibilityState === "visible",
			schedule,
			tell: phase => setHeard({ id, phase }),
		});
		made.cover(latest.current.covered);
		watch.current = made;
		return () => {
			made.stop();
			watch.current = null;
			setHeard(null);
		};
	}, [store, id, place]);
	useEffect(() => watch.current?.cover(covered), [covered]);
	return heard !== null && heard.id === id ? heard.phase : { phase: "connecting" };
}

/** In the page's place while there is no page to show: what is wrong or awaited, and the way back. */
function Panel({ title, text, hint, settings }: { title: string; text?: string; hint?: string; settings?: boolean }) {
	const store = useStore();
	return (
		<main className="notice computer-panel">
			<h2 className="notice-title">{title}</h2>
			{text !== undefined && <p className="notice-text">{text}</p>}
			{hint !== undefined && <p className="notice-hint">{hint}</p>}
			<div className="notice-actions">
				<button type="button" className="button" onClick={() => store.showComputer(null)}>{SWITCH_BACK_LABEL}</button>
				{settings && (
					<button
						type="button"
						className="button quiet"
						onClick={() => {
							store.showComputer(null);
							store.openDialog({ kind: "settings", section: "computers" });
						}}
					>
						{COMPUTERS_SETTINGS_LABEL}
					</button>
				)}
			</div>
		</main>
	);
}

function panelFor(phase: ComputerPhase, name: string) {
	if (phase.phase === "connecting") return <Panel title={connectingTo(name)} />;
	if (phase.phase === "refused") return <Panel title={noLongerTakes(name)} text={ADD_AGAIN_TEXT} settings />;
	if (phase.phase === "unreachable") return <Panel title={cannotReach(name)} text={CANNOT_REACH_TEXT} hint={TRYING_AGAIN} settings />;
	return null;
}

export function ComputerScreen({ children }: { children: ReactNode }) {
	const state = useAppState();
	const computer = state.computers.find(each => each.id === state.computer);
	const place = useRef<HTMLDivElement>(null);
	// From the store alone: with the workspace out of reach nothing else opens a dialog, and while this renders a closed one is still in the document.
	const phase = useComputerPage(computer, place, state.dialog !== null || state.quitRequest !== null);
	const zoom = state.preferences.zoom;
	useEffect(() => {
		if (place.current !== null) placeViewsAgain(place.current);
	}, [zoom]);
	return (
		<div className="computer-stage">
			<div className="computer-own" inert={computer !== undefined}>{children}</div>
			<div className="computer-layer" hidden={computer === undefined}>
				{computer !== undefined && phase.phase === "shown" && phase.lost && <p className="computer-lost" role="status">{lostConnection(computer.name)}</p>}
				<div className="computer-area">
					<div className="computer-views" ref={place} />
					{computer !== undefined && panelFor(phase, computer.name)}
				</div>
			</div>
		</div>
	);
}
