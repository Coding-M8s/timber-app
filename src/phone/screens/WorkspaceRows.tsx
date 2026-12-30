import type { CSSProperties, MouseEvent, ReactNode } from "react";
import type { SleepingWorktree } from "../../shared/sleeping-sessions";
import { SNOOZED_WORD } from "../../mainview/worktree-menu-format";
import type { ArenaList } from "../../shared/arenas";
import type { CrewQuestion } from "../../shared/crew";
import type { DispatchState } from "../../shared/dispatch";
import type { RepositoryFetch } from "../../shared/git-fetch";
import type { PhonePermissions } from "../../shared/phone/settings";
import type { RemovalRow } from "../../shared/removals";
import type { Repository, Worktree } from "../../shared/model";
import type { PullRequestList } from "../../shared/pull-requests";
import type { RepositoryGroups } from "../../shared/repository-groups";
import { mostUrgent, summarizeStatuses } from "../../shared/session-status";
import { webLink } from "../../shared/terminal";
import type { TerminalSession } from "../../shared/terminal";
import type { Theme } from "../../shared/theme";
import { type SidebarTags, type Tag, type TagColor, describeTag, describeTagColor, headerColor } from "../../shared/worktree-tags";
import { ISSUES_ROW_LABEL } from "../../mainview/issue-board-format";
import { OrchestrationIcon } from "../../mainview/components/OrchestrationIcon";
import { ORCHESTRATION_LABEL } from "../../mainview/orchestration-format";
import { LandingIcon } from "../../mainview/components/LandingIcon";
import { LANDING_LABEL } from "../../mainview/landing-format";
import { LANDING_PHONE_TEXT, describeLandingRow, landingRowWords } from "../landing";
import type { RepositoryLanding } from "../landing-reads";
import { ORCHESTRATION_SWITCH_TEXT, describeRowCount } from "../orchestration";
import { ISSUES_TEXT, describeIssuesButton } from "../issue-screen-format";
import { AgentMarks, OutArrow, SyncActionButton, drawMarkers, pickableReview } from "../../mainview/components/WorktreeRow";
import { ProgressMark } from "../../mainview/components/ProgressMark";
import { ARENA_BETA_NOTE, type ArenaRows, BETA, describeArenaHeader } from "../../mainview/arena-format";
import { pullRequestLabel } from "../../mainview/pull-request-format";
import { seenIn, unseenStatuses } from "../../mainview/seen-status";
import { tagStyle } from "../../mainview/tag-style";
import { describeRepositoryHead } from "../../mainview/repository-head-format";
import { GROUP_NEEDS_LOOK_TITLE, type ShownGroup, groupNeedsLook } from "../../mainview/sidebar-groups";
import { type DragLook, dragAttributes, moveKey } from "../move-held";
import { arrangedOf, drawnRowsOf, groupFoldKey } from "../moves";
import { type PhoneRowLook, phoneRowLook } from "../workspace-rows";
import { repositoryProblem, worktreeName, worktreeTag } from "../phone-format";
import { type PressTarget, movableOf } from "../press";
import { Chevron } from "./parts";
import { RowRemoval, cleanUpButton } from "./Removals";

/**
 * The Workspace list as the sidebar draws it (issue 464): repositories under
 * their groups, each with its header and a row for every worktree. What every
 * piece says comes from the desktop's own functions (see ../workspace-rows.ts
 * and src/mainview/components/WorktreeRow.tsx); this only draws it, with the
 * rows' controls beside the row's button, as the sidebar does, since a button
 * cannot hold another.
 */

