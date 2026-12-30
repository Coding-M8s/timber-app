import type { DispatchState } from "../dispatch";
import type { LandingLook } from "../landing-colors";
import type { PlanLimitsShown } from "../plan-limits-shown";
import type { Engine } from "../engine";
import type { EngineRequestName } from "../rpc";
import type { EngineEventSubscriptionName, EngineEventWire, PhoneEngineEventName } from "../engine-events";
import type { TerminalOutput } from "../terminal";
import { readChangesParams, readDiffParams, readFileImageParams, readIssueDetailsParams, readWorktreeRequestParams } from "./changes-params";
import { readCommitFileDiffParams, readCommitFilesParams, readCommitHistoryParams, readCommitImageParams } from "./history-params";
import { readFileListParams, readFileParams, readFolderParams, readTextSearchParams } from "./files-params";
import { readHeadSubjectParams, readHeaderColorParams, readIssueListParams, readIssueSearchParams, readMoveSupportParams, readNewWorktreeParams, readOpenTerminalParams, readOpenWorktreeParams, readPullRequestParams, readRebaseParams, readRenameTerminalParams, readRepositoryParam, readWorktreeTagParams } from "./action-params";
import { readAnswerTerminalParams } from "./answer-params";
import { readInspectArenaParams, readPickArenaParams } from "./arena-params";
import { readChopsParams, readRunChopParams } from "./chop-params";
import { readMoveGroupParams, readPlaceRepositoryParams, readRepositoryOrderParams, readWorktreeOrderParams } from "./order-params";
import { ISSUE_CREATE_WAIT_MS, type PhoneIssueWrites, issueUpdatePermission, readIssueAttemptParams, readIssueCreateParams, readIssuePeopleParams, readIssueUpdateParams } from "./issue-params";
import type { AppCode } from "./offer";
import { type PhoneReporting, readProblemReportParams } from "./reports";
import { readAddFolderParams, readHostFoldersParams, readRemovePathParams } from "./repository-params";
import { readBotSwitchParams } from "./bot-params";
import { readUsageRefreshParams, readUsageResetParams } from "./usage-params";
import { readDecideReviewParams, readReviewRoundParams, readReviewSeenParams, readReviewShotParams, readSendDecisionsParams } from "./review-params";
import { crewPlanPermission, readFollowUpParams, readCrewAnswerParams, readCrewMergeParams, readCrewPauseParams, readCrewPlanDecisionParams, readCrewTaskParams, readPlanSessionParams } from "./crew-params";
import { readArenaModelsParams, readDispatchParams, readQueueChangeParams } from "./dispatch-params";
import { readDoneApplyParams, readDonePreviewParams, readStartRemovalsParams } from "./done-params";
import { readLandingApproveParams, readLandingChangeParams, readLandingMergeParams, readLandingPlanParams, readLandingStartParams } from "./landing-params";
import type { PhoneRemovalCalls, PhoneRemovals } from "../removals";
import { type PushState, type PushSubscriptionData, readPushParams } from "./push";
import { type PhoneFileEditing, type PhoneFileSaveCalls, readFileSavePartParams, readFileSaveStartParams } from "./file-saves";
import { FINISH_CLIP_WAIT_MS, type PhoneClipCalls, type PhoneClips, readClipPartParams, readClipStartParams } from "./clips";
import { type PhoneUploads, readUploadPartParams, readUploadSendParams, readUploadStartParams } from "./uploads";
import { type WatchedWorktree, readWatchWorktreeParams } from "./watch-params";
import type { PhonePermission, PhonePermissions } from "./settings";
import { readSleepingSessionsParams, readWakeSessionParams } from "./wake-params";
import { readCommitParams, readFinishParams, readIndexWriteParams, readResolveParams, readSyncParams } from "./write-params";

