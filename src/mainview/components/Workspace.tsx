import { type KeyboardEvent, useEffect } from "react";
import { BEING_REMOVED_REASON } from "../done-format";
import { workspaceKindLabel } from "../workspace-actions-format";
import { describeSavedBase } from "../base-format";
import { type RowMarker, describeChanges, describeWorktreeSync, worktreeLabel } from "../format";
import type { Repository, Worktree } from "../../shared/model";
import { TAB_LABELS, shownTab, tabAfterKey, visibleTabs } from "../shell";
import { fileTabLabel, fileTabTitle, hasUnsavedEdits } from "../file-view-format";
import { FileViewer } from "./FileViewer";
import { CENTER_ID } from "../copy-on-select";
import { useAppState, useStore } from "../store/react";
import { type AppState, type FileView, type WorkspaceTab, isBeingRemoved, isRunning, mainShown, selectedWorktree, timberReady } from "../store/state";
import { ArenaDashboard } from "./ArenaDashboard";
import type { AppStore } from "../store/store";
import { DiffTab } from "./DiffTab";
import { DiffLayoutSwitch } from "./DiffView";
import { diffTabLabel, diffTabTitle } from "../changes-panel-format";
import { IssueHeaderLink, issueOf } from "./IssueSummary";
import { IssuesBoard } from "./IssuesBoard";
import { PortsItem } from "./PortsItem";
import { PullRequestPanel } from "./PullRequestPanel";
import { ReviewPanel } from "./ReviewPanel";
import { EditorProblemNote, OpenInEditorButton, OpenInEditorReason } from "./OpenInEditor";
import { WorkspaceMore } from "./WorkspaceMore";
import { SetupPrompt } from "./SetupPrompt";
import { TerminalPanel } from "./TerminalPanel";
import { type WorkspacePull, describeWorkspacePull, isClosableTab, pullMarkerClass } from "./workspace-parts";
import { OPEN_BITBUCKET_LOGIN } from "../pull-request-format";
import { keyboardToTerminal } from "../palette-run";

const tabId = (tab: WorkspaceTab) => `tab-${tab}`;
/** The center's tab panel, which copy on select watches (../copy-on-select.ts). */
const PANEL_ID = CENTER_ID;

type OpenDiff = AppState["diffs"][string];

