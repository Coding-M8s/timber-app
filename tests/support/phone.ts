import type { SessionStarts } from "../../src/shared/session-starts";
import type { FileChanges } from "../../src/bun/file-changes";
import type { TerminalSessions } from "../../src/bun/terminals";
import type { PhoneHandlers } from "../../src/bun/phone-bridge";
import type { IssueTracker } from "../../src/shared/model";
import { defaultPullConfirmSetting } from "../../src/shared/pull-confirm-setting";
import { emptyGroups } from "../../src/shared/repository-groups";
import { DEFAULT_TAGS, emptySidebarTags } from "../../src/shared/worktree-tags";

/**
 * Stand-ins for the phone's calls a test does not look at: no tags of worktrees, the default tags, no repository to
 * read again, Changes reads that fail, no terminal to read, typing that goes nowhere, and Commit, Pull, and Push
 * that are never used.
 */
export const otherReads: Pick<PhoneHandlers, "answerTerminal" | "listSleepingSessions" | "wakeSession" | "createIssue" | "listIssuePeople" | "previewDone" | "applyDone" | "discardFiles" | "listHostFolders" | "addRepositoryFolder" | "removeRepository" | "listSidebarTags" | "listTags" | "loadRepository" | "readFileChanges" | "readFileDiff" | "readChangedFile" | "readCommitHistory" | "readCommitFiles" | "readCommitFileDiff" | "readTerminal" | "writeTerminal" | "readPullSetting" | "readShowIgnoredFiles" | "readShowOrchestration" | "readDispatches" | "dispatchIssues" | "changeDispatchQueue" | "readFileStamp" | "listWorktreeFolder" | "listWorktreeFiles" | "readWorktreeFile" | "readImageFile" | "searchWorktreeText" | "listChops" | "readChopOptions" | "runChop" | "readBotOverview" | "setBotEnabled" | "stageFiles" | "unstageFiles" | "commitStaged" | "resolveConflict" | "finishOperation" | "runSyncAction" | "listStartableAgents" | "readDispatchAgents" | "listArenaModels" | "listSessionStarts" | "readSetupWait" | "listWorkflows" | "readHeadSubject" | "newWorktree" | "setWorktreeTag" | "setHeaderColor" | "setHeaderColor" | "openTerminal" | "closeTerminal" | "rebaseWorktree" | "createPullRequest" | "listRepositoryGroups" | "readPullRequests" | "readPullRequestComments" | "readIssue" | "readIssueDetails" | "fetchStatuses" | "fetchNow" | "readIssueTrackers" | "listIssues" | "searchIssues" | "readMoveSupport" | "readIssueStatuses" | "updateIssue" | "listBranches" | "openWorktree" | "reorderRepositories" | "reorderWorktrees" | "placeRepository" | "moveRepositoryGroup" | "listArenas" | "inspectArena" | "listSleepingAgents" | "pickArena" | "speechStatus" | "readCrewQuestions" | "answerCrewQuestion"> = {
	speechStatus: async () => ({ kind: "off", model: false }),
	listSidebarTags: async () => emptySidebarTags(),
	listTags: async () => [...DEFAULT_TAGS],
	loadRepository: async () => null,
	readFileChanges: async () => ({ outcome: "failed", message: "not used" }),
	readFileDiff: async () => ({ outcome: "failed", message: "not used" }),
	readChangedFile: async () => ({ outcome: "failed", message: "not used" }),
	readTerminal: async () => null,
	writeTerminal: async () => undefined,
	readPullSetting: async () => defaultPullConfirmSetting(),
	readShowIgnoredFiles: async () => false,
	readShowOrchestration: async () => false,
	readDispatches: async () => null,
	dispatchIssues: async () => ({ outcome: "refused", message: "not used" }),
	changeDispatchQueue: async () => ({ outcome: "refused", message: "not used" }),
	readFileStamp: async () => "missing",
	listWorktreeFolder: async () => ({ outcome: "failed", message: "not used" }),
	listWorktreeFiles: async () => ({ outcome: "failed", message: "not used" }),
	readWorktreeFile: async () => ({ outcome: "failed", message: "not used" }),
	readImageFile: async () => ({ outcome: "failed", message: "not used" }),
	searchWorktreeText: async () => ({ outcome: "failed", message: "not used" }),
	readCommitHistory: async () => ({ outcome: "failed", message: "not used" }),
	readCommitFiles: async () => ({ outcome: "failed", message: "not used" }),
	readCommitFileDiff: async () => ({ outcome: "failed", message: "not used" }),
	stageFiles: async () => ({ outcome: "refused", message: "not used" }),
	unstageFiles: async () => ({ outcome: "refused", message: "not used" }),
	commitStaged: async () => ({ outcome: "refused", message: "not used" }),
	resolveConflict: async () => ({ outcome: "refused", message: "not used" }),
	finishOperation: async () => ({ outcome: "refused", message: "not used" }),
	runSyncAction: async () => ({ outcome: "failed", action: "pull", ran: false, failure: { command: null, diagnostic: "not used", output: null } }),
	listStartableAgents: async () => [],
	readDispatchAgents: async () => [],
	listArenaModels: async () => ({ state: "none" }),
	listSessionStarts: async () => ({ agents: [], multiplexers: [] }),
	readSetupWait: async () => null,
	listWorkflows: async () => ({ ok: false, message: "not used" }),
	readHeadSubject: async () => null,
	newWorktree: async () => ({ outcome: "cancelled" }),
	setWorktreeTag: async () => ({ outcome: "unknown" }),
	closeTerminal: async () => undefined,
	setHeaderColor: async () => ({ outcome: "unknown" }),
	openTerminal: async () => ({ outcome: "not-listed", message: "not used" }),
	rebaseWorktree: async () => ({ outcome: "failed", ran: false, failure: { command: null, diagnostic: "not used", output: null } }),
	createPullRequest: async () => ({ outcome: "failed", ran: false, published: false, failure: { command: null, diagnostic: "not used", output: null } }),
	listRepositoryGroups: async () => emptyGroups(),
	readPullRequests: async () => ({ ok: false, message: "not used" }),
	readPullRequestComments: async () => ({ ok: false, message: "not used" }),
	readIssue: async () => ({ ok: false, message: "not used" }),
	readIssueDetails: async () => ({ ok: false, unsupported: false, message: "not used" }),
	fetchStatuses: async () => [],
	fetchNow: async () => ({ outcome: "not-listed", message: "not used" }),
	readIssueTrackers: async () => ({ ok: false, message: "not used" }),
	listIssues: async () => ({ ok: false, unsupported: false, message: "not used" }),
	searchIssues: async () => ({ ok: false, unsupported: false, message: "not used" }),
	readMoveSupport: async () => ({ ok: false, message: "not used" }),
	readIssueStatuses: async () => ({ ok: false, unsupported: false, message: "not used" }),
	createIssue: async () => ({ outcome: "failed", reason: "failed", message: "not used" }),
	listIssuePeople: async () => ({ ok: false, unsupported: false, message: "not used" }),
	updateIssue: async () => ({ outcome: "failed", reason: "failed", message: "not used", detail: null }),
	listBranches: async () => null,
	openWorktree: async () => ({ outcome: "cancelled" }),
	listChops: async () => ({ outcome: "failed", message: "not used" }),
	readChopOptions: async () => null,
	runChop: async () => ({ outcome: "failed", message: "not used" }),
	reorderRepositories: async () => ({ outcome: "failed", message: "not used" }),
	reorderWorktrees: async () => ({ outcome: "failed", message: "not used" }),
	placeRepository: async () => ({ outcome: "failed", message: "not used" }),
	moveRepositoryGroup: async () => ({ outcome: "failed", message: "not used" }),
	listHostFolders: async () => ({ outcome: "failed", message: "not used" }),
	addRepositoryFolder: async () => ({ outcome: "failed", message: "not used" }),
	removeRepository: async () => ({ outcome: "failed", message: "not used" }),
	listArenas: async () => ({ state: "failed", message: "not used" }),
	inspectArena: async () => ({ state: "failed", message: "not used" }),
	listSleepingAgents: async () => [],
	answerTerminal: async () => ({ outcome: "sent" }),
	readCrewQuestions: async () => [],
	answerCrewQuestion: async () => ({ outcome: "sent" }),
	listSleepingSessions: async () => [],
	wakeSession: async () => ({ outcome: "failed", message: "not used" }),
	pickArena: async () => ({ outcome: "failed", ran: false, pick: null, failure: { command: null, diagnostic: "not used", output: null } }),
	readBotOverview: async () => ({ state: "failed", message: "not used" }),
	setBotEnabled: async () => ({ ok: false, message: "not used" }),
	previewDone: async () => ({ outcome: "failed", failure: { command: null, diagnostic: "not used", output: null } }),
	applyDone: async () => ({ outcome: "failed", ran: false, failure: { command: null, diagnostic: "not used", output: null } }),
	discardFiles: async () => ({ outcome: "refused", message: "not used" }),
};