/**
 * Everything a phone may ask the desktop, as data. The bridge refuses any
 * other method, and refuses to start with a handler that is not here, or
 * without one for a method here that is the desktop's own call. Each later
 * phone issue adds its calls here, answered by the one built handler set
 * (`createEngineCore` in src/bun/engine-core.ts), and a phone's own rule, if
 * any, in src/bun/phone-handlers.ts.
 * Writes came with issue 450 (typing) and issue 454 (stage, commit, pull,
 * push); issue 455 adds the Actions: a new worktree and its tag, a shell, an
 * agent or setup in a terminal, a rebase, and a pull request.
 *
 * `kind` says who answers: "engine" for a call the main process's own handler
 * answers, as the window's does (the handlers table, see
 * src/bun/phone-bridge.ts); "socket" for one the bridge answers itself, per
 * connection, such as following a terminal's output. `writes` marks a call
 * that changes something on the desktop: since secure pairing (#451) every
 * paired connection is encrypted, and the bridge answers a writing call only
 * on one (issue 450). A write is never shared with another call in flight,
 * and never counts against the reads in flight, and the page sends it at
 * once, while its reads take turns (issue 1287, src/phone/read-turns.ts).
 * That is all `writes` means.
 * `asksAgain` marks an engine write that waits for a turn behind other work,
 * so the bridge hands its handler `whyGone` to ask right before it changes
 * anything whether the phone is still connected and the entry's `permission`
 * is still on. With "paired" it asks only that the phone was not removed, for
 * a write that goes on when its phone is locked or loses its connection.
 * `permissionOf` is the permission a request needs by what it carries, read
 * after its params, for a method whose requests do not all need one.
 *
 * Issue 1035: `wait` says how long the page waits for the answer (`PhoneWait`),
 * and `waitMs`, where set, a wait of its own in place of its class's, keeping
 * the class's words. `args` names, in order, the arguments of an Engine call of
 * more than one, which the page sends as one record (`params` reads it). The
 * page's engine (src/phone/socket-engine.ts) derives every "engine" request
 * from this table, so a new plain request needs no change there.
 *
 * Issue 1081: a "socket" call answers what the phone's own interfaces declare
 * for it (`PhoneSocketResult`). The bridge's table of answers and the page's
 * socket calls both take their result types from there, so one changed side
 * fails to compile until the other matches.
 *
 * `params` reads what a request carries: the one argument of the call, or
 * undefined for a call that takes none. A request whose params it does not
 * take is answered with an error, and its handler is never called.
 *
 * readFileImage and readCommitImage (issue 1528) are the window's own reads
 * of one side of a changed picture, taken as the diff's request is, with the
 * side: only a file of the changes, or of a commit's, and never a picture
 * over the phone's size cap.
 *
 * readFileChanges, readFileDiff, and readChangedFile are the window's own
 * Changes reads, for the base or the uncommitted comparison and the areas
 * each lists (see ./changes-params.ts); the base is the one Timber saved for
 * the worktree, never one the phone names. readChangedFile answers the text
 * of a file of that list, never any other file. Their params say why a
 * request was refused.
 *
 * stageFiles, unstageFiles, commitStaged, and runSyncAction are the window's
 * own writes, with the same request: `shown` or `target` as the phone showed
 * them (see ./write-params.ts). readPullSetting answers whether Pull asks
 * first, so the phone asks where the window does.
 *
 * listStartableAgents, readSetupWait, readHeadSubject, newWorktree,
 * setWorktreeTag, openTerminal, rebaseWorktree, and createPullRequest are the
 * window's own calls, taken only in the shapes of ./action-params.ts: a
 * branch for a new worktree only beside the issue it is for (issue 1469), no reviewers for a pull request, and
 * for a terminal only a shell, a saved agent, setup, or a workflow's agent.
 * listStartableAgents and readSetupWait answer names and a rule
 * only, never a command, a path, or a setting's value.
 *
 * Issue 950 (the start sheet): openTerminal also takes one saved multiplexer
 * by name, or a typed command: one line the main process types into a new
 * shell of the person's and runs with Enter, as `writeTerminal` already lets
 * a phone type into a shell. It is never an executable the main process
 * starts itself. listSessionStarts answers the found agents' names, each with
 * the registry's id of the agent it runs (for its icon, never a command), and
 * the saved multiplexers' names.
 *
 * Issue 813: closeTerminal is the window's own close of a session, taking only
 * a session's id (see ./action-params.ts for the other terminal calls). A
 * session that is gone closes nothing. It writes, so it is answered only on an
 * encrypted connection, and never for a phone that was removed.
 *
 * Issue 1493: renameTerminal is the window's own Rename, taking only a
 * session's id and a name that `cleanSessionName` leaves something of
 * (./action-params.ts). A session that is gone is not renamed. A phone needs no
 * permission for it, as for closeTerminal.
 *
 * Issue 912: setHeaderColor is the window's own color for a repository's or
 * group's header, taken only as one target and one color (./action-params.ts).
 * Over the phone it carries both in one request, as a record.
 *
 * Issue 821: readIssueTrackers, listIssues, searchIssues, listBranches, and
 * openWorktree are the window's own calls for its New worktree dialog, taken
 * only in the shapes of ./action-params.ts: one list of issues (see issue 919
 * below), one search text, a repository's branches, and opening one branch with
 * no base or issue. An issue worktree is the existing newWorktree request with the
 * name `github:42`, and since issue 1469 the branch its name field holds; it assigns and moves nothing, as the dialog does not.
 *
 * Issue 820: rebaseWorktree takes any base the window's Onto field can send,
 * and newWorktree any the window's Start from can: text that is not blank, or
 * null for Timber's choice. No method is new.
 *
 * Issue 822 (the file browser): listWorktreeFolder, listWorktreeFiles,
 * readWorktreeFile, and readImageFile are the window's own reads, taken only in
 * the shapes of ./files-params.ts: always a worktree and a path inside it, so a
 * phone never reads another file of the disk (readImageFile, asked without a
 * worktree, reads any complete path). readShowIgnoredFiles answers the Show
 * ignored files setting alone. The window's other file calls (readFileOutside,
 * writeWorktreeFile, createWorktreeFile) are not here.
 *
 * Issue 915 (text search on the phone): searchWorktreeText is the window's own
 * read of the text of a listed worktree's files, taken only in the shape of
 * readTextSearchParams (./files-params.ts). It reads only, and runs on its own
 * search instance so a phone never stops the window's search
 * (src/bun/phone-handlers.ts).
 *
 * Issue 1093 (the Orchestration board): readShowOrchestration answers that
 * one setting alone. readDispatches is the window's own read of a listed
 * repository's queue, limit, and workers, without its failures, and only
 * while Orchestration is on (src/bun/phone-handlers.ts). Both only read.
 *
 * Issue 1094 (dispatch from the phone): dispatchIssues and changeDispatchQueue
 * are the window's own Dispatch and its one queue, taken only in the shapes of
 * ./dispatch-params.ts: names of issues, workflows, agents, models, and effort
 * levels, the limit, and a digest of what the phone showed, never a command,
 * and for the queue only Start now and Remove. Both are
 * refused while Orchestration is off, and dispatchIssues for an issue that
 * listIssues did not answer to a phone, an agent the desktop does not offer, or
 * a command that is not what the phone showed (src/bun/phone-dispatch.ts), which asks again right before it dispatches
 * whether Orchestration is on and the phone is still paired.
 *
 * Issue 1237 (model, effort, and crew on the phone): readDispatchAgents
 * answers each saved agent's name, command, and whether it was found, so the
 * phone shows what starts before it runs, and only while Orchestration is on
 * (src/bun/phone-handlers.ts). A command can hold tokens: it is never logged or
 * kept. listArenaModels is the window's own read of a tool's models, for a
 * repository in the list.
 *
 * Issue 1236 (answering on the board): readCrewQuestions is the window's list
 * of `timber crew ask` questions, and answerCrewQuestion its answer, taken
 * only as a session, a question's id, and words (./crew-params.ts). A phone
 * never says who answers. While Orchestration is off the read is empty and the
 * answer is refused (src/bun/phone-handlers.ts). Neither needs a permission:
 * a paired phone may type into a session already.
 *
 * Issue 1243 (the orchestrator and its plan): readOrchestrator answers what
 * the phone cannot know of starting one: whether it sleeps, and the agent and
 * command that would start. planWithOrchestrator is the window's own Plan box
 * to a running one, and openTerminal with `orchestrator` starts one with a
 * plan, only as the phone showed its agent and command. readCrewPlan,
 * decideCrewPlan, decideCrewTask, and pauseCrew are the window's own plan
 * card, taken only in the shapes of ./crew-params.ts. An approval that creates
 * an issue needs the `issues` permission, and clearing one none (issue 1560). All
 * of them answer nothing, or refuse, while Orchestration is off, and a plan's
 * ticked issues must be in a list the phone read (src/bun/phone-crew.ts).
 *
 * Issue 1554 (merging when ready): changeCrewMerge is the plan card's tick and a
 * worker card's "Do not merge this one" (./crew-params.ts), refused while
 * Orchestration is off. No `timber crew` command reaches it.
 *
 * Issue 1529 (waiting messages): readFollowUps is the window's own list of the
 * messages that wait for a listed repository's workers, and changeFollowUp its
 * Send and Remove alone (./crew-params.ts), so a phone writes and edits none.
 * While Orchestration is off the read answers nothing and the change is refused
 * (src/bun/phone-handlers.ts).
 *
 * Issue 1549 (Mass-merge): readLandingLook answers its switch and its colors alone.
 * readLanding, readLandingMerge, planLanding, suggestLandingCheck,
 * startLanding, changeLanding, and approveLanding are the window's own, taken
 * only in the shapes of ./landing-params.ts, and only while Landing is on and
 * for a repository in the list (src/bun/phone-landing.ts). All but the two
 * reads of a landing need the `landings` permission, Stop included.
 *
 * Issue 818 (commit history): readCommitHistory, readCommitFiles, and
 * readCommitFileDiff are the window's own reads (issue 836), taken only in the
 * shapes of ./history-params.ts: the history of a listed worktree's HEAD, and
 * a commit by its full hash, never a ref, a range, or a revision expression.
 * They run on an instance of their own, so a phone never stops the window's
 * graph, and write nothing.
 *
 * Issue 823 (editing): readFileStamp says whether an open file changed, for a
 * listed worktree only. startFileSave, fileSavePart, and finishFileSave save
 * one edited file (see ./file-saves.ts); the bridge answers those three, each
 * with the `edit` permission, so it refuses them until Settings, Phone allows
 * editing files.
 *
 * Issue 464 (the Workspace list as the sidebar): readPullRequests,
 * fetchStatuses, and listRepositoryGroups are the window's own reads, and
 * fetchNow is its own Fetch now. fetchNow writes: a fetch moves
 * remote-tracking refs.
 *
 * Issue 819 (the Pull request tab): readPullRequestComments is the
 * window's own read of a worktree's pull request comments, for a repository
 * and worktree that are listed (see ./changes-params.ts). It runs Timber over
 * the network, so it is a read that may wait as long as a Changes read.
 * readIssue (a worktree's linked issue, by the same request) and
 * readIssueDetails (one issue's description and comments, by tracker and key)
 * are the window's own reads too, for the same tab; a phone reads
 * only an issue that a listed worktree links to, or that listIssues answered
 * (src/bun/phone-handlers.ts).
 *
 * Issue 1520 (the Review tab): readReview, decideReview, syncReview,
 * readReviewRound, and readReviewShot are the window's own calls, run in the
 * window's turns (src/bun/review-artifacts.ts), and reviewSeen is its own
 * message that a round was shown, which clears the row's mark on both. Taken
 * only in the shapes of ./review-params.ts. A decision is saved and pushed by
 * Timber under the account signed in on the desktop. No permission: as for a
 * commit and a push, a paired phone may.
 *
 * Issue 1521 (sending a review's decisions to an agent): readReviewSend and
 * sendReviewDecisions, over ../review-send.ts. A phone sends no text: it
 * names the review, a running agent or none, and a digest of the message it
 * showed, and the desktop builds that message again. No permission.
 *
 * Issue 817 (merge conflicts): resolveConflict and finishOperation are the
 * window's own writes, each with a `permission`: the bridge refuses it until
 * Settings, Phone allows it. readPermissions answers what is allowed, so the
 * page offers only that.
 *
 * Issue 918 (workflows): listWorkflows is the window's own read, for a
 * repository in the list. A workflow's agent command is answered whole, since
 * the phone shows it before it runs, and its arguments can hold tokens: it is
 * never logged or kept. The agent for a workflow that sets none is
 * readChopOptions' `newAgent` (issue 916).
 * newWorktree, openWorktree, and openTerminal take a workflow by name; its
 * agent's command always comes from Timber on the desktop, and starts only
 * while it is the one the phone says it showed.
 *
 * Issue 919 (the issues board): listIssues takes the board's four lists, and
 * with the open issues one label. readMoveSupport and readIssueStatuses are
 * the window's own reads for the board's columns and its Move to menu.
 * updateIssue is the window's own write, taken as a change of status, and
 * since issue 1166 as a comment or an assignee: never a label or a field.
 * readIssueStatuses and updateIssue answer only for an issue that listIssues
 * answered (src/bun/phone-issues.ts).
 *
 * Issue 1166 (making, commenting on, and assigning issues): createIssue and
 * listIssuePeople are the window's own calls, and updateIssue takes a comment
 * or an assignee, only in the shapes of ./issue-params.ts. All need the
 * `issues` permission; a move still needs none. A new issue takes a title and
 * a description, and of the other parts only that the person has it and that
 * it goes in the current sprint. A create and a comment each carry an
 * `attempt`, which the page adds past the Engine's own arguments (`attempts`),
 * and the desktop runs an attempt once. readIssueAttempt, which the bridge
 * answers, says how one went after its answer was lost. It changes nothing.
 *
 * Issue 913 (moving in the Workspace list): reorderRepositories,
 * reorderWorktrees, placeRepository, and moveRepositoryGroup are the window's
 * own calls, taken only in the shapes of ./order-params.ts. They change the
 * app's saved list alone, never anything in a repository or its folder. A
 * phone may not make, rename, or delete a group.
 *
 * Issue 914 (add and remove repositories): listHostFolders, addRepositoryFolder,
 * and removeRepository, taken only in the shapes of ./repository-params.ts, each
 * with the `repositories` permission, so the bridge refuses them until Settings,
 * Phone allows it. The main process checks every path to list or add again
 * against the disk: the home folder and no higher, no hidden folder, no link
 * that leads out. The window's own addRepository (a native
 * picker) is not here. removeRepository only forgets an entry of the list.
 *
 * Issue 920 (arenas): listArenas, inspectArena, and listSleepingAgents are the
 * window's own reads, the first two for a repository in the list, and
 * pickArena is the window's own Keep, run by the window itself, so the
 * winner's sessions sleep, move, and start again as they do there. The
 * window's other arena calls (newArena and the presets) are not here, and
 * openTerminal takes no attempt from a phone.
 *
 * Issue 1324 (racing from the phone): listArenaTools is the window's own read,
 * for a repository in the list, and dispatchIssues takes an issue's racers
 * (./dispatch-params.ts). The arena is made by the desktop's own Dispatch.
 *
 * Issue 1164 (waking a sleeping session): listSleepingSessions and
 * wakeSession, taken only in the shapes of ./wake-params.ts. A phone names a sleeping session by its place and by the
 * key it was listed with, and the main process builds the request the
 * window's Start sends (../session-wakes.ts). openTerminal still refuses
 * `resume` and `restore` from a phone. Issue 1221 took away their permission
 * and added listSleepingWorktrees.
 *
 * Issue 829: speechStatus is the window's own read. startClip, clipPart,
 * finishClip, and dropClip carry one recording to the desktop's speech to text
 * and its words back (./clips.ts). They write nothing on the desktop's disk;
 * they are writes only so that none is shared or answered unencrypted.
 *
 * Issue 917 (bots): readBotOverview answers the rows of the window's Bots view
 * (../bot-overview.ts), which hold no file, instruction, digest, or token, and
 * setBotEnabled turns on only a bot the person approved on the desktop. The
 * window's other bot and Slack calls (listBots, approveBot, newBot, the
 * slack* calls) are not here.
 *
 * Issue 1188 (problem reports): sendProblemReport saves what the page saw as
 * a file beside the settings, once for its id, with a screenshot the phone
 * uploaded as it uploads a file (./reports.ts). Nothing is run or typed.
 *
 * Issue 458 (Done and Discard): previewDone and applyDone are the window's own
 * Done, in its two steps, and discardFiles its own Discard, each with the
 * `removal` permission. previewDone takes a repository, a worktree's path, and
 * the keep-branch and keep-ignored choices, with Timber's own base and the
 * review kept or left to Timber's own rule (./done-params.ts); applyDone
 * takes the id of a preview it was handed; discardFiles takes the request of stageFiles, with `shown`.
 * previewDone changes nothing but is marked as a write on purpose: the bridge
 * shares equal reads in flight, which would give two callers one single-use
 * preview.
 *
 * Issue 1346 (Clean up merged in the background): startRemovals takes the
 * ticked worktrees of one repository, each with a preview handed to a phone,
 * and needs `removal`; the desktop removes them one at a time
 * (src/bun/removals.ts). readRemovals answers what waits or runs, and how this
 * phone's own runs ended; dismissRemovals forgets one of those ends.
 */
