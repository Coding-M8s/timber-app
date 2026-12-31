import { useEffect, useState } from "react";
import { planUnderWay } from "../../shared/plan-standing";
import { markIn, orchestratorSources } from "../orchestration-state";
import { orchestratorTarget } from "../orchestrator-format";
import { LOCKED_NOTE, PICKER_TEXT, type PickerEntry, pickerEntries, waitingOf } from "../orchestrator-pick-format";
import { LAST, pickStep } from "../orchestrator-pick-plan";
import { useAppState, useStore } from "../store/react";
import type { AppState } from "../store/state";
import { useChoiceMenu } from "./ChoiceMenu";
import { useClosesWhenMoved } from "./menu-parts";
import { type SessionMenuPlace, sessionMenuPlace } from "./terminal-panel-parts";
import { SessionMark } from "./WorktreeRow";

/** What the list of one repository holds, as the store has it now. */
export function pickerOf(state: AppState, repository: string) {
	const sources = orchestratorSources(state, repository);
	const view = state.crewPlans[repository];
	const locked = planUnderWay(view?.approved ?? null, state.dispatches[repository], view?.workerPulls);
	const waiting = waitingOf(view);
	const primary = state.repositories.find(candidate => candidate.path === repository)?.worktrees.find(worktree => worktree.path === repository);
	return {
		sources, view, locked, waiting, primary,
		name: state.repositories.find(candidate => candidate.path === repository)?.name ?? repository,
		entries: pickerEntries(sources, waiting, locked),
	};
}

/** The id of the chat the board shows as the orchestrator, running or asleep, or null. */
export function orchestratorChatIn(state: AppState, repository: string): string | null {
	const { sessions, sleeping } = orchestratorSources(state, repository);
	const target = orchestratorTarget(sessions, sleeping);
	if (target === null) return null;
	return target.kind === "running" ? target.session.id : target.chip.id;
}

/** The plan decides what can be picked and what is sent, so it is read where the list is shown. */
function usePlanRead(repository: string) {
	const store = useStore();
	useEffect(() => {
		void store.readCrewPlan(repository);
		void store.locateAgents();
	}, [store, repository]);
}

/** Pick an entry: at once for a running chat with nothing to be sent, else behind a dialog that shows what happens. */
function useChoose(repository: string) {
	const store = useStore();
	const state = useAppState();
	return (key: string) => {
		const step = pickStep(repository, key, pickerOf(state, repository));
		if (step === null) return;
		if ("dialog" in step) return store.openDialog(step.dialog);
		void store.pickOrchestrator(repository, step, null).then(failure => failure !== null && store.showToast(failure, true));
	};
}

export interface OrchestratorPickerProps {
	repository: string;
	/** Only an arrow, on a chat's chip, which has the chat's name already. */
	arrow?: boolean;
}

/**
 * The button that names the chat which orchestrates, and the list another one
 * is picked from (issue 1557): on the dashboard's card, on the board's tile,
 * and on that chat's chip in the main checkout. None while Settings hides
 * Orchestration, or with no chat to name.
 */
export function OrchestratorPicker(props: OrchestratorPickerProps) {
	const state = useAppState();
	if (!state.preferences.showOrchestration || orchestratorChatIn(state, props.repository) === null) return null;
	return <Picker {...props} />;
}

/** The list opened from a button, placed on the window from where the button is. */
function usePickerMenu(repository: string) {
	const { entries, locked, name, primary } = pickerOf(useAppState(), repository);
	usePlanRead(repository);
	const choose = useChoose(repository);
	const [place, setPlace] = useState<SessionMenuPlace>({ maxHeight: 0 });
	const current = entries.find(entry => entry.current);
	const last: string = locked ? LAST.switch : LAST.new;
	const menu = useChoiceMenu([...entries.map(entry => entry.id), last], key => key, key => key === current?.id, false, () => {
		const box = menu.button.current?.getBoundingClientRect();
		if (box) setPlace(sessionMenuPlace(box, { width: window.innerWidth, height: window.innerHeight }));
	}, choose);
	useClosesWhenMoved(menu.open, menu.button, menu.hide);
	return { menu, entries, locked, name, place, last, chat: current?.name ?? "", worktree: primary?.id ?? "" };
}