/** A stand-in for the window's Changes reads, for a test that never opens the Changes tab. */
export const noFileChanges: Pick<FileChanges, "read" | "diff" | "readChangedFile" | "stage" | "unstage" | "commit" | "resolveConflict" | "finishOperation" | "discard"> = {
	read: async () => ({ outcome: "failed", message: "not used" }),
	diff: async () => ({ outcome: "failed", message: "not used" }),
	readChangedFile: async () => ({ outcome: "failed", message: "not used" }),
	stage: async () => ({ outcome: "refused", message: "not used" }),
	unstage: async () => ({ outcome: "refused", message: "not used" }),
	commit: async () => ({ outcome: "refused", message: "not used" }),
	resolveConflict: async () => ({ outcome: "refused", message: "not used" }),
	finishOperation: async () => ({ outcome: "refused", message: "not used" }),
	discard: async () => ({ outcome: "refused", message: "not used" }),
};

/** A stand-in for the terminal sessions, for a test that never opens a terminal: none to read, and typing goes nowhere. */
export const noTerminals: Pick<TerminalSessions, "read" | "write" | "answer" | "open" | "close" | "plan"> = {
	plan: async () => ({ outcome: "gone", message: "not used" }),
	answer: () => ({ outcome: "gone", message: "not used" }),
	read: () => null,
	close: async () => undefined,
	write: () => undefined,
	open: async () => ({ outcome: "not-listed", message: "not used" }),
};