const none = (): { ok: true; value: undefined } => ({ ok: true, value: undefined });
/** Runs a reader that throws on a shape it does not take, keeping its message as the reason. */
function checked<T>(read: (params: unknown) => T, params: unknown): { ok: true; value: T } | { ok: false; reason: string } {
	try {
		return { ok: true, value: read(params) };
	} catch (error) {
		return { ok: false, reason: error instanceof Error ? error.message : String(error) };
	}
}
const path = (params: unknown): { ok: true; value: string } | { ok: false } =>
	typeof params === "string" && params !== "" ? { ok: true, value: params } : { ok: false };

/**
 * The most a phone may type into a terminal in one request, in UTF-16 code units. Typed text is well inside a
 * message once sealed; text of control characters alone, which JSON writes 6 bytes each, can pass MAX_MESSAGE_BYTES,
 * and then the bridge closes the socket rather than answer. The page's field holds half of it.
 */
export const MAX_TYPED_LENGTH = 8192;

/** A terminal session's id: what the terminal calls take. */
const sessionId = (params: unknown): { ok: true; value: string } | { ok: false } => path(params);

/** A phone's answer to whether it shows a session: the counter it was asked with, and whether it does. Anything else is refused. */
function shownAnswer(params: unknown): { ok: true; value: { ask: number; shown: boolean } } | { ok: false } {
	const { ask, shown } = (typeof params === "object" && params !== null ? params : {}) as { ask?: unknown; shown?: unknown };
	if (typeof ask !== "number" || !Number.isSafeInteger(ask) || ask < 0 || typeof shown !== "boolean") return { ok: false };
	return { ok: true, value: { ask, shown } };
}

/** What a phone types into a session: its id and the text, at most MAX_TYPED_LENGTH, never empty. */
function typed(params: unknown): { ok: true; value: { id: string; data: string } } | { ok: false; reason?: string } {
	const { id, data } = (typeof params === "object" && params !== null ? params : {}) as { id?: unknown; data?: unknown };
	if (typeof id !== "string" || id === "" || typeof data !== "string" || data === "") return { ok: false };
	if (data.length > MAX_TYPED_LENGTH) return { ok: false, reason: `A phone types at most ${MAX_TYPED_LENGTH} characters at once.` };
	return { ok: true, value: { id, data } };
}

