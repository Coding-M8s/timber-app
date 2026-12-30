import { useEffect, useReducer, useState } from "react";
import type { Worktree } from "../../shared/model";
import { groupLabel, itemsInGroup } from "../../shared/repository-groups";
import { cleanUpRepositories, describeCleanUpSessionsTotal, describeCleanUpTitle, mergedCandidates } from "../clean-up-format";
import { CLEAN_UP_LIMIT } from "../../shared/removals";
import { useAppState, useStore } from "../store/react";
import { type CleanUpItem, type CleanUpRow, type CleanUpSession, type CleanUpSessionState, type SharedPreviews, createCleanUpSession, previewedRows, readyRows, sharePreviews, tickedRows } from "../store/clean-up-session";
import { type DialogRequest, isBeingRemoved, runningSessionCount } from "../store/state";
import type { AppStore } from "../store/store";
import { CleanUpFoot, CleanUpFrame, CleanUpLoading, CleanUpReadyHead, CleanUpReadyList, CleanUpReviewSwitch, CleanUpSessionsNote, CleanUpSkippedList } from "./CleanUpMergedDialog";
import { cleanUpReviewOf } from "./done-dialog-parts";

/** One repository's part of the dialog for a group. */
export interface CleanUpGroupSection {
	/** The path of the repository's primary checkout. */
	repository: string;
	/** Its name in the list. */
	name: string;
	session: CleanUpSessionState;
}

export interface CleanUpMergedGroupDialogViewProps {
	/** The group, named with the groups around it, as when the dialog opened. */
	group: string;
	/** One per repository with candidates, in the order the sidebar shows them. */
	sections: readonly CleanUpGroupSection[];
	beingRemoved: (repository: string, path: string) => boolean;
	runningSessions: (repository: string, worktree: Worktree) => number;
	/** The one switch for every section was turned on or off. */
	onDeletesReviews: (on: boolean) => void;
	onRefresh: () => void;
	onOpenDone: (repository: string, row: CleanUpRow) => void;
	onTick: (repository: string, path: string, ticked: boolean) => void;
	/** Tick every row, or untick every one, in every section. */
	onTickAll: (ticked: boolean) => void;
	onRemove: () => void;
	onClose: () => void;
}

/**
 * What Clean up merged for a group shows for a given state (issue 690): the
 * single dialog's rows, in one section per repository. Select all and
 * Select none, the commands, the sessions total, and Remove's count are
 * about every section at once. It holds no state of its own.
 */
export function CleanUpMergedGroupDialogView(props: CleanUpMergedGroupDialogViewProps) {
	const { group, sections, beingRemoved, runningSessions, onDeletesReviews, onRefresh, onOpenDone, onTick, onTickAll, onRemove, onClose } = props;
	const ready = sections.reduce((total, section) => total + readyRows(section.session).length, 0);
	const ticked = sections.flatMap(section => tickedRows(section.session).map(row => ({ repository: section.repository, row })));
	// Remove leaves an unticked worktree, so its sessions keep running.
	const sessionsTotal = describeCleanUpSessionsTotal(ticked.reduce((total, row) => total + runningSessions(row.repository, row.row.worktree), 0));
	const loading = sections.reduce((total, section) => total + section.session.rows.filter(row => row.kind === "loading").length, 0);

	return (
		<CleanUpFrame kind="clean-up-merged-group" title={describeCleanUpTitle(group)} ticked={ticked.map(({ row }) => row.worktree.path)} ready={ready} loading={loading} onRemove={onRemove} onClose={onClose}>
			<CleanUpLoading count={loading} />
			<CleanUpReviewSwitch on={groupDeletesReviews(sections.map(section => section.session))} onChange={onDeletesReviews} />
			<CleanUpSessionsNote total={sessionsTotal} />
			<CleanUpReadyHead count={ready} label="Ready worktrees in every repository" onTickAll={onTickAll} />
			{sections.map(({ repository, name, session }) => (
				<section key={repository} className="clean-up-repository" aria-label={name}>
					<h3 className="clean-up-repository-name">{name}</h3>
					<CleanUpReadyList
						session={session}
						label={`Ready in ${name}`}
						loading={session.rows.some(row => row.kind === "loading")}
						runningSessions={worktree => runningSessions(repository, worktree)}
						onTick={(path, checked) => onTick(repository, path, checked)}
					/>
					<CleanUpSkippedList session={session} label={`Skipped in ${name}`} beingRemoved={path => beingRemoved(repository, path)} onOpenDone={row => onOpenDone(repository, row)} />
				</section>
			))}
			<CleanUpFoot ticked={ticked.map(({ row }) => row)} previewed={sections.flatMap(section => previewedRows(section.session))} loading={loading > 0} onRefresh={onRefresh} />
		</CleanUpFrame>
	);
}