export interface WorkspaceListProps {
	repositories: readonly Repository[];
	sessions: readonly TerminalSession[];
	tags: readonly Tag[];
	sidebarTags: SidebarTags;
	pullRequests: Record<string, PullRequestList>;
	fetches: Record<string, RepositoryFetch>;
	/** Each repository's arenas (issue 920): an arena's attempts are drawn together under its header. */
	arenas: Record<string, ArenaList>;
	/** Where Dispatch stands in each repository (issue 1233), so the Orchestration row counts its quick fixes. */
	dispatches: Record<string, DispatchState>;
	/** The sleeping agents' worktrees and the crew questions (issue 1236), which the Orchestration row's count reads too. */
	sleeping?: readonly string[] | undefined;
	/** Where any session sleeps (issue 1221), by `Worktree.id`, which each such row says. */
	asleep?: Record<string, SleepingWorktree> | undefined;
	crewQuestions?: readonly CrewQuestion[] | undefined;
	groups: RepositoryGroups;
	/** The repositories Fetch was pressed for, whose answer has not come. */
	fetchAsked: ReadonlySet<string>;
	/** What a Fetch said that was not an answer, for the repository, such as that it may still have run. */
	fetchNotes: Record<string, string>;
	/** Whether the desktop can be asked now: Fetch and Push need it. */
	connected: boolean;
	/** The moment the header's words count from. */
	now: number;
	/** Open a worktree where the person left off in it; with a session, its Terminal screen; with null, its list of sessions. */
	onOpen: (worktreeId: string, sessionId?: string | null) => void;
	/** Open an arena's screen (issue 920). */
	onOpenArena: (repository: string, arena: string) => void;
	/** Open a worktree's pull request in the app (issue 819): read-only, never in the browser. */
	onOpenPullRequest: (worktreeId: string) => void;
	onOpenReview: (worktreeId: string) => void;
	onPush: (repository: Repository, worktree: Worktree) => void;
	onFetch: (path: string) => void;
	/** Open New worktree for the repository at this path. */
	onNewWorktree: (path: string) => void;
	/** What waits to be removed or is being removed, by anyone (issue 1346). */
	removals: readonly RemovalRow[];
	/** What the desktop lets phones do, or null while it is not known. */
	permissions: PhonePermissions | null;
	/** The repository whose Clean up merged was tapped while it was off. */
	cleanUpAsked: string | null;
	/** A tap on Clean up merged of the repository at this path: `off` is why nothing opens, or null. */
	onCleanUp: (path: string, off: string | null) => void;
	/** Open the repository's issues (issue 919). */
	onIssues: (path: string) => void;
	/** Open the repository's Orchestration board (issue 1093). Absent while its row does not show. */
	onOrchestration?: ((path: string) => void) | undefined;
	/** Each repository's landing (issue 1549), while Landing is on at the desktop. Absent, its row does not show. */
	landings?: Readonly<Record<string, RepositoryLanding>> | undefined;
	onLanding?: ((path: string) => void) | undefined;
	/** The paths of the repositories folded: their worktrees are not drawn (issue 861). */
	folded: readonly string[];
	/** Fold or open the repository at this path, or the group by `groupFoldKey` (issue 913). */
	onToggleFold: (path: string) => void;
	/** The theme the page shows, which a custom color's tint follows (issue 912). */
	theme: Pick<Theme, "ui">;
	/** What a drag has lifted and where it would land (issue 913). */
	look: DragLook;
	/** A tap on a group's name, or a thing's More button: open its sheet, and give the focus back to that button after it. The press and hold on a row or header is heard by the list's scroller. */
	onPress: (target: PressTarget, opener: HTMLElement) => void;
}

/**
 * What a header is drawn with (issue 912): a header with a color has the class `colored` and its color as `--tag` and,
 * for a custom color, its own tint, from the desktop's `tagStyle`. A header with none is as it was.
 */
function headerLook(color: TagColor | null, theme: Pick<Theme, "ui">, className: string): { className: string; style?: CSSProperties } {
	return color === null ? { className } : { className: `${className} colored`, style: tagStyle(color, theme) };
}

/** Every repository: each group with its repositories and subgroups, then the loose ones, as the sidebar shows them. A folded group draws only its header. */
export function WorkspaceList(props: WorkspaceListProps) {
	const { loose, grouped } = arrangedOf({ repositories: props.repositories, groups: props.groups, folded: props.folded });
	return (
		<>
			{grouped.map(group => <GroupSection key={group.group.id} shown={group} {...props} />)}
			{loose.map(row => <RepositorySection key={row.repository.path} repository={row.repository} {...props} />)}
		</>
	);
}