/**
 * How long the page waits for an answer, by class: `answer` the short wait (15 seconds), `read` as long as a
 * Changes read (60 seconds), and `write` as long as a Pull may take (25 minutes), each counted from when the
 * request is sent, which for a read is when its turn comes. A `write` that got no answer
 * says it may still have run on the desktop (`writeUnknown` in src/phone/socket-engine.ts); the others say only
 * that no answer came.
 */
type PhoneWait = "answer" | "read" | "write";

interface PhoneMethodBase {
	wait: PhoneWait;
	waitMs?: number;
	args?: readonly string[];
	permission?: PhonePermission;
	/** The permission a request needs by its params, once they were read. */
	permissionOf?: (params: unknown) => PhonePermission | null;
	/** The page may send an `attempt` after the arguments, which the desktop runs once. */
	attempts?: true;
	params: (params: unknown) => { ok: true; value: unknown } | { ok: false; reason?: string };
}

/** One method of the table. Only an engine write may set `asksAgain`, so a read never bypasses its limits and a socket call never ignores it. See PHONE_METHODS. */
export type PhoneMethodEntry = PhoneMethodBase & (
	| { kind: "engine"; writes: true; asksAgain?: true | "paired" }
	| { kind: "engine"; writes: false; asksAgain?: never }
	| { kind: "hello" | "socket"; writes: boolean; asksAgain?: never }
);

/** How many arguments an Engine request takes, the optional ones counted. */
type ArgumentCount<Name extends EngineRequestName> = Required<Parameters<Engine[Name]>>["length"];

/**
 * An Engine request of more than one argument names each in `args`, as many names as it takes; one of one may name
 * its argument, and one of none names nothing.
 */
type ArgumentNames = {
	[Name in EngineRequestName]?: PhoneMethodEntry & (ArgumentCount<Name> extends 0 ? { args?: never } : ArgumentCount<Name> extends 1 ? { args?: { readonly length: 1 } } : { args: { readonly length: ArgumentCount<Name> } });
};

