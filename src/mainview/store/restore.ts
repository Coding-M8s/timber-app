import type { Repository, Worktree } from "../../shared/model";
import type { SavedPanes, SavedTab } from "../../shared/saved-panes";
import type { SavedSession, SavedSessions } from "../../shared/saved-sessions";
import type { SavedChip } from "./state";
import { type AsleepWorktree, savedRequest } from "../../shared/sleeping-sessions";
import type { OpenTerminalRequest } from "../../shared/terminal";

/**
 * Showing the sessions of the last run again, after a restart. Each one is a
 * sleeping chip (see `SavedChip` in ./state.ts) that starts through the
 * ordinary `openTerminal` only when it is shown. Pure: the store runs the
 * wakes (see ./store.ts), and every check is made where the session opens.
 */

/** Said when another running copy of the app owns the saved sessions (issue 903), so none came back here. */
export const SAVED_SESSIONS_ELSEWHERE = "Another copy of Timber is running and keeps the saved sessions. They come back here when it quits.";
/** Said when that copy quit and its saved sessions came here as sleeping chips. */
export const SAVED_SESSIONS_HANDED_OVER = "The other copy of Timber quit. Its sessions are here, asleep.";

/** The saved sessions of one worktree, and where they open. */
export interface RestoreJob {
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The worktree's identity (`Worktree.id`). */
	worktreeId: string;
	/** The worktree's registered path. */
	path: string;
	/** The index into `sessions` of the chip that showed. */
	shown: number;
	sessions: readonly SavedSession[];
	/** Its pane layout, each tab an index into `sessions` (issue 840) or a kept file or diff tab (issue 909), when one was saved. */
	panes?: SavedPanes<SavedTab>;
}

/**
 * The saved worktrees that are listed now, in an available repository, with
 * their folder there: the saved selected one first, then in list order. A
 * worktree that is gone, or whose repository was removed, is left out.
 */
export function restoreJobs(saved: SavedSessions, repositories: readonly Repository[]): RestoreJob[] {
	const jobs: RestoreJob[] = [];
	for (const repository of repositories) {
		if (!repository.available) continue;
		for (const worktree of repository.worktrees) {
			const entry = saved.worktrees[worktree.id];
			if (entry === undefined || !worktree.pathExists) continue;
			jobs.push({ repository: repository.path, worktreeId: worktree.id, path: worktree.path, shown: entry.shown, sessions: entry.sessions, ...(entry.panes === undefined ? {} : { panes: entry.panes }) });
		}
	}
	const selected = jobs.findIndex(job => job.worktreeId === saved.selected);
	if (selected > 0) jobs.unshift(...jobs.splice(selected, 1));
	return jobs;
}

/**
 * The saved worktrees that are gone for good: in a repository that was read
 * well, with every worktree's folder there, and not listed in it; or, when
 * every repository was read well, in none of them, so its repository left
 * the list. A worktree whose folder is missing changes its id (see
 * `worktreeId`), so while any folder is missing, or any repository cannot be
 * read, the saved worktrees it may hold are kept.
 */
export function goneSavedWorktrees(saved: SavedSessions, repositories: readonly Repository[]): string[] {
	const listed = new Set<string>();
	/** The common Git folder of each repository that was read well and has every folder, which starts each of its worktree ids. */
	const settled = new Set<string>();
	let allRead = true;
	for (const repository of repositories) {
		for (const worktree of repository.worktrees) listed.add(worktree.id);
		const read = repository.available && repository.failure === null && repository.worktrees.length > 0;
		if (!read) {
			allRead = false;
			continue;
		}
		const folders = new Set(repository.worktrees.map(worktree => commonFolderOf(worktree.id)));
		if (folders.size !== 1 || repository.worktrees.some(worktree => !worktree.pathExists)) {
			allRead = false;
			continue;
		}
		settled.add([...folders][0]!);
	}
	return Object.keys(saved.worktrees).filter(id => !listed.has(id) && (settled.has(commonFolderOf(id)) || allRead));
}

/** The common Git folder an id starts with (see `worktreeId`). */
function commonFolderOf(id: string): string {
	const end = id.indexOf("\0");
	return end < 0 ? id : id.slice(0, end);
}

/**
 * One sleeping chip for each saved session of the jobs, in job order and
 * saved order, with ids such as `saved-0` that no session ever has.
 */
export function savedChipsOf(jobs: readonly RestoreJob[]): SavedChip[] {
	return jobs.flatMap(job => job.sessions.map((saved, index) => ({ repository: job.repository, worktree: job.worktreeId, path: job.path, index, saved })))
		.map((chip, number) => ({ id: `saved-${number}`, ...chip }));
}

/** The chip a worktree shows first: the one that showed at the last quit, as its id, or null when it has none. */
export function shownChipOf(job: RestoreJob, chips: readonly SavedChip[]): string | null {
	return chips.find(chip => chip.worktree === job.worktreeId && chip.index === job.shown)?.id ?? null;
}

/**
 * The chips the window lacks for what still sleeps (issue 1221), as after a
 * reload, or once a repository or folder that could not be read at launch is
 * listed: one for each saved session of a readable worktree that has no chip
 * at its index, closed or started ones included, with ids from `newId`; and
 * the worktrees among them that are snoozed.
 */
export function missingChips(asleep: readonly AsleepWorktree[], repositories: readonly Repository[], chips: readonly SavedChip[], newId: () => string): { chips: SavedChip[]; snoozed: string[] } {
	const added: SavedChip[] = [];
	const snoozed: string[] = [];
	for (const { repository, worktree } of readableWorktrees(repositories)) {
		const entry = asleep.find(candidate => candidate.worktree === worktree.id);
		if (entry === undefined) continue;
		const missing = entry.sessions.filter(({ index }) => !chips.some(chip => chip.worktree === worktree.id && chip.index === index));
		added.push(...missing.map(({ index, session }) => ({ id: newId(), repository: repository.path, worktree: worktree.id, path: worktree.path, index, saved: session })));
		if (entry.snoozed && missing.length > 0) snoozed.push(worktree.id);
	}
	return { chips: added, snoozed };
}

/** The worktrees whose sleeping chips can show: listed in a repository that was read, with their folder there. */
export function readableWorktrees(repositories: readonly Repository[]): { repository: Repository; worktree: Worktree }[] {
	return repositories.filter(repository => repository.available && repository.failure === null)
		.flatMap(repository => repository.worktrees.filter(worktree => worktree.pathExists).map(worktree => ({ repository, worktree })));
}

/** The request that starts a sleeping chip's saved session again (see `savedRequest` in ../../shared/sleeping-sessions.ts). */
export function restoreRequest(chip: SavedChip): OpenTerminalRequest {
	return savedRequest({ repository: chip.repository, path: chip.path }, { worktree: chip.worktree, index: chip.index }, chip.saved);
}
