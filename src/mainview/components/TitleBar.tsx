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

export function TitleBar() {
	const store = useStore();
	const state = useAppState();
	const mac = isMac();
	const hint = paletteHint(mac, shortcutChord(state.preferences.shortcuts, "palette"));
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
			{/* Long names are cut short here, so each part carries its whole name as a tooltip. */}
			{breadcrumb(titleBarNames(state), afterName)}
			{agentStatus}
			{/* After the name, the free space falls here, after the chips, so the plan limits and the palette button stay at the right. */}
			{afterName && <div className="titlebar-space" aria-hidden="true" />}
			<PlanLimits place="title-bar" />
			{/* Opens the palette, as its shortcut does. The tooltip names the shortcut for this platform. */}
			<button type="button" className="icon-button titlebar-palette" aria-label={hint} title={hint} aria-haspopup="dialog" onClick={() => store.openPalette()}>
				<svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
					<circle cx="7" cy="7" r="4.25" />
					<path d="M10.2 10.2 13.5 13.5" />
				</svg>
			</button>
		</header>
	);
}
