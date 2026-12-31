import logoUrl from "../assets/logo.png";
import { LANDING_LABEL } from "../landing-format";
import { ORCHESTRATION_LABEL } from "../orchestration-format";
import { worktreeLabel } from "../format";
import { paletteHint } from "../palette";
import { ISSUES_ROW_LABEL } from "../issue-board-format";
import { useAppState, useStore } from "../store/react";
import type { AppStore } from "../store/store";
import { type AppState, finishedSessions, selectedWorktree, timberReady, waitingSessions } from "../store/state";
import { onScreen } from "../on-screen";
import { arenaTitle } from "../arena-format";
import { describeFinished, describeToVisit, describeWaiting, waitingHint } from "../waiting";
import { StatusGlyph } from "./StatusGlyph";
import { PlanLimits } from "./PlanLimits";
import { WorkingAgents } from "./WorkingAgents";
import { shortcutChord } from "../../shared/shortcuts";
import type { SavedComputer } from "../../shared/computers";
import { THIS_COMPUTER, youAreOn, SWITCH_GROUP_LABEL } from "../computers-format";
import { isMac } from "../platform";

/**
 * What the title names: the repository, and the selected worktree's branch.
 * While a repository's issues board or an arena's dashboard shows, the title
 * names its repository and the board or the arena instead of the selected
 * worktree; Orchestration names itself, then the repository of its board.
 */
export function titleBarNames(state: AppState) {
	const selection = selectedWorktree(state);
	const shown = onScreen(state);
	// Orchestration and Issues name themselves first, then a board's repository (issues 1654 and 1655).
	if (shown.kind === "orchestration" || shown.kind === "board") {
		const name = shown.kind === "board" ? ISSUES_ROW_LABEL : ORCHESTRATION_LABEL;
		return { repository: { name }, branch: state.repositories.find(candidate => candidate.path === shown.repository)?.name ?? null };
	}
	if (shown.kind === "arena" || shown.kind === "landing") {
		const repository = state.repositories.find(candidate => candidate.path === shown.repository) ?? null;
		return { repository, branch: shown.kind === "landing" ? LANDING_LABEL : arenaTitle(shown.arena) };
	}
	return { repository: selection?.repository ?? null, branch: selection && worktreeLabel(selection.worktree) };
}

/**
 * The repository and branch. With the agent status after the name (issue
 * 887), it shrinks to fit its text, so the chips after it sit right after the
 * branch.
 */
function breadcrumb({ repository, branch }: ReturnType<typeof titleBarNames>, afterName: boolean) {
	return (
		<div className={afterName ? "breadcrumb breadcrumb-fit" : "breadcrumb"}>
			{repository
				? <span className="titlebar-repo" title={repository.name}>{repository.name}</span>
				: <span className="titlebar-repo">Timber</span>}
			{branch !== null && (
				<>
					<span className="titlebar-sep" aria-hidden="true">/</span>
					<span className="titlebar-branch" title={branch}>{branch}</span>
				</>
			)}
		</div>
	);
}

/** Shows the next session that needs you, or that finished, as its shortcut does. Its words name it, each with its shape so color is not alone. */
function waitingButton(store: AppStore, state: AppState, mac: boolean) {
	// Hidden while Timber is not ready, as the rest of the window is.
	const ready = timberReady(state);
	const waitingCount = ready ? waitingSessions(state).length : 0;
	const finishedCount = ready ? finishedSessions(state).length : 0;
	const waiting = describeWaiting(waitingCount);
	const finished = describeFinished(finishedCount);
	if (waiting === "" && finished === "") return false;
	return (
		<button type="button" className="titlebar-waiting" aria-label={describeToVisit(waitingCount, finishedCount)} title={waitingHint(mac, shortcutChord(state.preferences.shortcuts, "next-waiting"))} onClick={() => store.jumpToWaiting()}>
			{waiting !== "" && (
				<span className="titlebar-waiting-part status-needs-you">
					<StatusGlyph status={{ kind: "needs-you", reason: null }} />
					{waiting}
				</span>
			)}
			{finished !== "" && (
				<span className="titlebar-waiting-part status-done">
					<StatusGlyph status={{ kind: "done" }} />
					{finished}
				</span>
			)}
		</button>
	);
}

/** Which computer the window shows (issue 1649), and the others it can. Only for people with a computer paired. */
function computerSwitch(store: AppStore, state: AppState) {
	if (state.computers.length === 0) return false;
	const choice = (id: string | null, name: string) => (
		<button key={id ?? ""} type="button" aria-pressed={state.computer === id} title={name} onClick={() => store.showComputer(id)}>{name}</button>
	);
	return (
		<div className="computer-switch" role="group" aria-label={SWITCH_GROUP_LABEL}>
			{choice(null, THIS_COMPUTER)}
			{state.computers.map(computer => choice(computer.id, computer.name))}
		</div>
	);
}

/** Opens the palette, as its shortcut does. The tooltip names the shortcut for this platform. */
function paletteButton(store: AppStore, hint: string) {
	return (
		<button type="button" className="icon-button titlebar-palette" aria-label={hint} title={hint} aria-haspopup="dialog" onClick={() => store.openPalette()}>
			<svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
				<circle cx="7" cy="7" r="4.25" />
				<path d="M10.2 10.2 13.5 13.5" />
			</svg>
		</button>
	);
}

/** While another computer shows, the title bar says which, and drops what is this computer's: its names, agents, and plan limits. */
function awayTitleBar(store: AppStore, state: AppState, computer: SavedComputer, hint: string) {
	return (
		<header className="titlebar titlebar-away">
			<img className="titlebar-logo" src={logoUrl} alt="Timber" width={22} height={22} />
			{computerSwitch(store, state)}
			<span className="titlebar-you" title={youAreOn(computer.name)}>{youAreOn(computer.name)}</span>
			<div className="titlebar-space" aria-hidden="true" />
			{paletteButton(store, hint)}
		</header>
	);
}

export function TitleBar() {
	const store = useStore();
	const state = useAppState();
	const mac = isMac();
	const hint = paletteHint(mac, shortcutChord(state.preferences.shortcuts, "palette"));
	const shown = state.computers.find(computer => computer.id === state.computer);
	if (shown !== undefined) return awayTitleBar(store, state, shown, hint);
	// The agent status sits right after the branch or at the right, as Settings, Layout says (issues 783 and 887). It never shrinks: the names do.
	const afterName = state.preferences.agentChipsPlace === "after-name";
	const agentStatus = (
		<>
			{waitingButton(store, state, mac)}
			<WorkingAgents mac={mac} />
		</>
	);
	return (
		<header className="titlebar">
			<img className="titlebar-logo" src={logoUrl} alt="Timber" width={22} height={22} />
			{computerSwitch(store, state)}
			{/* Long names are cut short here, so each part carries its whole name as a tooltip. */}
			{breadcrumb(titleBarNames(state), afterName)}
			{agentStatus}
			{/* After the name, the free space falls here, after the chips, so the plan limits and the palette button stay at the right. */}
			{afterName && <div className="titlebar-space" aria-hidden="true" />}
			<PlanLimits place="title-bar" />
			{paletteButton(store, hint)}
		</header>
	);
}
