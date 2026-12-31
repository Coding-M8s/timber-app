import { type KeyboardEvent, useEffect } from "react";
import { LandingScreen } from "./Landing";
import { DASHBOARD_TEXT } from "../orchestration-format";
import { OrchestrationScreen } from "./OrchestrationScreen";
import { BEING_REMOVED_REASON } from "../done-format";
import { workspaceKindLabel } from "../workspace-actions-format";
import { describeSavedBase } from "../base-format";
import { type RowMarker, describeChanges, describeWorktreeSync, worktreeLabel } from "../format";
import type { Repository, Worktree } from "../../shared/model";
import { TAB_LABELS, shownTab, tabAfterKey, visibleTabs } from "../shell";
import { CENTER_ID } from "../copy-on-select";
import { useAppState, useStore } from "../store/react";
import { type AppState, type WorkspaceTab, isBeingRemoved, isRunning, selectedWorktree, timberReady } from "../store/state";
import { onScreen } from "../on-screen";
import { ArenaDashboard } from "./ArenaDashboard";
import type { AppStore } from "../store/store";
import { IssueHeaderLink, issueOf } from "./IssueSummary";
import { IssuesScreen } from "./IssuesScreen";
import { ISSUES_DASHBOARD_TEXT } from "../issues-dashboard";
import { PortsItem } from "./PortsItem";
import { PullRequestPanel } from "./PullRequestPanel";
import { ReviewPanel } from "./ReviewPanel";
import { EditorProblemNote, OpenInEditorButton, OpenInEditorReason } from "./OpenInEditor";
import { WorkspaceMore } from "./WorkspaceMore";
import { SetupPrompt } from "./SetupPrompt";
import { TerminalPanel } from "./TerminalPanel";
import { type WorkspacePull, describeWorkspacePull, pullMarkerClass } from "./workspace-parts";
import { OPEN_BITBUCKET_LOGIN } from "../pull-request-format";
import { keyboardToTerminal } from "../palette-run";

const tabId = (tab: WorkspaceTab) => `tab-${tab}`;
/** The center's tab panel, which copy on select watches (../copy-on-select.ts). */
const PANEL_ID = CENTER_ID;

/** What the pieces of a selected worktree's workspace share. */
interface WorkspaceParts {
	store: AppStore;
	state: AppState;
	repository: Repository;
	worktree: Worktree;
	pull: WorkspacePull;
	removing: boolean;
	tabs: WorkspaceTab[];
	/** The tab that shows: the one chosen, unless this worktree does not have it. */
	tab: WorkspaceTab;
	onTabKey: (event: KeyboardEvent<HTMLDivElement>) => void;
}

/** Before the first answer, and after a first load that failed, the sidebar says what is going on. */
function emptyWorkspace(store: AppStore, state: AppState) {
	const waiting = !state.loaded;
	const first = state.repositories.length === 0;
	return (
		<main className="workspace">
			<div className="empty">
				{!waiting && (
					<>
						<p className="empty-title">{first ? "No repository yet" : "No worktree to show"}</p>
						<p className="empty-text">
							{first
								? "Start by adding a Git repository. Its worktrees show here, and the app remembers it for next time. If it is new to Timber, the app offers to set it up."
								: "Select a worktree in the sidebar, or add another repository. The app remembers it for next time."}
						</p>
						<button type="button" className="button" disabled={isRunning(state, "add-repository")} onClick={() => void store.addRepository()}>
							Add repository
						</button>
					</>
				)}
			</div>
		</main>
	);
}

/** The way back to the Orchestration or Issues screen this worktree was opened from. Orchestration's goes with its screen. */
function backButton(store: WorkspaceParts["store"], state: WorkspaceParts["state"]) {
	const back = state.viewReturn;
	if (back === null || (back.view === "orchestration" && !state.preferences.showOrchestration)) return null;
	return <button type="button" className="button view-back" onClick={() => store.returnToView()}>{back.view === "orchestration" ? DASHBOARD_TEXT.back : ISSUES_DASHBOARD_TEXT.back}</button>;
}