/**
 * Opens a thing's sheet without a press and hold (issue 913), for a screen reader and a keyboard. It shows only while the
 * focus is on it, over the end of its header or row, and takes no room and no tap while it does not.
 */
function MoreButton({ target, name, onPress }: { target: PressTarget; name: string; onPress: WorkspaceListProps["onPress"] }) {
	return (
		<button type="button" className="more-button" data-move={moveKey(movableOf(target))} aria-haspopup="dialog" aria-label={`More for ${name}`} onClick={event => onPress(target, event.currentTarget)}>
			<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
				<circle cx="3" cy="8" r="1.4" />
				<circle cx="8" cy="8" r="1.4" />
				<circle cx="13" cy="8" r="1.4" />
			</svg>
		</button>
	);
}

/** The arrow of a fold button: it points down while open. */
function Arrow({ open }: { open: boolean }) {
	return (
		<svg className={open ? "chevron open" : "chevron"} aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
			<path d="M3.5 2 6.5 5 3.5 8" />
		</svg>
	);
}

/** What a folded group sums up: the agents inside it at any depth, as a folded repository does, and whether something inside needs a look. */
function groupSummary(shown: ShownGroup<{ repository: Repository }>, props: WorkspaceListProps): { words: string; urgent: string | null; needsLook: boolean } {
	if (shown.open) return { words: "", urgent: null, needsLook: false };
	const inside = props.sessions.filter(session => shown.paths.includes(session.repository));
	const statuses = unseenStatuses(inside, seenIn(inside));
	return { words: summarizeStatuses(statuses), urgent: mostUrgent(statuses), needsLook: groupNeedsLook({ repositories: props.repositories, removals: [] }, shown.paths) };
}

/** A group's header: the arrow that folds or opens it, its name, which opens its sheet, and how many repositories are inside it at any depth. Folded, it sums up the agents inside and has a "check" flag. */
function GroupHead({ shown, ...props }: WorkspaceListProps & { shown: ShownGroup<{ repository: Repository }> }) {
	const { group: { id, name }, open } = shown;
	const color = headerColor(props.sidebarTags, { kind: "group", id });
	const { words, urgent, needsLook } = groupSummary(shown, props);
	const summaryId = `agents-group-${id}`;
	const checkId = `check-group-${id}`;
	const described = [...(words === "" ? [] : [summaryId]), ...(needsLook ? [checkId] : [])].join(" ");
	return (
		<>
			<div {...headerLook(color, props.theme, "repository-group-header")} data-press="group" data-press-group={id}>
				<button type="button" className="group-fold" data-fold={groupFoldKey(id)} aria-label={`Group ${name}`} aria-expanded={open} aria-describedby={described === "" ? undefined : described} onClick={() => props.onToggleFold(groupFoldKey(id))}><Arrow open={open} /></button>
				<button type="button" className="repository-group-name" data-group-color={id} aria-label={`${name}, ${color === null ? "no color" : describeTagColor(color)}. Press to change it.`} onClick={event => props.onPress({ kind: "group", group: id }, event.currentTarget)}>{name}</button>
				{words !== "" && <span className={`group-status status-${urgent}`} aria-hidden="true">{words}</span>}
				{needsLook && <span className="group-flag repository-group-check" title={GROUP_NEEDS_LOOK_TITLE} aria-hidden="true">check</span>}
				<span className="repository-group-count">{shown.paths.length}</span>
			</div>
			{words !== "" && <span id={summaryId} hidden>{`Agents: ${words}.`}</span>}
			{needsLook && <span id={checkId} hidden>{GROUP_NEEDS_LOOK_TITLE}</span>}
			<MoreButton target={{ kind: "group", group: id }} name={name} onPress={props.onPress} />
		</>
	);
}