export const PHONE_METHODS = {
	// Hello is its own sealed frame before any request (src/shared/phone/offer.ts); as a request it is always refused.
	hello: { kind: "hello", writes: false, wait: "answer", params: (): { ok: false } => ({ ok: false }) },
	listRepositories: { kind: "engine", writes: false, wait: "answer", params: none },
	listTerminals: { kind: "engine", writes: false, wait: "answer", params: none },
	listSidebarTags: { kind: "engine", writes: false, wait: "answer", params: none },
	listTags: { kind: "engine", writes: false, wait: "answer", params: none },
	loadRepository: { kind: "engine", writes: false, wait: "answer", params: path },
	readFileChanges: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readChangesParams, params) },
	readFileDiff: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readDiffParams, params) },
	// Issue 1528: one side of a changed picture, capped like readImageFile's (src/bun/phone-handlers.ts).
	readFileImage: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readFileImageParams, params) },
	readChangedFile: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readDiffParams, params) },
	// Issue 818: the commits of a worktree's branch, the files of one, and one file's diff in it (./history-params.ts).
	readCommitHistory: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readCommitHistoryParams, params) },
	readCommitFiles: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readCommitFilesParams, params) },
	readCommitFileDiff: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readCommitFileDiffParams, params) },
	readCommitImage: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readCommitImageParams, params) },
	// Issue 450: a session's scrollback, typing into it, and following its output.
	readTerminal: { kind: "engine", writes: false, wait: "answer", params: sessionId },
	writeTerminal: { kind: "engine", writes: true, wait: "answer", params: typed },
	// Issue 1163: the one digit that answers the question an agent waits on, as the phone showed it (./answer-params.ts).
	answerTerminal: { kind: "engine", writes: true, wait: "answer", params: (params: unknown) => checked(readAnswerTerminalParams, params) },
	subscribeTerminal: { kind: "socket", writes: false, wait: "answer", params: sessionId },
	unsubscribeTerminal: { kind: "socket", writes: false, wait: "answer", params: sessionId },
	// Issue 1165: whether a session the phone follows hides what is typed, as for a password, so the phone keeps nothing of it.
	readHiddenInput: { kind: "socket", writes: false, wait: "answer", params: sessionId },
	// Issue 826: whether the phone shows a session, answered when the desktop asks before it pushes.
	answerShown: { kind: "socket", writes: false, wait: "answer", params: shownAnswer },
	// Issue 827: the phone shows this session, so its notification goes from the desktop and from every phone.
	seeTerminal: { kind: "socket", writes: true, wait: "answer", params: sessionId },
	// Issue 454: the Pull setting, staging, committing, and Pull and Push.
	readPullSetting: { kind: "engine", writes: false, wait: "answer", params: none },
	stageFiles: { kind: "engine", writes: true, wait: "write", params: (params: unknown) => checked(readIndexWriteParams, params) },
	unstageFiles: { kind: "engine", writes: true, wait: "write", params: (params: unknown) => checked(readIndexWriteParams, params) },
	commitStaged: { kind: "engine", writes: true, wait: "write", params: (params: unknown) => checked(readCommitParams, params) },
	runSyncAction: { kind: "engine", writes: true, wait: "write", params: (params: unknown) => checked(readSyncParams, params) },
	// Issue 817: a conflict resolved with one side, and Continue and Abort. Refused until Settings, Phone allows them.
	readPermissions: { kind: "socket", writes: false, wait: "answer", params: none },
	resolveConflict: { kind: "engine", writes: true, wait: "write", permission: "conflicts", params: (params: unknown) => checked(readResolveParams, params) },
	finishOperation: { kind: "engine", writes: true, wait: "write", permission: "conflicts", params: (params: unknown) => checked(readFinishParams, params) },
	// Issue 455: the Actions of a worktree.
	listStartableAgents: { kind: "engine", writes: false, wait: "answer", params: none },
	// Issue 1237: the saved agents with their commands, and a tool's models, for the Dispatch screen.
	readDispatchAgents: { kind: "engine", writes: false, wait: "answer", params: none },
	// Issue 1324: the tools Timber's arenas run, which the Dispatch screen judges a race's agents against.
	listArenaTools: { kind: "engine", writes: false, wait: "read", waitMs: 60_000, params: (params: unknown) => checked(readRepositoryParam, params) },
	listArenaModels: { kind: "engine", writes: false, wait: "read", waitMs: 60_000, params: (params: unknown) => checked(readArenaModelsParams, params) },
	// Issue 950: what the start sheet offers, by name only: the found agents with their registry id for the icon, and the saved multiplexers.
	listSessionStarts: { kind: "engine", writes: false, wait: "answer", params: none },
	readSetupWait: { kind: "engine", writes: false, wait: "answer", params: (params: unknown) => checked(readRepositoryParam, params) },
	readHeadSubject: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readHeadSubjectParams, params) },
	newWorktree: { kind: "engine", writes: true, wait: "write", params: (params: unknown) => checked(readNewWorktreeParams, params) },
	// A tag is a quick save, and its sheet cannot be closed while it waits: 15 seconds, not as long as a commit.
	setWorktreeTag: { kind: "engine", writes: true, wait: "write", waitMs: 15_000, params: (params: unknown) => checked(readWorktreeTagParams, params) },
	// Issue 912: a color for a repository's or group's header, as the sidebar's color menu sets it. The request is the target and the color together.
	// A color waits 15 seconds, as a tag does.
	setHeaderColor: { kind: "engine", writes: true, wait: "write", waitMs: 15_000, args: ["target", "color"], params: (params: unknown) => checked(readHeaderColorParams, params) },
	openTerminal: { kind: "engine", writes: true, wait: "write", asksAgain: "paired", params: (params: unknown) => checked(readOpenTerminalParams, params) },
	// Issue 813: close a session, as the window's x does. An id that is gone closes nothing.
	// A close takes about 2 seconds, so it waits 15, not a Pull's; no answer says it may have run.
	closeTerminal: { kind: "engine", writes: true, wait: "write", waitMs: 15_000, params: sessionId },
	// Issue 1493: another name for a session, as the window's Rename gives it. Saved at once, so it waits 15 seconds, as a close does.
	renameTerminal: { kind: "engine", writes: true, wait: "write", waitMs: 15_000, args: ["id", "name"], params: (params: unknown) => checked(readRenameTerminalParams, params) },
	// Issue 1164. A phone needs no permission for either (issue 1221): it can start agents and type already.
	listSleepingSessions: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readSleepingSessionsParams, params) },
	// Issue 1221: the worktrees where any session sleeps, for the Workspace list. Counts and snoozes only.
	listSleepingWorktrees: { kind: "engine", writes: false, wait: "answer", params: none },
	wakeSession: { kind: "engine", writes: true, wait: "write", waitMs: 60_000, asksAgain: "paired", params: (params: unknown) => checked(readWakeSessionParams, params) },
	rebaseWorktree: { kind: "engine", writes: true, wait: "write", params: (params: unknown) => checked(readRebaseParams, params) },
	createPullRequest: { kind: "engine", writes: true, wait: "write", params: (params: unknown) => checked(readPullRequestParams, params) },
	// Issue 458: Done (a preview, then the removal it described) and Discard.
	// A preview waits 60 seconds, as the window's does (the main process stops a stuck one after 30). An apply runs scripts before deletion, so it waits as long as a Pull.
	previewDone: { kind: "engine", writes: true, wait: "write", waitMs: 60_000, permission: "removal", params: (params: unknown) => checked(readDonePreviewParams, params) },
	applyDone: { kind: "engine", writes: true, wait: "write", permission: "removal", asksAgain: true, params: (params: unknown) => checked(readDoneApplyParams, params) },
	discardFiles: { kind: "engine", writes: true, wait: "write", permission: "removal", asksAgain: true, params: (params: unknown) => checked(readIndexWriteParams, params) },
	// Issue 1346: Clean up merged, queued on the desktop. The bridge answers these, since each run belongs to the phone that started it.
	startRemovals: { kind: "socket", writes: true, wait: "write", waitMs: 15_000, permission: "removal", params: (params: unknown) => checked(readStartRemovalsParams, params) },
	readRemovals: { kind: "socket", writes: false, wait: "answer", params: none },
	dismissRemovals: { kind: "socket", writes: true, wait: "answer", params: path },
	// Issue 821: a new worktree from an issue (the trackers and issues the window's New worktree dialog reads) or from an existing branch.
	readIssueTrackers: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readRepositoryParam, params) },
	listIssues: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readIssueListParams, params) },
	searchIssues: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readIssueSearchParams, params) },
	// Issue 919: the issues board's columns, where its issues can move, and moving one.
	readMoveSupport: { kind: "engine", writes: false, wait: "read", args: ["repository", "tracker"], params: (params: unknown) => checked(readMoveSupportParams, params) },
	readIssueStatuses: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readIssueDetailsParams, params) },
	// Issue 1166: also a comment and an assignee, which need the `issues` permission. A write that waited stops when its phone was removed.
	updateIssue: { kind: "engine", writes: true, wait: "write", args: ["repository", "key", "update"], attempts: true, asksAgain: "paired", permissionOf: issueUpdatePermission, params: (params: unknown) => checked(readIssueUpdateParams, params) },
	// Issue 1166: making an issue, who one can be assigned to, and how a create or a comment went whose answer was lost.
	createIssue: { kind: "engine", writes: true, wait: "write", waitMs: ISSUE_CREATE_WAIT_MS, permission: "issues", args: ["repository", "request"], attempts: true, asksAgain: "paired", params: (params: unknown) => checked(readIssueCreateParams, params) },
	listIssuePeople: { kind: "engine", writes: false, wait: "read", permission: "issues", params: (params: unknown) => checked(readIssuePeopleParams, params) },
	readIssueAttempt: { kind: "socket", writes: false, wait: "read", waitMs: ISSUE_CREATE_WAIT_MS, params: (params: unknown) => checked(readIssueAttemptParams, params) },
	listBranches: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readRepositoryParam, params) },
	openWorktree: { kind: "engine", writes: true, wait: "write", params: (params: unknown) => checked(readOpenWorktreeParams, params) },
	// Issue 464: the pull requests, the fetch status, and the groups of the repositories, and Fetch now.
	readPullRequests: { kind: "engine", writes: false, wait: "read", params: path },
	fetchStatuses: { kind: "engine", writes: false, wait: "answer", params: none },
	listRepositoryGroups: { kind: "engine", writes: false, wait: "answer", params: none },
	fetchNow: { kind: "engine", writes: true, wait: "write", params: path },
	// Issue 913: the order of the repositories and worktrees, a repository's group, and the place of a group (./order-params.ts).
	// A move only writes the app's settings: it waits 30 seconds, not a Pull's, and says it may have gone when it hears nothing.
	reorderRepositories: { kind: "engine", writes: true, wait: "write", waitMs: 30_000, args: ["order"], params: (params: unknown) => checked(readRepositoryOrderParams, params) },
	reorderWorktrees: { kind: "engine", writes: true, wait: "write", waitMs: 30_000, args: ["repository", "order"], params: (params: unknown) => checked(readWorktreeOrderParams, params) },
	placeRepository: { kind: "engine", writes: true, wait: "write", waitMs: 30_000, args: ["path", "group", "order"], params: (params: unknown) => checked(readPlaceRepositoryParams, params) },
	moveRepositoryGroup: { kind: "engine", writes: true, wait: "write", waitMs: 30_000, args: ["id", "parent", "before"], params: (params: unknown) => checked(readMoveGroupParams, params) },
	// Issue 819: the comments on a worktree's pull request, its linked issue, and that issue's description and comments.
	readPullRequestComments: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readWorktreeRequestParams, params) },
	readIssue: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readWorktreeRequestParams, params) },
	readIssueDetails: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readIssueDetailsParams, params) },
	// Issue 1520: a branch's review, the person's decisions, a sync, and the round seen (./review-params.ts).
	readReview: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readWorktreeRequestParams, params) },
	readReviewRound: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readReviewRoundParams, params) },
	readReviewShot: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readReviewShotParams, params) },
	decideReview: { kind: "engine", writes: true, wait: "write", asksAgain: "paired", params: (params: unknown) => checked(readDecideReviewParams, params) },
	syncReview: { kind: "engine", writes: true, wait: "write", asksAgain: "paired", params: (params: unknown) => checked(readWorktreeRequestParams, params) },
	// Issue 1521: the review's decisions message, and sending it to an agent. The read alone may take 30 seconds.
	readReviewSend: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readWorktreeRequestParams, params) },
	sendReviewDecisions: { kind: "engine", writes: true, wait: "write", waitMs: 60_000, asksAgain: "paired", params: (params: unknown) => checked(readSendDecisionsParams, params) },
	reviewSeen: { kind: "engine", writes: true, wait: "answer", params: (params: unknown) => checked(readReviewSeenParams, params) },
	// Issue 914: browse the folders of the desktop's home folder, add a repository found there, and forget one.
	listHostFolders: { kind: "engine", writes: false, wait: "read", permission: "repositories", params: (params: unknown) => checked(readHostFoldersParams, params) },
	addRepositoryFolder: { kind: "engine", writes: true, wait: "write", permission: "repositories", asksAgain: true, params: (params: unknown) => checked(readAddFolderParams, params) },
	removeRepository: { kind: "engine", writes: true, wait: "write", permission: "repositories", asksAgain: true, params: (params: unknown) => checked(readRemovePathParams, params) },
	// Issue 822: the file browser. Reads only; each request names a listed worktree and a path inside it (./files-params.ts).
	listWorktreeFolder: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readFolderParams, params) },
	listWorktreeFiles: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readFileListParams, params) },
	readWorktreeFile: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readFileParams, params) },
	readImageFile: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readFileParams, params) },
	// Issue 823: what an open file is now, and saving an edited one in parts.
	readFileStamp: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readFileParams, params) },
	startFileSave: { kind: "socket", writes: true, wait: "answer", permission: "edit", params: (params: unknown) => checked(readFileSaveStartParams, params) },
	fileSavePart: { kind: "socket", writes: true, wait: "answer", permission: "edit", params: (params: unknown) => checked(readFileSavePartParams, params) },
	// A save's parts change nothing on the desktop's disk; only the finish writes the file, so only it says it may still have run, after 60 seconds.
	finishFileSave: { kind: "socket", writes: true, wait: "write", waitMs: 60_000, permission: "edit", params: path },
	readShowIgnoredFiles: { kind: "engine", writes: false, wait: "answer", params: none },
	// Issue 915: the text of the files, found by `git grep` in a listed worktree; the query is checked here (./files-params.ts).
	searchWorktreeText: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readTextSearchParams, params) },
	// Issue 918: a repository's named workflows.
	listWorkflows: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readRepositoryParam, params) },
	// Issue 920: the arenas of a repository, the comparison of one's attempts, the worktrees where an agent sleeps, and Keep (./arena-params.ts).
	listArenas: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readRepositoryParam, params) },
	inspectArena: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readInspectArenaParams, params) },
	listSleepingAgents: { kind: "engine", writes: false, wait: "answer", params: none },
	pickArena: { kind: "engine", writes: true, wait: "write", asksAgain: true, params: (params: unknown) => checked(readPickArenaParams, params) },
	// Issue 1093: the Orchestration board's reads: whether it is on at the desktop, and where Dispatch stands in a listed repository.
	readShowOrchestration: { kind: "engine", writes: false, wait: "answer", params: none },
	// Issue 1190: the color of a merged worktree's name, the one setting alone. A change of it arrives with `sidebarChanged`.
	readMergedName: { kind: "engine", writes: false, wait: "answer", params: none },
	// Issue 1193: the plan limits the window's readout shows, and its colors. It asks no vendor. agentUsage, which may, is not here.
	readPlanLimits: { kind: "engine", writes: false, wait: "answer", params: none },
	// Issue 1357: the phone's Refresh. The desktop reads the limits anew; what they are arrives with `planLimitsChanged`.
	refreshPlanLimits: { kind: "engine", writes: true, wait: "write", waitMs: 60_000, params: (params: unknown) => checked(readUsageRefreshParams, params) },
	// Issue 1357: one of an account's free resets, used by the desktop as the window's button does, for an account the phone is shown.
	// It waits as long as the window does. No `attempts`: an answer of "failed" must run again, under the same key (./usage-params.ts).
	useUsageReset: { kind: "engine", writes: true, wait: "write", waitMs: 60_000, params: (params: unknown) => checked(readUsageResetParams, params) },
	// Issue 1236: the questions agents wait on with `timber crew ask`, and the person's answer to one (./crew-params.ts). Answering needs no permission, as typing does not.
	readCrewQuestions: { kind: "engine", writes: false, wait: "answer", params: none },
	// An answer waits as a write does, so a lost one says it may have arrived, and not that nothing was sent.
	answerCrewQuestion: { kind: "engine", writes: true, wait: "write", waitMs: 15_000, params: (params: unknown) => checked(readCrewAnswerParams, params) },
	readDispatches: { kind: "engine", writes: false, wait: "answer", params: (params: unknown) => checked(readRepositoryParam, params) },
	// Issue 1243: the orchestrator and its plan. An approval creates the plan's new issues first, one at a time, so it waits long.
	readOrchestrator: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readRepositoryParam, params) },
	planWithOrchestrator: { kind: "engine", writes: true, wait: "write", waitMs: 60_000, asksAgain: "paired", params: (params: unknown) => checked(readPlanSessionParams, params) },
	readCrewPlan: { kind: "engine", writes: false, wait: "answer", params: (params: unknown) => checked(readRepositoryParam, params) },
	decideCrewPlan: { kind: "engine", writes: true, wait: "write", waitMs: 600_000, asksAgain: "paired", permissionOf: crewPlanPermission, params: (params: unknown) => checked(readCrewPlanDecisionParams, params) },
	decideCrewTask: { kind: "engine", writes: true, wait: "write", waitMs: 150_000, asksAgain: "paired", params: (params: unknown) => checked(readCrewTaskParams, params) },
	pauseCrew: { kind: "engine", writes: true, wait: "write", waitMs: 30_000, params: (params: unknown) => checked(readCrewPauseParams, params) },
	changeCrewMerge: { kind: "engine", writes: true, wait: "write", waitMs: 30_000, asksAgain: "paired", params: (params: unknown) => checked(readCrewMergeParams, params) },
	// Issue 1529: the messages that wait for a listed repository's workers, and Send or Remove of one.
	readFollowUps: { kind: "engine", writes: false, wait: "answer", params: (params: unknown) => checked(readRepositoryParam, params) },
	changeFollowUp: { kind: "engine", writes: true, wait: "write", waitMs: 30_000, params: (params: unknown) => checked(readFollowUpParams, params) },
	// Issue 1094: dispatching issues, and Start now and Remove on a queued one (./dispatch-params.ts).
	// Both answer once the queue is saved, and the desktop works on: a dispatch reads the trackers and workflows first, so it waits 60 seconds, and a change 30.
	dispatchIssues: { kind: "engine", writes: true, wait: "write", waitMs: 60_000, asksAgain: "paired", params: (params: unknown) => checked(readDispatchParams, params) },
	changeDispatchQueue: { kind: "engine", writes: true, wait: "write", waitMs: 30_000, params: (params: unknown) => checked(readQueueChangeParams, params) },
	// Issue 1549: Landing (./landing-params.ts). Every write needs the `landings` permission, and each request is asked of the settings and the list again (src/bun/phone-landing.ts).
	// A start answers once the landing is saved and works on; `continue` and `again` ask the remote where main is first (up to 60 seconds).
	// An approval waits for that and for Timber to push and open the pull request, so it keeps a write's own wait.
	readLandingLook: { kind: "engine", writes: false, wait: "answer", params: none },
	readLanding: { kind: "engine", writes: false, wait: "answer", params: (params: unknown) => checked(readRepositoryParam, params) },
	readLandingMerge: { kind: "engine", writes: false, wait: "read", params: (params: unknown) => checked(readLandingMergeParams, params) },
	planLanding: { kind: "engine", writes: false, wait: "read", waitMs: 150_000, permission: "landings", params: (params: unknown) => checked(readLandingPlanParams, params) },
	suggestLandingCheck: { kind: "engine", writes: false, wait: "read", permission: "landings", params: (params: unknown) => checked(readRepositoryParam, params) },
	startLanding: { kind: "engine", writes: true, wait: "write", waitMs: 60_000, permission: "landings", asksAgain: "paired", params: (params: unknown) => checked(readLandingStartParams, params) },
	changeLanding: { kind: "engine", writes: true, wait: "write", waitMs: 150_000, permission: "landings", asksAgain: "paired", params: (params: unknown) => checked(readLandingChangeParams, params) },
	approveLanding: { kind: "engine", writes: true, wait: "write", permission: "landings", asksAgain: true, params: (params: unknown) => checked(readLandingApproveParams, params) },
	// Issue 917: a repository's bots as the window shows them, and a bot's switch.
	readBotOverview: { kind: "engine", writes: false, wait: "answer", params: (params: unknown) => checked(readRepositoryParam, params) },
	setBotEnabled: { kind: "engine", writes: true, wait: "write", args: ["repository", "name", "on"], asksAgain: true, params: (params: unknown) => checked(readBotSwitchParams, params) },
	// Issue 460: this phone's web push. The bridge answers both itself, since they are about the phone that asks.
	readPush: { kind: "socket", writes: false, wait: "answer", params: none },
	setPush: { kind: "socket", writes: true, wait: "write", params: (params: unknown) => checked(readPushParams, params) },
	// Issue 866: files attached on the phone. The bridge answers them, since each belongs to the phone that sent it.
	startUpload: { kind: "socket", writes: true, wait: "answer", params: (params: unknown) => checked(readUploadStartParams, params) },
	uploadPart: { kind: "socket", writes: true, wait: "answer", params: (params: unknown) => checked(readUploadPartParams, params) },
	dropUpload: { kind: "socket", writes: true, wait: "answer", params: path },
	// Typing a message with files only types: it waits 30 seconds, not a Pull's, and says it may have gone when it hears nothing.
	sendUploads: { kind: "socket", writes: true, wait: "write", waitMs: 30_000, params: (params: unknown) => checked(readUploadSendParams, params) },
	// Issue 829: whether the desktop can turn speech into words, and a clip recorded on the phone, in parts. The bridge
	// answers the clip's calls, since each belongs to the connection that sent it. A lost answer changed nothing.
	speechStatus: { kind: "engine", writes: false, wait: "answer", params: none },
	startClip: { kind: "socket", writes: true, wait: "answer", params: (params: unknown) => checked(readClipStartParams, params) },
	clipPart: { kind: "socket", writes: true, wait: "answer", params: (params: unknown) => checked(readClipPartParams, params) },
	finishClip: { kind: "socket", writes: true, wait: "answer", waitMs: FINISH_CLIP_WAIT_MS, params: path },
	dropClip: { kind: "socket", writes: true, wait: "answer", params: path },
	// Issue 867: the worktree this phone shows, so the desktop tells it of edits there. Null stops. The bridge answers it itself, per connection.
	watchWorktree: { kind: "socket", writes: false, wait: "answer", params: (params: unknown) => checked(readWatchWorktreeParams, params) },
	// Issue 916: a repository's chops, what the settings say about them, and running one exactly as the phone showed it (./chop-params.ts).
	listChops: { kind: "engine", writes: false, wait: "answer", params: (params: unknown) => checked(readChopsParams, params) },
	readChopOptions: { kind: "engine", writes: false, wait: "answer", params: (params: unknown) => checked(readRepositoryParam, params) },
	runChop: { kind: "engine", writes: true, wait: "write", params: (params: unknown) => checked(readRunChopParams, params) },
	// Issue 1188: what this phone saw, for a problem report the desktop saves as a file. The bridge answers it, since it takes the phone's own upload as the screenshot.
	sendProblemReport: { kind: "socket", writes: true, wait: "write", waitMs: 30_000, params: (params: unknown) => checked(readProblemReportParams, params) },
	// Issue 860: a one-time code for this phone's home-screen app. The bridge makes it for the phone that asks.
	newAppCode: { kind: "socket", writes: true, wait: "answer", params: none },
} as const satisfies Record<string, PhoneMethodEntry> & ArgumentNames;

