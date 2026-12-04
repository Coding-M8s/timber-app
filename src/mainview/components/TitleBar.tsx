import logoUrl from "../assets/logo.png";
import { worktreeLabel } from "../format";
import { paletteHint } from "../palette";
import { ISSUES_ROW_LABEL } from "../issue-board-format";
import type { ReactNode } from "react";
import { useAppState, useStore } from "../store/react";
import type { AppStore } from "../store/store";
import { type AppState, changesPanelShown, chopsEnabled, chopsPanelShown, filesPanelShown, finishedSessions, selectedWorktree, timberReady, waitingSessions } from "../store/state";
import { describeFinished, describeToVisit, describeWaiting, waitingHint } from "../waiting";
import { StatusGlyph } from "./StatusGlyph";
import { PlanLimits } from "./PlanLimits";
import { WorkingAgents } from "./WorkingAgents";
import { shortcutChord } from "../../shared/shortcuts";
import { isMac } from "../platform";
import { CHOPS_BUTTON_ID, CHOPS_BUTTON_LABEL, CHOPS_PANEL_ID, chopsButtonHint } from "../chops-panel-format";
import { toggleChopsPanel } from "./ChopsPanel";
import { toggleFilesPanel } from "./FilesPanel";
import { FILES_BUTTON_ID, FILES_BUTTON_LABEL, filesButtonHint } from "../files-panel-format";
import { toggleChangesPanel } from "./ChangesList";
import { CHANGES_BUTTON_ID, CHANGES_BUTTON_LABEL, changesButtonHint } from "../changes-panel-format";

/**
 * What the title names: the repository, and the selected worktree's branch.
 * While a repository's issues board shows, the title names it and the board
 * instead of the selected worktree.
 */
export function titleBarNames(state: AppState) {
	const selection = selectedWorktree(state);
	const boardRepository = state.board === null ? null : state.repositories.find(repository => repository.path === state.board) ?? null;
	const repository = boardRepository ?? selection?.repository ?? null;
	const branch = boardRepository !== null ? ISSUES_ROW_LABEL : selection && worktreeLabel(selection.worktree);
	return { repository, branch };
}

function breadcrumb({ repository, branch }: ReturnType<typeof titleBarNames>) {
	return (
		<div className="breadcrumb">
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

/** A button that shows or hides one view in the side panel, as its shortcut does. */
function panelButton({ id, className, shown, title, onClick, icon, label }: {
	id: string;
	className: string;
	shown: boolean;
	title: string;
	onClick: () => void;
	icon: ReactNode;
	label: string;
}) {
	return (
		<button
			type="button"
			id={id}
			className={className}
			aria-pressed={shown}
			aria-controls={shown ? CHOPS_PANEL_ID : undefined}
			title={title}
			onClick={onClick}
		>
			<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
				{icon}
			</svg>
			{label}
		</button>
	);
}

/** Shows or hides the chops panel, as its shortcut does. Gone, with the panel and the shortcut, while "Use chops" is off. */
function chopsButton(store: AppStore, state: AppState, mac: boolean) {
	const shown = chopsPanelShown(state);
	return panelButton({
		id: CHOPS_BUTTON_ID,
		className: "titlebar-chops",
		shown,
		title: chopsButtonHint(shown, mac, shortcutChord(state.preferences.shortcuts, "chops-panel")),
		onClick: () => void toggleChopsPanel(store),
		icon: (
			<>
				<rect x="2.5" y="2.5" width="11" height="11" rx="2" />
				<path d="M10 2.5v11" />
			</>
		),
		label: CHOPS_BUTTON_LABEL,
	});
}

/** Shows or hides the selected worktree's files in the same panel, as its shortcut does. Offered with chops off too. */
function filesButton(store: AppStore, state: AppState, mac: boolean) {
	const shown = filesPanelShown(state);
	return panelButton({
		id: FILES_BUTTON_ID,
		className: "titlebar-files",
		shown,
		title: filesButtonHint(shown, mac, shortcutChord(state.preferences.shortcuts, "files-panel")),
		onClick: () => void toggleFilesPanel(store),
		icon: <path d="M2.5 4.5a1 1 0 0 1 1-1h3l1.5 1.5h4.5a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z" />,
		label: FILES_BUTTON_LABEL,
	});
}

/** Shows or hides the selected worktree's changes in the same panel, as its shortcut does. */
function changesButton(store: AppStore, state: AppState, mac: boolean) {
	const shown = changesPanelShown(state);
	return panelButton({
		id: CHANGES_BUTTON_ID,
		className: "titlebar-files titlebar-changes",
		shown,
		title: changesButtonHint(shown, mac, shortcutChord(state.preferences.shortcuts, "changes-panel")),
		onClick: () => void toggleChangesPanel(store),
		icon: (
			<>
				<circle cx="5" cy="4" r="1.5" />
				<circle cx="5" cy="12" r="1.5" />
				<circle cx="11" cy="6" r="1.5" />
				<path d="M5 5.5v5M11 7.5c0 2-2 2.5-6 3" />
			</>
		),
		label: CHANGES_BUTTON_LABEL,
	});
}

export function TitleBar() {
	const store = useStore();
	const state = useAppState();
	const mac = isMac();
	const hint = paletteHint(mac, shortcutChord(state.preferences.shortcuts, "palette"));
	return (
		<header className="titlebar">
			<img className="titlebar-logo" src={logoUrl} alt="Timber" width={22} height={22} />
			{/* Long names are cut short here, so each part carries its whole name as a tooltip. */}
			{breadcrumb(titleBarNames(state))}
			{waitingButton(store, state, mac)}
			<WorkingAgents mac={mac} />
			<PlanLimits place="title-bar" />
			{chopsEnabled(state) && chopsButton(store, state, mac)}
			{timberReady(state) && filesButton(store, state, mac)}
			{timberReady(state) && changesButton(store, state, mac)}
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
