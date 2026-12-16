import type { PickArenaRequest, PickArenaResult } from "../shared/arenas";
import type { Engine } from "../shared/engine";
import type { AddHostRepositoryResult, HostFoldersResult } from "../shared/host-folders";
import type { IssueDetailsRequest } from "../shared/issue-details";
import type { BranchSuggestion, OpenWorktreeRequest, RemoveRepositoryResult, Repository, Worktree, WorktreeCommandResult } from "../shared/model";
import type { RunChopRequest, RunChopResult } from "../shared/chops";
import type { PullConfirmSetting } from "../shared/pull-confirm-setting";
import type { SyncActionRequest, SyncActionResult } from "../shared/sync-actions";
import type { CommitHistory } from "./commit-history";
import type { FileChanges } from "./file-changes";
import { MAX_PHONE_IMAGE_BYTES, MAX_PHONE_LISTED_FILES } from "../shared/phone/files-params";
import { PERMISSION_REFUSED } from "../shared/phone/settings";
import type { WorktreeFileRequest, WorktreeFileResult } from "../shared/worktree-files";
import type { WorktreeFilesResult } from "../shared/worktree-file-list";
import { type LaunchFinders, findListedWorktree } from "./listed-worktree";
import type { Chops } from "./chops";
import type { PhoneHandlers } from "./phone-bridge";
import { type PhoneRemovalSources, removalHandlers } from "./phone-removal";
import type { WhyNot } from "./repository-list";
import { createListedIssues } from "./phone-issues";
import type { SidebarTagStore } from "./sidebar-tags";
import type { TerminalSessions } from "./terminals";
import type { WorktreeCommands } from "./worktree-commands";
import type { WorktreeFileList } from "./worktree-file-list";
import type { WorktreeTextSearch } from "./worktree-text-search";
import type { WorktreeFiles } from "./worktree-files";
import type { WorktreeFolders } from "./worktree-folders";

/**
 * The phone's handlers (see docs/phone.md), from the main process's own: the
 * same functions the window's calls run. Kept apart from src/bun/index.ts so
 * the tests build the table the app builds.
 */
