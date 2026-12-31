/*
 * Issues for every repository (issue 1655): its row at the top of the
 * sidebar, and the screen it opens, a header with tabs over the dashboard or
 * one repository's board.
 */
import { useEffect } from "react";
import { shownOrder } from "../../shared/repository-groups";
import { ISSUES_ROW_LABEL } from "../issue-board-format";
import { issueKeyLabel } from "../issue-format";
import { CARD_ISSUE_LIMIT, type DashboardIssue, ISSUES_DASHBOARD_TEXT, type RepositoryIssues, allIssues, describeCardSummary, describeCount, describeDashboardSummary, describeMore, describeTotal, issueAgentMark, opensHere, totalIssues } from "../issues-dashboard";
import { onScreen } from "../on-screen";
import { useAppState, useStore } from "../store/react";
import type { AppState } from "../store/state";
import type { AppStore } from "../store/store";
import { GlobalHeader, GlobalRow, RepositoryCard, useTabFocus } from "./GlobalView";
import { focusDetailsTitle } from "./IssueDetailsPanel";
import { AgentMark } from "./IssueViews";
import { IssuesBoard, Quiet } from "./IssuesBoard";

function IssuesIcon() {
	return (
		<svg className="issues-row-icon" aria-hidden="true" width="13" height="13" viewBox="0 0 13 13" fill="none" stroke="currentColor" strokeWidth="1.3">
			<rect x="1.5" y="1.5" width="10" height="10" rx="2" />
			<path d="M5 1.5v10M8 1.5v6" />
		</svg>
	);
}

/** The one Issues row, above the sidebar's filter, with how many issues are open as far as they were read. */
export function IssuesRow() {
	const store = useStore();
	const state = useAppState();
	const total = totalIssues(allIssues(state));
	const words = total === null ? null : describeTotal(total);
	return (
		<GlobalRow
			name={ISSUES_ROW_LABEL}
			icon={<IssuesIcon />}
			title={words === null ? ISSUES_DASHBOARD_TEXT.rowTitle : `${ISSUES_DASHBOARD_TEXT.rowTitle}. ${words}`}
			badge={total !== null && <span className="global-count" aria-label={words ?? undefined}>{describeCount(total.count, total.complete)}</span>}
			selected={onScreen(state).kind === "board"}
			onClick={() => store.openBoard(null)}
		/>
	);
}

/** Open an issue on its repository's board with its details, or in the browser when its details are not read here. */
function openFromCard(store: AppStore, state: AppState, repository: string, { issue }: DashboardIssue): void {
	if (!opensHere(state.issueBoards[repository], issue)) {
		void store.openLink(issue.url);
		return;
	}
	store.openIssue(repository, { tracker: issue.tracker, key: issue.key, url: issue.url, title: issue.title });
	focusDetailsTitle();
}

function issueRow(store: AppStore, state: AppState, repository: string, listed: DashboardIssue) {
	const { issue, status } = listed;
	const mark = issueAgentMark(state, repository, issue);
	return (
		<li key={issue.url}>
			<button type="button" className="dashboard-row dashboard-issue" onClick={() => openFromCard(store, state, repository, listed)}>
				<span className="dashboard-issue-key">{issueKeyLabel(issue.tracker, issue.key)}</span>
				<span className="dashboard-row-text"><span className="dashboard-row-title">{issue.title}</span></span>
				{mark !== null && <AgentMark mark={mark} />}
				<span className={`dashboard-row-words dashboard-issue-status ${status.look}`}>{status.name}</span>
			</button>
		</li>
	);
}

/** Why a repository has no issues to show, with its Issue tracking settings where what is missing is set there. */
function quietCard(store: AppStore, path: string, quiet: NonNullable<RepositoryIssues["quiet"]>) {
	const open = () => store.openDialog({ kind: "settings", section: "repository", repository: path, group: "tracking" });
	return <Quiet {...quiet} onSettings={quiet.settings ? open : null} />;
}