/** A group: its header, then, unless it is folded, its repositories and subgroups. */
function GroupSection({ shown, ...props }: WorkspaceListProps & { shown: ShownGroup<{ repository: Repository }> }) {
	const { id, name } = shown.group;
	return (
		<section className="repository-group" data-group={id} aria-label={`Group ${name}`} {...dragAttributes(props.look, { kind: "group", id })}>
			<GroupHead shown={shown} {...props} />
			{shown.open && shown.items.map(row => <RepositorySection key={row.repository.path} repository={row.repository} {...props} />)}
			{shown.open && shown.children.map(child => <GroupSection key={child.group.id} shown={child} {...props} />)}
		</section>
	);
}

/** Why the + does nothing while the phone is not connected. */
const NEW_WORKTREE_OFF = "Not connected to Timber, so no worktree can be made.";

function FetchIcon() {
	return (
		<svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
			<path d="M8 2v8M4.5 6.5 8 10l3.5-3.5" />
			<path d="M2.5 11v2.5h11V11" />
		</svg>
	);
}

/** The + after Fetch: New worktree for the repository. Off, with the reason, while the phone is not connected. */
function NewWorktreeButton({ path, label, connected, onNewWorktree }: { path: string; label: string; connected: boolean; onNewWorktree: (path: string) => void }) {
	return (
		<button
			type="button"
			className="icon-button group-new"
			data-new-worktree={path}
			aria-label={label}
			title={connected ? label : NEW_WORKTREE_OFF}
			aria-disabled={!connected}
			onClick={() => {
				if (connected) onNewWorktree(path);
			}}
		>
			<svg aria-hidden="true" width="11" height="11" viewBox="0 0 11 11" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
				<path d="M5.5 1.5v8M1.5 5.5h8" />
			</svg>
		</button>
	);
}

/** The arrow and the name, one button that folds or opens the repository. Folded, it sums up the agents inside, so one that needs you shows. The header's color, when it has one, is read out after the name. */
function FoldButton({ repository, color, folded, summary, urgent, onToggle }: { repository: Repository; color: TagColor | null; folded: boolean; summary: string; urgent: string | null; onToggle: (path: string) => void }) {
	// Encoded, since an id that describes the button cannot have a space and a path can.
	const summaryId = `agents-${encodeURIComponent(repository.path)}`;
	const colorId = `color-${encodeURIComponent(repository.path)}`;
	const described = [...(color === null ? [] : [colorId]), ...(summary === "" ? [] : [summaryId])].join(" ");
	return (
		<>
			<button type="button" className="repository-fold" data-fold={repository.path} aria-expanded={!folded} aria-describedby={described === "" ? undefined : described} onClick={() => onToggle(repository.path)}>
				<Arrow open={!folded} />
				<span className="repository-name">{repository.name}</span>
				{summary !== "" && <span className={`group-status status-${urgent}`} aria-hidden="true">{summary}</span>}
			</button>
			{color !== null && <span id={colorId} hidden>{`Color: ${describeTagColor(color)}.`}</span>}
			{summary !== "" && <span id={summaryId} hidden>{`Agents: ${summary}.`}</span>}
		</>
	);
}

/** The folded repository's agents, summed up as the desktop's folded header does. What was seen, on the desktop or a phone (`TerminalSession.seen`), is left out, as there. */
function foldedSummary(repository: Repository, sessions: readonly TerminalSession[], folded: boolean): { words: string; urgent: string | null } {
	if (!folded) return { words: "", urgent: null };
	const inRepository = sessions.filter(session => session.repository === repository.path);
	const statuses = unseenStatuses(inRepository, seenIn(inRepository));
	return { words: summarizeStatuses(statuses), urgent: mostUrgent(statuses) };
}