export interface PhoneHandlerSources extends Omit<PhoneRemovalSources, "discard" | "closeSessions">, Pick<Engine, "readChopOptions" | "listRepositories" | "listSidebarTags" | "listTags" | "listStartableAgents" | "listSessionStarts" | "readSetupWait" | "listWorkflows" | "listRepositoryGroups" | "readPullRequests" | "readPullRequestComments" | "readIssue" | "readIssueDetails" | "listArenas" | "inspectArena" | "listSleepingAgents" | "fetchStatuses" | "fetchNow" | "readIssueTrackers" | "listIssues" | "searchIssues" | "readMoveSupport" | "readIssueStatuses" | "updateIssue" | "reorderRepositories" | "reorderWorktrees" | "placeRepository" | "moveRepositoryGroup" | "readBotOverview"> {
	listTerminals(): ReturnType<Engine["listTerminals"]> | Awaited<ReturnType<Engine["listTerminals"]>>;
	/** Whether `path` is the primary checkout of a repository in the app's list. */
	includes(path: string): Promise<boolean>;
	/** The window's own pick (see ./window-pick.ts). `whyGone` is asked before it starts, and right before a session ends and Timber runs. */
	pickArena(request: PickArenaRequest, whyGone: WhyNot): Promise<PickArenaResult>;
	/** A bot's switch as a phone may press it (see ./bot-overviews.ts). `whyGone` is asked right before the save that turns one on. */
	setBotEnabled(repository: string, name: string, on: boolean, whyGone: WhyNot): ReturnType<Engine["setBotEnabled"]>;
	/** The window's own `loadRepository`. */
	loadRepository(path: string): Promise<Repository | null>;
	/** The window's own Changes reads, including the text of a changed file, and index writes, and its commit. */
	fileChanges: Pick<FileChanges, "read" | "diff" | "readChangedFile" | "stage" | "unstage" | "commit" | "resolveConflict" | "finishOperation" | "discard">;
	/**
	 * The commit history of issue 818. It must be an instance of its own, not the window's: a page read of a worktree stops
	 * the one still running for it, so a phone sharing the window's would stop the window's graph.
	 */
	commitHistory: CommitHistory;
	/** The terminal sessions' own read and write, the ones the window's `readTerminal` and `writeTerminal` call. */
	terminals: Pick<TerminalSessions, "read" | "write" | "open" | "close">;
	/** The window's own Pull and Push. */
	runSyncAction(request: SyncActionRequest): Promise<SyncActionResult>;
	/** The saved Pull setting, as the window reads it. */
	readPullSetting(): Promise<PullConfirmSetting>;
	/** The branches of a repository in the list, local and remote, as the window's `listBranches` reads them. Null when Git could not answer. */
	readBranches(path: string): Promise<BranchSuggestion[] | null>;
	/** The saved Show ignored files setting, as the window reads it. */
	readShowIgnoredFiles(): Promise<boolean>;
	/** The window's own file reads, which refuse a path outside the worktree and a link that leads out (see ./worktree-files.ts). */
	files: Pick<WorktreeFiles, "read" | "readImage" | "stamp">;
	/** How a worktree is found for a stamp, which is asked for every few seconds: the last listing is enough (see ./listed-worktree.ts). */
	find: LaunchFinders;
	/** The window's own folder listing (see ./worktree-folders.ts). */
	folders: Pick<WorktreeFolders, "list">;
	/** The window's own list of every file (see ./worktree-file-list.ts). */
	fileList: Pick<WorktreeFileList, "list">;
	/**
	 * The text search of issue 915. It must be an instance of its own, not the window's: an instance runs one search at a
	 * time and a new search stops the one before, so a phone sharing the window's would stop the window's search.
	 */
	textSearch: Pick<WorktreeTextSearch, "search">;
	/** The window's own new worktree, open, rebase, pull request, and head subject (see ./worktree-commands.ts). */
	worktrees: Pick<WorktreeCommands, "create" | "open" | "rebase" | "pullRequest" | "headSubject">;
	/** The window's own chops: the list, and running one (see ./chops.ts). */
	chops: Pick<Chops, "list" | "run">;
	/** The window's own tag for a worktree (see ./sidebar-tags.ts). */
	sidebarTags: Pick<SidebarTagStore, "setWorktreeTag" | "setHeaderColor">;
	/** Whether phones may add and remove repositories now (the `repositories` phone permission). The bridge asks at each request; a write asks again right before it. */
	mayChangeRepositories(): boolean;
	/** The window's own folder listing for a phone, confined to the home folder (see ./host-folders.ts). */
	listHostFolders(request: { path: string | null }): Promise<HostFoldersResult>;
	/** How many files and review texts in the desktop's window are not saved, in any repository, as the window last said. */
	unsavedOnDesktop(): number;
	/** The confined add the window uses too. `whyNot` is asked right before the save. */
	addRepositoryFolder(request: { folder: string }, whyNot: WhyNot): Promise<AddHostRepositoryResult>;
	/** The window's own removal of a repository from the list, with what follows it. `whyNot` is asked right before the save. */
	removeRepository(path: string, whyNot: WhyNot): Promise<RemoveRepositoryResult>;
}

/** Close every session that runs in a repository that left the list, or in one worktree of it that was removed, one at a time. A close that fails does not stop the others. */
async function closeSessionsOf(sources: Pick<PhoneHandlerSources, "listTerminals" | "terminals">, repository: string, worktree?: string): Promise<void> {
	const sessions = await sources.listTerminals();
	for (const session of sessions) {
		if (session.repository !== repository || (worktree !== undefined && session.path !== worktree)) continue;
		try {
			await sources.terminals.close(session.id);
		} catch {
			// The others still close.
		}
	}
}

/** What a phone is told when it removes a repository while the desktop's window has text that is not saved, which would go with it. */
export const UNSAVED_ON_DESKTOP = "The desktop has edits that are not saved. Save or discard them there first.";