/** Under a card's header: why there is nothing to show, or the first few issues and how many more there are. */
function cardBody(store: AppStore, state: AppState, repository: RepositoryIssues) {
	const { path, issues, count, cut, quiet, failed, reading } = repository;
	const note = failed !== null && <p className="dashboard-note" role="status">{`${failed.text}. ${failed.title}`}</p>;
	if (quiet !== null) return <>{note}{quietCard(store, path, quiet)}</>;
	const shown = issues.slice(0, CARD_ISSUE_LIMIT);
	const more = count === null ? null : describeMore(shown.length, count, !cut);
	return (
		<>
			{note}
			{shown.length === 0 && reading && <p className="dashboard-note" role="status">{ISSUES_DASHBOARD_TEXT.reading}</p>}
			{shown.length > 0 && <ul className="dashboard-rows">{shown.map(listed => issueRow(store, state, path, listed))}</ul>}
			{more !== null && <button type="button" className="dashboard-more" onClick={() => store.openBoard(path)}>{more}</button>}
		</>
	);
}

function dashboard(store: AppStore, state: AppState, repositories: readonly RepositoryIssues[]) {
	return (
		<div className="orchestration-groups">
			{repositories.length === 0 && <p className="dashboard-note" role="status">{ISSUES_DASHBOARD_TEXT.none}</p>}
			<div className="global-cards">
				{repositories.map(repository => (
					<RepositoryCard
						key={repository.path}
						repository={repository.path}
						name={repository.name}
						summary={describeCardSummary(repository)}
						count={0}
						countLabel=""
						openText={ISSUES_DASHBOARD_TEXT.openBoard}
						openLabel={ISSUES_DASHBOARD_TEXT.openBoardOf(repository.name)}
						onOpen={() => store.openBoard(repository.path)}
					>
						{cardBody(store, state, repository)}
					</RepositoryCard>
				))}
			</div>
		</div>
	);
}

/** The repositories with a tab: those whose folder is there, and the one on screen. */
function tabbedRepositories(state: AppState, shown: string | null) {
	const listed = new Map(state.repositories.filter(one => one.available || one.path === shown).map(one => [one.path, one.name]));
	return shownOrder([...listed.keys()], state.repositoryGroups).map(path => ({ id: path, name: listed.get(path)!, count: 0 }));
}

/** The header's words: every repository's open issues, or one's once they were read. */
function summaryOf(all: readonly RepositoryIssues[], shown: string | null): string {
	if (shown === null) return describeDashboardSummary(totalIssues(all), all.length);
	const one = all.find(candidate => candidate.path === shown);
	return one === undefined || one.count === null ? "" : `${describeCount(one.count, one.complete)} open`;
}

/** The repositories never read and not waiting to be, as one added while the dashboard shows. */
function useUnread(store: AppStore, state: AppState, all: readonly RepositoryIssues[], shown: string | null): void {
	const unread = shown === null ? all.filter(one => state.issueBoards[one.path]?.trackers === undefined && !one.reading).map(one => one.path) : [];
	const key = unread.join("\n");
	useEffect(() => {
		if (key !== "") store.readIssues(key.split("\n"));
	}, [store, key]);
}

/** The Issues screen: the dashboard, or with `repository`, its board. The header stays while the part under it changes, so the keyboard stays on its tab. */
export function IssuesScreen({ repository }: { repository: string | null }) {
	const store = useStore();
	const state = useAppState();
	const all = allIssues(state);
	const name = state.repositories.find(candidate => candidate.path === repository)?.name ?? repository;
	const current = useTabFocus(repository);
	useUnread(store, state, all, repository);
	return (
		<main className="workspace orchestration-board issues-screen" aria-label={repository === null ? ISSUES_ROW_LABEL : `${ISSUES_ROW_LABEL} of ${name}`}>
			<GlobalHeader
				title={ISSUES_ROW_LABEL}
				summary={summaryOf(all, repository)}
				tabsLabel={ISSUES_DASHBOARD_TEXT.tabs}
				tabs={[{ id: null, name: ISSUES_DASHBOARD_TEXT.tab, count: 0 }, ...tabbedRepositories(state, repository)]}
				current={repository}
				currentRef={current}
				countLabel={() => ""}
				onPick={id => store.openBoard(id)}
				actions={repository !== null ? undefined : (
					<button type="button" className="button quiet" title={ISSUES_DASHBOARD_TEXT.refreshTitle} disabled={all.some(one => one.reading)} onClick={() => store.readIssues()}>{ISSUES_DASHBOARD_TEXT.refresh}</button>
				)}
			/>
			{repository === null ? dashboard(store, state, all) : <IssuesBoard key={repository} repository={repository} />}
		</main>
	);
}