/** Fetch, then the + for New worktree, for a repository that is there. */
function HeadButtons({ repository, head, connected, onFetch, onNewWorktree }: { repository: Repository; head: ReturnType<typeof describeRepositoryHead>; connected: boolean; onFetch: (path: string) => void; onNewWorktree: (path: string) => void }) {
	const { fetching, nothingToFetch, fetchLabel, newWorktreeLabel } = head;
	return (
		<>
			<button
				type="button"
				className={fetching ? "icon-button group-fetch fetching" : "icon-button group-fetch"}
				data-fetch={repository.path}
				aria-label={fetchLabel}
				title={fetchLabel}
				aria-busy={fetching}
				aria-disabled={fetching || nothingToFetch !== null || !connected}
				onClick={() => {
					if (!fetching && nothingToFetch === null && connected) onFetch(repository.path);
				}}
			>
				<FetchIcon />
			</button>
			<NewWorktreeButton path={repository.path} label={newWorktreeLabel} connected={connected} onNewWorktree={onNewWorktree} />
		</>
	);
}

/** A repository's header: the arrow and name, the quiet words for a failed fetch and unreadable pull requests, its worktree count, Fetch, and the + for New worktree. */
function RepositoryHead({ repository, isFolded, ...props }: WorkspaceListProps & { repository: Repository; isFolded: boolean }) {
	const { fetches, pullRequests, fetchAsked, fetchNotes, connected, now, onFetch, onNewWorktree } = props;
	const head = describeRepositoryHead({ repository, fetch: fetches[repository.path], pullRequests: pullRequests[repository.path], now, fetchAsked: fetchAsked.has(repository.path) });
	const { fetching, fetchMarker, pullProblem } = head;
	const notes = [fetchMarker?.tooltip, pullProblem?.tooltip, fetchNotes[repository.path]].filter((note): note is string => note !== undefined);
	const { words, urgent } = foldedSummary(repository, props.sessions, isFolded);
	const color = headerColor(props.sidebarTags, { kind: "repository", path: repository.path });
	const cleanUp = cleanUpButton({ repository, pullRequests: pullRequests[repository.path], removals: props.removals, permissions: props.permissions, connected, asked: props.cleanUpAsked, onTap: props.onCleanUp });
	return (
		<>
		<div {...headerLook(color, props.theme, words === "" ? "repository-head" : "repository-head summarized")} data-press="repository" data-press-repository={repository.path}>
			<FoldButton repository={repository} color={color} folded={isFolded} summary={words} urgent={urgent} onToggle={props.onToggleFold} />
			{fetching && <span className="group-flag fetching-word" role="status">fetching</span>}
			{fetchMarker !== null && <span className="group-flag fetch-failed" title={fetchMarker.tooltip}>{fetchMarker.text}</span>}
			{pullProblem !== null && <span className="group-flag pulls-failed" title={pullProblem.tooltip}>{pullProblem.text}</span>}
			{repository.available
				? <span className="group-count">{repository.worktrees.length}</span>
				: <span className="group-flag">unavailable</span>}
			{cleanUp.button}
			{repository.available && <HeadButtons repository={repository} head={head} connected={connected} onFetch={onFetch} onNewWorktree={onNewWorktree} />}
		</div>
		<MoreButton target={{ kind: "repository", repository: repository.path }} name={repository.name} onPress={props.onPress} />
		{notes.map(note => <p key={note} className="repository-note" data-note="repository">{note}</p>)}
		{cleanUp.why}
		</>
	);
}

function RepositorySection({ repository, ...props }: WorkspaceListProps & { repository: Repository }) {
	const folded = props.folded.includes(repository.path);
	const failed = repositoryProblem(repository, folded);
	return (
		<section data-repository={repository.path} {...dragAttributes(props.look, { kind: "repository", id: repository.path })}>
			<RepositoryHead repository={repository} isFolded={folded} {...props} />
			{failed !== null
				? <p className="repository-problem">{failed}</p>
				: folded ? null : (
					<>
						<RepositoryRows repository={repository} {...props} />
						<WorktreeRows repository={repository} {...props} />
					</>
				)}
		</section>
	);
}

/** The plain worktrees, one tag's after another's (issue 1526), then each arena with its attempts under its header, in the order the sidebar draws them. */
function WorktreeRows({ repository, ...props }: WorkspaceListProps & { repository: Repository }) {
	const grouped = drawnRowsOf(props, repository);
	return (
		<>
			{grouped.plain.map(worktree => <WorktreeItem key={worktree.id} repository={repository} worktree={worktree} {...props} />)}
			{grouped.arenas.map(arena => <ArenaItems key={arena.name} repository={repository} arena={arena} {...props} />)}
		</>
	);
}