/** Why a phone may not change the list now: it is no longer connected, or the permission is off. Null when it may. */
const whyNoChange = (sources: Pick<PhoneHandlerSources, "mayChangeRepositories">, whyGone: WhyNot) => whyGone() ?? (sources.mayChangeRepositories() ? null : PERMISSION_REFUSED.repositories);

/**
 * Forgets a listed repository and ends its sessions. One that is not listed is removed already, and nothing is done. The
 * window closes the file tabs of a repository that leaves the list, so it stays while any text there is not saved.
 */
async function removeListed(sources: PhoneHandlerSources, path: string, whyGone: WhyNot): Promise<RemoveRepositoryResult> {
	if (!await sources.includes(path)) return { outcome: "removed" };
	const result = await sources.removeRepository(path, () => whyNoChange(sources, whyGone) ?? (sources.unsavedOnDesktop() > 0 ? UNSAVED_ON_DESKTOP : null));
	// Nothing runs in a repository that is no longer listed, whether or not the window is open.
	if (result.outcome === "removed") await closeSessionsOf(sources, path);
	return result;
}

/** The worktrees of a repository in the app's list as Timber lists them now, or none for any other path, which is never read. */
async function listedWorktrees(sources: Pick<PhoneHandlerSources, "includes" | "loadRepository">, path: string): Promise<readonly Worktree[]> {
	return await sources.includes(path) ? (await sources.loadRepository(path))?.worktrees ?? [] : [];
}

const notListed = (path: string) => `${path} is not a repository in this app's list.`;

/** An open that did not run: nothing was changed. */
function openRefused(diagnostic: string): WorktreeCommandResult {
	return { outcome: "failed", failure: { command: null, diagnostic: `${diagnostic} Nothing was run.`, output: null }, worktree: null, created: false, setupSkipped: false };
}

/**
 * Opens a branch only when it is one the repository lists now, local or remote, so a phone never opens a path, a
 * ticket, or a name that is not a listed branch. The window's own open then runs, as for any other branch.
 */
async function openListedBranch(sources: PhoneHandlerSources, request: OpenWorktreeRequest): Promise<WorktreeCommandResult> {
	if (!await sources.includes(request.repository)) return openRefused(notListed(request.repository));
	const branches = await sources.readBranches(request.repository);
	if (branches === null) return openRefused("Could not read the branches of the repository.");
	if (!branches.some(branch => branch.selector === request.selector)) return openRefused(`${request.selector} is not a branch of this repository.`);
	return sources.worktrees.open(request);
}

/**
 * A picture over `MAX_PHONE_IMAGE_BYTES` answered without its bytes, as the
 * window's own answer is for one over its limit, so the message stays inside
 * what the bridge can send.
 */
export function withinImageCap(answer: WorktreeFileResult): WorktreeFileResult {
	if (answer.outcome !== "read" || answer.content.kind !== "image" || answer.content.data === null || answer.content.bytes <= MAX_PHONE_IMAGE_BYTES) return answer;
	return { ...answer, content: { ...answer.content, data: null } };
}

/** The files of a listing up to `MAX_PHONE_LISTED_FILES`, the ones Git does not ignore first, marked as not complete when some are left out. */
export function withinListCap(answer: WorktreeFilesResult): WorktreeFilesResult {
	if (answer.outcome !== "listed" || answer.files.length <= MAX_PHONE_LISTED_FILES) return answer;
	return { ...answer, files: answer.files.slice(0, MAX_PHONE_LISTED_FILES), complete: false };
}

/**
 * An open file's stamp, for a listed worktree only: the window's own stamp does not ask, since the window names only
 * worktrees it was given. Where a link leads outside the worktree stays on the desktop.
 */
async function listedStamp(sources: Pick<PhoneHandlerSources, "files" | "find">, request: WorktreeFileRequest): Promise<string> {
	const listed = await findListedWorktree(sources.find, request.repository, request.worktree, "The file was not looked at.");
	if (!listed.ok) return "not-listed";
	const stamp = await sources.files.stamp(request);
	return stamp.startsWith("outside:") ? "outside" : stamp;
}