export type PhoneMethod = keyof typeof PHONE_METHODS;

/** The methods that are the desktop's own Engine calls, answered by the main process's handlers. */
export type PhoneEngineMethod = { [Method in PhoneMethod]: typeof PHONE_METHODS[Method]["kind"] extends "engine" ? Method : never }[PhoneMethod];

/** The methods the bridge answers itself, per connection. */
export type PhoneSocketMethod = { [Method in PhoneMethod]: typeof PHONE_METHODS[Method]["kind"] extends "socket" ? Method : never }[PhoneMethod];

/** The engine writes that wait for a turn behind other work, so they ask again right before they change anything. */
export type AsksAgain = { [Method in PhoneEngineMethod]: typeof PHONE_METHODS[Method] extends { asksAgain: true | "paired" } ? Method : never }[PhoneEngineMethod];

/** Whether `method` asks again right before it changes anything, derived from `PHONE_METHODS`. */
export const methodAsksAgain = (method: PhoneMethod): method is AsksAgain => {
	const entry = PHONE_METHODS[method];
	return "asksAgain" in entry && entry.asksAgain !== undefined;
};

/** What a method's request carries once its `params` took it. */
export type PhoneParams<Method extends PhoneMethod> = Extract<ReturnType<typeof PHONE_METHODS[Method]["params"]>, { ok: true }>["value"];