/** An arena: its header, one button that opens its screen, and its attempts, each row named by its label. */
function ArenaItems({ repository, arena, ...props }: WorkspaceListProps & { repository: Repository; arena: ArenaRows }) {
	const header = describeArenaHeader(arena, repository.remotes);
	return (
		<section className="arena-rows" data-arena={arena.name} aria-label={header.title}>
			<button type="button" className="arena-head" data-arena-open={arena.name} title={ARENA_BETA_NOTE} onClick={() => props.onOpenArena(repository.path, arena.name)}>
				<span className="arena-name">{header.title}</span>
				<span className="arena-beta">{BETA}</span>
				<span className="arena-detail">{header.detail}</span>
				<Chevron />
			</button>
			{arena.rows.map(({ worktree, attempt }) => <WorktreeItem key={worktree.id} repository={repository} worktree={worktree} label={attempt.label} {...props} />)}
		</section>
	);
}

/**
 * A row that opens one of the repository's own screens. `id` names it in `data-repository-row`, and a row with
 * an `id` of "issues" is also `data-issues`, the repository's path, as the tests find it.
 */
interface RepositoryRow {
	id: string;
	name: string;
	/** What a screen reader says for it. */
	label: string;
	icon: ReactNode;
	/** What it says at its end, or empty. */
	count: string;
	/** Why it does nothing while the phone is not connected. */
	off: string;
	open: (path: string) => void;
}

type RowSources = Pick<WorkspaceListProps, "onIssues" | "onOrchestration" | "landings" | "onLanding" | "arenas" | "pullRequests" | "sessions" | "dispatches" | "sleeping" | "crewQuestions">;

/** The rows an open repository shows before its worktrees: Issues (issue 919), then Orchestration (issue 1093) and Landing (issue 1549) while each is on. */
function repositoryRows(repository: Repository, { landings, onLanding, ...sources }: RowSources): RepositoryRow[] {
	const rows = issuesAndOrchestration(repository, sources);
	if (landings === undefined || onLanding === undefined) return rows;
	const count = landingRowWords(landings[repository.path]?.landing);
	return [...rows, { id: "landing", name: LANDING_LABEL, label: describeLandingRow(repository.name, count), icon: <LandingIcon className="repository-row-icon" />, count, off: LANDING_PHONE_TEXT.rowOff, open: onLanding }];
}

function issuesAndOrchestration(repository: Repository, { onIssues, onOrchestration, arenas, pullRequests, sessions, dispatches, sleeping, crewQuestions }: Omit<RowSources, "landings" | "onLanding">): RepositoryRow[] {
	const issues: RepositoryRow = { id: "issues", name: ISSUES_ROW_LABEL, label: describeIssuesButton(repository.name), icon: <IssuesIcon />, count: "", off: ISSUES_TEXT.notConnected, open: onIssues };
	if (onOrchestration === undefined) return [issues];
	const count = describeRowCount(repository, { arenas: arenas[repository.path], pullRequests: pullRequests[repository.path], sessions, dispatches: dispatches[repository.path], sleeping, questions: crewQuestions });
	const label = `${ORCHESTRATION_LABEL} of ${repository.name}${count === "" ? "" : `, ${count}`}`;
	return [issues, { id: "orchestration", name: ORCHESTRATION_LABEL, label, icon: <OrchestrationIcon className="repository-row-icon" />, count, off: ORCHESTRATION_SWITCH_TEXT.notConnected, open: onOrchestration }];
}

/** The sidebar's Issues icon: a board of two columns. */
function IssuesIcon() {
	return (
		<svg className="repository-row-icon" aria-hidden="true" width="13" height="13" viewBox="0 0 13 13" fill="none" stroke="currentColor" strokeWidth="1.3">
			<rect x="1.5" y="1.5" width="10" height="10" rx="2" />
			<path d="M5 1.5v10M8 1.5v6" />
		</svg>
	);
}