type PickerMenu = ReturnType<typeof usePickerMenu>;

function Picker({ repository, arrow = false }: OrchestratorPickerProps) {
	const picker = usePickerMenu(repository);
	const { menu, chat } = picker;
	return (
		<span className={arrow ? "orchestrator-picker arrow" : "orchestrator-picker"}>
			<button
				ref={menu.button}
				type="button"
				className={arrow ? "session-chip-pick" : "orchestrator-picker-button"}
				aria-haspopup="menu"
				aria-expanded={menu.open}
				aria-controls={menu.open ? menu.menuId : undefined}
				aria-label={PICKER_TEXT.label(chat)}
				title={PICKER_TEXT.label(chat)}
				onClick={menu.toggle}
				onKeyDown={menu.onButtonKey}
			>
				{!arrow && <span className="orchestrator-picker-name">{chat}</span>}
				<span className="orchestrator-picker-arrow" aria-hidden="true">{"\u25BE"}</span>
			</button>
			{menu.open && <PickerList picker={picker} />}
		</span>
	);
}

function PickerList({ picker: { menu, entries, locked, name, place, last, worktree } }: { picker: PickerMenu }) {
	return (
		// A right or middle click in the list is not one on what holds its button, such as a chip.
		<div
			ref={menu.list}
			className="session-menu placed orchestrator-menu"
			style={place}
			role="menu"
			id={menu.menuId}
			aria-label={PICKER_TEXT.heading(name)}
			onKeyDown={menu.onMenuKey}
			onBlur={menu.onMenuBlur}
			onAuxClick={event => event.stopPropagation()}
			onContextMenu={event => {
				event.preventDefault();
				event.stopPropagation();
			}}
		>
			<p className="session-menu-heading" aria-hidden="true">{PICKER_TEXT.heading(name)}</p>
			{entries.map((entry, index) => <Entry key={entry.id} entry={entry} worktree={worktree} id={menu.itemId(index)} onPick={() => !entry.off && menu.choose(entry.id)} />)}
			<div className="session-menu-separator" role="separator" />
			<LastEntry locked={locked} noteId={`${menu.menuId}-locked`} id={menu.itemId(entries.length)} onPick={() => menu.choose(last)} />
		</div>
	);
}

/** "New chat", or while nothing can be picked, why, and the way to hand the run over. */
function LastEntry({ locked, noteId, id, onPick }: { locked: boolean; noteId: string; id: string; onPick: () => void }) {
	return (
		<>
			{locked && <p className="orchestrator-menu-note" id={noteId}>{LOCKED_NOTE}</p>}
			<button type="button" role="menuitem" id={id} className="session-menu-item" tabIndex={-1} aria-describedby={locked ? noteId : undefined} onClick={onPick}>
				{locked ? PICKER_TEXT.switch : <><span aria-hidden="true">+ </span>{PICKER_TEXT.newChat}</>}
			</button>
		</>
	);
}

/** One chat of the list: its mark, name, and how it stands. One that cannot be picked is still reached, so its reason is read. */
function Entry({ entry, worktree, id, onPick }: { entry: PickerEntry; worktree: string; id: string; onPick: () => void }) {
	const mark = markIn(useAppState(), worktree, entry.id);
	return (
		<button type="button" role="menuitemradio" id={id} className="session-menu-item orchestrator-menu-item" tabIndex={-1} aria-checked={entry.current} aria-disabled={entry.off || undefined} onClick={onPick}>
			<span className="orchestrator-menu-tick" aria-hidden="true">{entry.current ? "\u2713" : ""}</span>
			<span className="orchestrator-menu-mark">{mark !== null && <SessionMark mark={mark} />}</span>
			<span className="orchestrator-menu-text">
				<span className="session-menu-label">{entry.name}</span>
				<span className="session-menu-detail">{entry.note}</span>
			</span>
		</button>
	);
}