/** A terminal's size, as its pseudo terminal has it. Only the desktop sets it: the phone lays the rows out anew for itself. */
export interface PhoneTerminalSize {
	id: string;
	cols: number;
	rows: number;
}

/**
 * What subscribing to a terminal answers: the scrollback with the `seq` of its
 * last part and the pseudo terminal's size, then every later part as a
 * `terminalOutput` event. `graphemes` says that the desktop's terminals count
 * emoji as today's agents do (`Preferences.terminalGraphemes`, issue 1124), and
 * is left out while they do not. `gone` for a session that is not there, and
 * `unsupported` with the desktop's reason where terminals cannot run.
 */
export type TerminalSubscription =
	| { outcome: "subscribed"; data: string; seq: number; cols: number; rows: number; graphemes?: true }
	| { outcome: "gone" }
	| { outcome: "unsupported"; message: string };

/** How many terminals one phone may follow at once. Following the same one again does not count twice. */
export const MAX_SUBSCRIPTIONS = 4;

/**
 * The events the bridge passes on to every paired phone, beyond the ones the
 * window hears too (`PhoneEngineEventName` in ../engine-events.ts).
 */
interface PhoneOwnBroadcasts {
	/** A session's notification was taken back (issue 827): it was seen, or no longer needs the person. Every paired phone closes its own. */
	noticeCleared: { session: string };
	/** The saved agents changed in Settings. To every paired phone. */
	agentsChanged: Record<string, never>;
	/** The person's chops, their order, "Use chops", or a repository's default agent changed (issue 916). To every paired phone. */
	chopOptionsChanged: Record<string, never>;
	/** The worktrees where an agent sleeps changed (issue 920): what `listSleepingAgents` answers now. To every paired phone. */
	sleepingChanged: { worktrees: string[] };
	/** The sleeping sessions of some worktree changed (issue 1164): what `listSleepingSessions` answers. To every paired phone. */
	sleepingSessionsChanged: Record<string, never>;
	/** Orchestration was turned on or off in Settings (issue 1093): what `readShowOrchestration` answers now. To every paired phone. */
	orchestrationChanged: { shown: boolean };
	/** Mass-merge was turned on or off, or a color of it picked, in Settings (issue 1549): what `readLandingLook` answers now. To every paired phone. */
	landingLookChanged: LandingLook;
	/** Where Dispatch stands in a repository changed (issue 1093): the window's `dispatchesChanged` without its failures, as `readDispatches` answers a phone. To every paired phone. */
	dispatchesTold: DispatchState;
	/** The plan limits of the window's readout changed, or their colors (issue 1193): what `readPlanLimits` answers now. To every paired phone. */
	planLimitsChanged: PlanLimitsShown;
	/** The desktop's switch for notifying phones changed: what `readPush` answers as `enabled`. To every paired phone. */
	pushChanged: { enabled: boolean };
	/** What phones may do changed in Settings, Phone (issue 817): what `readPermissions` answers. To every paired phone. */
	permissionsChanged: PhonePermissions;
}

/**
 * The events the bridge sends only to the sockets concerned: a followed
 * terminal's output (with `reset` when the phone fell too far behind and gets a
 * fresh snapshot), its size, whether it shows a session (issue 826), and edits
 * of a worktree the phone watches (`watchWorktree`).
 */
interface PhoneDirectEvents {
	terminalOutput: TerminalOutput;
	terminalSize: PhoneTerminalSize;
	shownAsked: PhoneShownAsked;
	/** Files of the worktree this phone watches changed (see `watchWorktree`). Only to a phone that watches that worktree. */
	worktreeEdited: WatchedWorktree;
	/** What `readRemovals` answers now (issue 1346). Each phone gets its own, since the ends are its own. */
	removalsChanged: PhoneRemovals;
}