/** The repository's own rows. Each is off, with the reason, while the phone is not connected. */
function RepositoryRows({ repository, connected, ...sources }: RowSources & Pick<WorkspaceListProps, "connected"> & { repository: Repository }) {
	return repositoryRows(repository, sources).map(row => (
		<button
			key={row.id}
			type="button"
			className="row repository-row"
			data-repository-row={row.id}
			data-issues={row.id === "issues" ? repository.path : undefined}
			aria-label={row.label}
			title={connected ? row.label : row.off}
			aria-disabled={!connected}
			onClick={() => {
				if (connected) row.open(repository.path);
			}}
		>
			{row.icon}
			<span className="row-name">{row.name}</span>
			{row.count !== "" && <span className="repository-row-count" data-row-count={row.id}>{row.count}</span>}
		</button>
	));
}

/**
 * The pull request or issue leading the second line, or the kind of checkout.
 * The pull request is a button that opens it in the app (issue 819); an issue
 * is a link that opens in a new tab when it can be one.
 */
function Lead({ row, onOpenPullRequest }: { row: PhoneRowLook; onOpenPullRequest: () => void }) {
	const { lead } = row.look;
	if (lead.kind === "pull-request" && row.entry?.outcome === "found") {
		return (
			<button type="button" className="row-sub row-pull-link row-lead-link in-app" aria-label={pullRequestLabel(row.entry.pullRequest.number)} onClick={event => {
				// The line itself opens the worktree: the pull request opens only itself.
				event.stopPropagation();
				onOpenPullRequest();
			}}>
				{lead.text}
			</button>
		);
	}
	const href = lead.kind === "plain" ? null : webLink(lead.url);
	if (lead.kind === "plain" || href === null) return <span className="row-sub">{lead.text}</span>;
	return (
		<a className="row-sub row-issue-link row-lead-link" href={href} target="_blank" rel="noopener noreferrer" draggable={false} aria-label={lead.open} title={`${lead.open}.`} onClick={event => event.stopPropagation()}>
			{lead.text}
			<OutArrow />
		</a>
	);
}

/** One mark per agent, each opening its session's Terminal screen; "+N" and the count of other sessions open its list of sessions. */
function RowSessions({ row, worktree, onOpen }: { row: PhoneRowLook; worktree: Worktree; onOpen: WorkspaceListProps["onOpen"] }) {
	const { running } = row.look;
	if (running.marks.length === 0 && running.others === 0) return null;
	const list = (event: MouseEvent) => {
		// Else the tap would go on to the line, which opens the worktree where the person left off.
		event.stopPropagation();
		onOpen(worktree.id, null);
	};
	return (
		<span className="row-sessions">
			{running.shown.map(mark => (
				<button key={mark.id} type="button" className="row-agent-button" data-session={mark.id} aria-label={mark.words} title={mark.words} onClick={event => {
						// Opening its session does not also open the worktree, as a tap elsewhere on the line does.
						event.stopPropagation();
						onOpen(worktree.id, mark.id);
					}}>
					<AgentMarks mark={mark} />
				</button>
			))}
			{running.hidden.count > 0 && <button type="button" className="row-agents-more" data-sessions-of={worktree.id} aria-label={running.hidden.words} title={running.hidden.words} onClick={list}>+{running.hidden.count}</button>}
			{running.others > 0 && (
				<button type="button" className="row-shells" data-sessions-of={worktree.id} aria-label={running.othersWords} title={running.othersWords} onClick={list}>
					<span className="row-sessions-dot" />
					{running.others}
				</button>
			)}
		</span>
	);
}

/** That sessions sleep in the worktree, or that it is snoozed (issue 1221). A tap on the line opens it, where each can be started. */
function RowAsleep({ all, worktree }: { all: WorkspaceListProps["asleep"]; worktree: string }) {
	const asleep = all?.[worktree];
	if (asleep === undefined) return null;
	return <span className="row-asleep">{asleep.snoozed ? SNOOZED_WORD : `${asleep.sessions} asleep`}</span>;
}