function titleLine({ store, state, repository, worktree, removing }: WorkspaceParts) {
	const label = worktreeLabel(worktree);
	const kind = workspaceKindLabel(worktree);
	return (
		<div className="workspace-title-line">
			<h1 className="workspace-title" title={label}>{label}</h1>
			{kind !== null && <span className="workspace-kind">{kind}</span>}
			{removing && <span className="workspace-kind" role="status" title={BEING_REMOVED_REASON}>Removing</span>}
			<div className="workspace-actions">
				{backButton(store, state)}
				<OpenInEditorButton repository={repository.path} worktree={worktree} />
				<WorkspaceMore repository={repository} worktree={worktree} removing={removing} />
			</div>
		</div>
	);
}

function savedBase({ repository, worktree }: WorkspaceParts) {
	const base = describeSavedBase(worktree.base, worktree.baseCounts, repository.remotes);
	return base && <span className={base.warning ? "saved-base-warning" : undefined} title={base.sentence}>{base.text}</span>;
}

/** The pull request's own marker is the link that opens it, as the issue's is. */
function pullMarker({ store, pull }: WorkspaceParts, marker: RowMarker) {
	const { url, openTitle } = pull;
	if (marker.kind === "pull-request" && url !== null && openTitle !== null) {
		return <button key={marker.kind} type="button" className="issue-link pull-link" title={`${marker.tooltip} ${openTitle}.`} aria-label={`${marker.tooltip} ${openTitle}.`} onClick={() => void store.openLink(url)}>{marker.text}</button>;
	}
	return <span key={marker.kind} className={pullMarkerClass(marker.kind)} title={marker.tooltip} aria-hidden="true">{marker.text}</span>;
}

/** The same markers as the row, each with its sentence; the visible words are the short form. */
function pullMarkers(parts: WorkspaceParts) {
	const { markers } = parts.pull;
	return markers.length > 0 && (
		<span className="workspace-pull" role="group" aria-label={markers.map(marker => marker.tooltip).join(" ")}>
			{markers.map(marker => pullMarker(parts, marker))}
		</span>
	);
}

function pullProblem({ store, pull }: WorkspaceParts) {
	const { problem } = pull;
	if (!problem) return null;
	if (problem.bitbucketLogin) {
		// Still quiet, never a dialog by itself: only a click opens Settings at the Bitbucket login (issue 661).
		const title = `${problem.tooltip} ${OPEN_BITBUCKET_LOGIN}`;
		// Named by its words, as voice control says them; the sentences are its title.
		return <button type="button" className="issue-link pull-problem" title={title} onClick={() => store.openDialog({ kind: "settings", section: "machine", group: "bitbucket" })}>{problem.text}</button>;
	}
	return <span className="pull-problem" title={problem.tooltip} aria-label={problem.tooltip}>{problem.text}</span>;
}

function headerMeta(parts: WorkspaceParts) {
	const { state, repository, worktree } = parts;
	const sync = describeWorktreeSync(worktree);
	const issue = issueOf(state, worktree);
	return (
		<div className="workspace-meta">
			{sync && <span>{sync}</span>}
			<span>{describeChanges(worktree)}</span>
			{savedBase(parts)}
			{issue && <IssueHeaderLink issue={issue} />}
			{pullMarkers(parts)}
			{pullProblem(parts)}
			{worktree.pathExists && <PortsItem repository={repository} worktree={worktree} />}
			<span className="path">{worktree.path}</span>
		</div>
	);
}

/**
 * A click on a tab shows it. On the Workspace tab, also when it already
 * shows, the shown session's terminal then takes the keyboard, so typing
 * goes to it at once (issue 747). The arrows in the tab row do not come
 * here: they keep the keyboard on the tabs.
 */
function clickTab({ store, worktree }: WorkspaceParts, tab: WorkspaceTab): void {
	store.showTab(tab);
	if (tab === "workspace") keyboardToTerminal(store, worktree.id);
}