/** The events the map sends to phones too, with their wire payloads. */
type PhoneEngineEvents = { [Name in PhoneEngineEventName]: EngineEventWire<Name> };

/**
 * Every event the bridge passes on to a paired phone, by name, with what each
 * carries: the `EngineEvents` entries whose audience includes phones
 * (`terminalChanged`, `repositoryChanged`, `fetchChanged`, `sidebarChanged`,
 * `pullRequestsChanged`, `botsChanged`, `chopsChanged`, `crewQuestionsChanged`, `crewPlanChanged`, `landingChanged`), the phone-only
 * broadcasts (`noticeCleared`, `agentsChanged`, `chopOptionsChanged`,
 * `sleepingChanged`, `sleepingSessionsChanged`, `orchestrationChanged`, `landingLookChanged`, `dispatchesTold`, `planLimitsChanged`, `pushChanged`, `permissionsChanged`), and the per-socket
 * events (`terminalOutput`, `terminalSize`, `shownAsked`, `worktreeEdited`,
 * `removalsChanged`).
 */
export type PhoneEvents = PhoneEngineEvents & PhoneOwnBroadcasts & PhoneDirectEvents;

/** The desktop asking whether a phone shows a session: `ask` is the counter the answer carries back. */
export interface PhoneShownAsked {
	ask: number;
	id: string;
}

export type PhoneEventName = keyof PhoneEvents;

/** The events every paired phone gets, through the bridge's `send`. */
export type PhoneBroadcast = PhoneEngineEventName | keyof PhoneOwnBroadcasts;

/** The Engine's listeners for those events, which the phone page answers too (`terminalOutput` comes per socket instead of broadcast). */
export type PhoneEngineListener = EngineEventSubscriptionName<PhoneEngineEventName | "terminalOutput">;

/**
 * The calls the bridge answers itself, as the page sees them: following a
 * terminal, hearing its size, and saying whether it shows a session. They are not part of the desktop's Engine,
 * since the window has its own way to follow output.
 */
export interface PhoneTerminals {
	subscribeTerminal(id: string): Promise<TerminalSubscription>;
	/** Stop following a terminal. Nothing to wait for. */
	unsubscribeTerminal(id: string): void;
	/** Whether the program in a followed session hides what is typed now, as for a password (issue 1165). False where the desktop cannot tell. */
	readHiddenInput(id: string): Promise<boolean>;
	/** This phone shows the session (issue 827): the desktop takes its notification back, from every phone. Nothing to wait for. */
	seeTerminal(id: string): void;
	onTerminalSize(listener: (size: PhoneTerminalSize) => void): () => void;
	/** Something typed with `writeTerminal` may not have reached the session: the connection went, or the desktop refused it (issue 949). It is never typed again. */
	onTypingLost(listener: (id: string) => void): () => void;
	/** The desktop asks whether this phone shows a session, before it pushes. Answer with `answerShown`. */
	onShownAsked(listener: (asked: PhoneShownAsked) => void): () => void;
	/** Say whether this phone shows the session asked about. Nothing to wait for. */
	answerShown(ask: number, shown: boolean): void;
}

/**
 * This phone's web push (issue 460), answered by the bridge for the phone that asks: the desktop's VAPID key and
 * whether it notifies, and the subscription it keeps for this phone.
 */
export interface PhonePush {
	readPush(): Promise<PushState>;
	/** Keep this subscription for this phone, or with null stop its notifications. */
	setPush(subscription: PushSubscriptionData | null): Promise<void>;
	/** A session's notification was taken back (issue 827). Not an Engine listener, so it is part of this. */
	onNoticeCleared(listener: (session: string) => void): () => void;
}

/**
 * What changes on the desktop, heard by the phone as events (issue 867), and the one worktree it asks to hear edits of.
 * Reads remain for the first load and after a reconnect.
 */
export interface PhoneLive {
	/** The saved agents or multiplexers changed in Settings: read `listStartableAgents` or `listSessionStarts` again where a screen shows them. */
	onAgentsChanged(listener: () => void): () => void;
	/** What the settings say about chops changed (issue 916): read `listChops` and `readChopOptions` again where a screen shows them. */
	onChopOptionsChanged(listener: () => void): () => void;
	/** The worktrees where an agent sleeps changed (issue 920), by `Worktree.id`: what `listSleepingAgents` answers now. */
	onSleepingChanged(listener: (worktrees: string[]) => void): () => void;
	/** The sleeping sessions of some worktree changed (issue 1164): read `listSleepingSessions` again where a screen shows them. */
	onSleepingSessionsChanged(listener: () => void): () => void;
	/** Orchestration was turned on or off at the desktop (issue 1093): what `readShowOrchestration` answers now. */
	onOrchestrationChanged(listener: (shown: boolean) => void): () => void;
	/** Mass-merge was turned on or off, or a color of it picked, at the desktop (issue 1549): what `readLandingLook` answers now. */
	onLandingLookChanged(listener: (look: LandingLook) => void): () => void;
	/** Where Dispatch stands in a repository changed (issue 1093): what `readDispatches` answers now. */
	onDispatchesTold(listener: (state: DispatchState) => void): () => void;
	/** The plan limits or their colors changed at the desktop (issue 1193): what `readPlanLimits` answers now. */
	onPlanLimitsChanged(listener: (state: PlanLimitsShown) => void): () => void;
	/** The desktop's switch for notifying phones changed. `enabled` is what `readPush` answers as `enabled`. */
	onPushChanged(listener: (enabled: boolean) => void): () => void;
	/** What the desktop lets phones do beyond the rest (issue 817). The bridge refuses the rest whatever the page shows. */
	readPermissions(): Promise<PhonePermissions>;
	onPermissionsChanged(listener: (permissions: PhonePermissions) => void): () => void;
	/**
	 * Say which worktree this phone shows, or null for none. The desktop then watches its files and tells this phone
	 * through `onWorktreeEdited`. One worktree at a time: asking again replaces the one before. Answers once the watch
	 * runs, or could not start. After a reconnect the phone asks again, since the desktop forgets with the socket.
	 */
	watchWorktree(place: WatchedWorktree | null): Promise<void>;
	/** The watched worktree's files changed. Read its changes again. */
	onWorktreeEdited(listener: (place: WatchedWorktree) => void): () => void;
}

/** The home-screen app of this phone (issue 860), answered by the bridge for the phone that asks. */
export interface PhoneHandover {
	/** A one-time code the app made from this page pairs with. It works for 10 minutes, and not once this phone is revoked. */
	newAppCode(): Promise<AppCode>;
}

/**
 * Every call the bridge answers itself, as the page makes it: the phone's own interfaces, and the calls a save makes
 * in turn. Each socket method must be one of these, or `PhoneSocketResult` does not compile.
 */
type PhoneSocketCalls = PhoneTerminals & PhonePush & PhoneUploads & PhoneFileSaveCalls & PhoneClipCalls & Pick<PhoneLive, "readPermissions" | "watchWorktree"> & PhoneHandover & Pick<PhoneIssueWrites, "readIssueAttempt"> & PhoneReporting & Omit<PhoneRemovalCalls, "onRemovalsChanged">;

/** What the bridge answers a socket method with, and what the page reads its answer as (issue 1081). */
export type PhoneSocketResult<Method extends PhoneSocketMethod> = Awaited<ReturnType<PhoneSocketCalls[Method]>>;

/** What the phone page may call of the desktop. Its screens take this, never the socket. */
export type PhoneEngine = Pick<Engine, PhoneEngineMethod | PhoneEngineListener> & PhoneTerminals & PhonePush & PhoneUploads & PhoneFileEditing & PhoneClips & PhoneLive & PhoneHandover & PhoneIssueWrites & PhoneReporting & PhoneRemovalCalls;

/** Whether `name` is on the allowlist. Only its own keys count, never what every object has. */
export function isPhoneMethod(name: string): name is PhoneMethod {
	return Object.hasOwn(PHONE_METHODS, name);
}