/**
 * Stand-ins for the window's Pull, Push, Pull setting, new worktree, rebase, pull request, head subject, tag,
 * startable agents, setup wait, pull requests, groups, fetching, adding and removing repositories, the commit history, and the file browser (Show ignored files, files, folders, the file list, and the text search), for a test that never uses them.
 */
export const noSyncSources = {
	readShowIgnoredFiles: async () => false,
	files: { read: async (request: unknown) => otherReads.readWorktreeFile(request as never), readImage: async (request: unknown) => otherReads.readImageFile(request as never), stamp: async (request: unknown) => otherReads.readFileStamp(request as never) },
	find: { known: async () => null, fresh: async () => null },
	folders: { list: async (request: unknown) => otherReads.listWorktreeFolder(request as never) },
	fileList: { list: async (request: unknown) => otherReads.listWorktreeFiles(request as never) },
	textSearch: { search: async (request: unknown) => otherReads.searchWorktreeText(request as never) },
	commitHistory: { read: otherReads.readCommitHistory, files: otherReads.readCommitFiles, fileDiff: otherReads.readCommitFileDiff },
	done: { preview: otherReads.previewDone, apply: otherReads.applyDone },
	// Issue 458: the window has no unsaved text, and nothing is told.
	unsavedWorktrees: (): readonly string[] => [],
	changed: (_repository: string): void => undefined,
	runSyncAction: otherReads.runSyncAction,
	readPullSetting: async () => defaultPullConfirmSetting(),
	listStartableAgents: async (): Promise<string[]> => [],
	listSessionStarts: async (): Promise<SessionStarts> => ({ agents: [], multiplexers: [] }),
	readSetupWait: async (_repository: string): Promise<null> => null,
	listWorkflows: otherReads.listWorkflows,
	readIssueTrackers: otherReads.readIssueTrackers,
	listIssues: otherReads.listIssues,
	searchIssues: otherReads.searchIssues,
	readMoveSupport: async (repository: string, tracker: IssueTracker) => otherReads.readMoveSupport({ repository, tracker }),
	readIssueStatuses: otherReads.readIssueStatuses,
	updateIssue: async (repository: string, key: string, update: unknown) => otherReads.updateIssue({ repository, key, update: update as never }, () => null),
	createIssue: async (repository: string, request: unknown) => otherReads.createIssue({ repository, request: request as never, attempt: "" }, () => null),
	listIssuePeople: otherReads.listIssuePeople,
	readBranches: async (_path: string): Promise<null> => null,
	worktrees: {
		create: async (request: unknown) => otherReads.newWorktree(request as never),
		open: async (request: unknown) => otherReads.openWorktree(request as never),
		rebase: async (request: unknown) => otherReads.rebaseWorktree(request as never),
		pullRequest: async (request: unknown) => otherReads.createPullRequest(request as never),
		headSubject: async (request: unknown) => otherReads.readHeadSubject(request as never),
	},
	sidebarTags: { setWorktreeTag: async (request: unknown) => otherReads.setWorktreeTag(request as never), setHeaderColor: async (target: unknown, color: unknown) => otherReads.setHeaderColor({ target, color } as never) },
	chops: { list: async (request: unknown) => otherReads.listChops(request as never), run: async (request: unknown) => otherReads.runChop(request as never) },
	readChopOptions: async (_repository: string): Promise<null> => null,
	listRepositoryGroups: async () => emptyGroups(),
	readPullRequests: otherReads.readPullRequests,
	readPullRequestComments: otherReads.readPullRequestComments,
	readIssue: otherReads.readIssue,
	readIssueDetails: otherReads.readIssueDetails,
	fetchStatuses: async () => [],
	fetchNow: otherReads.fetchNow,
	reorderRepositories: async (_order: string[]) => ({ outcome: "failed" as const, message: "not used" }),
	reorderWorktrees: async (_repository: string, _order: string[]) => ({ outcome: "failed" as const, message: "not used" }),
	placeRepository: async (_path: string, _group: string | null, _order?: string[]) => ({ outcome: "failed" as const, message: "not used" }),
	moveRepositoryGroup: async (_id: string, _parent: string | null, _before: string | null) => ({ outcome: "failed" as const, message: "not used" }),
	// Issue 914: the window has no unsaved text.
	unsavedOnDesktop: () => 0,
	listHostFolders: otherReads.listHostFolders,
	addRepositoryFolder: otherReads.addRepositoryFolder,
	removeRepository: otherReads.removeRepository,
	listArenas: otherReads.listArenas,
	inspectArena: otherReads.inspectArena,
	listSleepingAgents: async () => otherReads.listSleepingAgents(undefined),
	pickArena: otherReads.pickArena,
	readBotOverview: otherReads.readBotOverview,
	setBotEnabled: async (_repository: string, _name: string, _on: boolean) => ({ ok: false as const, message: "not used" }),
};

/** The sizes a program was given other than its own and the one row fewer of a redraw, which a phone that opens its session leads to (issue 1123). */
export function sizesBesideRedraws(sizes: readonly { cols: number; rows: number }[], own: { cols: number; rows: number }): { cols: number; rows: number }[] {
	return sizes.filter(size => size.cols !== own.cols || (size.rows !== own.rows && size.rows !== own.rows - 1));
}