function WorktreeItem({ repository, worktree, label, ...props }: WorkspaceListProps & { repository: Repository; worktree: Worktree; label?: string }) {
	const { sessions, tags, sidebarTags, pullRequests, connected, theme, onOpen, onOpenPullRequest, onOpenReview, onPush, onPress } = props;
	const row = phoneRowLook(worktree, pullRequests[repository.path], sessions, label);
	const { look, push, replaced, problem } = row;
	const tag = worktreeTag(tags, sidebarTags, repository, worktree);
	const open = () => onOpen(worktree.id);
	return (
		<div className={`${look.itemClass} worktree-item${push === null ? "" : " has-push"}`} style={tagStyle(tag.color, theme)} data-worktree-path={worktree.path} data-tag={tag.id} data-press="worktree" data-press-repository={repository.path} data-press-worktree={worktree.path} {...dragAttributes(props.look, { kind: "worktree", id: worktree.path })}>
			<button type="button" className="row worktree-row" data-worktree={worktree.id} data-path={worktree.path} data-tag={tag.id} aria-label={`${look.name} ${look.kind}, ${describeTag(tag)}`} onClick={open}>
				<span className="stripe" aria-hidden="true" />
				<span className="row-text">
					<span className="row-line">
						<span className="row-name">{look.name}</span>
						{drawMarkers(look, "branch", row.host, undefined, replaced)}
					</span>
				</span>
			</button>
			<div className="row-line row-meta" onClick={open}>
				{/* The parts in a box of their own, which cuts off the dot of a part that starts a line (issue 1190), while the line around it still takes a tap at its edge. */}
				<div className="row-parts">
					<RowRemoval removals={props.removals} repository={repository.path} worktree={worktree.path} />
					{look.progress !== null && <ProgressMark progress={look.progress} />}
					<Lead row={row} onOpenPullRequest={() => onOpenPullRequest(worktree.id)} />
					{pickableReview(drawMarkers(look, "review", row.host, undefined, replaced), () => onOpenReview(worktree.id))}
					<RowFlags row={row} problem={problem?.text ?? null} problemTooltip={problem?.tooltip} onOpenPullRequest={() => onOpenPullRequest(worktree.id)} />
					<RowSessions row={row} worktree={worktree} onOpen={onOpen} />
					<RowAsleep all={props.asleep} worktree={worktree.id} />
					{drawMarkers(look, "changes", row.host, undefined, replaced)}
				</div>
			</div>
			<MoreButton target={{ kind: "worktree", repository: repository.path, worktree: worktree.path }} name={`${worktreeName(worktree)} in ${repository.name}`} onPress={onPress} />
			{push !== null && (
				<span className="row-sync">
					<SyncActionButton
						control={{ ...push.control, label: push.button.label, busy: push.control.busy || !connected, title: connected ? push.control.title : "Not connected to Timber, so nothing can be pushed." }}
						onChoose={() => {
							if (connected) onPush(repository, worktree);
						}}
						onFocus={() => undefined}
						onBlur={() => undefined}
					/>
				</span>
			)}
		</div>
	);
}

/** The markers on the second line, or why pull requests could not be read, in place of the pull request's. */
function RowFlags({ row, problem, problemTooltip, onOpenPullRequest }: { row: PhoneRowLook; problem: string | null; problemTooltip: string | undefined; onOpenPullRequest: () => void }) {
	const { look, replaced, host } = row;
	// Only the primary checkout keeps its pull request among the flags; it opens in the app, as the line of another worktree does.
	const flags = [...drawMarkers(look, "state", host, undefined, replaced), ...drawMarkers(look, "pull-request", host, onOpenPullRequest, replaced, true)];
	if (flags.length === 0 && problem === null) return null;
	return (
		<span className="row-flags">
			{flags}
			{problem !== null && <span className="row-flag failing row-pull-problem" title={problemTooltip}>{problem}</span>}
		</span>
	);
}