/** What the pieces of a selected worktree's workspace share. */
interface WorkspaceParts {
	store: AppStore;
	state: AppState;
	repository: Repository;
	worktree: Worktree;
	pull: WorkspacePull;
	removing: boolean;
	file: FileView | undefined;
	diff: OpenDiff | undefined;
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

function titleLine({ repository, worktree, removing }: WorkspaceParts) {
	const label = worktreeLabel(worktree);
	const kind = workspaceKindLabel(worktree);
	return (
		<div className="workspace-title-line">
			<h1 className="workspace-title" title={label}>{label}</h1>
			{kind !== null && <span className="workspace-kind">{kind}</span>}
			{removing && <span className="workspace-kind" role="status" title={BEING_REMOVED_REASON}>Removing</span>}
			<div className="workspace-actions">
				<OpenInEditorButton repository={repository.path} worktree={worktree} />
				<WorkspaceMore repository={repository} worktree={worktree} removing={removing} />
			</div>
		</div>
	);
}

function savedBase({ worktree }: WorkspaceParts) {
	const base = describeSavedBase(worktree.base, worktree.baseCounts);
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

function fileTabName(file: FileView | undefined) {
	return (
		<span className="tab-name" title={file && fileTabTitle(file)}>
			<span className="tab-label">{fileTabLabel(file)}</span>
			{/* After the name, not in it, so a long name's ellipsis does not take it. */}
			{file && hasUnsavedEdits(file) && (
				<>
					<span className="tab-unsaved" aria-hidden="true">●</span>
					<span className="visually-hidden"> (unsaved)</span>
				</>
			)}
		</span>
	);
}

function diffTabName(diff: OpenDiff) {
	return (
		<span className="tab-name" title={diffTabTitle(diff.file)}>
			<span className="tab-kind" aria-hidden="true">diff</span>
			<span className="visually-hidden">Diff of </span>
			<span className="tab-label">{diffTabLabel(diff.file)}</span>
		</span>
	);
}

function tabName({ file, diff }: WorkspaceParts, tab: WorkspaceTab) {
	if (tab === "file") return fileTabName(file);
	return tab === "diff" && diff ? diffTabName(diff) : TAB_LABELS[tab];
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
			{tabName(parts, tab)}
		</button>
	);
}

function closeDiffButton({ store, worktree, diff }: WorkspaceParts) {
	return diff && (
		<button type="button" className="tab-close" tabIndex={-1} aria-label={`Close the diff of ${diffTabLabel(diff.file)}`} title={`Close the diff of ${diff.file.path}`} onClick={() => store.closeDiff(worktree.id)}>
			<span aria-hidden="true">×</span>
		</button>
	);
}

function closeFileButton({ store, worktree, file }: WorkspaceParts) {
	return file && (
		<button type="button" className="tab-close" tabIndex={-1} aria-label={`Close ${fileTabLabel(file)}`} title={`Close ${file.path}`} onClick={() => store.closeFile(worktree.id)}>
			<span aria-hidden="true">×</span>
		</button>
	);
}

function workspaceTab(parts: WorkspaceParts, tab: WorkspaceTab) {
	const button = tabButton(parts, tab);
	if (!isClosableTab(tab)) return button;
	return (
		<div key={tab} className="tab-file" role="presentation">
			{button}
			{/* Beside the tab, not inside it: a button may not hold another. The diff's and the viewer's own Close reach it by keyboard. */}
			{tab === "diff" && closeDiffButton(parts)}
			{tab === "file" && closeFileButton(parts)}
		</div>
	);
}

function tabsRow(parts: WorkspaceParts) {
	const { diff, tabs, tab, onTabKey } = parts;
	return (
		<div className="tabs-row">
			<div className="tabs" role="tablist" aria-label="Views of this worktree" onKeyDown={onTabKey}>
				{tabs.map(tab => workspaceTab(parts, tab))}
			</div>
			{/* Beside the tabs, not among them: a tab list holds only tabs. */}
			{tab === "diff" && diff && <DiffLayoutSwitch />}
		</div>
	);
}

function diffPanel({ tab, repository, worktree, diff }: WorkspaceParts) {
	return tab === "diff" && diff && <DiffTab key={worktree.id} repository={repository} worktree={worktree} />;
}

function filePanel({ tab, repository, worktree, file }: WorkspaceParts) {
	return tab === "file" && file && <FileViewer key={`${worktree.id} ${file.path}`} repository={repository.path} worktree={worktree} view={file} />;
}

function tabPanel(parts: WorkspaceParts) {
	const { tab, repository, worktree } = parts;
	return (
		<div className="tabpanel workspace-panel" role="tabpanel" id={PANEL_ID} aria-labelledby={tabId(tab)}>
			{tab === "workspace" && <TerminalPanel repository={repository} worktree={worktree} />}
			{tab === "pull-request" && <PullRequestPanel repository={repository} worktree={worktree} />}
			{tab === "review" && <ReviewPanel repository={repository} worktree={worktree} />}
			{diffPanel(parts)}
			{filePanel(parts)}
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
	// A repository's issues board, or an arena's dashboard, shows in place of the selected worktree, whose sessions keep running.
	const main = mainShown(state);
	if (main?.kind === "board") return <IssuesBoard key={main.repository} repository={main.repository} />;
	if (main?.kind === "arena") return <ArenaDashboard key={`${main.repository}\0${main.arena}`} repository={main.repository} arena={main.arena} />;
	if (!selection) return emptyWorkspace(store, state);

	const { repository, worktree } = selection;
	const file = state.files[worktree.id];
	const diff = state.diffs[worktree.id];
	const reviewed = !state.reviewUnsupported && state.reviewTabs[worktree.id]?.record?.round != null;
	const tabs = visibleTabs(file !== undefined, diff !== undefined, reviewed);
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
		store, state, repository, worktree, file, diff, tabs, tab, onTabKey,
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