/** Where the one switch stands: null when no section has a review it could delete. */
function groupDeletesReviews(sessions: readonly CleanUpSessionState[]): boolean | null {
	const offered = sessions.filter(session => session.deletesReviews !== null);
	return offered.length === 0 ? null : offered.some(session => session.deletesReviews);
}

/** What the dialog for a group knows from its opening on. */
export interface OpenedGroup {
	label: string;
	sections: readonly { repository: string; session: CleanUpSession }[];
	previews: SharedPreviews;
	/** What the sessions' Remove handed over, by repository, until it goes to the store. */
	removals: { repository: string; items: readonly CleanUpItem[] }[];
}

/**
 * The sessions of a group's dialog: one per repository in it, at any depth,
 * that Clean up merged can run in, in the order the sidebar shows them. They
 * share the previews running at a time and the most one run previews,
 * handed out in that order. Null for a group that is not known or has none.
 */
export function openGroupCleanUp(store: AppStore, group: string): OpenedGroup | null {
	const state = store.getState();
	const { groups } = state.repositoryGroups;
	if (!groups.some(known => known.id === group)) return null;
	const repositories = cleanUpRepositories(itemsInGroup(state.repositories, state.repositoryGroups, group), state.pullRequests);
	if (repositories.length === 0) return null;
	const previews = sharePreviews(store.previewDone);
	const removals: OpenedGroup["removals"] = [];
	let left = CLEAN_UP_LIMIT;
	const sections = repositories.map(repository => {
		const candidates = mergedCandidates(repository, state.pullRequests[repository.path]);
		const limit = Math.min(left, candidates.length);
		left -= limit;
		const session = createCleanUpSession({
			repository: repository.path,
			candidates,
			limit,
			preview: previews.preview,
			current: path => store.getState().repositories.find(candidate => candidate.path === repository.path)?.worktrees.find(worktree => worktree.path === path) ?? null,
			beingRemoved: path => isBeingRemoved(store.getState(), repository.path, path),
			// Each repository has its own "Delete my review on Done" (issue 1183).
			reviewOf: cleanUpReviewOf(state, repository.path),
			apply: items => void removals.push({ repository: repository.path, items }),
		});
		return { repository: repository.path, session };
	});
	return { label: groupLabel(groups, group), sections, previews, removals };
}

type OpenedSection = OpenedGroup["sections"][number];

/**
 * Which sections of an open dialog show now (`live`), and which have just
 * gone (`gone`): a section shows while its repository is listed and its
 * folder is there, since Timber runs in it, and one that was `dropped`
 * never shows again, even when its repository comes back, since its session
 * stopped.
 */
export function sectionsNow(sections: readonly OpenedSection[], dropped: ReadonlySet<string>, repositories: readonly { path: string; available: boolean }[]): { live: OpenedSection[]; gone: OpenedSection[] } {
	const kept = sections.filter(section => !dropped.has(section.repository));
	const there = (section: OpenedSection) => repositories.some(repository => repository.path === section.repository && repository.available);
	return { live: kept.filter(there), gone: kept.filter(section => !there(section)) };
}

/**
 * Turn the one switch on or off for every live section that has it, each of
 * which asks for its previews again. Its earlier ones still waiting their
 * turn are not asked for; a section without the switch goes on as it was.
 */