function tabButton(parts: WorkspaceParts, tab: WorkspaceTab) {
	const shown = parts.tab;
	return (
		<button
			key={tab}
			type="button"
			role="tab"
			id={tabId(tab)}
			className={tab === shown ? "tab selected" : "tab"}
			aria-selected={tab === shown}
			aria-controls={PANEL_ID}
			// Only the tab that shows is a tab stop. The arrows reach the others.
			tabIndex={tab === shown ? 0 : -1}
			onClick={() => clickTab(parts, tab)}
		>
			{TAB_LABELS[tab]}
		</button>
	);
}

function tabsRow(parts: WorkspaceParts) {
	const { tabs, onTabKey } = parts;
	return (
		<div className="tabs-row">
			<div className="tabs" role="tablist" aria-label="Views of this worktree" onKeyDown={onTabKey}>
				{tabs.map(tab => tabButton(parts, tab))}
			</div>
		</div>
	);
}

function tabPanel(parts: WorkspaceParts) {
	const { tab, repository, worktree } = parts;
	return (
		<div className="tabpanel workspace-panel" role="tabpanel" id={PANEL_ID} aria-labelledby={tabId(tab)}>
			{tab === "workspace" && <TerminalPanel repository={repository} worktree={worktree} />}
			{tab === "pull-request" && <PullRequestPanel repository={repository} worktree={worktree} />}
			{/* Keyed by worktree, so text typed in one worktree's review never shows in another's (issue 951). */}
			{tab === "review" && <ReviewPanel key={worktree.id} repository={repository} worktree={worktree} />}
		</div>
	);
}

/**
 * Looks for the shown worktree's branch review (issue 662) whenever another
 * worktree shows, its branch changes, or a Timber that may have
 * `__app-review` is found. Draws nothing.
 */
function ReviewLook({ repository, worktree }: { repository: string; worktree: Worktree }) {
	const store = useStore();
	const state = useAppState();
	const ready = timberReady(state) && !state.reviewUnsupported;
	useEffect(() => {
		if (ready) store.lookReview(repository, worktree.id);
	}, [store, repository, worktree.id, worktree.branch, ready]);
	return null;
}

export function Workspace() {
	const store = useStore();
	const state = useAppState();
	const selection = selectedWorktree(state);
	// A repository's issues board, its Orchestration board, or an arena's dashboard, shows in place of the selected worktree, whose sessions keep running.
	const main = onScreen(state);
	if (main.kind === "board") return <IssuesScreen repository={main.repository} />;
	if (main.kind === "orchestration") return <OrchestrationScreen repository={main.repository} />;
	if (main.kind === "landing") return <LandingScreen key={main.repository} repository={main.repository} />;
	if (main.kind === "arena") return <ArenaDashboard key={`${main.repository}\0${main.arena}`} repository={main.repository} arena={main.arena} />;
	if (!selection) return emptyWorkspace(store, state);

	const { repository, worktree } = selection;
	const reviewed = !state.reviewUnsupported && state.reviewTabs[worktree.id]?.record?.round != null;
	const tabs = visibleTabs(reviewed);
	const tab = shownTab(state.tab, tabs);

	// As in any tab list: the arrows, Home, and End move between tabs, and the tab reached shows at once.
	const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
		const next = tabAfterKey(tab, event.key, tabs);
		if (next === null) return;
		event.preventDefault();
		store.showTab(next);
		document.getElementById(tabId(next))?.focus();
	};
	const parts: WorkspaceParts = {
		store, state, repository, worktree, tabs, tab, onTabKey,
		pull: describeWorkspacePull(state.pullRequests[repository.path], worktree.path),
		// While Timber removes the worktree, nothing new starts in it.
		removing: isBeingRemoved(state, repository.path, worktree.path),
	};

	return (
		<main className="workspace">
			<header className="workspace-header">
				{/* One action bar on the title line: Open in editor, then More with Rebase (or Pull, for a primary checkout whose base is its upstream) and Done. Each shows its command before it runs. */}
				{titleLine(parts)}
				{headerMeta(parts)}
				<OpenInEditorReason repository={repository.path} worktree={worktree} />
				<EditorProblemNote />
			</header>
			<SetupPrompt repository={repository} />
			<ReviewLook repository={repository.path} worktree={worktree} />
			{tabsRow(parts)}
			{tabPanel(parts)}
		</main>
	);
}