/** Runs a chop unless "Use chops" is off, which the window's own store refuses before it asks. */
async function runChopInUse(sources: PhoneHandlerSources, request: RunChopRequest): Promise<RunChopResult> {
	if (!await sources.includes(request.repository)) return { outcome: "not-listed", message: `${notListed(request.repository)} Nothing was started.` };
	const settings = await sources.readChopOptions(request.repository);
	if (settings?.use !== true) return { outcome: "unsupported", message: "Use chops is off in Settings, Chops on the desktop. Nothing was started." };
	return sources.chops.run(request);
}

/** Why a phone's call about an issue was refused: no list answered to a phone holds it. */
export const NOT_LISTED_ISSUE = "This issue is not in a list read on a phone, or is of another repository. Refresh the issues and try again.";

export function phoneHandlers(sources: PhoneHandlerSources): PhoneHandlers {
	const listedIssues = createListedIssues(sources.readIssueTrackers);
	const linkedIssue = async (request: IssueDetailsRequest) => (await listedWorktrees(sources, request.repository)).some(({ issue }) => issue?.kind === "linked" && issue.tracker === request.tracker && issue.key === request.key);
	const listedIssue = async (issue: IssueDetailsRequest) => await sources.includes(issue.repository) && await listedIssues.allows(issue);
	return {
		listRepositories: () => sources.listRepositories(),
		listTerminals: async () => sources.listTerminals(),
		listSidebarTags: () => sources.listSidebarTags(),
		listTags: () => sources.listTags(),
		// The window's own reads and Fetch now (issue 464).
		listRepositoryGroups: () => sources.listRepositoryGroups(),
		// A path not in the app's list never reaches the source, with the answers the fetcher and the reader give themselves for one.
		readPullRequests: async path => await sources.includes(path) ? sources.readPullRequests(path) : { ok: false, message: `${path} is not a repository in this app's list.` },
		// The reader itself refuses a repository or worktree that is not listed, and names the branch from the listing, so a phone never says which branch to ask about.
		readPullRequestComments: request => sources.readPullRequestComments(request),
		// The window's own reads, narrowed: the desktop's tracker login reaches far more issues than a phone needs, so a phone
		// reads only an issue that a listed worktree links to or that a list answered to a phone holds, never one it names freely.
		readIssue: async request => (await listedWorktrees(sources, request.repository)).some(worktree => worktree.path === request.worktree)
			? sources.readIssue(request)
			: { ok: false, message: `${request.worktree} is not a worktree of a repository in this app's list.` },
		readIssueDetails: async request => await listedIssue(request) || await linkedIssue(request)
			? sources.readIssueDetails(request)
			: { ok: false, unsupported: false, message: NOT_LISTED_ISSUE },
		// Issue 920. Only a repository in the app's list reaches a source, with the failure shape of each answer otherwise. The pick is the window's own (src/bun/window-pick.ts).
		listArenas: async repository => await sources.includes(repository) ? sources.listArenas(repository) : { state: "failed", message: notListed(repository) },
		inspectArena: async request => await sources.includes(request.repository) ? sources.inspectArena(request) : { state: "failed", message: notListed(request.repository) },
		listSleepingAgents: () => sources.listSleepingAgents(),
		pickArena: async (request, whyGone) => await sources.includes(request.repository)
			? sources.pickArena(request, whyGone)
			: { outcome: "failed", ran: false, pick: null, failure: { command: null, diagnostic: `${notListed(request.repository)} Nothing was run.`, output: null } },
		fetchStatuses: () => sources.fetchStatuses(),
		fetchNow: async path => await sources.includes(path) ? sources.fetchNow(path) : { outcome: "not-listed", message: `${path} is not a repository in this app's list. Nothing was fetched.` },
		// Only a repository in the app's list, so a phone never makes Timber or Git read any other folder.
		loadRepository: async path => await sources.includes(path) ? sources.loadRepository(path) : null,
		// The bridge checked the request already (readChangesParams, readDiffParams): the base or the uncommitted comparison, in that comparison's areas.
		// The base is the one Timber saved for the worktree; a phone never names a ref.
		readFileChanges: request => sources.fileChanges.read(request),
		readFileDiff: request => sources.fileChanges.diff(request),
		readChangedFile: request => sources.fileChanges.readChangedFile(request),
		// Issue 818. The bridge checked each shape (src/shared/phone/history-params.ts); the main process checks it again and refuses a worktree that is not listed.
		readCommitHistory: request => sources.commitHistory.read(request),
		readCommitFiles: request => sources.commitHistory.files(request),
		readCommitFileDiff: request => sources.commitHistory.fileDiff(request),
		readTerminal: async id => sources.terminals.read(id),
		// Written before anything is awaited, so two writes in one tick reach the session in order. A session that is
		// not running takes nothing, as from the window (see ./terminals.ts).
		writeTerminal: async ({ id, data }) => sources.terminals.write(id, data),
		readPullSetting: () => sources.readPullSetting(),
		// Issue 822: the file browser. The bridge checked each shape (src/shared/phone/files-params.ts): always a worktree and a path inside it. The main process checks again, links included, and a phone's answer is capped in size.
		listWorktreeFolder: request => sources.folders.list(request),
		listWorktreeFiles: async request => withinListCap(await sources.fileList.list(request)),
		readWorktreeFile: request => sources.files.read(request),
		readImageFile: async request => withinImageCap(await sources.files.readImage(request)),
		// Issue 823: whether a file the phone shows changed.
		readFileStamp: request => listedStamp(sources, request as WorktreeFileRequest),
		readShowIgnoredFiles: () => sources.readShowIgnoredFiles(),
		// Issue 915: the text of the files. The bridge checked the shape (readTextSearchParams); the search itself refuses a worktree that is not listed and reads only what Git lists, never an ignored file.
		searchWorktreeText: request => sources.textSearch.search(request),
		// The bridge checked each write's shape (src/shared/phone/write-params.ts); the main process refuses what the window's calls refuse: a worktree or file not listed, a command that differs from the one shown, a changed upstream.
		stageFiles: request => sources.fileChanges.stage(request),
		unstageFiles: request => sources.fileChanges.unstage(request),
		commitStaged: request => sources.fileChanges.commit(request),
		runSyncAction: request => sources.runSyncAction(request),
		// Issue 817. The bridge asks the permission first; the main process refuses a conflict that changed, one still left, and another operation.
		resolveConflict: request => sources.fileChanges.resolveConflict(request),
		finishOperation: request => sources.fileChanges.finishOperation(request),
		// Issue 455. The bridge checked each shape (src/shared/phone/action-params.ts). The window's own functions check the listing, except the tag, which only changes the app's settings: it is set only in a repository in the list, and answers `unknown` otherwise, as the window's does.
		listStartableAgents: () => sources.listStartableAgents(),
		// Issue 950: names and registry ids only. The main process checks a typed command or a multiplexer of openTerminal again, as for the window.
		listSessionStarts: () => sources.listSessionStarts(),
		readSetupWait: repository => sources.readSetupWait(repository),
		readHeadSubject: request => sources.worktrees.headSubject(request),
		newWorktree: request => sources.worktrees.create(request),
		setWorktreeTag: async request => await sources.includes(request.repository) ? sources.sidebarTags.setWorktreeTag(request) : { outcome: "unknown" },
		// Issue 912: a repository not in the app's list answers `unknown` without asking the source. A group goes to the source, which answers `unknown` itself for an id it does not have.
		setHeaderColor: async ({ target, color }) => target.kind === "repository" && !await sources.includes(target.path) ? { outcome: "unknown" } : sources.sidebarTags.setHeaderColor(target, color),
		openTerminal: request => sources.terminals.open(request),
		// Issue 813: the window's own close. An id that is gone is a no-op.
		closeTerminal: id => sources.terminals.close(id),
		rebaseWorktree: request => sources.worktrees.rebase(request),
		createPullRequest: request => sources.worktrees.pullRequest(request),
		// Issue 821. Only a repository in the app's list reaches a source, with the failure shape of each answer otherwise. The issue lists and tracker names carry no secret: Timber reads the tracker with its own login.
		readIssueTrackers: async repository => await sources.includes(repository) ? sources.readIssueTrackers(repository) : { ok: false, message: notListed(repository) },
		listIssues: async request => {
			if (!await sources.includes(request.repository)) return { ok: false, unsupported: false, message: notListed(request.repository) };
			const result = await sources.listIssues(request);
			listedIssues.add(request.repository, result);
			return result;
		},
		searchIssues: async request => await sources.includes(request.repository) ? sources.searchIssues(request) : { ok: false, unsupported: false, message: notListed(request.repository) },
		// Issue 919. The bridge checked that updateIssue is a change of status alone (readIssueMoveParams).
		readMoveSupport: async ({ repository, tracker }) => await sources.includes(repository) ? sources.readMoveSupport(repository, tracker) : { ok: false, message: notListed(repository) },
		readIssueStatuses: async request => await listedIssue(request) ? sources.readIssueStatuses(request) : { ok: false, unsupported: false, message: NOT_LISTED_ISSUE },
		updateIssue: async ({ repository, key, update }) => await listedIssue({ repository, key, tracker: update.tracker })
			? sources.updateIssue(repository, key, update)
			: { outcome: "failed", reason: "failed", message: `${NOT_LISTED_ISSUE} Nothing was changed.`, detail: null },
		listBranches: async repository => await sources.includes(repository) ? sources.readBranches(repository) : null,
		openWorktree: request => openListedBranch(sources, request),
		// Issue 916. The chops refuse a repository or worktree that is not listed, and run a chop only while it is still the one the phone showed.
		listChops: request => sources.chops.list(request),
		readChopOptions: async repository => await sources.includes(repository) ? sources.readChopOptions(repository) : null,
		runChop: request => runChopInUse(sources, request),
		// Issue 918. Only a repository in the app's list reaches Timber.
		listWorkflows: async repository => await sources.includes(repository) ? sources.listWorkflows(repository) : { ok: false, message: notListed(repository) },
		// Issue 913. The bridge checked each shape (src/shared/phone/order-params.ts). The window's own functions change only the saved list: a repository or group that is not in it is skipped, and a worktree that is gone is dropped at the next listing.
		reorderRepositories: ({ order }) => sources.reorderRepositories(order),
		reorderWorktrees: ({ repository, order }) => sources.reorderWorktrees(repository, order),
		placeRepository: ({ path, group, order }) => sources.placeRepository(path, group, order),
		moveRepositoryGroup: ({ id, parent, before }) => sources.moveRepositoryGroup(id, parent, before),
		// Issue 914. The bridge asked the permission and checked each shape (src/shared/phone/repository-params.ts).
		listHostFolders: request => sources.listHostFolders(request),
		addRepositoryFolder: (request, whyGone) => sources.addRepositoryFolder(request, () => whyNoChange(sources, whyGone)),
		removeRepository: (path, whyGone) => removeListed(sources, path, whyGone),
		// Issue 458. The bridge asked the permission and checked each shape (src/shared/phone/done-params.ts). The window's own Done and Discard decide what may go; what a phone's call adds is in ./phone-removal.ts.
		...removalHandlers({
			done: sources.done,
			discard: (request, whyNot) => sources.fileChanges.discard(request, whyNot),
			mayRemove: () => sources.mayRemove(),
			unsavedWorktrees: () => sources.unsavedWorktrees(),
			closeSessions: (repository, worktree) => closeSessionsOf(sources, repository, worktree),
			changed: repository => sources.changed(repository),
		}),
		// Issue 917. Both sources check the list themselves; the switch also turns on only a bot approved on the desktop (./bot-overviews.ts).
		readBotOverview: repository => sources.readBotOverview(repository),
		setBotEnabled: async ({ repository, name, on }, whyGone) => await sources.includes(repository) ? sources.setBotEnabled(repository, name, on, whyGone) : { ok: false, message: notListed(repository) },
	};
}