export function setGroupDeletesReviews(opened: OpenedGroup, live: readonly OpenedSection[], on: boolean): void {
	const changing = live.filter(section => {
		const { deletesReviews } = section.session.getState();
		return deletesReviews !== null && deletesReviews !== on;
	});
	for (const section of changing) opened.previews.drop(section.repository);
	// In the same turn, so the dropped answers find a newer round and are not used.
	for (const section of changing) section.session.setDeletesReviews(on);
}

/**
 * Remove, for every live section: each session's ticked Ready rows, checked
 * once more, go to the store as one run per repository, in the order of the
 * sections, and the store runs them one after the other. False, with
 * nothing started, when no section had one, so the dialog stays open and
 * shows why.
 */
export function removeTicked(opened: OpenedGroup, live: readonly OpenedSection[], cleanUpMerged: AppStore["cleanUpMerged"]): boolean {
	opened.removals.length = 0;
	for (const section of live) section.session.remove();
	const started = opened.removals.splice(0);
	for (const { repository, items } of started) void cleanUpMerged({ repository, items });
	return started.length > 0;
}

/**
 * Clean up merged for a group (issue 690). Opening it previews the merged
 * worktrees of every repository in the group and its subgroups, which
 * removes nothing. A repository that leaves the list, or whose folder goes,
 * drops its section for good; the dialog closes once none is left. Remove
 * hands each repository's ticked Ready worktrees to the store
 * (`cleanUpMerged`), in the sidebar's order, which removes them one at a
 * time across every repository, and the dialog closes at once.
 */
export function CleanUpMergedGroupDialog({ request }: { request: Extract<DialogRequest, { kind: "clean-up-merged-group" }> }) {
	const store = useStore();
	const state = useAppState();
	const [opened] = useState(() => openGroupCleanUp(store, request.group));
	const [, changed] = useReducer((count: number) => count + 1, 0);
	const [dropped, setDropped] = useState<ReadonlySet<string>>(() => new Set());

	useEffect(() => {
		if (!opened) return store.closeDialog();
		const unsubscribe = opened.sections.map(section => section.session.subscribe(changed));
		for (const section of opened.sections) section.session.start();
		return () => {
			for (const section of opened.sections) section.session.stop();
			opened.previews.clear();
			for (const stop of unsubscribe) stop();
		};
	}, [opened, store]);

	const listed = (path: string) => state.repositories.find(candidate => candidate.path === path && candidate.available);
	const { live, gone } = opened ? sectionsNow(opened.sections, dropped, state.repositories) : { live: [], gone: [] };
	useEffect(() => {
		if (!opened || gone.length === 0) return;
		// Its previews still waiting their turn are not asked for at all.
		for (const section of gone) {
			section.session.stop();
			opened.previews.drop(section.repository);
		}
		setDropped(before => new Set([...before, ...gone.map(section => section.repository)]));
	});
	const empty = opened !== null && live.length === 0;
	useEffect(() => {
		if (empty) store.closeDialog();
	}, [empty, store]);

	if (!opened || live.length === 0) return null;

	return (
		<CleanUpMergedGroupDialogView
			group={opened.label}
			sections={live.map(section => ({ repository: section.repository, name: listed(section.repository)?.name ?? section.repository, session: section.session.getState() }))}
			beingRemoved={(repository, path) => isBeingRemoved(state, repository, path)}
			runningSessions={(repository, worktree) => {
				// The worktree as listed now, as its sessions are closed by: its identity can change while its folder cannot be verified.
				const found = listed(repository)?.worktrees.find(candidate => candidate.path === worktree.path);
				return found ? runningSessionCount(state, found.id) : 0;
			}}
			onDeletesReviews={on => setGroupDeletesReviews(opened, live, on)}
			onRefresh={() => {
				for (const section of live) section.session.refresh();
			}}
			onOpenDone={(repository, row) => store.openDialog({ kind: "done-worktree", repository, worktree: row.worktree.id })}
			onTick={(repository, path, ticked) => live.find(section => section.repository === repository)?.session.tick(path, ticked)}
			onTickAll={ticked => {
				for (const section of live) section.session.tickAll(ticked);
			}}
			onRemove={() => {
				if (removeTicked(opened, live, store.cleanUpMerged)) store.closeDialog();
			}}
			onClose={() => store.closeDialog()}
		/>
	);
}
