import type { Repository, Worktree } from "../../shared/model";
import { type ShownStatus, summarizeStatuses } from "../../shared/session-status";
import { type TagColor, headerColor } from "../../shared/worktree-tags";
import { describeBackupsProblem } from "../backup-format";
import { cleanUpUnavailableReason, mergedCandidates } from "../clean-up-format";
import type { FetchMarker } from "../fetch-format";
import { describeRepositoryHead } from "../repository-head-format";
import type { PullRequestProblem } from "../pull-request-format";
import { unseenStatuses } from "../seen-status";
import { type AppState, isBeingRemoved } from "../store/state";
import type { AppStore } from "../store/store";
import { folderActionChosen } from "../folder-actions";
import { tagOfMenuItem } from "../worktree-menu-format";

/** The ids that tie a repository's header to its descriptions. */
export interface SectionIds {
	fetch: string;
	pulls: string;
	backups: string;
	summary: string;
}

/**
 * What a repository's header shows, worked out from the state alone. Pure,
 * so the header's choices can be tested without a window.
 */
export interface SectionHeadLook {
	ids: SectionIds;
	fetching: boolean;
	fetchMarker: FetchMarker | null;
	pullProblem: PullRequestProblem | null;
	backupProblem: { text: string; tooltip: string } | null;
	/** The merged worktrees Clean up merged would preview, less those a removal has taken already. */
	cleanUpCount: number;
	statuses: ShownStatus[];
	summary: string;
	/** The ids of the descriptions that show, or undefined when none does. */
	describedBy: string | undefined;
	/** Why there is nothing to fetch, or null. */
	nothingToFetch: string | null;
	fetchLabel: string;
	/** What the New worktree control says it does. */
	newWorktreeLabel: string;
	color: TagColor | null;
}

export interface SectionHeadInput {
	state: AppState;
	repository: Repository;
	open: boolean;
	now: number;
	idBase: string;
	index: number;
	fetchAsked: boolean;
}

export function sectionIds(idBase: string, index: number): SectionIds {
	return { fetch: `${idBase}-fetch-${index}`, pulls: `${idBase}-pulls-${index}`, backups: `${idBase}-backups-${index}`, summary: `${idBase}-summary-${index}` };
}

/** What went wrong for the whole repository outside fetching and pull requests: its backups. Nothing for one that is unavailable. */
function backupProblemOf({ state, repository }: SectionHeadInput) {
	return repository.available ? describeBackupsProblem(state.backups[repository.path]) : null;
}

function cleanUpCountOf(state: AppState, repository: Repository): number {
	const pullRequests = state.pullRequests[repository.path];
	if (cleanUpUnavailableReason(repository, pullRequests) !== null) return 0;
	return mergedCandidates(repository, pullRequests).filter(worktree => !isBeingRemoved(state, repository.path, worktree.path)).length;
}

/** Only while the group is collapsed, its agents' states are summed up beside its name, Needs you first. Seen ones are left out. */
function collapsedStatuses({ state, repository, open }: SectionHeadInput): ShownStatus[] {
	// A session whose task needs you, or reported an error, counts as that (`alertStatus`), so it is as easy to see as the agent itself.
	return open ? [] : unseenStatuses(state.terminals.filter(session => session.repository === repository.path), state.seenStatuses);
}

/** The ids of what the header button is described by, in order, for those that show. */
function describedByOf(ids: SectionIds, shown: { fetch: unknown; pulls: unknown; backups: unknown; summary: unknown }): string | undefined {
	const joined = (["fetch", "pulls", "backups", "summary"] as const).filter(key => shown[key]).map(key => ids[key]).join(" ");
	return joined === "" ? undefined : joined;
}

export function describeSectionHead(input: SectionHeadInput): SectionHeadLook {
	const { state, repository, idBase, index, fetchAsked, now } = input;
	const ids = sectionIds(idBase, index);
	const { fetching, fetchMarker, pullProblem, nothingToFetch, fetchLabel, newWorktreeLabel } = describeRepositoryHead({ repository, fetch: state.fetches[repository.path], pullRequests: state.pullRequests[repository.path], now, fetchAsked });
	const backupProblem = backupProblemOf(input);
	const statuses = collapsedStatuses(input);
	const summary = summarizeStatuses(statuses);
	return {
		ids,
		fetching,
		fetchMarker,
		pullProblem,
		backupProblem,
		cleanUpCount: cleanUpCountOf(state, repository),
		statuses,
		summary,
		describedBy: describedByOf(ids, { fetch: fetchMarker, pulls: pullProblem, backups: backupProblem, summary }),
		nothingToFetch,
		fetchLabel,
		newWorktreeLabel,
		color: headerColor(state.sidebarTags, { kind: "repository", path: repository.path }),
	};
}

/** The header button's tooltip: none while the repository's menu is open, as it would cover the menu, and the move hint when it can be moved. */
export function sectionHeaderTitle(described: string, menuOpen: boolean, movable: boolean, moveHint: string): string | undefined {
	if (menuOpen) return undefined;
	return movable ? `${described}. ${moveHint}` : described;
}

/** The store methods a row's menu entries that need no dialog call. */
type AtOnceStore = Pick<AppStore, "snoozeWorktree" | "wakeWorktree" | "setPinned" | "setWorktreeTag" | "copyWorktreePath" | "showInFileManager" | "openTerminalIn">;

/**
 * Do what a row's menu entry does at once, with no dialog, for the row's own
 * worktree: Snooze and Wake (issue 533), Pin and Unpin (issue 848), a tag, and the folder's entries
 * (issue 336; Open terminal here selects the worktree to show its shell).
 * Answers whether the entry was one of them; any other opens a dialog.
 */
export function rowChoiceDoneAtOnce(store: AtOnceStore, repository: string, worktree: Pick<Worktree, "id" | "path">, id: string): boolean {
	if (id === "snooze" || id === "wake") {
		void (id === "snooze" ? store.snoozeWorktree(worktree.id) : store.wakeWorktree(worktree.id));
		return true;
	}
	if (id === "pin" || id === "unpin") {
		store.setPinned(repository, worktree.path, id === "pin");
		return true;
	}
	if (folderActionChosen(store, repository, worktree.path, id)) return true;
	const tag = tagOfMenuItem(id);
	if (tag === null) return false;
	void store.setWorktreeTag(repository, worktree.path, tag);
	return true;
}
