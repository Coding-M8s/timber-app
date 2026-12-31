import { type RemovalRow, removalOf } from "../../shared/removals";
import { NOT_SAVED, type WorktreeFileResult, type WorktreeFileWriteResult, base64Of } from "../../shared/worktree-files";
import { dispatchAgentsOf } from "../../shared/dispatch";
import { actOutSyncBase, actOutUndoSyncBase, fetchMockBase, readMockBase } from "./mock-base-refs";
import type { WorktreeHandoff } from "../../shared/handoff";
import { type StatusHookControls, createMockStatusHooks } from "./mock-status-hooks";
import { type AgentSkillControls, createMockAgentSkill } from "./mock-agent-skill";
import { type Attention, assumedAttention } from "../../shared/attention";
import { type AlertSettings, type StatusNotice, crewNoticeRepository } from "../../shared/status-notices";
import { createCrewAlertRunner } from "../../shared/crew-notices";
import { type ChooseSoundResult, type SoundChoice, type SoundOutcome, readSoundChoice } from "../../shared/sound-setting";
import type { SavedDispatches } from "../../shared/dispatch-queue";
import { createDispatchRecords, memoryDispatchStorage, NO_DISPATCHES } from "../../shared/dispatch-records";
import { programByName } from "../../shared/dispatch-offer";
import { launchOfEditor } from "../../shared/agent-launch";
import { forgetCrewRepository, roleFor } from "../../shared/crews";
import { mockPullRequestHistory, sampleScorecard } from "./mock-scorecard";
import { orchestratorOffer } from "../../shared/orchestrator-start";
import { type Orchestration, createOrchestration } from "../../shared/orchestration-wiring";
import { foundNames, readSetupWaitWith } from "../../shared/setup-wait";
import { sessionStartsOf } from "../../shared/session-starts";
import { type AgentSetting, agentCommand } from "../../shared/agent";
import type { AgentId } from "../../shared/agent-registry";
import { createEngineEventHub } from "../../shared/engine-events";
import { type CrewControls, createMockCrew } from "./mock-crew";
import type { Engine } from "../../shared/engine";
import type { IndexWriteRequest, IndexWriteResult } from "../../shared/index-writes";
import { type FinishOperationRequest, type FinishOperationResult, NOT_FINISHED, NOT_RESOLVED, type ResolveConflictRequest, type ResolveConflictResult } from "../../shared/conflicts";
import { type ListedIn, listedIn } from "../../shared/listed-worktree";
import { NOT_GENERATED } from "../../shared/generate-text";
import { NOT_CREATED } from "../../shared/new-file";
import type { DiscardRequest, DiscardResult } from "../../shared/discard-files";
import { type CommitRequest, type CommitResult, type GitOperation, NOT_COMMITTED } from "../../shared/commit-staged";
import { INCOMPLETE_REQUEST, NOT_DISCARDED, NOT_WRITTEN, writeRequestReadable } from "../../shared/change-writes";
import type { KeyPlace, KeyPlaces } from "../../shared/key-places";
import { type Layout, defaultLayout, forgetGroup, forgetRepository, readLayout } from "../../shared/layout";
import { type AddRepositoryResult, type BranchSuggestion, type IssueLink, type OpenInEditorRequest, type OpenInEditorResult, type Repository, type ShowInFileManagerRequest, type ShowInFileManagerResult, type RepositoryGroupsResult, type SavedBase, type SyncState, type TimberStatus, type Worktree, type WorktreeCommandResult, goodListings, worktreeId } from "../../shared/model";
import { applyOrder, orderWithShown } from "../../shared/repository-order";
import {
	type GroupChange,
	type GroupedList,
	type RepositoryGroup,
	createGroupIn,
	deleteGroupIn,
	groupsOfList,
	moveGroupIn,
	placeIn,
	renameGroupIn,
} from "../../shared/repository-groups";
import { describeCommandLine } from "../../shared/command-line";
import { type EditorSetting, editorCommand, editorStartedResult, editorTarget, otherExecutableNames } from "../../shared/editor";
import { notFoundOnPath } from "../../shared/search-path";
import { type Preferences, applyPreferenceChange, defaultPreferences } from "../../shared/preferences";
import { type RepositoryAgents, forgetRepositoryAgent, pickOf, readRepositoryAgentChange, repositoryAgentsOf, withRepositoryAgents } from "../../shared/repository-agents";
import { forgetSkippedRepository } from "../../shared/sync-confirm-setting";
import { forgetReviewDeleteRepository } from "../../shared/review-delete-setting";
import {
	type DoneApplyResult, type DoneOptions, type DonePreviewResult, DONE_PREVIEW_MINUTES, describeDoneApply, describeDonePreview, readDoneApply, readDonePreview,
} from "../../shared/timber-done";
import type { PullRequestEntry } from "../../shared/pull-requests";
import type { FetchFailureKind, FetchResult, ForcePushSeen, RepositoryFetch } from "../../shared/git-fetch";
import type { ReviewSeen } from "../../shared/review-rounds";
import { type MergeResult, whyNoMerge } from "../../shared/timber-merge";
import type { RebaseResult } from "../../shared/timber-rebase";
import type { SetBaseResult } from "../../shared/timber-base";
import { readTimberResult } from "../../shared/timber-result";
import { APP_VERSION } from "../../shared/app-info";
import { type AvailableUninstallPlan, UNINSTALL_ARGUMENTS, type UninstallRequest } from "../../shared/uninstall";
import { REQUIRED_TIMBER_VERSION } from "../../shared/timber-version";
import { type TimberChoice, sameTimberChoice } from "../../shared/timber-choice";
import { TIMBER_PIN } from "../../shared/timber-pin";
import { type CommandEnding, actOutNew, actOutOpen, isCommandEnding } from "./mock-commands";
import { type MergeEnding, type RebaseEnding, actOutMerge, actOutRebase, isMergeEnding, isRebaseEnding } from "./mock-rebase";
import { mayFallBackToUpstream } from "../../shared/fallback-base";
import { type SyncEnding, actOutSyncAction, actionsOfEnding, isSyncEnding, keptBackup, readMockAlign, readMockForcePush, withForcePushable, withSampleTarget } from "./mock-sync";
import { type SyncActionKind, type SyncActionRequest, isSyncActionKind, syncNotRun } from "../../shared/sync-actions";
import { actOutSetBase, sampleBaseCounts } from "./mock-base";
import { type PullRequestEnding, actOutPullRequest, isPullRequestEnding } from "./mock-pr";
import type { CreatePullRequestResult } from "../../shared/timber-pr";
import { MOCK_REMOTES, type MockFileChange, answerMockCommit, answerMockDiscard, answerMockStash, answerMockStashAction, answerMockFinish, answerMockIndexWrite, answerMockResolve, compareMockFiles, derivedFileChanges, diffMockFileChange, imageMockFileChange, listMockFileChanges, mockBase, emptyUntracked, modifiedSample, savedMockFile, textMockChangedFile } from "./mock-file-changes";
import { changedPaths, fileOverlaps } from "../../shared/file-overlaps";
import { type MockLineBlameControls, createMockLineBlame } from "./mock-line-blame";
import { NOT_STASHED, type StashRequest, type StashResult, stashBranch, stashRequestReadable } from "../../shared/stash-files";
import { NOTHING_CHANGED, type StashActionRequest, type StashActionResult, stashActionReadable } from "../../shared/stash-actions";
import { type MockHistoryControls, createMockHistory, mockHash } from "./mock-history";
import { type MockWorktreeFile, createMockWorktreeFiles, mockIgnored } from "./mock-worktree-files";
import { MOCK_PATH, type TerminalControls, createMockTerminals } from "./mock-terminals";
import { type MockSampleAgent, type SampleTerminals, startSampleAgents } from "./mock-sample-agents";
import { type AppUpdateInstallRequest, type AppUpdateState, UPDATES_FROM_SOURCE } from "../../shared/app-update";
import type { MockSessionStorage } from "./mock-session-storage";
import { type TimberConfigControls, createMockTimberConfig } from "./mock-timber-config";
import { type IssueTrackerControls, createMockIssueTrackers } from "./mock-issue-trackers";
import type { TimberConfigScope } from "../../shared/timber-config";
import { type WorkflowControls, createMockWorkflows } from "./mock-workflows";
import { type IssueControls, browserSpikeIssue, createMockIssues, sampleIssueLinks } from "./mock-issues";
import { type ReviewArtifactControls, createMockReviewArtifacts } from "./mock-review-artifacts";
import { createReviewSend } from "../../shared/review-send";
import { type ReviewerControls, createMockReviewers } from "./mock-reviewers";
import { type ReviewControls, createMockReviews } from "./mock-reviews";
import { type IssueListControls, createMockIssueLists } from "./mock-issue-lists";
import { createMockIssueFields } from "./mock-issue-fields";
import { type IssueUpdate, type IssueUpdateResult, UNSUPPORTED_ASSIGNEE_MESSAGE, UNSUPPORTED_FIELDS_MESSAGE } from "../../shared/bots";
import { type IssueDetailsControls, createMockIssueDetails } from "./mock-issue-details";
import { type IssueStatusControls, createMockIssueStatuses, sampleStatuses } from "./mock-issue-statuses";
import { type IssueMoveControls, createMockIssueMoves } from "./mock-issue-moves";
import { type MockSignInControls, createMockSignIns } from "./mock-sign-in";
import { type MockUsageControls, createMockUsage } from "./mock-usage";
import { type PlanAccount, planAccount } from "../../shared/plan-limits-shown";
import { type MockGenerateControls, createMockGenerate } from "./mock-generate";
import { type PullRequestControls, agentPullRequest, createMockPullRequests, sampleCheckLog } from "./mock-pull-requests";
import { type PullRequestCommentControls, createMockPullRequestComments } from "./mock-pull-request-comments";
import { type BackupControls, createMockBackups } from "./mock-backups";
import { type BranchDeleteControls, createMockBranchDelete } from "./mock-branch-delete";
import { type ArenaControls, createMockArenas } from "./mock-arenas";
import { type BotOverview, UNREAD_BOTS, botsNotListed, readBotOverview } from "../../shared/bot-overview";
import { type BotControls, SAMPLE_SLACK_APP, SAMPLE_WATCH_APP, createMockBots } from "./mock-bots";
import { type SlackControls, createMockSlack } from "./mock-slack";
import { type WatchControls, createMockWatch } from "./mock-watch";
import { type ThemeFileControls, createMockThemeFiles } from "./mock-theme-files";
import { type SidebarIconControls, createMockSidebarIcons } from "./mock-sidebar-icons";
import { type RemoteControls, createMockRemotes } from "./mock-remotes";
import { createMockPortAddresses } from "./mock-port-addresses";
import { createMockSidebarTags } from "./mock-sidebar-tags";
import { type SidebarState, rowArrangementOf, sameSidebarState } from "../../shared/sidebar-state";
import { DEFAULT_TAGS, type SidebarTags, type Tag, writeTags } from "../../shared/worktree-tags";
import { chopOptionsOf } from "../../shared/chop-options";
import { type ChopList, samePersonalChops } from "../../shared/chops";
import type { WorktreeFolderWatch } from "../../shared/worktree-folders";
import type { ShownFileNews, ShownFileWatch } from "../../shared/shown-files";
import { type WorktreeTextSearchRequest, type WorktreeTextSearchResult, eachMatch, ignoresCase, matchingRecords, searchTexts, textQueryProblem } from "../../shared/worktree-text-search";
import { CHANGED_SINCE, NOT_REPLACED, type Replacement, type ReplaceFile, replaceRequestProblem, replacedText } from "../../shared/worktree-text-replace";
import { type ChopsControls, createMockChops } from "./mock-chops";
import { type PortControls, createMockPorts } from "./mock-ports";
import { type SpeechControls, createMockSpeech } from "./mock-speech";
import { followSpeechSwitch } from "../../shared/speech-service";
import type { AddHostRepositoryResult } from "../../shared/host-folders";
import { createMockHostFolders } from "./mock-host-folders";
import { type ComputerControls, createMockComputers } from "./mock-computers";
import { type PhoneControls, createMockPhone } from "./mock-phone";
import { type MergingControls, createMockMerging } from "./mock-merging";
import { type LandingControls, createMockLanding } from "./mock-landing";
import { withUnansweredReads } from "./unanswered-reads";

/** A 40 digit hex name for a pretend commit, the same for the same text. Works in the browser, which has no Bun. */
function pretendHash(text: string): string {
	let digits = "";
	for (let round = 0; digits.length < 40; round++) {
		let hash = 0x811c9dc5 ^ round;
		for (const character of text) hash = Math.imul(hash ^ character.charCodeAt(0), 0x01000193);
		digits += (hash >>> 0).toString(16).padStart(8, "0");
	}
	return digits.slice(0, 40);
}

const inSync = (branch: string): SyncState => ({ kind: "tracking", upstream: `origin/${branch}`, ahead: 0, behind: 0 });

/** Pretend file names, so a sample can say how many files changed. */
const files = (count: number, prefix: string) => Array.from({ length: count }, (_, index) => `${prefix}-${index + 1}.ts`);

/** Sample changes with this many modified and untracked files. */
export const sampleChanges = (modified: number, untracked: number): Worktree["changes"] =>
	({ kind: "known", modified: files(modified, "src/changed"), untracked: files(untracked, "src/new") });

type SampleOverrides = Partial<Omit<Worktree, "id" | "path" | "canonicalPath" | "detached">>;

function worktree(repository: string, branch: string, overrides: SampleOverrides = {}): Worktree {
	const primary = overrides.primary ?? false;
	const path = primary ? `/work/${repository}` : `/work/${repository}-worktrees/${branch.replaceAll("/", "-")}`;
	const sample = {
		path,
		branch: branch as string | null,
		head: "0000000000000000000000000000000000000000",
		primary,
		locked: false,
		prunable: false,
		pathExists: true,
		changes: sampleChanges(0, 0),
		// As Timber does: the primary checkout has no saved base, and a worktree made with `timber new` has one.
		base: (primary ? { kind: "unassigned" } : { kind: "assigned", ref: "refs/remotes/origin/main" }) as SavedBase | null,
		// Most sample worktrees were made from a branch name, so they have no issue.
		issue: (sampleIssueLinks[`${repository} ${branch}`] ?? { kind: "none" }) as IssueLink | null,
		sync: inSync(branch) as SyncState | null,
		...overrides,
	};
	// As Timber does: a canonical path only for a folder whose status it could read.
	const canonicalPath = sample.pathExists && sample.changes.kind === "known" ? path : null;
	// A sample says its counts against the base, or is level with a base Git can compare with.
	const baseCounts = overrides.baseCounts !== undefined ? overrides.baseCounts : sampleBaseCounts(sample.base, sample.head);
	return { ...sample, baseCounts, sync: withSampleTarget(sample.sync), id: worktreeId(`/work/${repository}/.git`, { path, canonicalPath }), canonicalPath, detached: sample.branch === null };
}

/**
 * Sample data for the browser build and for tests. Together with
 * `sampleStatesRepository` it covers every state a row can show.
 */
export const sampleRepositories: Repository[] = [
	{
		path: "/work/timber",
		name: "timber",
		available: true,
		failure: null,
		setup: "repository",
		fallbackBase: "refs/remotes/origin/main",
		remotes: [...MOCK_REMOTES],
		worktrees: [
			worktree("timber", "main", {
				primary: true,
				sync: { kind: "tracking", upstream: "origin/main", ahead: 0, behind: 2 },
			}),
			worktree("timber", "feat/github-issue-lookup", {
				// Its branch has the sample review (./mock-review-artifacts.ts), whose latest round this is.
				review: { round: 2, by: "mona-lee" },
				changes: sampleChanges(3, 1),
				sync: { kind: "tracking", upstream: "origin/feat/github-issue-lookup", ahead: 2, behind: 0 },
				baseCounts: { kind: "counted", ahead: 4, behind: 1 },
			}),
			worktree("timber", "fix/macos-portability", {
				sync: { kind: "tracking", upstream: "origin/fix/macos-portability", ahead: 3, behind: 3 },
				baseCounts: { kind: "counted", ahead: 3, behind: 0 },
			}),
			worktree("timber", "spike/new-idea", {
				changes: sampleChanges(0, 2),
				// Based on a local branch, which Timber saves by its full ref.
				base: { kind: "assigned", ref: "refs/heads/main" },
				// One commit on a branch not published yet, which no remote has: Push publishes it.
				sync: { kind: "unpublished", unpushed: 1 },
				// The base says how far it went.
				baseCounts: { kind: "counted", ahead: 1, behind: 0 },
			}),
		],
	},
	{
		path: "/work/api-server",
		name: "api-server",
		available: true,
		failure: null,
		setup: "repository",
		fallbackBase: "refs/remotes/origin/main",
		remotes: [...MOCK_REMOTES],
		worktrees: [
			worktree("api-server", "main", { primary: true }),
			worktree("api-server", "feat/rate-limit-headers", {
				// Added with plain Git, so Timber saved no base for it.
				base: { kind: "unassigned" },
				sync: { kind: "gone", upstream: "origin/feat/rate-limit-headers" },
			}),
			worktree("api-server", "old/removed-folder", {
				prunable: true,
				pathExists: false,
				changes: { kind: "unknown", reason: "Worktree path is missing" },
				sync: { kind: "unpublished" },
			}),
		],
	},
];

/**
 * A repository with the row states the two above do not have: a detached
 * HEAD, a rebase stopped part way, a locked worktree, a prunable one whose folder is still there, a
 * status Timber could not read, an upstream state Git could not read, saved
 * base metadata Timber cannot use, a record with no base at all, a base that
 * is a commit rather than a branch, and a row
 * with everything at once. The browser build lists it; most tests do not.
 */
export const sampleStatesRepository: Repository = {
	path: "/work/billing",
	name: "billing",
	available: true,
	failure: null,
	// Set up with the machine defaults only, which counts as set up.
	setup: "machine",
	// As when the remote has no cached default branch: the primary checkout keeps Rebase.
	fallbackBase: null,
	remotes: [...MOCK_REMOTES],
	worktrees: [
		worktree("billing", "main", { primary: true }),
		// A rebase stopped on conflicts, which detaches HEAD (issue 839).
		worktree("billing", "review-build", {
			branch: null,
			rebasing: "review-build",
			head: "4f9c2ab81d3e56f7a0b1c2d3e4f5a6b7c8d9e0f1",
			sync: null,
			changes: sampleChanges(2, 0),
			conflicts: { files: 2, operation: "rebase" },
		}),
		// A record without the fields, as from a Timber before them: no base and no issue are shown.
		worktree("billing", "release/2.4", { locked: true, base: null, issue: null }),
		worktree("billing", "chore/moved-folder", {
			prunable: true,
			changes: { kind: "unknown", reason: "Path no longer identifies this Git worktree" },
			base: { kind: "invalid", reason: "stale" },
		}),
		worktree("billing", "fix/unreadable", {
			changes: { kind: "unknown", reason: "Cannot inspect worktree; check directory access" },
			sync: { kind: "tracking", upstream: "origin/fix/unreadable", ahead: 1, behind: 0 },
			// Timber reports the base of a worktree it cannot read as stale, so there is nothing to count.
			base: { kind: "invalid", reason: "stale" },
		}),
		worktree("billing", "feat/invoices", {
			changes: sampleChanges(2, 0),
			base: { kind: "invalid", reason: "stale" },
			sync: null,
		}),
		worktree("billing", "hotfix/from-release", {
			// Based on a commit, which Timber saves by its full hash.
			base: { kind: "commit", commit: "9f8e7d6c5b4a39281706f5e4d3c2b1a098765432" },
			sync: { kind: "unpublished" },
			baseCounts: { kind: "counted", ahead: 2, behind: 5 },
		}),
		worktree("billing", "feat/tax-rules", {
			locked: true,
			changes: sampleChanges(12, 5),
			sync: { kind: "tracking", upstream: "origin/feat/tax-rules", ahead: 1, behind: 14 },
			// Git could not count against the base, as when its branch was deleted.
			baseCounts: { kind: "unreadable" },
		}),
		// Checked out at a release's commit, on no branch: a detached HEAD with nothing being rebased.
		worktree("billing", "v2.3.1", { branch: null, head: "9b1c3e70d5a24f8e6c10b9a8d7f6e5c4b3a29180", sync: null, base: { kind: "unassigned" } }),
	],
};

/**
 * A repository after several pull requests merged, for Clean up merged
 * (issue 162). Its merged worktrees are: one clean with a deleted upstream,
 * one clean in step with its upstream, one with files that would be lost,
 * and one whose removal Timber refuses (`sampleRemovalRefusals`). One more
 * has a pull request that is still open, and the primary checkout has none.
 * The browser build lists it; most tests do not.
 */
export const sampleMergedRepository: Repository = {
	path: "/work/storefront",
	name: "storefront",
	available: true,
	failure: null,
	setup: "repository",
	fallbackBase: "refs/remotes/origin/main",
	remotes: [...MOCK_REMOTES],
	worktrees: [
		worktree("storefront", "main", { primary: true }),
		worktree("storefront", "feat/coupons", { sync: { kind: "gone", upstream: "origin/feat/coupons" } }),
		worktree("storefront", "chore/ci-cache", { sync: { kind: "tracking", upstream: "origin/chore/ci-cache", ahead: 0, behind: 0 } }),
		worktree("storefront", "feat/cart-redesign", {
			changes: sampleChanges(2, 1),
			sync: { kind: "gone", upstream: "origin/feat/cart-redesign" },
		}),
		worktree("storefront", "fix/currency-rounding", { sync: { kind: "gone", upstream: "origin/fix/currency-rounding" } }),
		worktree("storefront", "feat/wishlist", { sync: { kind: "tracking", upstream: "origin/feat/wishlist", ahead: 0, behind: 0 } }),
	],
};

/**
 * A second repository with merged pull requests, for Clean up merged across
 * a group (issue 690): two clean merged worktrees, on branches the sample's
 * merged pull requests name, and one with an open pull request. Only tests
 * list it.
 */
export const sampleMergedAdminRepository: Repository = {
	path: "/work/storefront-admin",
	name: "storefront-admin",
	available: true,
	failure: null,
	setup: "repository",
	fallbackBase: "refs/remotes/origin/main",
	remotes: [...MOCK_REMOTES],
	worktrees: [
		worktree("storefront-admin", "main", { primary: true }),
		worktree("storefront-admin", "feat/coupons", { sync: { kind: "gone", upstream: "origin/feat/coupons" } }),
		worktree("storefront-admin", "chore/ci-cache", { sync: { kind: "tracking", upstream: "origin/chore/ci-cache", ahead: 0, behind: 0 } }),
		worktree("storefront-admin", "feat/wishlist", { sync: { kind: "tracking", upstream: "origin/feat/wishlist", ahead: 0, behind: 0 } }),
	],
};

/**
 * Removals that Timber refuses in the sample, by worktree path, with its own
 * words: here the deleted upstream was seen again between preview and
 * removal. `refuseRemovals` changes them.
 */
export const sampleRemovalRefusals: Readonly<Record<string, string>> = {
	"/work/storefront-worktrees/fix-currency-rounding": "Live upstream state changed before removal; worktree and branch retained. Retry cleanup.",
};

/** A saved repository whose folder is gone. The browser build lists it; most tests do not. */
export const sampleUnavailableRepository: Repository = {
	path: "/work/old-prototype",
	name: "old-prototype",
	available: false,
	failure: null,
	setup: "unknown",
	fallbackBase: null,
	worktrees: [],
};

/** A worktree a Claude Code subagent made for itself, where Claude Code puts it: under the primary checkout, on a branch of its own. */
function agentWorktree(repository: string, agent: string, overrides: SampleOverrides = {}): Worktree {
	const sample = worktree(repository, `worktree-agent-${agent}`, { base: { kind: "unassigned" }, sync: { kind: "unpublished" }, ...overrides });
	const path = `/work/${repository}/.claude/worktrees/agent-${agent}`;
	const canonicalPath = sample.canonicalPath === null ? null : path;
	return { ...sample, path, canonicalPath, id: worktreeId(`/work/${repository}/.git`, { path, canonicalPath }) };
}

/**
 * A repository where a Claude Code session in one worktree started three
 * subagents with worktrees of their own, and one in the primary checkout
 * started one (issue 503). `sampleAgentWorktreeParents` says which made
 * which, as the transcripts would. The browser build lists it; most tests
 * do not.
 */
export const sampleAgentsRepository: Repository = {
	path: "/work/docs-site",
	name: "docs-site",
	available: true,
	failure: null,
	setup: "repository",
	fallbackBase: "refs/remotes/origin/main",
	remotes: [...MOCK_REMOTES],
	worktrees: [
		worktree("docs-site", "main", { primary: true }),
		agentWorktree("docs-site", "a1b2c3d4e5f60718"),
		worktree("docs-site", "feat/search-page", { changes: sampleChanges(2, 0), sync: { kind: "tracking", upstream: "origin/feat/search-page", ahead: 2, behind: 0 } }),
		agentWorktree("docs-site", "b7e09f1233aa4c21", { changes: sampleChanges(1, 1) }),
		agentWorktree("docs-site", "c40d5a8812ef9b30"),
		agentWorktree("docs-site", "d91f3e0745bc6a12", { sync: { kind: "unpublished", unpushed: 1 } }),
		worktree("docs-site", "fix/broken-links"),
	],
};

/** Which worktree's session made each agent worktree of the sample, by path, as Claude Code's transcripts would say it. */
export const sampleAgentWorktreeParents: Readonly<Record<string, string>> = {
	"/work/docs-site/.claude/worktrees/agent-a1b2c3d4e5f60718": "/work/docs-site",
	"/work/docs-site/.claude/worktrees/agent-b7e09f1233aa4c21": "/work/docs-site-worktrees/feat-search-page",
	"/work/docs-site/.claude/worktrees/agent-c40d5a8812ef9b30": "/work/docs-site-worktrees/feat-search-page",
	"/work/docs-site/.claude/worktrees/agent-d91f3e0745bc6a12": "/work/docs-site-worktrees/feat-search-page",
};

/** The sample's parents among these worktree paths: both the agent worktree and its parent must be listed. */
export function sampleParentsAmong(paths: readonly string[]): Record<string, string> {
	const listed = new Set(paths);
	return Object.fromEntries(Object.entries(sampleAgentWorktreeParents).filter(([child, parent]) => listed.has(child) && listed.has(parent)));
}

/**
 * The timber sample as `bun run dev:web` lists it, with a worker in every
 * group of the Orchestration board (issue 1090): fix/macos-portability needs
 * you, feat/github-issue-lookup has a pull request open, spike/new-idea,
 * linked here alone, has its agent at work, fix/sidebar-search is idle with
 * an issue whose title could not be read, and fix/stale-fetch is merged.
 * The two new worktrees come last, so the rows before them stay where tests
 * of the usual sample find them.
 */
export const browserTimberRepository: Repository = {
	...sampleRepositories[0]!,
	worktrees: [
		...sampleRepositories[0]!.worktrees.map(listed => listed.branch === "spike/new-idea" ? { ...listed, issue: browserSpikeIssue } : listed),
		worktree("timber", "fix/sidebar-search", {
			changes: sampleChanges(1, 0),
			baseCounts: { kind: "counted", ahead: 2, behind: 0 },
		}),
		worktree("timber", "fix/stale-fetch", {
			sync: { kind: "gone", upstream: "origin/fix/stale-fetch" },
		}),
	],
};

/** What `bun run dev:web` lists: every row state, agent worktrees under their session's worktree, and a repository that is unavailable. */
export const browserSampleRepositories: Repository[] = [browserTimberRepository, ...sampleRepositories.slice(1), sampleStatesRepository, sampleMergedRepository, sampleAgentsRepository, sampleUnavailableRepository];

/**
 * A repository on the pretend disk that is not in the list yet. The mock's
 * folder picker chooses it by default. It was never set up for Timber, so
 * adding it shows the setup prompt.
 */
export const samplePickableRepository: Repository = {
	path: "/work/docs-site",
	name: "docs-site",
	available: true,
	failure: null,
	setup: "none",
	fallbackBase: "refs/remotes/origin/main",
	remotes: [...MOCK_REMOTES],
	worktrees: [
		worktree("docs-site", "main", { primary: true }),
		worktree("docs-site", "feat/search", {
			changes: sampleChanges(1, 0),
			sync: { kind: "unpublished" },
		}),
	],
};

/**
 * A repository with no remote: its only branch was never published, so Fetch
 * now has nothing to fetch. Not in the default list; tests add it.
 */
export const sampleLocalRepository: Repository = {
	path: "/work/scratch",
	name: "scratch",
	available: true,
	failure: null,
	setup: "none",
	fallbackBase: null,
	remotes: [],
	nothingToFetch: true,
	worktrees: [worktree("scratch", "main", { primary: true, sync: { kind: "unpublished", unpushed: 2 } })],
};

/**
 * As a read of the main process says it: a repository with nothing to fetch
 * has it again once one of its branches tracks a remote, as after a publish
 * or opening a remote branch.
 */
function withFetchFlag(repository: Repository): Repository {
	if (!repository.nothingToFetch || !repository.worktrees.some(worktree => worktree.sync?.kind === "tracking" || worktree.sync?.kind === "gone")) return repository;
	const { nothingToFetch: _tracked, ...rest } = repository;
	return rest;
}

/**
 * Branches on the pretend disk that have no worktree yet, by repository path.
 * The mock's branch list offers them beside the branches of the worktrees.
 */
export const sampleSpareBranches: Record<string, BranchSuggestion[]> = {
	"/work/timber": [
		{ selector: "chore/update-deps", kind: "local" },
		{ selector: "origin/feat/config-reload", kind: "remote" },
		{ selector: "origin/release/0.2", kind: "remote" },
		// The head branches of the sample pull requests (./mock-issue-lists.ts).
		{ selector: "origin/feat/linked-issue-header", kind: "remote" },
		{ selector: "origin/fix/explain-arena", kind: "remote" },
		{ selector: "origin/TIM-80-saved-base", kind: "remote" },
	],
};

const byName = (one: BranchSuggestion, other: BranchSuggestion) => one.selector < other.selector ? -1 : one.selector > other.selector ? 1 : 0;

/** The branches the pretend Git knows in a repository: local ones first, as the real list has them. */
function branchesOf(repository: Repository, spareBranches: Readonly<Record<string, readonly BranchSuggestion[]>>): BranchSuggestion[] {
	const spare = spareBranches[repository.path] ?? [];
	const local = new Set(spare.filter(branch => branch.kind === "local").map(branch => branch.selector));
	const remote = new Set(spare.filter(branch => branch.kind === "remote").map(branch => branch.selector));
	for (const { branch, sync } of repository.worktrees) {
		if (branch !== null) local.add(branch);
		if (sync?.kind === "tracking") remote.add(sync.upstream);
	}
	return [
		...[...local].map((selector): BranchSuggestion => ({ selector, kind: "local" })).sort(byName),
		...[...remote].map((selector): BranchSuggestion => ({ selector, kind: "remote" })).sort(byName),
	];
}

/** Ignored files in the sample worktrees, by worktree path. The list of worktrees does not carry them. */
export const sampleIgnored: Readonly<Record<string, readonly string[]>> = {
	"/work/timber-worktrees/feat-github-issue-lookup": [".env.local", "dist/"],
	"/work/storefront-worktrees/feat-coupons": ["node_modules/", ".env.local"],
};

/** A stand-in for Timber's snapshot: 64 hexadecimal digits that change whenever the text does. */
function fingerprint(text: string): string {
	let digits = "";
	for (let round = 0; round < 8; round++) {
		let hash = 0x811c9dc5 ^ round;
		for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
		digits += (hash >>> 0).toString(16).padStart(8, "0");
	}
	return digits;
}

/** One sample of each state Timber can be found in. */
export const sampleTimberStatuses = {
	"ready": { state: "ready", source: "path", path: "/home/sam/.local/bin/timber", version: REQUIRED_TIMBER_VERSION },
	"not-found": { state: "not-found", source: "path", path: null },
	"too-old": { state: "too-old", source: "path", path: "/home/sam/.local/bin/timber", found: "0.1.0", required: REQUIRED_TIMBER_VERSION },
} as const satisfies Record<TimberStatus["state"], TimberStatus>;

/** The mock engine, plus the controls a test or the browser build uses to act out changes. */
/** The controls for terminals are in ./mock-terminals.ts. */
/** The controls for Timber's settings are in ./mock-timber-config.ts, for workflows in ./mock-workflows.ts, for issue trackers in ./mock-issue-trackers.ts, for pull requests in ./mock-pull-requests.ts, for issues in ./mock-issues.ts, for who can review in ./mock-reviewers.ts, for the issues board in ./mock-issue-lists.ts, for backups in ./mock-backups.ts, for arenas in ./mock-arenas.ts, for bots in ./mock-bots.ts, for Slack in ./mock-slack.ts, for my computers in ./mock-computers.ts, and for phones in ./mock-phone.ts. */
export interface MockEngine extends Engine, CrewControls, TerminalControls, TimberConfigControls, IssueTrackerControls, WorkflowControls, PullRequestControls, PullRequestCommentControls, IssueControls, ReviewerControls, ReviewControls, ReviewArtifactControls, IssueListControls, IssueStatusControls, IssueMoveControls, IssueDetailsControls, BackupControls, BranchDeleteControls, ArenaControls, BotControls, SlackControls, WatchControls, ThemeFileControls, ChopsControls, PortControls, SpeechControls, PhoneControls, ComputerControls, SidebarIconControls, RemoteControls, StatusHookControls, AgentSkillControls, MockGenerateControls, MockSignInControls, MockUsageControls, MockLineBlameControls, MockHistoryControls, LandingControls, MergingControls {
	/** Replace the data, without telling the interface. */
	setRepositories(repositories: Repository[]): void;
	/** Put a queue, its workers, and the limit in a repository, as if they were saved, and tell it (issue 1093). */
	setDispatches(repository: string, saved: SavedDispatches): Promise<void>;
	/** Report that a repository changed, as the main process would. */
	announceChange(path: string): void;
	/** Report that a phone created a pull request or pushed in a repository, as the main process would (see `Engine.onPullRequestsChanged`). */
	announcePullRequestsChange(repository: string): void;
	/** Report that a phone turned a bot of a repository on or off, as the main process would (see `Engine.onBotsChanged`). */
	announceBotsChange(repository: string): void;
	/** Report that a phone's Refresh or limit reset had the limits read anew, as the main process would (see `Engine.onAgentUsageChanged`). */
	announceAgentUsageChange(): void;
	/**
	 * Report that a repository changed every `milliseconds`, as the file watch does while an agent writes, or pass
	 * null to stop (so does anything that is not above zero). With `adding`, each report first adds a new untracked file to the repository's worktrees that
	 * show changes, as an agent creating files does. Starting again replaces the earlier timer.
	 */
	announceChangesEvery(path: string, milliseconds: number | null, adding?: boolean): void;
	/** Report that the Timber status changed on its own, as the main process does when a newer release comes out. */
	announceTimberChange(): void;
	/** How many times the interface said it had drawn itself through `windowReady`. */
	readyCalls(): number;
	/** What the interface last said through `attend`, or null before it said anything. */
	attention(): Attention | null;
	/**
	 * The desktop notifications on screen as the main process would leave
	 * them, decided as it decides them: one per session, in the order they
	 * first showed, a newer one in its session's place, a withdrawn one gone.
	 */
	notices(): StatusNotice[];
	/** The alert sounds played, oldest first: the session each was for, and the sound chosen for its status. */
	alertSounds(): { session: string; sound: SoundChoice }[];
	/** The sounds Settings played as a preview, oldest first. */
	previewSounds(): SoundChoice[];
	/** What the next sound file dialog answers: a path, or null for Cancel. */
	pickSoundFile(path: string | null): void;
	/** What the next sound preview answers. */
	endSoundPreviews(outcome: SoundOutcome["outcome"]): void;
	/** Act out the person clicking the desktop notification of a session. */
	clickNotice(session: string): void;
	/**
	 * Act out `timber new <name>` typed in one of the app's terminals, with a
	 * Timber that hands off: the worktree is made in the repository at
	 * `repository` (or the record names one that is not in the list), and the
	 * handoff is heard as from the main process, with `agent` as Timber's own
	 * agent setting. With `setup`, Timber left the worktree's setup scripts
	 * to the app (`TIMBER_APP_HANDOFF_SETUP`), with the workflow it was given
	 * or null. With `workflow`, the record names the `--workflow` Timber was
	 * given (Timber issue 338). Answers the handoff, or null when Timber refused.
	 */
	typeTimberNew(repository: string, name: string, agent: boolean, options?: { setup?: { workflow: string | null }; workflow?: string; session?: string }): WorktreeHandoff | null;
	/** Make every later read of repositories fail with this message, or pass null to let them work again. */
	failReads(message: string | null): void;
	/**
	 * Make Timber fail to list the worktrees of one repository, named by its
	 * primary checkout, with this diagnostic. Pass null to let it work again.
	 */
	failTimber(path: string, diagnostic: string | null): void;
	/**
	 * Decide what the folder picker answers from now on: a folder, or null for
	 * a picker closed without a choice. A folder counts as a repository when it
	 * is the path of a known repository or of one of its worktrees.
	 */
	pickFolder(folder: string | null): void;
	/**
	 * Decide how `timber new` and `timber open` end from now on: "succeeds"
	 * (the start), "refused", "ambiguous", "stops-after-create",
	 * "setup-fails", or "no-result". See ./mock-commands.ts for what each one
	 * acts out. "setup-fails" also makes the setup session that follows fail.
	 */
	endCommands(ending: CommandEnding): void;
	/**
	 * Decide how `timber rebase --result-file` ends from now on: "rebased"
	 * (the start), "up-to-date", "conflicts", "refused", "failed", or
	 * "no-result". A worktree with modified or untracked files is refused
	 * whatever the ending. See ./mock-rebase.ts for what each one acts out.
	 */
	endRebaseResults(ending: RebaseEnding): void;
	/** Decide how `timber merge --result-file` ends from now on (`mergeEndings` in ./mock-rebase.ts). "merged" is the start. */
	endMergeResults(ending: MergeEnding): void;
	/**
	 * Decide how a sync action ends from now on. For Pull: "pulled" (the
	 * start), "fetch-failed", "diverged", or "local-changes"; a branch that is
	 * ahead is refused as diverged whatever the ending. For Push: "pushed" (the
	 * start), "push-up-to-date", "remote-moved", "offline", or "sign-in"; a
	 * branch that is behind is refused as moved on whatever the ending.
	 * "failed" decides both. See ./mock-sync.ts for what each one acts out.
	 */
	endSyncActions(ending: SyncEnding): void;
	/** Hold every sync action until `releaseSyncActions`, as a slow remote would. */
	holdSyncActions(): void;
	releaseSyncActions(): void;
	/** Every sync action asked for, in order. */
	syncActionRequests(): SyncActionRequest[];
	/**
	 * Decide how `timber pr --result-file` ends from now on: "created" (the
	 * start), "created-reviewer-failed" (the first reviewer cannot be
	 * requested), "exists", "refused", "failed-login", "failed-after-push", or
	 * "no-result". An empty title or an unusable reviewer is refused whatever
	 * the ending. Created and exists request the reviewers and put the pull
	 * request in the repository's answer, so the next read shows it with the
	 * requested ones. See ./mock-pr.ts for what each one acts out.
	 */
	endPullRequestResults(ending: PullRequestEnding): void;
	/** Decide the last commit's subject of one worktree, by its path. Null for one with no commit. Until then it is "Work on <branch>". */
	setHeadSubject(worktree: string, subject: string | null): void;
	/**
	 * Decide what the branch list of one repository answers from now on: these
	 * branches, or null for a list that cannot be read. Until then it answers
	 * with the branches of the worktrees and the spare sample branches.
	 */
	setBranches(path: string, branches: BranchSuggestion[] | null): void;
	/** Answer every later look for Timber with this. `recheckTimber` has the app look. */
	setTimberStatus(status: TimberStatus): void;
	/** Make every later save of the layout fail with this message, or pass null to let saves work again. */
	failLayoutSaves(message: string | null): void;
	/** Make every later save of the preferences fail with this message, or pass null to let saves work again. */
	failPreferenceSaves(message: string | null): void;
	/**
	 * Change the files of one worktree, named by its path, without telling the
	 * interface: a dirty worktree for the Done dialog. Lists that are left out
	 * stay as they are. Called while that dialog is open, it is a change
	 * between preview and Remove, which the removal then refuses.
	 */
	setChanges(path: string, files: { modified?: string[]; untracked?: string[]; ignored?: string[] }): void;
	/**
	 * Make every later preview expire this many milliseconds after it was
	 * made, in place of ten minutes. Pass null for ten minutes again.
	 */
	expirePreviewsAfter(milliseconds: number | null): void;
	/**
	 * Act out a partial failure: while true, a removal deletes the folder, so
	 * the worktree leaves the list, and then fails to delete the branch.
	 */
	failBranchDeletion(fail: boolean): void;
	/** How long a removal takes from now on, to look at the running state. */
	setDoneDelay(milliseconds: number): void;
	/**
	 * Make Timber refuse every later removal of the worktree at this path,
	 * after the preview, with this diagnostic, or pass null to let it work.
	 * The worktree stays. Starts from `sampleRemovalRefusals`.
	 */
	refuseRemovals(path: string, diagnostic: string | null): void;
	/** Make the pretend review remote refuse to delete this branch's review on Done, with these words, or pass null to let it. */
	refuseReviewDeletion(branch: string, diagnostic: string | null): void;
	/**
	 * Decide how "Open in editor" ends from now on, for an editor that is set
	 * and a worktree that is listed: "opens" (the start), "not-found" (the
	 * executable is not on the PATH), or "fails" (a window editor stops right away
	 * with an error; a terminal editor opens its session, as the main process
	 * never reports an exit for it).
	 */
	endEditorLaunches(ending: EditorEnding): void;
	/**
	 * Decide how uninstalling goes from now on: it works, it works but the
	 * settings cannot be deleted, the uninstaller fails, or this copy was
	 * never installed. Nothing is removed and the mock never quits.
	 */
	endUninstalls(ending: UninstallEnding): void;
	/** Where `keyPlaces` says the app's keys are, for what is given; the rest stays. All in the system keyring at first. */
	setKeyPlaces(places: Partial<KeyPlaces>): void;
	/** Whether the keyring stays locked when `unlockKeys` asks it, as when the person dismisses the prompt. It unlocks at first. */
	keepKeysLocked(locked: boolean): void;
	/** Every uninstall the mock acted out, oldest first. */
	uninstallRequests(): UninstallRequest[];
	/**
	 * Decide how restarting goes from now on: "restarts" (the start), "fails"
	 * (something keeps the app open), or "unavailable" (this copy cannot
	 * restart itself). Nothing quits: a restart is only counted.
	 */
	endRestarts(ending: RestartEnding): void;
	/** How many restarts the mock acted out. */
	restartCount(): number;
	/**
	 * Decide what a look for an app update finds from now on: "up-to-date"
	 * (the start), "update" (version 0.2.0, which downloads at once),
	 * "offline", or "unavailable" (a copy run from source).
	 */
	endAppUpdateChecks(ending: AppUpdateEnding): void;
	/** Every restart into an update the mock acted out, oldest first. Nothing quits. */
	appUpdateInstalls(): AppUpdateInstallRequest[];
	/** Make every later restart into an update fail with this message, as the main process says it, or pass null to let them work again. */
	failAppUpdateInstalls(message: string | null): void;
	/** Every editor the mock acted out starting, oldest first. */
	launchedEditors(): { request: OpenInEditorRequest; command: string }[];
	/** Every folder the mock acted out showing in the file manager, oldest first. */
	shownFolders(): string[];
	/**
	 * Decide what the Changes view of one worktree, named by its path, lists
	 * from now on, each file with the text Git would print for it. Pass null
	 * to go back to files made up from the worktree's modified and untracked
	 * files. The interface is not told.
	 */
	setFileChanges(path: string, files: MockFileChange[] | null): void;
	/** Make every later read of changed files and diffs fail with this message, or pass null to let them work again. */
	failFileChanges(message: string | null): void;
	/**
	 * Make every later stage, unstage, and discard fail with this message, as Git says
	 * it, and change nothing, or pass null to let them work again. Try
	 * "fatal: Unable to create '/work/.git/index.lock': File exists."
	 */
	failIndexWrites(message: string | null): void;
	/** Every stage, unstage, and discard that ran, oldest first, with the command, as the window showed it. */
	indexWrites(): { worktree: string; command: string }[];
	/**
	 * Make every later commit fail with this message, as Git and a hook print
	 * it, and change nothing, or pass null to let them work again. Try
	 * "lint: 2 problems in src/a.ts".
	 */
	failCommits(message: string | null): void;
	/** Make every later commit take this long before it answers, as hooks that run tests do. */
	setCommitDelay(milliseconds: number): void;
	/** Pretend a merge, rebase, cherry-pick, or revert is in progress in the worktree at `path`, or pass null to end it. */
	setOperation(path: string, operation: GitOperation | null): void;
	/** Pretend the worktree at `path` has no commit yet, as a new repository, or pass false for one with commits. A commit made in it ends this. */
	setNoCommit(path: string, noCommit: boolean): void;
	/** Every commit that was made, oldest first, with its message. */
	commits(): { worktree: string; message: string; commit: string }[];
	/**
	 * Put a file on the pretend disk of the worktree at `worktree`, for the
	 * file viewer: its text, bytes that are not text, or a folder. Pass null
	 * to remove it, so the viewer says it is missing. `failFileChanges` makes
	 * these reads fail too.
	 */
	setWorktreeFile(worktree: string, path: string, file: MockWorktreeFile | null): void;
	/** The text of a file on the pretend disk, as a save left it, or null when it is not text there. */
	readWorktreeFileNow(worktree: string, path: string): string | null;
	/** The folders the window last asked to be watched (`watchWorktreeFolders`). */
	watchedWorktreeFolders(): WorktreeFolderWatch | null;
	/** The files the window last asked to be watched (`watchShownFiles`), or null before it asked. */
	watchedShownFiles(): ShownFileWatch | null;
	/**
	 * Tell the window that a shown file changed, as the main process does. The
	 * pretend main process does not watch or poll by itself, so tests emit
	 * `tellShownFile` to drive disk changes.
	 */
	tellShownFile(news: ShownFileNews): void;
	/**
	 * Hold back the answer to each later search in files for this query,
	 * until `releaseTextSearch`. The answer is read when the search starts,
	 * and comes even after a newer search stopped it, as an answer already
	 * on its way from the main process would: the window must drop it.
	 */
	holdTextSearch(query: string): void;
	/** Let the answers held for this query come, and stop holding them. */
	releaseTextSearch(query: string): void;
	/** The searches in files asked for, oldest first, by query, and how many times the window stopped one (`stopWorktreeTextSearch`). */
	textSearches(): { queries: string[]; stops: number };
	/**
	 * Say that an entry of a folder of a worktree changed, as the main
	 * process does once its events settle, when the window watches that
	 * folder. `setWorktreeFile` says so by itself.
	 */
	changeWorktreeFolder(worktree: string, folder: string): void;
	/** Make every later save of a file take this long, to see a file tab while it saves. */
	delayFileSaves(milliseconds: number): void;
	/** How many files the window last said hold unsaved edits (`reportUnsavedFiles`). */
	unsavedFilesReported(): number;
	/** The folders of the worktrees the window last said hold them. */
	unsavedWorktreesReported(): readonly string[];
	/** What the window last said it removes or has waiting (`reportRemovals`). */
	removalsReported(): readonly RemovalRow[];
	/** Tell the window what the phones have waiting or removing, as the main process does (issue 1346). */
	setPhoneRemovals(rows: readonly RemovalRow[]): void;
	/**
	 * Decide how fetches end from now on: "fetches" (the start), or failing as
	 * "offline", "authentication", or "failed". The mock fetches nothing in the
	 * background; only Fetch now runs one.
	 */
	endFetches(ending: FetchEnding): void;
	/** How long a fetch takes from now on, to look at the running state. */
	setFetchDelay(milliseconds: number): void;
	/**
	 * Act out a fetch that found the upstream of `branch` rewritten in the
	 * repository at `path`: its worktree shows as force-pushed and behind, and
	 * the interface is told. Answers the mark's `at`, or null when no worktree
	 * of that repository is on that branch.
	 */
	forcePush(path: string, branch: string): number | null;
	/**
	 * Act out a branch that diverged from its upstream, with what Git's
	 * reflogs say of it: someone else rewrote it ("them"), you did ("you"),
	 * or they cannot tell (null). It is at least one commit ahead and one
	 * behind, with no force-pushed mark, and the interface is told. Answers
	 * whether a worktree of that repository is on that branch.
	 */
	rewriteUpstream(path: string, branch: string, by: "them" | "you" | null): boolean;
	/**
	 * Act out a repository at `path` with no cached default branch: until a
	 * fetch that works, `main` and `master` get no Force push and there is no
	 * fallback base, and after it the remote's answer, `remoteDefault`, decides
	 * both. The interface is told.
	 * Answers whether that repository is listed.
	 */
	forgetRemoteHead(path: string, remoteDefault: string): boolean;
	/** Every force-push the interface said the person saw, oldest first. */
	seenForcePushes(): ForcePushSeen[];
	/**
	 * Act out a new round of a branch's review in the repository at `path`
	 * (issue 731), by `by`: its worktree is marked with it until the interface
	 * says it was seen, and the interface is told. Answers whether a worktree
	 * of that repository is on that branch.
	 */
	markNewReview(path: string, branch: string, round: number, by: string | null): boolean;
	/** Every review round the interface said the person saw, oldest first. */
	seenReviewRounds(): ReviewSeen[];
}

export const FETCH_ENDINGS = ["fetches", "offline", "authentication", "failed"] as const;
export type FetchEnding = typeof FETCH_ENDINGS[number];

/** What a failed fetch prints, in the mock, for each way it can fail. */
const MOCK_FETCH_FAILURES: Record<FetchFailureKind, string> = {
	offline: "fatal: unable to access 'https://github.com/acme/app.git/': Could not resolve host: github.com",
	authentication: "fatal: could not read Username for 'https://github.com': terminal prompts disabled",
	failed: "fatal: 'origin' does not appear to be a git repository\nfatal: Could not read from remote repository.",
};

/** What ends a refusal of the Changes view's reads, and of a read of one file, in the main process's words. */
const NO_CHANGES_READ = "No changes were read.";
const FILE_NOT_READ = "The file was not read.";

export const EDITOR_ENDINGS = ["opens", "not-found", "fails"] as const;
export type EditorEnding = typeof EDITOR_ENDINGS[number];

/**
 * Why "Open in editor" cannot start for this repository and worktree, as the
 * main process checks, or null when it can. `read` is the repository as the
 * app reads it, asked only for one that is listed and available.
 */
export function editorListedProblem(request: OpenInEditorRequest, repository: Repository | undefined, read: (repository: Repository) => Repository): OpenInEditorResult | null {
	const found = listedInMock(request.repository, request.worktree, repository, read, "No editor was started.");
	return found.ok ? null : { outcome: "not-listed", message: found.message };
}

/**
 * The app's own check of a listed worktree (`listedIn`), over the mock's
 * repository. `read` is the repository as the app reads it, asked only for
 * one that is listed and available. A pretend folder is there when the
 * worktree says so, unless `folderThere` says otherwise.
 */
function listedInMock(
	repositoryPath: string,
	worktreePath: string,
	repository: Repository | undefined,
	read: (repository: Repository) => Repository,
	consequence: string,
	folderThere: (worktree: Worktree) => boolean = worktree => worktree.pathExists,
): ListedIn {
	return listedIn(repository?.available ? read(repository) : repository ?? null, repositoryPath, worktreePath, consequence, folderThere);
}

/** The saved editor's command for the request's folder or file, and how it is shown, or why it cannot be built. */
export function editorLaunchOf(editor: EditorSetting, request: OpenInEditorRequest):
	| { ok: true; executable: string; arguments: string[]; command: string }
	| { ok: false; result: OpenInEditorResult } {
	const opened = editorTarget(request.worktree, request.file);
	if (!opened.ok) return { ok: false, result: { outcome: "failed", command: null, message: `${opened.message} No editor was started.` } };
	const built = editorCommand(editor, opened.path);
	if (!built.ok) return { ok: false, result: { outcome: "failed", command: null, message: `${built.message} Change it in Settings, Editor.` } };
	return { ok: true, executable: built.executable, arguments: built.arguments, command: describeCommandLine([built.executable, ...built.arguments]) };
}

/** The ending acted out: the main process never says "exited right after it started" for a terminal editor, since it opens a session. */
export const actedEditorEnding = (terminal: boolean, ending: EditorEnding): EditorEnding => terminal && ending === "fails" ? "opens" : ending;

/**
 * Why Timber refuses to preview removing `target`, in its own words, or null
 * when it previews. `worktrees` is the repository's list, where the base
 * branch is looked for.
 */
export function donePreviewRefusal(target: Worktree, ignoredHere: readonly string[], options: DoneOptions, worktrees: readonly Worktree[]): string | null {
	if (target.primary) return "Select an existing linked worktree; the primary worktree cannot be removed.";
	if (target.locked) return `Worktree at ${target.path} is locked; unlock it explicitly before cleanup.`;
	if (target.changes.kind !== "known") return "Cannot verify worktree file status.";
	if (options.keepIgnored && ignoredHere.length > 0) return "Ignored files exist. Move them out of the worktree or choose to discard ignored files.";
	if (options.base !== null && !worktrees.some(candidate => candidate.branch === options.base)) {
		return `Base branch ${options.base} is missing or ambiguous. Select an exact branch.`;
	}
	if (!options.keepBranch && target.branch !== null && target.branch === options.base) return "The cleanup target is the base branch and cannot be deleted.";
	if (options.review === "delete") {
		if (options.keepBranch) return "Cannot combine --keep-branch and --delete-review; the review is deleted only with its branch.";
		if (target.branch === null) return "--delete-review needs a worktree on a branch; this worktree has a detached HEAD.";
	}
	return null;
}

/** The review on the remote a preview says the removal may delete, as Timber 0.5.0 prints it: the sample repositories all review on origin. */
export function donePreviewReview(target: Worktree, options: DoneOptions): { remote: string; ref: string; when: "always" | "merged-author" } | null {
	if (target.branch === null || options.keepBranch || options.review === "keep") return null;
	return { remote: "origin", ref: `refs/timber/reviews/${target.branch}`, when: options.review === "delete" ? "always" : "merged-author" };
}

/**
 * What the acted `timber done` records of the branch's review once the
 * branch is deleted, as Timber decides it: kept on request, deleted on
 * request, and otherwise deleted only for the author of a merged pull request.
 */
export function doneReviewCleanup(branch: string, options: DoneOptions, entry: PullRequestEntry | null) {
	const ref = `refs/timber/reviews/${branch}`;
	const pullRequest = entry?.outcome === "found" ? { number: entry.pullRequest.number, url: entry.pullRequest.url, state: entry.pullRequest.state } : null;
	const remote = (outcome: string, reason: string | null) => ({ name: "origin", ref, outcome, reason, pullRequest, diagnostic: null });
	if (options.review === "keep") return { branch, deletedRefs: [], retainedRefs: [], remote: remote("kept", "keep-review"), failed: false };
	if (options.review === "delete") return { branch, deletedRefs: [], retainedRefs: [], remote: remote("deleted-requested", null), failed: false };
	const kept = mergedAuthorKept(entry);
	return { branch, deletedRefs: [], retainedRefs: [], remote: kept === null ? remote("deleted-merged-author", null) : remote("kept", kept), failed: false };
}

/** Why Timber's own rule keeps a review: it deletes only for the signed-in login's merged pull request. Null when it deletes. */
function mergedAuthorKept(entry: PullRequestEntry | null): string | null {
	if (entry?.outcome !== "found") return "no-pull-request";
	if (entry.pullRequest.viewerIsAuthor !== true) return "not-author";
	return entry.pullRequest.state === "merged" ? null : "not-merged";
}

/** What Timber records of a preview of removing the worktree at `path`, before its snapshot and expiry. */
export function donePreviewFields(repositoryPath: string, path: string, target: Worktree, ignoredHere: readonly string[], options: DoneOptions) {
	const changes = target.changes.kind === "known" ? target.changes : { modified: [], untracked: [] };
	return {
		repository: { commonGitDir: `${repositoryPath}/.git`, primaryWorktreeRoot: repositoryPath, currentWorktreeRoot: repositoryPath },
		worktree: {
			path, branch: target.branch, head: target.head, isPrimary: false, locked: null, prunable: null, pathExists: true,
			status: { kind: "known", modified: changes.modified, untracked: changes.untracked, ignored: ignoredHere },
			canonicalPath: target.canonicalPath ?? path, detached: target.detached,
		},
		options: {
			keepBranch: options.keepBranch, discardIgnored: !options.keepIgnored, ...(options.base === null ? {} : { base: options.base }),
			...(options.review === "delete" ? { deleteReview: true } : options.review === "keep" ? { keepReview: true } : {}),
		},
		review: donePreviewReview(target, options),
	};
}

export const RESTART_ENDINGS = ["restarts", "fails", "unavailable"] as const;
export type RestartEnding = typeof RESTART_ENDINGS[number];

export const APP_UPDATE_ENDINGS = ["up-to-date", "update", "offline", "unavailable"] as const;
export type AppUpdateEnding = typeof APP_UPDATE_ENDINGS[number];

/** The newer release the mock finds. */
export const MOCK_APP_UPDATE_VERSION = "0.2.0";

export const UNINSTALL_ENDINGS = ["uninstalls", "keeps-settings", "fails", "unavailable"] as const;
export type UninstallEnding = typeof UNINSTALL_ENDINGS[number];

/** An installed copy, as the main process would describe it. */
export const sampleUninstallPlan: AvailableUninstallPlan = {
	available: true,
	command: ["/home/sam/.local/share/com.codingm8s.timber-app/stable/uninstall", ...UNINSTALL_ARGUMENTS],
	removes: [
		"/home/sam/.local/share/com.codingm8s.timber-app/stable",
		"/home/sam/.cache/com.codingm8s.timber-app/stable",
		"/home/sam/.local/share/applications/Timber.desktop",
		"/home/sam/Desktop/Timber.desktop",
	],
	settingsFolder: "/home/sam/.config/timber-app",
	canForgetSettings: true,
};

export interface MockEngineOptions {
	/** How long an acted `timber new` or `timber open` takes. None by default; the browser build waits, so the running state shows. */
	commandMilliseconds?: number;
	/** Where the mock keeps the open sessions between runs. A second engine made with the same storage is the app after a restart. Memory of its own when left out. */
	savedSessions?: MockSessionStorage;
	/** How long an acted openTerminal takes. None by default. */
	terminalMilliseconds?: number;
	/**
	 * Tags, header colors, and groups to start with (issue 409), as
	 * `browserSampleTags` gives the browser build. None by default, so tests
	 * start from a sidebar with every worktree Work and no group.
	 */
	sidebar?: MockSidebarSample;
	/**
	 * Agent sessions to start with, each reporting its status (issue 561), as
	 * `browserSampleAgents` gives the browser build. None by default, so tests
	 * start with no session.
	 */
	sampleAgents?: readonly MockSampleAgent[];
	/**
	 * Branches the pretend Git knows beside those of the worktrees, by
	 * repository path, as a real repository has branches no worktree has
	 * checked out. `sampleSpareBranches` by default.
	 */
	spareBranches?: Readonly<Record<string, readonly BranchSuggestion[]>>;
}

/** What the sidebar starts with: tags in the preferences, tags and colors, and groups with the repositories in them. */
export interface MockSidebarSample {
	tags: Tag[];
	sidebarTags: SidebarTags;
	groups: RepositoryGroup[];
	membership: Record<string, string>;
}

/**
 * The browser build's sidebar: Work, Review, and three more tags, worktrees
 * of each, the timber header colored, and a colored group, Clients, holding
 * api-server.
 */
export const browserSampleTags: MockSidebarSample = {
	tags: [...writeTags(DEFAULT_TAGS), { id: "tag-1", name: "Experiment", color: 3 }, { id: "tag-2", name: "Docs", color: 4 }, { id: "tag-3", name: "Release", color: 5 }],
	sidebarTags: {
		worktrees: {
			"/work/timber": {
				"/work/timber-worktrees/feat-github-issue-lookup": "review",
				"/work/timber-worktrees/fix-macos-portability": "tag-1",
				"/work/timber-worktrees/spike-new-idea": "tag-2",
			},
			"/work/api-server": { "/work/api-server-worktrees/feat-rate-limit-headers": "review" },
			"/work/billing": { "/work/billing-worktrees/release-2.4": "tag-3", "/work/billing-worktrees/review-build": "review" },
		},
		repositories: { "/work/timber": 3 },
		groups: { "group-1": 2 },
		arenas: {},
	},
	groups: [{ id: "group-1", name: "Clients", color: 2 }],
	membership: { "/work/api-server": "group-1" },
};

/** A command the mock did not act out, with the reason. */
function notRun(diagnostic: string): WorktreeCommandResult {
	return { outcome: "failed", failure: { command: null, diagnostic: `${diagnostic} Nothing was run.`, output: null }, worktree: null, created: false, setupSkipped: false };
}

/** Timber's order: the primary checkout first, then by path. */
function inTimberOrder(worktrees: Worktree[]): Worktree[] {
	return [...worktrees].sort((a, b) => Number(b.primary) - Number(a.primary) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** Where the mock app's bundled Timber is. */
export const MOCK_BUNDLED_TIMBER = "/opt/Timber/Resources/app/timber/timber";

/** What looking for Timber finds with each choice in Settings, Timber, Executable, when every Timber answers. */
export function mockTimberFor(choice: TimberChoice): TimberStatus {
	switch (choice.kind) {
		case "bundled":
			return { state: "ready", source: "bundled", path: MOCK_BUNDLED_TIMBER, version: TIMBER_PIN.version };
		case "path":
			return sampleTimberStatuses.ready;
		case "file":
			return { state: "ready", source: "setting", path: choice.path, version: TIMBER_PIN.version };
	}
}

/**
 * `timber` is the answer to every look for Timber. Pass a function to change
 * the answer between looks, for example to act out an install before Retry.
 * Without it, the answer follows the saved Timber choice (`mockTimberFor`).
 */
/**
 * The agent of the registry a saved agent runs, as the main process names it
 * (`commandProgramOf`): the one picked for its row, else the one its
 * executable is by name, through `env` too. No file is followed in the browser.
 */
function mockProgramOf(agent: AgentSetting): { name: string; agent: AgentId | null } {
	const built = agentCommand(agent);
	return { name: agent.name, agent: built.ok ? programByName(built.executable, built.arguments, agent.agent ?? null) : agent.agent ?? null };
}

/** What one file of a replace comes to here: how many matches were written, or null when it was left alone. A file's version in the mock is its text. */
async function replaceMockFile(before: WorktreeFileResult, how: Replacement, { version, matches }: ReplaceFile, write: (text: string) => Promise<WorktreeFileWriteResult>): Promise<number | null> {
	if (before.outcome !== "read" || before.content.kind !== "text" || before.content.text !== version) return null;
	const next = replacedText(version, how, matches);
	if (next === null) return null;
	return (await write(next.text)).outcome === "saved" ? next.count : null;
}

export function createMockEngine(
	repositories: Repository[] = sampleRepositories,
	timber?: TimberStatus | (() => TimberStatus),
	options: MockEngineOptions = {},
): MockEngine {
	// Every event's listeners, one set per entry of the `EngineEvents` map; each control below tells its event through `emit`.
	const { emit, subscriptions } = createEngineEventHub();
	let current = repositories;
	let failure: string | null = null;
	const timberFailures = new Map<string, string>();
	/** The repositories acted out with no cached default branch: what their remote answers, and whether a fetch has asked. */
	const forgottenHeads = new Map<string, { remoteDefault: string; asked: boolean }>();
	/** The default branch of `origin` as far as a listing knows it. */
	const knownHead = (path: string): string | undefined => {
		const forgotten = forgottenHeads.get(path);
		if (forgotten === undefined) return "refs/remotes/origin/main";
		return forgotten.asked ? `refs/remotes/origin/${forgotten.remoteDefault}` : undefined;
	};
	/** A repository with no cached default branch has the fallback base the remote's answer gives, read for the same primary checkouts as the main process reads it for. */
	const withAskedBase = (repository: Repository): Repository => {
		if (!forgottenHeads.has(repository.path)) return repository;
		const primary = repository.worktrees.find(worktree => worktree.primary);
		return { ...repository, fallbackBase: primary !== undefined && mayFallBackToUpstream(primary) ? knownHead(repository.path) ?? null : null };
	};
	// As the main process does: a failed listing brings the diagnostic and no worktrees.
	// Each repository's worktrees in the order the person moved them into. Kept apart from the list, which stays in Timber's order.
	const worktreeOrders = new Map<string, string[]>();
	const asRead = (repository: Repository): Repository => {
		const saved = worktreeOrders.get(repository.path);
		if (saved) repository = { ...repository, worktrees: applyOrder(repository.worktrees, saved) };
		const diagnostic = timberFailures.get(repository.path);
		if (diagnostic === undefined || !repository.available) return withAskedBase(repository);
		// A failed read does not know whether there is anything to fetch, nor the remotes.
		const { nothingToFetch: _unknown, remotes: _unread, ...rest } = repository;
		return { ...rest, failure: diagnostic, setup: "unknown", fallbackBase: null, worktrees: [] };
	};
	/** A worktree of the pretend list as the main process finds it, or its refusal, ended by `consequence`. */
	const listedHere = (repositoryPath: string, worktreePath: string, consequence: string, folderThere?: (worktree: Worktree) => boolean) =>
		listedInMock(repositoryPath, worktreePath, current.find(candidate => candidate.path === repositoryPath), asRead, consequence, folderThere);
	let picked: string | null = samplePickableRepository.path;
	// Everything on the pretend disk: whatever was ever listed, plus one repository to add.
	const onDisk = new Map<string, Repository>([samplePickableRepository, ...repositories].map(repository => [repository.path, repository]));
	const owns = (repository: Repository, folder: string) =>
		repository.path === folder || repository.worktrees.some(candidate => candidate.path === folder);
	const add = (): AddRepositoryResult => {
		const folder = picked;
		if (folder === null) return { outcome: "cancelled" };
		const listed = current.find(repository => owns(repository, folder));
		if (listed) return { outcome: "already-listed", repository: listed.path };
		const found = [...onDisk.values()].find(repository => repository.available && owns(repository, folder));
		if (!found) return { outcome: "not-a-repository", folder };
		current = [...current, found];
		return { outcome: "added", repository: found };
	};
	// What a phone sees of the pretend disk, and the add it makes from there (issue 914).
	const hostFolders = createMockHostFolders(() => [...onDisk.values()]);
	const addFolderFound = (folder: string): AddHostRepositoryResult => {
		const found = hostFolders.locate(folder);
		if (found.outcome === "outside" || found.outcome === "missing") return found;
		if (found.outcome === "folder") return { outcome: "not-a-repository", folder };
		const listed = current.find(repository => repository.path === folder);
		if (listed) return { outcome: "already-listed", repository: listed.path };
		const repository = onDisk.get(folder);
		if (!repository?.available) return { outcome: "not-a-repository", folder };
		current = [...current, repository];
		return { outcome: "added", repository };
	};
	// The default agents repositories name live in memory too, by the primary checkout. None to start with.
	let repositoryAgents: RepositoryAgents = {};
	// The groups live in memory too, beside the list, by the same rules as the main process. None to start with.
	let groups: RepositoryGroup[] = structuredClone(options.sidebar?.groups ?? []);
	let membership: Record<string, string> = { ...options.sidebar?.membership };
	let groupIds = groups.length;
	const groupedList = (): GroupedList<{ path: string; group?: string }> => ({
		groups,
		repositories: current.map(({ path }) => (Object.hasOwn(membership, path) ? { path, group: membership[path]! } : { path })),
	});
	const { forgetWorktree, forgetTarget, keepOnly, seeArenas, forgetArena, snapshot: sidebarTagsNow, ...sidebarTagEngine } = createMockSidebarTags({
		...(options.sidebar ? { initial: options.sidebar.sidebarTags } : {}),
		knows: target => (target.kind === "repository" ? current.some(repository => repository.path === target.path) : groups.some(group => group.id === target.id)),
		savedTags: () => preferences.tags,
	});
	const remotes = createMockRemotes({ knows: path => current.some(repository => repository.path === path), emit });
	const { forgetIcon, ...sidebarIcons } = createMockSidebarIcons({
		knows: target => (target.kind === "repository" ? current.some(repository => repository.path === target.path) : groups.some(group => group.id === target.id)),
	});
	const { forgetPortAddress, ...portAddresses } = createMockPortAddresses(path => current.some(repository => repository.path === path));
	const changeGroups = async (change: (list: GroupedList<{ path: string; group?: string }>) => GroupChange<{ path: string; group?: string }>): Promise<RepositoryGroupsResult> => {
		const changed = change(groupedList());
		if (changed.outcome === "changed") {
			groups = changed.next.groups;
			membership = groupsOfList(changed.next).membership;
			current = applyOrder(current, changed.next.repositories.map(entry => entry.path));
		} else if (changed.outcome !== "unchanged") {
			return changed;
		}
		checkSidebar();
		return { outcome: "saved", groups: groupsOfList(groupedList()) };
	};
	// The layout lives in memory, for as long as this engine does.
	let layout: Layout = defaultLayout();
	let layoutFailure: string | null = null;
	// So do the preferences.
	let preferences: Preferences = options.sidebar ? { ...defaultPreferences(), tags: structuredClone(options.sidebar.tags) } : defaultPreferences();
	let preferencesFailure: string | null = null;
	// What the sidebar draws from the settings, told through `onSidebarChanged` whenever it differs from the last state told (issue 867).
	const sidebarNow = (): SidebarState => ({
		repositories: current.map(({ path }) => path),
		worktreeOrders: Object.fromEntries([...worktreeOrders].filter(([, order]) => order.length > 0).map(([path, order]) => [path, [...order]])),
		groups: groupsOfList(groupedList()),
		sidebarTags: sidebarTagsNow(),
		tags: structuredClone(preferences.tags),
		mergedName: preferences.mergedName,
		rowArrangement: rowArrangementOf(preferences),
	});
	let lastSidebar = sidebarNow();
	function checkSidebar(): void {
		const state = sidebarNow();
		if (sameSidebarState(lastSidebar, state)) return;
		lastSidebar = state;
		emit("sidebarChanged", structuredClone(state));
	}
	const botOverviews = new Map<string, BotOverview>();
	// The mock watches nothing: changes are acted out with `announceChange`. It only keeps what it was told.
	let attended: Attention | null = null;
	let unsaved = 0;
	let unsavedIn: readonly string[] = [];
	let removing: RemovalRow[] = [];
	// The other two parts of the main process's record of removals (src/bun/removals.ts): the phones' queue, and each Done under way.
	let phoneRemoving: RemovalRow[] = [];
	const applying = new Set<RemovalRow>();
	let ready = 0;
	const notices: StatusNotice[] = [];
	const alertSounds: { session: string; sound: SoundChoice }[] = [];
	const previews: SoundChoice[] = [];
	let pickedSound: string | null = "/home/me/sounds/bell.ogg";
	let previewEnding: SoundOutcome["outcome"] = "played";

	// Fetching, acted out: Fetch now only, ended as `fetchEnding` says. Nothing reaches a network.
	const fetches = new Map<string, RepositoryFetch>();
	// A test's own answer to every later look, in place of what the engine was made with.
	let timberNow: TimberStatus | null = null;
	const currentTimber = (): TimberStatus => timberNow ?? (timber === undefined ? mockTimberFor(preferences.timber) : typeof timber === "function" ? timber() : timber);
	let fetchEnding: FetchEnding = "fetches";
	let fetchDelay = 0;
	// How many pull requests mock agents opened with `gh pr create`, to number the next.
	let agentPullRequests = 0;
	const running = new Map<string, Promise<FetchResult>>();
	const seen: ForcePushSeen[] = [];
	const seenRounds: ReviewSeen[] = [];
	const fetchOf = (path: string): RepositoryFetch => fetches.get(path) ?? { repository: path, fetching: false, lastFetched: null, failure: null };
	const tellFetch = (status: RepositoryFetch) => {
		fetches.set(status.repository, status);
		emit("fetchChanged", structuredClone(status));
	};
	const announce = (path: string) => emit("repositoryChanged", path);
	let changeTimer: ReturnType<typeof setInterval> | null = null;
	let agentFiles = 0;
	/** Change every worktree of `path` on `branch`. Answers whether one was there. */
	const changeWorktree = (path: string, branch: string, change: (worktree: Worktree) => Worktree): boolean => {
		let found = false;
		current = current.map(repository => repository.path !== path ? repository : withFetchFlag({
			...repository,
			worktrees: repository.worktrees.map(candidate => {
				if (candidate.branch !== branch) return candidate;
				found = true;
				return change(candidate);
			}),
		}));
		return found;
	};
	/** Change the sync state of every worktree of `path` on `branch`. Answers whether one was there. */
	const changeSync = (path: string, branch: string, change: (sync: SyncState | null) => SyncState | null): boolean =>
		changeWorktree(path, branch, candidate => ({ ...candidate, sync: change(candidate.sync) }));

	// The sync of each base Sync base moved, by repository and branch, for its Undo.
	const syncedBases = new Map<string, SyncState | null>();
	// The Done dialog. As in the main process, what a preview printed stays here and the interface gets a name for it.
	const ignored = new Map<string, readonly string[]>(Object.entries(sampleIgnored));
	const heldPreviews = new Map<string, { text: string; repository: string; path: string; options: DoneOptions; expiresAt: number }>();
	let lastPreview = 0;
	let previewLifetime: number | null = null;
	let branchDeletionFails = false;
	let doneDelay = 0;
	const removalRefusals = new Map<string, string>(Object.entries(sampleRemovalRefusals));
	/** Branches whose review the pretend remote refuses to delete, with its words. */
	const reviewDeletionRefusals = new Map<string, string>();

	/**
	 * What Timber would print for a preview right now, or why there is none.
	 * `ran` is false when the app itself stopped before running Timber.
	 */
	const previewRecord = (repositoryPath: string, path: string, options: DoneOptions): { text: string } | { refused: string; ran?: false } => {
		const status = currentTimber();
		if (status.state !== "ready") return { refused: "Timber is not ready. Nothing was run.", ran: false };
		// A preview, as the main process's, also looks at a worktree whose folder is gone.
		const found = listedHere(repositoryPath, path, "Nothing was run.", () => true);
		if (!found.ok) return { refused: found.message, ran: false };
		const repository = current.find(candidate => candidate.path === repositoryPath)!;
		const target = found.worktree;
		// From here on Timber runs, and the words are its own.
		const ignoredHere = ignored.get(path) ?? [];
		const refusal = donePreviewRefusal(target, ignoredHere, options, repository.worktrees);
		if (refusal !== null) return { refused: refusal };
		const record = donePreviewFields(repository.path, path, target, ignoredHere, options);
		const expiresAt = Date.now() + (previewLifetime ?? DONE_PREVIEW_MINUTES * 60_000);
		return { text: `${JSON.stringify({ schemaVersion: 1, snapshot: fingerprint(JSON.stringify(record)), expiresAt, ...record })}\n` };
	};
	const snapshotOf = (text: string): unknown => (JSON.parse(text) as { snapshot: unknown }).snapshot;

	const previewDone = (repositoryPath: string, path: string, options: DoneOptions): DonePreviewResult => {
		const command = describeDonePreview(path, options);
		const printed = previewRecord(repositoryPath, path, options);
		if ("refused" in printed) return { outcome: "failed", failure: { command: printed.ran === false ? null : command, diagnostic: printed.refused, output: null } };
		// Read exactly as the main process reads what the real Timber prints.
		const reading = readDonePreview(printed.text);
		if (!reading.ok) return { outcome: "failed", failure: { command, diagnostic: reading.message, output: null } };
		const id = `mock-preview-${++lastPreview}`;
		heldPreviews.set(id, { text: printed.text, repository: repositoryPath, path, options, expiresAt: reading.preview.expiresAt });
		return { outcome: "previewed", id, preview: reading.preview };
	};

	/** Whether `applyDone` would get as far as running Timber: the preview is held for this worktree and current, Timber is ready, and it lists the worktree. */
	const removalRuns = (repositoryPath: string, path: string, id: string): boolean => {
		const approved = heldPreviews.get(id);
		if (approved?.repository !== repositoryPath || approved.path !== path || approved.expiresAt <= Date.now()) return false;
		const now = previewRecord(repositoryPath, path, approved.options);
		return !("refused" in now && now.ran === false);
	};

	const applyDone = (repositoryPath: string, path: string, id: string): DoneApplyResult => {
		const refused = (diagnostic: string): DoneApplyResult => ({ outcome: "failed", ran: false, failure: { command: null, diagnostic, output: null } });
		const approved = heldPreviews.get(id);
		heldPreviews.delete(id);
		if (!approved) return refused("The app no longer holds that preview, so there is nothing to approve. Nothing was run. Ask for a new preview.");
		if (approved.repository !== repositoryPath || approved.path !== path) return refused(`That preview is for ${approved.path}, not for ${path}. Nothing was run. Ask for a new preview.`);
		if (approved.expiresAt <= Date.now()) return refused("The preview expired. Nothing was run. Ask for a new preview.");

		// What Timber would write to its result file, read exactly as the main process reads the real one.
		const command = describeDoneApply(path);
		const approvedRecord = JSON.parse(approved.text) as { repository: unknown; worktree: { branch: string | null; head: string | null } };
		const ended = (diagnostic: string | null, printed: string, reviewCleanup?: unknown): DoneApplyResult => {
			const exitCode = diagnostic === null ? 0 : 1;
			const text = JSON.stringify({
				schemaVersion: 1, command: "done", outcome: diagnostic === null ? "succeeded" : "failed", exitCode,
				repository: approvedRecord.repository, worktree: approvedRecord.worktree, materialized: false, diagnostic,
				...(reviewCleanup === undefined ? {} : { reviewCleanup }),
			});
			return readDoneApply({ command, result: readTimberResult("done", text, exitCode), output: { text: printed, truncated: false } });
		};
		const now = previewRecord(repositoryPath, path, approved.options);
		if ("refused" in now) return now.ran === false ? refused(now.refused) : ended(now.refused, `error: ${now.refused}\n`);
		if (snapshotOf(now.text) !== snapshotOf(approved.text)) {
			const changed = "Worktree, files, settings or repository changed. Review the updated preview before removing.";
			return ended(changed, `error: ${changed}\n`);
		}

		const refusal = removalRefusals.get(path);
		if (refusal !== undefined) return ended(refusal, `error: ${refusal}\n`);

		// Timber reads the branch's pull request before it deletes anything, as done does with the upstream.
		const pullRequest = pullRequests.pullRequestEntryOf(repositoryPath, path);
		// The folder goes, and with it the worktree's place in the list and its tag.
		forgetWorktree(repositoryPath, path);
		current = current.map(repository => repository.path === repositoryPath
			? { ...repository, worktrees: repository.worktrees.filter(candidate => candidate.path !== path) }
			: repository);
		checkSidebar();
		ignored.delete(path);
		const { branch, head } = approvedRecord.worktree;
		if (branchDeletionFails && branch !== null && !approved.options.keepBranch) {
			const partial = `The worktree was removed from ${path}, but local branch ${branch} was not deleted: Could not conditionally delete local branch ${branch}. Local branch ${branch} was retained at ${head}. Inspect the branch and retry cleanup.`;
			return ended(partial, `error: ${partial}\n`);
		}
		return endReview(branch, approved.options, pullRequest, ended, `Removed worktree at ${path}\n`);
	};

	/** How the acted `timber done` ends once the worktree is gone: with what became of the branch's review, which the remote may refuse to delete. */
	const endReview = (branch: string | null, options: DoneOptions, pullRequest: PullRequestEntry | null, ended: (diagnostic: string | null, printed: string, reviewCleanup?: unknown) => DoneApplyResult, printed: string): DoneApplyResult => {
		if (branch === null || options.keepBranch) return ended(null, printed);
		const cleanup = doneReviewCleanup(branch, options, pullRequest);
		const failing = reviewDeletionRefusals.get(branch);
		if (failing === undefined || !cleanup.remote.outcome.startsWith("deleted")) return ended(null, printed, cleanup);
		const refused = { ...cleanup, remote: { ...cleanup.remote, outcome: "failed", diagnostic: failing } };
		return ended(`The remote refused to delete ${refused.remote.ref}: ${failing}`, printed, refused);
	};

	// "Open in editor", acted out with the same checks as the main process, and nothing started.
	let editorEnding: EditorEnding = "opens";
	let keyPlaces: KeyPlaces = { folder: sampleUninstallPlan.settingsFolder, phone: "keyring", agents: "keyring", slack: "keyring", computers: "keyring" };
	let keysStayLocked = false;
	let uninstallEnding: UninstallEnding = "uninstalls";
	const uninstalls: UninstallRequest[] = [];
	let restartEnding: RestartEnding = "restarts";
	let restarts = 0;
	let appUpdateEnding: AppUpdateEnding = "up-to-date";
	let appUpdate: AppUpdateState = { kind: "idle" };
	const appUpdateRequests: AppUpdateInstallRequest[] = [];
	let appUpdateInstallFailure: string | null = null;
	const setAppUpdate = (next: AppUpdateState) => {
		appUpdate = next;
		emit("appUpdateChanged", next);
	};
	/** What a look finds, told the way the main process tells it: checking first, then the answer. */
	const lookForAppUpdate = async () => {
		if (appUpdateEnding === "unavailable") return setAppUpdate({ kind: "unavailable", reason: UPDATES_FROM_SOURCE });
		setAppUpdate({ kind: "checking" });
		await Promise.resolve();
		if (appUpdateEnding === "offline") return setAppUpdate({ kind: "failed", stage: "check", message: "Unable to connect. Is the computer able to access the url?" });
		if (appUpdateEnding === "up-to-date") return setAppUpdate({ kind: "up-to-date", checkedAt: Date.now() });
		setAppUpdate({ kind: "downloading", version: MOCK_APP_UPDATE_VERSION });
		await Promise.resolve();
		setAppUpdate({ kind: "ready", version: MOCK_APP_UPDATE_VERSION });
	};
	const NOT_RESTARTABLE = "This copy of the app runs from source in /home/sam/timber-app, so it cannot restart itself. Quit it and run the command again to use the saved setting.";
	const NOT_INSTALLED = "This copy of the app was not installed, so there is nothing to uninstall. It runs from /home/sam/timber-app.";
	const launches: { request: OpenInEditorRequest; command: string }[] = [];
	const shown: string[] = [];
	// As the main process does: only a listed worktree whose folder is there (see src/bun/file-manager.ts).
	const showInFileManager = async (request: ShowInFileManagerRequest): Promise<ShowInFileManagerResult> => {
		const found = listedHere(request.repository, request.worktree, "No file manager was opened.");
		if (!found.ok) return { outcome: "failed", message: found.message };
		shown.push(request.worktree);
		return { outcome: "shown" };
	};
	const openInEditor = async (request: OpenInEditorRequest): Promise<OpenInEditorResult> => {
		const { editor } = preferences;
		if (editor === null) return { outcome: "not-configured" };
		const problem = editorListedProblem(request, current.find(candidate => candidate.path === request.repository), asRead);
		if (problem !== null) return problem;
		const built = editorLaunchOf(editor, request);
		if (!built.ok) return built.result;
		const { command } = built;
		// The main process never says "exited right after it started" for a terminal editor: it opens a session.
		switch (actedEditorEnding(editor.terminal, editorEnding)) {
			case "not-found":
				return {
					outcome: "not-found", command, executable: built.executable,
					message: `Could not start the editor. ${notFoundOnPath([built.executable, ...otherExecutableNames(built.executable)], MOCK_PATH, ":")} Use the full path in Settings, Editor.`,
				};
			case "fails":
				return { outcome: "failed", command, message: "The editor exited with code 1 right after it started. Try the command in a terminal to see why." };
			case "opens": {
				if (!editor.terminal) {
					launches.push({ request: structuredClone(request), command });
					return { outcome: "opened", command };
				}
				// As the main process does: a terminal editor starts in a new session of the worktree.
				const started = await terminals.openEditorTerminal(
					{ repository: request.repository, worktree: request.worktree, cols: 80, rows: 24 },
					launchOfEditor(built.executable, built.arguments),
				);
				return editorStartedResult(started, command);
			}
		}
	};

	// The Changes view, read from the pretend files with the same checks as the main process.
	const fileChangeLists = new Map<string, MockFileChange[]>();
	let fileChangeFailure: string | null = null;
	type Listed = { ok: true; worktree: Worktree } | { ok: false; outcome: "not-listed" | "failed"; message: string };
	/** `listedHere`, for what reads or writes pretend files, which `failFileChanges` makes fail. */
	const listedForChanges = (repositoryPath: string, worktreePath: string, consequence: string): Listed => {
		if (fileChangeFailure !== null) return { ok: false, outcome: "failed", message: fileChangeFailure };
		const found = listedHere(repositoryPath, worktreePath, consequence);
		return found.ok ? found : { ok: false, outcome: "not-listed", message: found.message };
	};
	const filesOf = (worktree: Worktree) => fileChangeLists.get(worktree.path) ?? derivedFileChanges(worktree);
	/** Acts out an agent adding a file in each worktree of a repository that is on disk. */
	const addAgentFile = (path: string) => {
		const repository = current.find(candidate => candidate.path === path);
		for (const worktree of repository?.worktrees ?? []) {
			if (!worktree.pathExists) continue;
			fileChangeLists.set(worktree.path, [...filesOf(worktree), { change: { area: "untracked", kind: "added", path: `src/agent-${++agentFiles}.ts`, previousPath: null, added: null, removed: null, version: "" }, patch: "" }]);
		}
	};
	/** A changed picture written over on the pretend disk: its entries that compare with the disk hold the new bytes, so their version changes. */
	const rewritePicture = (path: string, file: string, bytes: number[]) => {
		const worktree = current.flatMap(repository => repository.worktrees).find(candidate => candidate.path === path);
		if (worktree === undefined) return;
		const after = base64Of(new Uint8Array(bytes));
		fileChangeLists.set(path, filesOf(worktree).map(change => (change.change.path === file && change.change.area !== "staged" && change.images?.after !== undefined ? { ...change, images: { ...change.images, after } } : change)));
	};
	let indexWriteFailure: string | null = null;
	const indexWriteLog: { worktree: string; command: string }[] = [];
	/**
	 * A stage, unstage, or discard on the pretend files of a listed worktree,
	 * answered by `answer` with the main process's decision, which then lists
	 * them as changed. `ending` says what was not done.
	 */
	const writeChanges = async (
		request: IndexWriteRequest,
		ending: string,
		answer: (files: MockFileChange[], request: IndexWriteRequest, hasCommit: boolean) => { result: IndexWriteResult; files: MockFileChange[] | null },
	): Promise<IndexWriteResult> => {
		if (!writeRequestReadable(request)) return { outcome: "refused", message: `${INCOMPLETE_REQUEST} ${ending}` };
		const listed = listedForChanges(request.repository, request.worktree, ending);
		if (!listed.ok) return { outcome: "refused", message: listed.message };
		const { result, files } = answer(filesOf(listed.worktree), structuredClone(request), !noCommit.has(listed.worktree.path));
		if (result.outcome !== "written" || files === null) return result;
		indexWriteLog.push({ worktree: listed.worktree.path, command: result.command });
		if (indexWriteFailure !== null) return { outcome: "failed", command: result.command, message: indexWriteFailure };
		fileChangeLists.set(listed.worktree.path, files);
		return result;
	};
	/** Stage or unstage on the pretend files, as the main process would. */
	const writeIndex = (action: "stage" | "unstage", request: IndexWriteRequest) =>
		writeChanges(request, NOT_WRITTEN[action], (files, asked, hasCommit) => answerMockIndexWrite(files, action, asked, hasCommit));
	/** Discard on the pretend files, as the main process would. */
	const discardFiles = (request: DiscardRequest): Promise<DiscardResult> => writeChanges(request, NOT_DISCARDED, answerMockDiscard);
	/** Stash pretend files, as the main process would: they leave the list, and Stashes gets a line. */
	const stashFiles = async (request: StashRequest): Promise<StashResult> => {
		if (!stashRequestReadable(request)) return { outcome: "refused", message: `${INCOMPLETE_REQUEST} ${NOT_STASHED}` };
		const listed = listedForChanges(request.repository, request.worktree, NOT_STASHED);
		if (!listed.ok) return { outcome: "refused", message: listed.message };
		const { path } = listed.worktree;
		const { result, files, stashed, line } = answerMockStash(filesOf(listed.worktree), structuredClone(request), stashBranch(listed.worktree), !noCommit.has(path));
		if (result.outcome !== "written" || files === null || line === null) return result;
		indexWriteLog.push({ worktree: path, command: result.command });
		if (indexWriteFailure !== null) return { outcome: "failed", command: result.command, message: indexWriteFailure };
		fileChangeLists.set(path, files);
		mockHistory.addStash(request.repository, line, stashed);
		return result;
	};
	/** Pop, Apply, or Drop a pretend stash, as the main process would. */
	const stashAction = async (request: StashActionRequest): Promise<StashActionResult> => {
		if (!stashActionReadable(request)) return { outcome: "refused", message: `${INCOMPLETE_REQUEST} ${NOTHING_CHANGED}` };
		const listed = listedForChanges(request.repository, request.worktree, NOTHING_CHANGED);
		if (!listed.ok) return { outcome: "refused", message: listed.message };
		const { path } = listed.worktree;
		const stashes = mockHistory.stashesOf(request.repository);
		const { result, files, drop } = answerMockStashAction(filesOf(listed.worktree), structuredClone(request), stashes.hashes, stashes.files(request.stash.hash));
		if (result.outcome !== "done") return result;
		indexWriteLog.push({ worktree: path, command: result.command });
		if (indexWriteFailure !== null) return { outcome: "failed", command: result.command, message: indexWriteFailure };
		if (files !== null) fileChangeLists.set(path, files);
		if (drop) mockHistory.dropStash(request.repository, request.stash.index);
		return result;
	};
	const resolveConflict = async (request: ResolveConflictRequest): Promise<ResolveConflictResult> => {
		const listed = listedForChanges(request?.repository, request?.worktree, NOT_RESOLVED);
		if (!listed.ok) return { outcome: "refused", message: listed.message };
		const { path } = listed.worktree;
		const { result, files } = answerMockResolve(filesOf(listed.worktree), structuredClone(request));
		if (files === null || result.outcome !== "written") return result;
		if (indexWriteFailure !== null) return { outcome: "failed", command: result.command, message: indexWriteFailure };
		fileChangeLists.set(path, files);
		return result;
	};
	const finishOperation = async (request: FinishOperationRequest): Promise<FinishOperationResult> => {
		const listed = listedForChanges(request?.repository, request?.worktree, NOT_FINISHED[request?.action] ?? "Nothing was run.");
		if (!listed.ok) return { outcome: "refused", message: listed.message };
		const { path } = listed.worktree;
		const { result, files } = answerMockFinish(filesOf(listed.worktree), structuredClone(request), operations.get(path) ?? null);
		if (files === null || result.outcome !== "finished") return result;
		if (commitFailure !== null) return { outcome: "failed", command: result.command, message: commitFailure };
		endOperation(path);
		fileChangeLists.set(path, files);
		return result;
	};
	/** Nothing is in progress at `path` any more. A pretend rebase that ended puts its worktree back on the branch, as Git does. */
	const endOperation = (path: string) => {
		if (operations.get(path) === "rebase") {
			current = current.map(repository => ({ ...repository, worktrees: repository.worktrees.map(worktree => {
				const { rebasing, ...rest } = worktree;
				return worktree.path !== path || rebasing === undefined ? worktree : { ...rest, branch: rebasing, detached: false, sync: withSampleTarget(inSync(rebasing)) };
			}) }));
		}
		operations.delete(path);
	};
	/** As Git leaves a merge that stopped: in progress, with its files in conflict, or none when a hook rejected the commit. */
	const leaveMerge = (worktree: Worktree, conflicts: readonly string[]) => {
		const conflict = { ours: true, theirs: true, submodule: false };
		fileChangeLists.set(worktree.path, conflicts.map(path => ({
			change: { area: "conflicted", kind: "conflicted", path, previousPath: null, added: null, removed: null, version: "", conflict },
			patch: "",
		})));
		operations.set(worktree.path, "merge");
	};
	/** A merge that went through: level with the base, and ahead of the upstream by what it brought in, with its own commit unless the branch only moved forward. */
	const mergedIn = (repositoryPath: string, { branch, baseCounts }: Worktree) => {
		if (branch === null) return;
		const behind = baseCounts?.kind === "counted" ? baseCounts.behind : 0;
		const own = baseCounts?.kind === "counted" ? baseCounts.ahead : 0;
		const added = behind === 0 ? 0 : own === 0 ? behind : behind + 1;
		changeWorktree(repositoryPath, branch, worktree => ({
			...worktree,
			baseCounts: baseCounts?.kind === "counted" ? { kind: "counted", ahead: own === 0 || behind === 0 ? own : own + 1, behind: 0 } : worktree.baseCounts,
			sync: worktree.sync?.kind === "tracking" ? { ...worktree.sync, ahead: worktree.sync.ahead + added } : worktree.sync,
		}));
	};
	const mockGenerate = createMockGenerate();
	let commitFailure: string | null = null;
	let commitDelay = 0;
	const operations = new Map<string, GitOperation>();
	// A worktree given with files in conflict, as the sample's stopped rebase, starts with them as pretend files and its operation, so Changes shows them and resolving them clears its flag.
	for (const worktree of repositories.flatMap(repository => repository.worktrees)) {
		if (worktree.conflicts === undefined || worktree.changes.kind !== "known") continue;
		const conflict = { ours: true, theirs: true, submodule: false };
		fileChangeLists.set(worktree.path, worktree.changes.modified.slice(0, worktree.conflicts.files).map(path => ({
			change: { area: "conflicted", kind: "conflicted", path, previousPath: null, added: null, removed: null, version: "", conflict },
			patch: "",
		})));
		if (worktree.conflicts.operation !== null) operations.set(worktree.path, worktree.conflicts.operation);
	}
	/** A repository as listed, with each worktree's files in conflict from its pretend files and operation, as the main process reads them from Git (issue 839). */
	const listedWithConflicts = (repository: Repository): Repository => {
		const read = asRead(repository);
		return {
			...read,
			worktrees: read.worktrees.map(each => withForcePushable(each, knownHead(read.path))).map(({ conflicts: _given, ...worktree }) => {
				const files = (fileChangeLists.get(worktree.path) ?? []).filter(file => file.change.area === "conflicted").length;
				return files === 0 ? worktree : { ...worktree, conflicts: { files, operation: operations.get(worktree.path) ?? null } };
			}),
		};
	};
	/** The worktrees with no commit yet, by path. */
	const noCommit = new Set<string>();
	const commitLog: { worktree: string; message: string; commit: string }[] = [];
	/** Commit on the pretend files, as the main process would: the staged files leave the list and the branch is one more commit ahead of its upstream, or, never published, has one more commit no remote has. */
	const commitStaged = async (request: CommitRequest): Promise<CommitResult> => {
		if (commitDelay > 0) await new Promise(resolve => setTimeout(resolve, commitDelay));
		if (!writeRequestReadable(request) || typeof request.message !== "string") return { outcome: "refused", message: `${INCOMPLETE_REQUEST} ${NOT_COMMITTED}` };
		const listed = listedForChanges(request.repository, request.worktree, NOT_COMMITTED);
		if (!listed.ok) return { outcome: "refused", message: listed.message };
		const commit = pretendHash(`${listed.worktree.path}\0${commitLog.length}\0${request.message}`);
		const { result, files } = answerMockCommit(filesOf(listed.worktree), structuredClone(request), listed.worktree, operations.get(listed.worktree.path) ?? null, commit);
		if (result.outcome !== "committed" || files === null) return result;
		if (commitFailure !== null) return { outcome: "failed", command: result.command, message: commitFailure };
		fileChangeLists.set(listed.worktree.path, files);
		noCommit.delete(listed.worktree.path);
		commitLog.push({ worktree: listed.worktree.path, message: request.message, commit });
		const { branch } = listed.worktree;
		if (branch !== null) {
			changeSync(request.repository, branch, sync => {
				if (sync?.kind === "tracking") return { ...sync, ahead: sync.ahead + 1 };
				// A commit on a branch never published is one more that no remote has.
				if (sync?.kind === "unpublished") return { kind: "unpublished", unpushed: (sync.unpushed ?? 0) + 1 };
				return sync;
			});
		}
		return result;
	};
	const worktreeFiles = createMockWorktreeFiles();
	const mockLineBlame = createMockLineBlame();
	// The search in files: answers held back by query, the queries asked, and the stops (see `holdTextSearch`).
	const heldTextSearches = new Map<string, PromiseWithResolvers<void>>();
	const textSearchQueries: string[] = [];
	let textSearchStops = 0;
	/** A search in files over the pretend disk, answered as the main process answers (see src/bun/worktree-text-search.ts). */
	const searchTextNow = (request: WorktreeTextSearchRequest): WorktreeTextSearchResult => {
		const problem = textQueryProblem(request.query);
		if (problem !== null) return { outcome: "failed", message: `${problem} The files were not searched.` };
		const listed = listedForChanges(request.repository, request.worktree, "The files were not searched.");
		if (!listed.ok) return { outcome: listed.outcome, message: listed.message };
		const files = worktreeFiles.texts(listed.worktree.path, filesOf(listed.worktree));
		const { query, matchCase = !ignoresCase(query) } = request;
		const wholeWord = request.wholeWord === true;
		if (request.each !== true) return { outcome: "found", ...searchTexts(files, query, undefined, wholeWord, matchCase) };
		const { records, more } = matchingRecords(files, query, undefined, wholeWord, matchCase);
		const each = eachMatch(records, query, wholeWord, matchCase);
		// The pretend disk's version of a file is its own text.
		const versions = Object.fromEntries(each.matches.map(({ path }) => [path, { version: files.find(file => file.path === path)!.text }]));
		return { outcome: "found", matches: each.matches, cut: each.cut ? "rows" : more ? "matches" : null, files: versions };
	};
	let watchedFolders: WorktreeFolderWatch | null = null;
	let watchedShown: ShownFileWatch | null = null;
	/** As the main process: only a folder the window watches is heard. */
	const changeWorktreeFolder = (worktree: string, folder: string) => {
		if (!watchedFolders || watchedFolders.worktree !== worktree || !watchedFolders.folders.includes(folder)) return;
		const change = { repository: watchedFolders.repository, worktree, folder };
		emit("worktreeFolderChanged", change);
	};
	/**
	 * A saved file, as Git would list it next: modified in the row's counts,
	 * and in the Changes list where that is kept apart from them, unless it
	 * was changed on disk already. A status that could not be read stays so.
	 */
	const markModified = (repositoryPath: string, worktreePath: string, path: string) => {
		const marked = (worktree: Worktree): Worktree => {
			const { changes } = worktree;
			if (changes.kind !== "known" || changes.modified.includes(path) || changes.untracked.includes(path)) return worktree;
			return { ...worktree, changes: { ...changes, modified: [...changes.modified, path] } };
		};
		current = current.map(repository => repository.path !== repositoryPath ? repository : {
			...repository,
			worktrees: repository.worktrees.map(worktree => (worktree.path === worktreePath ? marked(worktree) : worktree)),
		});
		const saved = current.find(repository => repository.path === repositoryPath)?.worktrees.find(worktree => worktree.path === worktreePath);
		if (!saved || saved.changes.kind !== "known") return;
		const files = filesOf(saved);
		const onDiskAlready = files.some(({ change }) => change.path === path && (change.area === "unstaged" || change.area === "untracked" || change.area === "conflicted"));
		if (!onDiskAlready) fileChangeLists.set(worktreePath, [...files, modifiedSample(path)]);
	};
	/** A file saved over `before`: listed as modified, and its diff shows what was saved. */
	const markSaved = (repositoryPath: string, worktree: Worktree, path: string, before: string, text: string) => {
		const files = filesOf(worktree);
		markModified(repositoryPath, worktree.path, path);
		fileChangeLists.set(worktree.path, savedMockFile(files, path, before, text));
	};
	/** A new file, as Git would list it next: untracked in the row's counts and in the Changes list. */
	const markUntracked = (repositoryPath: string, worktreePath: string, path: string) => {
		const before = current.find(repository => repository.path === repositoryPath)?.worktrees.find(worktree => worktree.path === worktreePath);
		if (!before || before.changes.kind !== "known") return;
		// Read before the counts change, so the list made up from them does not hold the file already.
		const files = filesOf(before);
		current = current.map(repository => repository.path !== repositoryPath ? repository : {
			...repository,
			worktrees: repository.worktrees.map(worktree => worktree.path !== worktreePath || worktree.changes.kind !== "known" ? worktree
				: { ...worktree, changes: { ...worktree.changes, untracked: [...worktree.changes.untracked, path] } }),
		});
		fileChangeLists.set(worktreePath, [...files, emptyUntracked(path)]);
	};
	let writeDelay = 0;
	const chopFiles = createMockChops(emit);
	/** As the main process: a repository in the list, its main checkout's file. The mock's main checkouts are always there. */
	const listMockChops = (repositoryPath: string): ChopList => {
		const repository = current.find(candidate => candidate.path === repositoryPath);
		if (!repository) return { outcome: "not-listed", message: `${repositoryPath} is not a repository in this app's list. No chops were read.` };
		// As when the main checkout's folder is missing: Git cannot read it.
		if (!repository.available) return { outcome: "not-listed", message: `The folder of the main checkout, ${repositoryPath}, cannot be read. No chops were read.` };
		return chopFiles.list(repositoryPath, preferences.chops, preferences.fileChopSounds);
	};
	const portReader = createMockPorts();
	const speech = createMockSpeech(() => preferences, status => emit("speechChanged", status));

	const look = async () => structuredClone(currentTimber());
	const read = async <Result>(result: () => Result): Promise<Result> => {
		if (failure !== null) throw new Error(failure);
		return structuredClone(result());
	};
	let ending: CommandEnding = "succeeds";
	let rebaseEnding: RebaseEnding = "rebased";
	let mergeEnding: MergeEnding = "merged";
	/**
	 * As the main process does before a Timber command on one worktree: after
	 * the pretend command's delay, a repository from the list, a worktree it
	 * lists with its folder there, then a Timber that is ready. Answers them,
	 * or why not, ending "Nothing was run."
	 */
	async function readyWorktree(request: { repository: string; worktree: string }): Promise<{ ok: true; repository: Repository; worktree: Worktree } | { ok: false; diagnostic: string }> {
		if (commandMilliseconds > 0) await new Promise(resolve => setTimeout(resolve, commandMilliseconds));
		const found = listedHere(request.repository, request.worktree, "Nothing was run.");
		if (!found.ok) return { ok: false, diagnostic: found.message };
		const repository = current.find(candidate => candidate.path === request.repository)!;
		const { worktree } = found;
		const status = await look();
		if (status.state !== "ready") return { ok: false, diagnostic: "Timber is not ready. Nothing was run." };
		return { ok: true, repository, worktree };
	}
	/** The conflicted files of each worktree whose pretend rebase is paused, by path. */
	const pausedRebases = new Map<string, readonly string[]>();
	const syncEndingOf: Record<SyncActionKind, SyncEnding> = { pull: "pulled", push: "pushed", align: "aligned", "force-push": "force-pushed" };
	const syncRequests: SyncActionRequest[] = [];
	let syncGate: PromiseWithResolvers<void> | null = null;
	const syncHeld = () => syncGate?.promise;
	let pullRequestEnding: PullRequestEnding = "created";
	const headSubjects = new Map<string, string | null>();
	const branchLists = new Map<string, BranchSuggestion[] | null>();
	const listedBranches = (repository: Repository) =>
		branchLists.has(repository.path) ? branchLists.get(repository.path)! : branchesOf(repository, options.spareBranches ?? sampleSpareBranches);
	// The commit graph and the sections under it (issue 836), over pretend commits made from each repository's worktrees.
	const mockHistory = createMockHistory({
		listed: listedForChanges,
		repository: path => current.find(candidate => candidate.path === path),
		branches: repository => listedBranches(repository) ?? [],
		remotes: path => remotes.listRemotes(path),
	});
	const { commandMilliseconds = 0 } = options;
	const branchDelete = createMockBranchDelete({
		repository: path => current.find(candidate => candidate.path === path && candidate.available),
		timber: () => currentTimber(),
		branches: repository => listedBranches(repository) ?? [],
		history: mockHistory,
		remove: (repository, branch) => branchLists.set(repository.path, (listedBranches(repository) ?? []).filter(known => known.kind !== "local" || known.selector !== branch)),
		delay: () => commandMilliseconds,
	});
	// As the main process does: only with a usable Timber, and only in a repository from the list.
	const command = async (path: string, act: (repository: Repository) => { result: WorktreeCommandResult; created: Worktree | null; replaced?: Worktree }): Promise<WorktreeCommandResult> => {
		if (commandMilliseconds > 0) await new Promise(resolve => setTimeout(resolve, commandMilliseconds));
		if ((await look()).state !== "ready") return notRun("Timber is not ready.");
		const repository = current.find(candidate => candidate.path === path && candidate.available);
		if (!repository) return notRun(`${path} is not a repository in the app's list.`);
		const { result, created, replaced } = act(repository);
		if (created || replaced) {
			const kept = repository.worktrees.map(worktree => (replaced && worktree.path === replaced.path ? replaced : worktree));
			const changed = withFetchFlag({ ...repository, worktrees: inTimberOrder(created ? [...kept, created] : kept) });
			current = current.map(candidate => candidate === repository ? changed : candidate);
			onDisk.set(path, changed);
		}
		return structuredClone(result);
	};
	/**
	 * A save through Timber's settings commands sets a repository up: the
	 * repository's own settings, as Timber writes its `.timber.toml`, or the
	 * machine defaults, which every repository with none of its own then has.
	 */
	const saveSetup = (scope: TimberConfigScope, path: string | null) => {
		const saved = (repository: Repository): Repository =>
			scope === "repository" ? (repository.path === path ? { ...repository, setup: "repository" } : repository)
				: repository.setup === "none" ? { ...repository, setup: "machine" } : repository;
		current = current.map(saved);
		for (const [key, repository] of onDisk) onDisk.set(key, saved(repository));
	};
	// Landing finished branches (issue 1537): Timber's two commands are this mock's own.
	const landings = createMockLanding({
		repository: path => {
			const found = current.find(candidate => candidate.path === path);
			return found === undefined ? undefined : asRead(found);
		},
		branches: repository => (listedBranches(repository) ?? []).filter(branch => branch.kind === "local").map(branch => branch.selector),
		create: request => engine.newWorktree(request),
		pullRequest: request => engine.createPullRequest(request),
		emit,
		// What waits for a landing goes on (issue 1554).
		moved: repository => orchestration.landingChanged(repository),
		stepMilliseconds: commandMilliseconds,
	});
	// As the main process does: only a worktree listed right now, whose folder is there.
	const { attendSessions, orchestratorAgents, openSessions, sleepingAgents, sleepingOrchestratorWorktrees, lead, openPicked, unleadSleeping, followUpSessions, followUp, ...terminals } = createMockTerminals(listedHere, () => preferences.agents, () => currentTimber(), () => preferences.sessionNames, (...asked) => arenas.arenaLaunch(...asked),
	// Read when a workflow's agent starts, as the main process reads Timber's settings again then.
	repository => workflows.listWorkflows(repository), {
		...(options.savedSessions ? { savedSessions: options.savedSessions } : {}),
		...(options.terminalMilliseconds ? { terminalMilliseconds: options.terminalMilliseconds } : {}),
		emit,
		// As the main process does when where agents sleep changes: a sleeping chip that was closed frees its worker's place.
		sleepingLetGo: () => orchestration.placesFreed(),
		// As the main process hears it.
		onTurn: (session, turn) => orchestration.turn(session, turn),
		unsavedFiles: () => unsaved,
		multiplexers: () => preferences.multiplexers,
		// Told to each new session as it starts, as the main process tells it (issue 775).
		agentReviews: () => preferences.agentReviews,
		agentRules: () => ({ agentFollowUpsOff: preferences.agentFollowUpsOff, agentSignInKinds: preferences.agentSignInKinds }),
		// As Git would say in the worktree, before Timber is asked to resolve its rebase.
		rebasePaused: worktreePath => pausedRebases.has(worktreePath),
		resolveStarted: (repositoryPath, worktreePath) => {
			const branch = current.find(candidate => candidate.path === repositoryPath)?.worktrees.find(candidate => candidate.path === worktreePath)?.branch ?? null;
			addRebaseBackup(repositoryPath, worktreePath, branch);
		},
		keepSessions: () => preferences.keepSessions,
		recordTerminals: () => preferences.recordTerminals,
		openPullRequest: (path, worktreePath) => {
			const repository = current.find(candidate => candidate.path === path && candidate.available);
			const branch = repository?.worktrees.find(candidate => candidate.path === worktreePath)?.branch ?? null;
			if (!repository || branch === null) return null;
			agentPullRequests += 1;
			const pull = agentPullRequest(repository.name, branch, 900 + agentPullRequests);
			pullRequests.openedPullRequest(repository.path, worktreePath, pull);
			return pull.url;
		},
	});
	if (options.sampleAgents) {
		const sampleTerminals: SampleTerminals = {
			openTerminal: request => terminals.openTerminal(request),
			agentStatus: (id, report) => terminals.agentStatus(id, report),
			editFiles(repository, worktree, paths) {
				for (const path of paths) markModified(repository, worktree, path);
				announce(repository);
			},
		};
		startSampleAgents(sampleTerminals, options.sampleAgents, id => terminals.leaveOutOfSave(id)).catch(() => {
			// Then the build starts with the samples that opened, or none.
		});
	}
	// As the main process does, every change is weighed for a desktop notification and a sound, which are only kept here.
	const alertSettings = (): AlertSettings => ({ notify: preferences.statusNotifications, notifyStates: preferences.notifyStates, sounds: preferences.sounds });
	// Built further down, and heard by what is made before it.
	let madeOrchestration: Orchestration | null = null;
	const alerts = createCrewAlertRunner({
		attention: () => attended ?? assumedAttention,
		settings: alertSettings,
		muting: {
			mutes: (session, state) => madeOrchestration?.watch.mutes(session, state) ?? false,
			leads: repository => madeOrchestration?.watch.leads(repository) ?? true,
		},
		act: action => {
			if (action.kind === "sound") alertSounds.push({ session: action.session, sound: structuredClone(action.sound) });
			else if (action.kind === "withdraw") {
				const at = notices.findIndex(notice => notice.session === action.session);
				if (at !== -1) notices.splice(at, 1);
			} else {
				const at = notices.findIndex(notice => notice.session === action.notice.session);
				if (at === -1) notices.push(action.notice);
				else notices[at] = action.notice;
				if (action.sound !== null) alertSounds.push({ session: action.notice.session, sound: structuredClone(action.sound) });
			}
		},
	});
	subscriptions.onTerminalChanged(change => alerts.changed(change));
	const mockCrew = createMockCrew(() => terminals.listTerminals(), questions => {
		emit("crewQuestionsChanged", questions);
		madeOrchestration?.questionsChanged();
	});
	const { sessionChanged: crewSessionChanged, questions: _questions, has: _has, answers: _answers, answer: _answer, retell: retellCrew, ...crew } = mockCrew;
	subscriptions.onTerminalChanged(crewSessionChanged);
	const timberConfig = createMockTimberConfig(path => current.some(repository => repository.path === path), () => currentTimber(), saveSetup);
	const { workflowNames, ...workflows } = createMockWorkflows(path => current.some(repository => repository.path === path), () => currentTimber(), repository => timberConfig.effectiveWorkflows(repository));
	const pullRequests = createMockPullRequests(path => current.find(repository => repository.path === path && repository.available), () => currentTimber(), () => timberConfig.bitbucketLoginSaved());
	const issues = createMockIssues(path => current.find(repository => repository.path === path && repository.available), () => currentTimber());
	const pullRequestComments = createMockPullRequestComments(path => current.find(repository => repository.path === path && repository.available), () => currentTimber(), (repository, worktree) => pullRequests.pullRequestEntryOf(repository, worktree), listedHere);
	const reviewers = createMockReviewers(path => current.find(repository => repository.path === path && repository.available), () => currentTimber());
	const reviews = createMockReviews(path => current.find(repository => repository.path === path && repository.available), () => currentTimber());
	const reviewArtifacts = createMockReviewArtifacts(path => current.find(repository => repository.path === path && repository.available), () => currentTimber(), change => emit("reviewChanged", change));
	// As the main process links it (src/bun/engine-core.ts), over the pretend review and terminals.
	let lastReviewSend: Promise<unknown> = Promise.resolve();
	const reviewSend = createReviewSend({
		find: async ({ repository, worktree }) => listedHere(repository, worktree, "Nothing was sent."),
		review: request => reviewArtifacts.readReview(request),
		agents: async repository => ({ saved: preferences.agents, locations: await terminals.locateAgents(), pick: pickOf(repositoryAgents, repository) }),
		sessions: openSessions,
		paste: (id, text) => terminals.pasteTerminal(id, text),
		open: (request, gate) => terminals.openGatedTerminal(request, gate),
		removing: ({ repository, worktree }) => removalOf([...removing, ...phoneRemoving, ...applying], repository, worktree) !== null,
		// One at a time, so a second new agent is refused here too.
		inTurn: (_, task) => {
			const run = lastReviewSend.then(task);
			lastReviewSend = run.catch(() => {});
			return run;
		},
	});
	const issueMoves = createMockIssueMoves(path => current.find(repository => repository.path === path && repository.available), () => currentTimber(), (path, tracker) => sampleStatuses(tracker, timberConfig.effectiveTimberSettings(path)));
	const { move: moveIssue, listed: asMoved, ...moveSupport } = issueMoves;
	const issueFields = createMockIssueFields();
	const { peopleSupported, fieldsSupported, assigned, assigneeOf, made: madeInLists, ...issueLists } = createMockIssueLists(path => current.find(repository => repository.path === path && repository.available), () => currentTimber(), path => timberConfig.effectiveTimberSettings(path), asMoved, issueFields);
	const issueStatuses = createMockIssueStatuses(path => current.find(repository => repository.path === path && repository.available), () => currentTimber(), path => timberConfig.effectiveTimberSettings(path));
	const { commented, ...issueDetails } = createMockIssueDetails(path => current.find(repository => repository.path === path && repository.available), () => currentTimber(), path => timberConfig.effectiveTimberSettings(path), () => issueStatuses.detailsSupported(), assigneeOf, issueFields.priorityOf);
	const { addRebaseBackup, ...backups } = createMockBackups({
		listed: path => current.find(repository => repository.path === path && repository.available),
		listedWorktree: listedHere,
		timber: () => currentTimber(),
		// As Git's rebase state names it: the branch of a worktree whose pretend rebase stopped on conflicts.
		pausedBranch: (repositoryPath, worktreePath) => pausedRebases.has(worktreePath)
			? current.find(candidate => candidate.path === repositoryPath)?.worktrees.find(candidate => candidate.path === worktreePath)?.branch ?? null
			: undefined,
		// As `git worktree add -b` would: the recovery worktree is listed from now on, in Timber's order.
		addWorktree: (repositoryPath, path, branch) => {
			current = current.map(repository => repository.path !== repositoryPath ? repository : {
				...repository,
				worktrees: inTimberOrder([...repository.worktrees, {
					id: worktreeId(`${repositoryPath}/.git`, { path, canonicalPath: path }),
					path, canonicalPath: path, branch, head: "1111111111111111111111111111111111111111",
					primary: false, detached: false, locked: false, prunable: false, pathExists: true,
					changes: { kind: "known", modified: [], untracked: [] }, base: { kind: "unassigned" }, sync: { kind: "unpublished" }, issue: null, baseCounts: null,
				}]),
			});
		},
		delay: () => options.commandMilliseconds ?? 0,
	});
	const arenas = createMockArenas({
		listed: path => current.find(repository => repository.path === path && repository.available),
		timber: () => currentTimber(),
		// As Timber's `git worktree add -b` would: each attempt is listed from now on, in Timber's order.
		addWorktree: (repositoryPath, path, branch, issue) => {
			current = current.map(repository => repository.path !== repositoryPath ? repository : {
				...repository,
				worktrees: inTimberOrder([...repository.worktrees, {
					id: worktreeId(`${repositoryPath}/.git`, { path, canonicalPath: path }),
					path, canonicalPath: path, branch, head: "2222222222222222222222222222222222222222",
					primary: false, detached: false, locked: false, prunable: false, pathExists: true,
					changes: { kind: "known", modified: [], untracked: [] }, base: { kind: "unassigned" }, sync: { kind: "unpublished" }, issue, baseCounts: null,
				}]),
			});
		},
		removeWorktree: (repositoryPath, path) => {
			current = current.map(repository => repository.path === repositoryPath ? { ...repository, worktrees: repository.worktrees.filter(candidate => candidate.path !== path) } : repository);
		},
		endSessionsIn: async paths => {
			const inThem = async () => (await terminals.listTerminals()).filter(session => paths.includes(session.path));
			await Promise.all((await inThem()).map(session => terminals.closeTerminal(session.id)));
			return (await inThem()).filter(session => session.state.kind === "running").map(session => session.name);
		},
		runningIn: async paths => (await terminals.listTerminals()).filter(session => paths.includes(session.path) && session.state.kind === "running").map(session => session.name),
		hasBranch: (repositoryPath, branch) => current.some(repository => repository.path === repositoryPath && repository.worktrees.some(worktree => worktree.branch === branch)),
		delay: () => options.commandMilliseconds ?? 0,
	});
	const bots = createMockBots({
		listed: path => current.find(repository => repository.path === path && repository.available),
		listedWorktree: listedHere,
		timber: () => currentTimber(),
		// As Timber's take would: the taken issue's worktree is listed from now on, in Timber's order.
		addWorktree: (repositoryPath, path, branch) => {
			current = current.map(repository => repository.path !== repositoryPath ? repository : {
				...repository,
				worktrees: inTimberOrder([...repository.worktrees, {
					id: worktreeId(`${repositoryPath}/.git`, { path, canonicalPath: path }),
					path, canonicalPath: path, branch, head: "3333333333333333333333333333333333333333",
					primary: false, detached: false, locked: false, prunable: false, pathExists: true,
					changes: { kind: "known", modified: [], untracked: [] }, base: { kind: "unassigned" }, sync: { kind: "unpublished" }, issue: null, baseCounts: null,
				}]),
			});
		},
		delay: () => options.commandMilliseconds ?? 0,
		// The primary checkout's registered path is the repository's path.
		putFile: (repositoryPath, path, text) => worktreeFiles.set(repositoryPath, path, text),
		// A bot's agent is looked for as a prompt chop's is, with the agents as saved now.
		agents: async repositoryPath => ({ agents: preferences.agents, locations: await terminals.locateAgents(), pick: pickOf(repositoryAgents, repositoryPath) }),
		openPrompt: (request, text) => terminals.openChopTerminal(request, { kind: "prompt", text }),
		agentRules: () => ({ agentFollowUpsOff: preferences.agentFollowUpsOff, agentSignInKinds: preferences.agentSignInKinds }),
		askedByTeammate: async (repository, bot, key) => (await slack.slackItems(repository)).some(item => item.bot === bot && item.key === key && item.teammate),
		// A pr bot's pull request goes through the pretend `timber pr`, so it shows on the worktree's card.
		openPullRequest: request => engine.createPullRequest(request),
	});
	// The sample's slack-fixer is held here, connected; Connect Slack writes its app and owner into the bot's file, as the main process does.
	const slack = createMockSlack({
		emit,
		held: [
			{ repository: "/work/timber", bot: SAMPLE_SLACK_APP.bot, app: SAMPLE_SLACK_APP.app, owner: SAMPLE_SLACK_APP.owner },
			{ repository: "/work/timber", bot: SAMPLE_WATCH_APP.bot, app: SAMPLE_WATCH_APP.app, owner: SAMPLE_WATCH_APP.owner, watch: true },
		],
		isWatch: (repository, bot) => bots.isWatch(repository, bot),
		writeIds: (repository, bot, app, owner) => bots.writeSlack(repository, bot, () => ({ app, owner })),
		writeCallers: (repository, bot, members) => bots.writeSlack(repository, bot, slack => ({ callers: [...new Set([...slack.callers, ...members])] })),
	});
	const watch = createMockWatch({
		listed: path => current.some(repository => repository.path === path && repository.available),
		listBots: repository => bots.listBots(repository),
		connected: (repository, bot) => bot.settings?.slack?.app != null && slack.slackHoldsBotToken(repository, bot.name, bot.settings.slack.app),
		delay: () => options.commandMilliseconds ?? 0,
		emit,
	});
	const statusHooks = createMockStatusHooks(() => preferences.agents);
	const signIns = createMockSignIns(() => preferences.agents, () => terminals.locateAgents());
	const { plans, ...mockUsage } = createMockUsage(() => preferences.agents, () => terminals.locateAgents());
	// As the main process: a phone is shown what the last read of the plan limits gave (issue 1193).
	let shownAccounts: PlanAccount[] | null = null;
	const usage: typeof mockUsage = {
		...mockUsage,
		agentUsage: async request => {
			const answer = await mockUsage.agentUsage(request);
			shownAccounts = answer.map(planAccount);
			return answer;
		},
	};
	/** As the main process reads anew for a phone's Refresh, and has the window ask again. */
	const refreshPlanLimits: Engine["refreshPlanLimits"] = async ({ name }) => {
		await usage.agentUsage(name === undefined ? { fresh: true } : { fresh: true, name });
		emit("agentUsageChanged");
	};
	/** An update the pretend tracker took, with its assignee set as `--assignee` would; someone it would not take fails, and nothing was written. */
	function assignInMock(repository: string, key: string, assignee: string, result: Extract<IssueUpdateResult, { outcome: "updated" }>): IssueUpdateResult {
		const set = result.tracker === null ? undefined : assigned(repository, result.tracker, key, assignee);
		if (set !== undefined) return { ...result, assignee: { outcome: "set", id: set.id } };
		const { outcome: _updated, ...detail } = result;
		const refused = { ...detail, assignee: { outcome: "unknown-person" as const, id: assignee }, comment: detail.comment === "added" ? "not-attempted" as const : detail.comment };
		return { outcome: "failed", reason: "failed", message: `timber __app-issue-update failed: ${assignee} cannot be assigned ${key}. Nothing was written.`, detail: refused };
	}

	/**
	 * An update the pretend tracker took, with its priority, sprint,
	 * milestone, and labels set as Timber would set them; a value it does not
	 * have fails, and nothing was written.
	 */
	function setFieldsInMock(key: string, update: IssueUpdate, result: Extract<IssueUpdateResult, { outcome: "updated" }>): IssueUpdateResult {
		if (result.tracker === null) return result;
		const { parts, refused } = issueFields.change(result.tracker, key, update);
		if (!refused) return { ...result, ...parts, labels: { added: [...(update.addLabels ?? [])], removed: [...(update.removeLabels ?? [])] } };
		const { outcome: _updated, ...detail } = result;
		return { outcome: "failed", reason: "failed", message: `timber __app-issue-update failed: The tracker has no such value for ${key}. Nothing was written.`, detail: { ...detail, ...parts } };
	}

	/** What a Timber without `--assignee`, or without `--priority`, `--sprint`, and `--milestone`, answers: it refuses the option before it reads or writes anything. Null when the Timber acted out has them. */
	function refusedByOlderTimber(update: IssueUpdate): IssueUpdateResult | null {
		if (update.assignee !== undefined && !peopleSupported()) return { outcome: "failed", reason: "unsupported", message: UNSUPPORTED_ASSIGNEE_MESSAGE, detail: null };
		const fields = update.priority !== undefined || update.sprint !== undefined || update.milestone !== undefined;
		return fields && !fieldsSupported() ? { outcome: "failed", reason: "unsupported", message: UNSUPPORTED_FIELDS_MESSAGE, detail: null } : null;
	}

	// What Dispatch keeps (issue 1091): the workers and the queue last as long as the mock.
	const savedDispatches = new Map<string, SavedDispatches>();
	const dispatchRecords = createDispatchRecords(memoryDispatchStorage(savedDispatches));
	// The timber sample has workers that merged before (issue 1248).
	const sampled = current.find(repository => repository.path === browserTimberRepository.path);
	if (sampled !== undefined) savedDispatches.set(sampled.path, { ...NO_DISPATCHES, scorecard: sampleScorecard(Date.now()) });
	let runnerIds = 0;
	/** `gh-merge-base` of each branch, by repository and branch: what the main process keeps in Git's config (issue 1241). */
	const mergeBases = new Map<string, string>();
	/** A repository as listed now, copied, or null. */
	const listedNow = async (path: string) => structuredClone(current.find(repository => repository.path === path) ?? null);
	// The runners of Orchestration, linked as the main process links them (../../shared/orchestration-wiring.ts). What the engine
	// itself answers is asked of it each time, so a test that replaces a method is heard.
	const merging = createMockMerging({ listNow: repository => pullRequests.listNow(repository), mergedPull: (repository, url) => pullRequests.mergedPull(repository, url) });
	const orchestration = createOrchestration({
		saved: dispatchRecords,
		merging,
		landing: repository => landings.readLanding(repository),
		repositories: async () => current.map(repository => repository.path),
		includes: async path => current.some(repository => repository.path === path),
		find: listedNow,
		known: listedNow,
		preferences: async () => preferences,
		// As `mockProgramOf`: the picked agent, else the one the executable is by name.
		programOf: programByName,
		// Every saved agent of the mock is there to start.
		installed: () => true,
		workflows: repository => workflows.listWorkflows(repository),
		setupWait: repository => engine.readSetupWait(repository),
		create: request => engine.newWorktree(request),
		open: (request, prompt) => prompt === undefined ? terminals.openTerminal(request) : terminals.openChopTerminal(request, prompt),
		close: session => terminals.closeTerminal(session),
		sessions: openSessions,
		agentsIn: followUpSessions,
		type: followUp,
		sleeping: sleepingAgents,
		...plans,
		orchestratorAgents,
		// What sleeps in the mock names no orchestrator's agent: they are among `orchestratorAgents`.
		sleepingOrchestrators: () => [],
		sleepingOrchestratorWorktrees,
		lead,
		openPicked,
		unleadSleeping,
		locateAgents: () => terminals.locateAgents(),
		agentPick: async repository => pickOf(repositoryAgents, repository),
		async setMergeBase(repository, branch, next, onlyIf) {
			const key = `${repository}\0${branch}`;
			const current = mergeBases.get(key) ?? null;
			if (current === next) return true;
			if (current !== onlyIf) return false;
			if (next === null) mergeBases.delete(key);
			else mergeBases.set(key, next);
			return true;
		},
		// The mock has one copy of the app, which never quits.
		copy: { sessionsKnown: () => true, quitting: () => false, hostTaken: () => false, sessionsElsewhere: () => false, openedElsewhere: () => false },
		listIssues: request => engine.listIssues(request),
		readIssueDetails: request => engine.readIssueDetails(request),
		searchIssues: request => engine.searchIssues(request),
		arenas: { list: repository => engine.listArenas(repository), tools: repository => engine.listArenaTools(repository), create: request => engine.newArena(request) },
		updateIssue: (repository, key, update) => engine.updateIssue(repository, key, update),
		trackers: repository => engine.readIssueTrackers(repository),
		createIssue: (repository, request) => engine.createIssue(repository, request),
		// The read that tells no runner, as the main process's reader.
		readPullRequests: repository => pullRequests.readPullRequests(repository),
		history: async (repository, branch) => mockPullRequestHistory(await pullRequests.readPullRequests(repository), branch, Date.now()),
		readReview: request => reviewArtifacts.readReview(request),
		questions: () => mockCrew.questions(),
		has: session => mockCrew.has(session),
		answer: (request, from) => mockCrew.answer(request, from),
		reportsSaved: async () => {},
		// The mock runs no Git: every worker has the same small change.
		changes: async () => ({ commits: ["1a2b3c4 Start the change"], committed: ["src/index.ts"], uncommitted: ["README.md"] }),
		newId: () => `runner-${(runnerIds += 1)}`,
		// A failing check sent back (issue 1246): every log is the sample one.
		checkLog: async () => sampleCheckLog,
		readAgain: repository => emit("pullRequestsChanged", repository),
		tellStuck: () => {},
		changed: announce,
		tell: {
			dispatches: state => emit("dispatchesChanged", state),
			followUps: list => emit("followUpsChanged", list),
			workerLimits: list => emit("workerLimitsChanged", list),
			crew: items => alerts.crew(items),
			reviewLoops: list => emit("reviewLoopsChanged", list),
			crewPlan: view => {
				retellCrew();
				emit("crewPlanChanged", view);
			},
			orchestratorSwitch: view => emit("orchestratorSwitchChanged", view),
		},
	});
	madeOrchestration = orchestration;
	const { dispatches, followUps, workerLimits, reviewLoops, crewPlans, orchestratorSwitches: switches, scorecard } = orchestration;
	mockCrew.answers(orchestration.crew);
	subscriptions.onTerminalChanged(change => orchestration.terminalChanged(change));
	subscriptions.onFetchChanged(status => {
		if (!status.fetching) orchestration.fetched(status.repository);
	});
	/** As the main process hears a listing: what is kept for a worktree it no longer names goes, then the runners are told. Take `mark` before the listing. */
	const heardListing = async (listings: readonly Repository[], mark: number) =>
		orchestration.listed(goodListings(listings), await dispatchRecords.forgetRemoved(listings, mark));
	// A worktree made or removed any way, which the main process hears from the listing that follows.
	subscriptions.onRepositoryChanged(path => void heardListing(current.filter(repository => repository.path === path).map(listedWithConflicts), dispatchRecords.mark()));
	const engine: MockEngine = {
		...subscriptions,
		...crew,
		async readOrchestrator(repository) {
			const listed = current.find(candidate => candidate.path === repository);
			if (listed === undefined) return null;
			const primary = listed.worktrees.find(worktree => worktree.path === repository);
			return orchestratorOffer(primary !== undefined && sleepingOrchestratorWorktrees().includes(primary.id), {
				listed: listed.available && primary?.pathExists === true,
				agents: preferences.agents, locations: await terminals.locateAgents(), pick: pickOf(repositoryAgents, repository), signInKinds: preferences.agentSignInKinds,
				role: roleFor(preferences.crews, repository, "orchestrator"),
			});
		},
		readCrewPlan: repository => crewPlans.read(repository),
		decideCrewPlan: decision => crewPlans.decide(decision),
		decideCrewTask: decision => crewPlans.decideAsk(decision),
		changeCrewWorkers: request => crewPlans.changeWorkers(request),
		pauseCrew: request => crewPlans.pause(request),
		changeCrewMerge: request => crewPlans.changeMerge(request),
		readFollowUps: repository => followUps.read(repository),
		changeFollowUp: request => followUps.change(request),
		readWorkerLimits: repository => workerLimits.read(repository),
		changeWorkerLimit: request => workerLimits.change(request),
		readOrchestratorSwitch: (repository, offers) => switches.read(repository, offers),
		changeOrchestrator: request => switches.change(request),
		pickOrchestrator: request => switches.pick(request),
		readScorecard: repository => scorecard.read(repository),
		clearScorecard: repository => scorecard.clear(repository),
		readReviewLoops: repository => reviewLoops.read(repository),
		changeReviewLoop: request => reviewLoops.change(request),
		// As the main process does, from the latest listing: what the transcripts of the sample would say.
		agentWorktreeParents: async repository => {
			const listed = current.find(candidate => candidate.path === repository);
			return listed?.available ? sampleParentsAmong(listed.worktrees.map(worktree => worktree.path)) : {};
		},
		...terminals,
		...arenas,
		// As the main process does: a listing says which arenas' headers can take a color, and the colors of those gone go.
		async listArenas(repository) {
			const list = await arenas.listArenas(repository);
			if (seeArenas(repository, list)) checkSidebar();
			return list;
		},
		// The main process reads a pick at the listing that follows it. Here none follows until a caller lists.
		pickArena: request => arenas.pickArena(request).finally(() => dispatches.settle(request.repository)),
		// As the main process does: a color left from an earlier arena of the same name goes.
		async newArena(request) {
			const result = await arenas.newArena(request);
			if (result.arena !== null && forgetArena(request.repository, result.arena.name)) checkSidebar();
			return result;
		},
		...bots,
		...slack,
		...watch,
		// As the tracker would: an issue New issue made is listed by the next read of its tracker's lists.
		async createIssue(repository, request) {
			const made = await bots.createIssue(repository, request);
			if (made.outcome === "created") madeInLists(repository, request, made);
			return made;
		},
		// As the tracker would: a comment it took is listed by the next read of the issue's details, an assignee shows on the next read, and so does a status the board asked for.
		async updateIssue(repository, key, update) {
			const refused = refusedByOlderTimber(update);
			if (refused !== null) return refused;
			// The board's moves always say which way they go; bots' updates never do, and keep the bots' answers.
			if (typeof update.status === "string" && typeof update.anyDirection === "boolean") return moveIssue(repository, key, update);
			const updated = await bots.updateIssue(repository, key, update);
			const assignedNow = updated.outcome === "updated" && typeof update.assignee === "string" ? assignInMock(repository, key, update.assignee, updated) : updated;
			const result = assignedNow.outcome === "updated" ? setFieldsInMock(key, update, assignedNow) : assignedNow;
			if (result.outcome === "updated" && result.tracker !== null && result.comment === "added" && typeof update.comment === "string") commented(repository, result.tracker, key, update.comment);
			return result;
		},
		...statusHooks,
		...createMockAgentSkill(() => preferences.agents),
		...signIns,
		...usage,
		refreshPlanLimits,
		...createMockPhone(emit),
		...createMockComputers(() => keyPlaces.computers === "unreadable"),
		...landings,
		...timberConfig,
		...createMockThemeFiles(),
		...sidebarIcons,
		...remotes,
		...sidebarTagEngine,
		async setWorktreeTag(request) {
			const result = await sidebarTagEngine.setWorktreeTag(request);
			checkSidebar();
			return result;
		},
		async setHeaderColor(target, color) {
			const result = await sidebarTagEngine.setHeaderColor(target, color);
			checkSidebar();
			return result;
		},
		...portAddresses,
		listTags: async () => structuredClone(preferences.tags),
		listStartableAgents: async () => foundNames(await terminals.locateAgents()),
		readDispatchAgents: async () => dispatchAgentsOf(preferences.agents, await terminals.locateAgents()),
		listSessionStarts: async () => sessionStartsOf(foundNames(await terminals.locateAgents()), preferences.agents.map(mockProgramOf), preferences.multiplexers),
		readSetupWait: repository => readSetupWaitWith(request => timberConfig.readTimberSettings(request), repository),
		readPullSetting: async () => structuredClone(preferences.pull),
		readShowIgnoredFiles: async () => preferences.showIgnoredFiles,
		readShowOrchestration: async () => preferences.showOrchestration,
		readMergedName: async () => preferences.mergedName,
		readRowArrangement: async () => rowArrangementOf(preferences),
		readPlanLimits: async () => ({ accounts: shownAccounts, colors: { ...preferences.planLimitsColors } }),
		...workflows,
		...createMockIssueTrackers(request => timberConfig.readTimberSettings(request)),
		...pullRequests,
		setMergeFacts: merging.setMergeFacts,
		merged: merging.merged,
		// As the main process: every read tells the runners that need it.
		readPullRequests: repository => orchestration.readPullRequests(repository),
		...pullRequestComments,
		...issues,
		...reviewers,
		...reviews,
		...reviewArtifacts,
		readReviewSend: request => reviewSend.read(request),
		sendReviewDecisions: request => reviewSend.send(request),
		...issueLists,
		...issueStatuses,
		...moveSupport,
		...issueDetails,
		...backups,
		// As a Linux machine where Auto left the renderer on.
		appInfo: async () => ({ version: APP_VERSION, rendering: { applies: true, dmabuf: true, decidedBy: "auto", choice: "auto", compositing: { on: true, decidedBy: "choice", choice: true } } }),
		timberStatus: look,
		recheckTimber: look,
		announceTimberChange: () => emit("timberChanged"),
		async listRepositories() {
			const mark = dispatchRecords.mark();
			const listed = await read(() => current.map(listedWithConflicts));
			await heardListing(listed, mark);
			return listed;
		},
		async loadRepository(path) {
			const mark = dispatchRecords.mark();
			const listed = await read(() => {
				const found = current.find(repository => repository.path === path && repository.available);
				return found ? listedWithConflicts(found) : null;
			});
			if (listed !== null) await heardListing([listed], mark);
			return listed;
		},
		async addRepository() {
			const result = structuredClone(add());
			checkSidebar();
			return result;
		},
		listHostFolders: async request => hostFolders.list(request),
		async addRepositoryFolder({ folder }) {
			const result = structuredClone(addFolderFound(folder));
			checkSidebar();
			return result;
		},
		async removeRepository(path) {
			current = current.filter(repository => repository.path !== path);
			savedDispatches.delete(path);
			orchestration.repositoryRemoved(path);
			layout = forgetRepository(layout, path);
			preferences = { ...preferences, pull: forgetSkippedRepository(preferences.pull, path), push: forgetSkippedRepository(preferences.push, path), reviewDelete: forgetReviewDeleteRepository(preferences.reviewDelete, path), crews: forgetCrewRepository(preferences.crews, path) };
			forgetIcon({ kind: "repository", path });
			forgetPortAddress(path);
			forgetTarget({ kind: "repository", path });
			repositoryAgents = forgetRepositoryAgent(repositoryAgents, path);
			worktreeOrders.delete(path);
			// Its group stays, as it does on disk.
			delete membership[path];
			checkSidebar();
			return { outcome: "removed" };
		},
		async reorderRepositories(order) {
			current = applyOrder(current, order);
			checkSidebar();
			return { outcome: "saved" };
		},
		listRepositoryAgents: async () => structuredClone(repositoryAgents),
		async reorderWorktrees(repository, order) {
			if (current.some(listed => listed.path === repository)) {
				if (order.length > 0) worktreeOrders.set(repository, orderWithShown(worktreeOrders.get(repository) ?? [], [...new Set(order)]));
				else worktreeOrders.delete(repository);
			}
			checkSidebar();
			return { outcome: "saved" };
		},
		listRepositoryGroups: async () => groupsOfList(groupedList()),
		async createRepositoryGroup(name, repository, parent) {
			// Numbered in the order they are made: an id is used up only by a group that was made.
			const id = `group-${groupIds + 1}`;
			const result = await changeGroups(list => createGroupIn(list, id, name, repository, parent ?? null));
			if (result.outcome === "saved") groupIds++;
			return result;
		},
		renameRepositoryGroup: (id, name) => changeGroups(list => renameGroupIn(list, id, name)),
		async deleteRepositoryGroup(id) {
			const result = await changeGroups(list => deleteGroupIn(list, id));
			layout = forgetGroup(layout, id);
			if (result.outcome === "saved") {
				forgetIcon({ kind: "group", id });
				forgetTarget({ kind: "group", id });
			}
			return result;
		},
		moveRepositoryGroup: (id, parent, before) => changeGroups(list => moveGroupIn(list, id, parent, before)),
		placeRepository: (path, group, order) => changeGroups(list => placeIn(list, path, group, order)),
		dispatchIssues: request => dispatches.dispatch(request),
		readDispatches: repository => dispatches.read(repository),
		async setDispatches(repository, saved) {
			savedDispatches.set(repository, structuredClone(saved));
			const next = await dispatches.read(repository);
			if (next !== null) emit("dispatchesChanged", next);
		},
		changeDispatchQueue: request => dispatches.changeQueue(request),
		newWorktree: request => command(request.repository, repository => actOutNew(repository, request, ending, workflowNames(repository.path))),
		openWorktree: request => command(request.repository, repository => actOutOpen(repository, request, ending, listedBranches(repository) ?? [], workflowNames(repository.path))),
		async rebaseWorktree(request) {
			const refuse = (diagnostic: string): RebaseResult => ({ outcome: "failed", ran: false, failure: { command: null, diagnostic, output: null } });
			const ready = await readyWorktree(request);
			if (!ready.ok) return refuse(ready.diagnostic);
			const { repository, worktree } = ready;
			const result = actOutRebase(repository, worktree, request, rebaseEnding);
			// As Git does: a rebase that stopped on conflicts stays paused there until it is continued or aborted.
			if (result.outcome === "conflicts") pausedRebases.set(worktree.path, result.conflicts);
			else if (result.outcome === "rebased" || result.outcome === "up-to-date") pausedRebases.delete(worktree.path);
			return structuredClone(result);
		},
		async mergeInBase(request) {
			const refuse = (diagnostic: string): MergeResult => ({ outcome: "failed", ran: false, failure: { command: null, diagnostic, output: null } });
			const ready = await readyWorktree(request);
			if (!ready.ok) return refuse(ready.diagnostic);
			const unsupported = whyNoMerge(currentTimber());
			if (unsupported !== null) return refuse(`${unsupported} Nothing was run.`);
			const { repository, worktree } = ready;
			const result = actOutMerge(repository, worktree, request, mergeEnding, operations.get(worktree.path) ?? null);
			if (result.outcome === "merged") mergedIn(repository.path, worktree);
			else if (result.outcome === "conflicts") leaveMerge(worktree, result.conflicts);
			else if (result.outcome === "failed" && mergeEnding === "hook") leaveMerge(worktree, []);
			return structuredClone(result);
		},
		async runSyncAction(request) {
			syncRequests.push(structuredClone(request));
			if (!isSyncActionKind(request.action)) return syncNotRun("pull", "The request names no sync action this app knows.");
			if (commandMilliseconds > 0) await new Promise(resolve => setTimeout(resolve, commandMilliseconds));
			await syncHeld();
			// As the main process does: a repository from the list, and a worktree it lists with its folder there.
			const found = listedHere(request.repository, request.worktree, "Nothing was run.");
			if (!found.ok) return { outcome: "failed", action: request.action, ran: false, failure: { command: null, diagnostic: found.message, output: null } };
			const repository = current.find(candidate => candidate.path === request.repository)!;
			const { worktree } = found;
			if (request.action === "push" || request.action === "force-push") {
				// Push and Force push run Timber, as the main process does, once it found the worktree.
				const status = await look();
				if (status.state !== "ready") return syncNotRun(request.action, "Timber is not ready.");
			}
			const remoteDefault = forgottenHeads.get(request.repository)?.remoteDefault ?? "main";
			const acted = actOutSyncAction[request.action](worktree, request, syncEndingOf[request.action], Date.now(), mockHash, remoteDefault);
			if (acted.sync !== null && worktree.branch !== null) {
				const after = acted.sync;
				if (keptBackup(acted.result)) syncedBases.set(`${repository.path}\0${worktree.branch}`, worktree.sync);
				changeSync(repository.path, worktree.branch, () => after);
			}
			return structuredClone(acted.result);
		},
		readAlign: request => read(() => {
			const found = listedHere(request.repository, request.worktree, "Nothing was read.");
			return found.ok ? readMockAlign(found.worktree, mockHash) : { outcome: "failed", message: found.message };
		}),
		readForcePush: request => read(() => {
			const found = listedHere(request.repository, request.worktree, "Nothing was read.");
			return found.ok ? readMockForcePush(found.worktree, mockHash) : { outcome: "failed", message: found.message };
		}),
		async setWorktreeBase(request) {
			const refuse = (diagnostic: string): SetBaseResult => ({ outcome: "failed", ran: false, failure: { command: null, diagnostic, output: null } });
			const ready = await readyWorktree(request);
			if (!ready.ok) return refuse(ready.diagnostic);
			const { repository, worktree } = ready;
			const { result, saved } = actOutSetBase(repository, worktree, request, listedBranches(repository) ?? []);
			if (saved) {
				// Timber keeps the base in the worktree's metadata, so the next read of the list shows it.
				const changed = { ...repository, worktrees: repository.worktrees.map(candidate => candidate === worktree ? saved : candidate) };
				current = current.map(candidate => candidate === repository ? changed : candidate);
				onDisk.set(repository.path, changed);
			}
			return structuredClone(result);
		},
		async createPullRequest(request) {
			const refuse = (diagnostic: string): CreatePullRequestResult => ({ outcome: "failed", ran: false, published: false, failure: { command: null, diagnostic, output: null } });
			const ready = await readyWorktree(request);
			if (!ready.ok) return refuse(ready.diagnostic);
			const { repository, worktree } = ready;
			const acted = actOutPullRequest(repository, worktree, request, pullRequestEnding);
			if (acted.opened) pullRequests.openedPullRequest(repository.path, worktree.path, acted.opened);
			return structuredClone(acted.result);
		},
		async readHeadSubject({ repository: path, worktree: worktreePath }) {
			const repository = current.find(candidate => candidate.path === path && candidate.available);
			const worktree = repository?.worktrees.find(candidate => candidate.path === worktreePath);
			if (!worktree) return null;
			if (headSubjects.has(worktree.path)) return headSubjects.get(worktree.path)!;
			return worktree.head === null ? null : `Work on ${worktree.branch ?? "a detached HEAD"}`;
		},
		endPullRequestResults(next) {
			// Called from the browser console too, where nothing checks the word.
			if (!isPullRequestEnding(next)) throw new Error(`Unknown ending: ${String(next)}`);
			pullRequestEnding = next;
		},
		setHeadSubject(path, subject) {
			headSubjects.set(path, subject);
		},
		readBase: request => read(() => {
			const found = current.find(repository => repository.path === request.repository && repository.available);
			return found && request.base.trim() !== "" ? readMockBase(found, request.base, listedBranches(found) ?? []) : null;
		}),
		async fetchBaseBranch(request) {
			const found = current.find(repository => repository.path === request.repository && repository.available);
			if (!found) return { outcome: "failed", message: `${request.repository} is not a repository in this app's list. Nothing was run.` };
			return fetchMockBase(found, request.remote, request.branch);
		},
		async syncBase(request) {
			const found = current.find(repository => repository.path === request.repository && repository.available);
			if (!found) return { outcome: "refused", message: `${request.repository} is not a repository in this app's list. Nothing was changed.` };
			const { result, level } = actOutSyncBase(found, request);
			// The branch's worktree, if it has one, is level with its upstream after, until Undo puts it back.
			if (level) changeSync(found.path, request.branch, sync => {
				syncedBases.set(`${found.path}\0${request.branch}`, sync);
				return sync?.kind === "tracking" ? { ...sync, ahead: 0, behind: 0 } : sync;
			});
			return structuredClone(result);
		},
		async undoSyncBase(request) {
			if (!current.some(repository => repository.path === request.repository && repository.available)) {
				return { outcome: "refused", message: `${request.repository} is not a repository in this app's list. Nothing was changed.` };
			}
			const result = actOutUndoSyncBase(request);
			const key = `${request.repository}\0${request.branch}`;
			if (result.outcome === "undone" && syncedBases.has(key)) {
				const before = syncedBases.get(key) ?? null;
				syncedBases.delete(key);
				changeSync(request.repository, request.branch, () => before);
			}
			return structuredClone(result);
		},
		listBranches: path => read(() => {
			const found = current.find(repository => repository.path === path && repository.available);
			return found ? listedBranches(found) : null;
		}),
		previewDone: async ({ repository, path, options }) => structuredClone(previewDone(repository, path, options)),
		async applyDone({ repository, path, preview }) {
			const row: RemovalRow = { repository, path, status: "removing" };
			applying.add(row);
			try {
				if (doneDelay > 0) await new Promise(resolve => setTimeout(resolve, doneDelay));
				// As the main process does: an approved removal ends the worktree's sessions before Timber runs (issue 1367).
				const inside = (await terminals.listTerminals()).filter(session => session.repository === repository && session.path === path);
				if (inside.length > 0 && removalRuns(repository, path, preview)) await Promise.all(inside.map(session => terminals.closeTerminal(session.id)));
				return structuredClone(applyDone(repository, path, preview));
			} finally {
				applying.delete(row);
			}
		},
		// A browser shows the page itself, so this only counts.
		windowReady() {
			ready += 1;
		},
		readyCalls: () => ready,
		reportUnsavedFiles(count, worktrees) {
			unsaved = count;
			unsavedIn = [...worktrees];
		},
		unsavedFilesReported: () => unsaved,
		unsavedWorktreesReported: () => unsavedIn,
		reportRemovals(rows) {
			removing = [...rows];
		},
		removalsReported: () => removing,
		setPhoneRemovals: rows => {
			phoneRemoving = [...rows];
			emit("phoneRemovalsChanged", structuredClone([...rows]));
		},
		attend(attention) {
			attended = attention;
			// As the main process does, for the save at quit: the selected worktree and the chip that shows there.
			attendSessions(attention);
			alerts.review();
		},
		endCommands(next) {
			// Called from the browser console too, where nothing checks the word.
			if (!isCommandEnding(next)) throw new Error(`Unknown ending: ${String(next)}`);
			ending = next;
			// Setup runs in its own session, so that is where "setup-fails" fails.
			terminals.endWorktreeSetups(next === "setup-fails" ? 1 : 0);
		},
		endSyncActions(next) {
			// Called from the browser console too, where nothing checks the word.
			if (!isSyncEnding(next)) throw new Error(`Unknown ending: ${String(next)}`);
			for (const action of actionsOfEnding(next)) syncEndingOf[action] = next;
		},
		syncActionRequests: () => structuredClone(syncRequests),
		holdSyncActions() {
			syncGate ??= Promise.withResolvers<void>();
		},
		releaseSyncActions() {
			syncGate?.resolve();
			syncGate = null;
		},
		endRebaseResults(next) {
			// Called from the browser console too, where nothing checks the word.
			if (!isRebaseEnding(next)) throw new Error(`Unknown ending: ${String(next)}`);
			rebaseEnding = next;
		},
		endMergeResults(next) {
			if (!isMergeEnding(next)) throw new Error(`Unknown ending: ${String(next)}`);
			mergeEnding = next;
		},
		setBranches(path, branches) {
			branchLists.set(path, branches);
		},
		loadLayout: async () => structuredClone(layout),
		async saveLayout(next) {
			if (layoutFailure !== null) return { outcome: "failed", message: layoutFailure };
			layout = readLayout(structuredClone(next));
			return { outcome: "saved" };
		},
		failLayoutSaves(message) {
			layoutFailure = message;
		},
		loadPreferences: async () => structuredClone(preferences),
		async savePreferences(change, repositoryPicks) {
			if (preferencesFailure !== null) return { outcome: "failed", message: preferencesFailure };
			const { preferences: next, unreadable } = applyPreferenceChange(preferences, structuredClone(change));
			if (unreadable.length > 0) return { outcome: "failed", message: `Nothing was saved, because these settings could not be read: ${unreadable.join(", ")}.` };
			// As the main process: the picks are saved with the agents, or nothing is.
			const picks = readRepositoryAgentChange(structuredClone(repositoryPicks ?? {}));
			if (picks === undefined) return { outcome: "failed", message: "Nothing was saved, because the default agents of the repositories could not be read." };
			const entries = current.map(({ path }) => ({ path, ...(pickOf(repositoryAgents, path) === null ? {} : { agent: pickOf(repositoryAgents, path)! }) }));
			const picked = withRepositoryAgents(entries, picks, preferences.agents, next.agents);
			if (!picked.ok) return { outcome: "failed", message: picked.message };
			repositoryAgents = repositoryAgentsOf(picked.entries);
			const timberChanged = !sameTimberChoice(preferences.timber, next.timber);
			const before = preferences;
			preferences = next;
			// As the main process: a running chop saved under another name is still the one its session runs.
			if (!samePersonalChops(before.chops, next.chops)) terminals.chopsSaved(before.chops, next.chops);
			followSpeechSwitch(speech.service, before, next);
			// As the main process: a tag removed takes its worktrees back to Work.
			keepOnly(next.tags);
			checkSidebar();
			alerts.review();
			// As the main process does: another Timber is looked for at once, and the window told.
			if (timberChanged) emit("timberChanged");
			orchestration.preferencesSaved(before, next);
			// As the main process does at its next beat: who may answer is asked again.
			retellCrew();
			return { outcome: "saved", preferences: structuredClone(preferences), ...(change.agents !== undefined || repositoryPicks !== undefined ? { repositoryAgents: structuredClone(repositoryAgents) } : {}) };
		},
		failPreferenceSaves(message) {
			preferencesFailure = message;
		},
		openInEditor: async request => structuredClone(await openInEditor(request)),
		showInFileManager: async request => structuredClone(await showInFileManager(structuredClone(request))),
		endEditorLaunches(next) {
			// Called from the browser console too, where nothing checks the word.
			if (!EDITOR_ENDINGS.includes(next)) throw new Error(`Unknown ending: ${String(next)}`);
			editorEnding = next;
		},
		launchedEditors: () => structuredClone(launches),
		shownFolders: () => [...shown],
		keyPlaces: async () => structuredClone(keyPlaces),
		setKeyPlaces(next) {
			keyPlaces = { ...keyPlaces, ...next };
		},
		async unlockKeys() {
			const given = (place: KeyPlace): KeyPlace => place === "unreadable" && !keysStayLocked ? "keyring" : place;
			keyPlaces = { ...keyPlaces, phone: given(keyPlaces.phone), agents: given(keyPlaces.agents), slack: given(keyPlaces.slack), computers: given(keyPlaces.computers) };
			return structuredClone(keyPlaces);
		},
		keepKeysLocked(locked) {
			keysStayLocked = locked;
		},
		uninstallPlan: async () => uninstallEnding === "unavailable" ? { available: false, reason: NOT_INSTALLED } : structuredClone(sampleUninstallPlan),
		async uninstall(request) {
			if (uninstallEnding === "unavailable") return { outcome: "unavailable", message: NOT_INSTALLED };
			if (uninstallEnding === "fails") return { outcome: "failed", message: "The uninstaller ended with exit code 1: error: InvalidUninstallManifest" };
			uninstalls.push(structuredClone(request));
			const kept = uninstallEnding === "keeps-settings" && request.forgetSettings;
			return { outcome: "uninstalled", settingsProblem: kept ? `EACCES: permission denied, unlink '${sampleUninstallPlan.settingsFolder}/settings.json'` : null };
		},
		endUninstalls(next) {
			// Called from the browser console too, where nothing checks the word.
			if (!UNINSTALL_ENDINGS.includes(next)) throw new Error(`Unknown ending: ${String(next)}`);
			uninstallEnding = next;
		},
		uninstallRequests: () => structuredClone(uninstalls),
		restartPlan: async () => restartEnding === "unavailable" ? { available: false, reason: NOT_RESTARTABLE } : { available: true },
		async restart() {
			if (restartEnding === "unavailable") return { outcome: "unavailable", message: NOT_RESTARTABLE };
			if (restartEnding === "fails") return { outcome: "failed", message: "Something kept the app open, so it did not restart. Try again in a moment." };
			restarts += 1;
			return { outcome: "restarting" };
		},
		endRestarts(next) {
			// Called from the browser console too, where nothing checks the word.
			if (!RESTART_ENDINGS.includes(next)) throw new Error(`Unknown ending: ${String(next)}`);
			restartEnding = next;
		},
		restartCount: () => restarts,
		...speech.controls,
		speechStatus: () => speech.service.status(),
		downloadSpeechModel: () => speech.service.download(),
		cancelSpeechDownload: () => speech.service.cancelDownload(),
		removeSpeechModel: () => speech.service.remove(),
		transcribeClip: request => speech.service.transcribe(request),
		cancelTranscription: async id => speech.service.cancel(id),
		appUpdate: async () => appUpdate,
		async checkForAppUpdate() {
			if (appUpdate.kind !== "unavailable" && appUpdate.kind !== "checking" && appUpdate.kind !== "downloading" && appUpdate.kind !== "installing") void lookForAppUpdate();
			return appUpdate;
		},
		async installAppUpdate(request) {
			if (appUpdate.kind !== "ready") return { outcome: "failed", message: "No update is ready to install yet." };
			const live = (await terminals.listTerminals()).filter(session => session.state.kind === "running").length;
			if (live > 0 && !request.endSessions) return { outcome: "sessions-running", live };
			appUpdateRequests.push(structuredClone(request));
			const ready = appUpdate;
			setAppUpdate({ kind: "installing", version: ready.version });
			if (appUpdateInstallFailure === null) return { outcome: "restarting" };
			// As the main process does: the update stays ready, and the answer says why.
			await Promise.resolve();
			setAppUpdate(ready);
			return { outcome: "failed", message: appUpdateInstallFailure };
		},
		failAppUpdateInstalls(message) {
			appUpdateInstallFailure = message;
		},
		endAppUpdateChecks(next) {
			// Called from the browser console too, where nothing checks the word.
			if (!APP_UPDATE_ENDINGS.includes(next)) throw new Error(`Unknown ending: ${String(next)}`);
			appUpdateEnding = next;
		},
		appUpdateInstalls: () => structuredClone(appUpdateRequests),
		async readFileChanges(request) {
			const listed = listedForChanges(request.repository, request.worktree, NO_CHANGES_READ);
			if (!listed.ok) return { outcome: listed.outcome, message: listed.message };
			return listMockFileChanges(filesOf(listed.worktree), listed.worktree, request.compare, operations.get(listed.worktree.path) ?? null, !noCommit.has(listed.worktree.path));
		},
		async readFileOverlaps(request) {
			const listed = current.find(candidate => candidate.path === request.repository);
			if (listed === undefined || !listed.available || listed.failure !== null) {
				return { ok: false, message: `Timber could not list the worktrees of ${request.repository}, so no files were compared.` };
			}
			const changed = [...new Set(request.worktrees)].flatMap(path => {
				const worktree = listed.worktrees.find(candidate => candidate.path === path && candidate.pathExists);
				if (worktree === undefined) return [];
				const files = compareMockFiles(filesOf(worktree), mockBase(worktree).usable ? "base" : "uncommitted");
				return [{ worktree: path, paths: changedPaths(files.map(file => file.change)) }];
			});
			return { ok: true, overlaps: fileOverlaps(changed), unread: [] };
		},
		async readFileDiff(request) {
			const listed = listedForChanges(request.repository, request.worktree, NO_CHANGES_READ);
			if (!listed.ok) return { outcome: listed.outcome, message: listed.message };
			return diffMockFileChange(filesOf(listed.worktree), listed.worktree, structuredClone(request));
		},
		async readFileImage(request) {
			const listed = listedForChanges(request.repository, request.worktree, NO_CHANGES_READ);
			if (!listed.ok) return { outcome: listed.outcome, message: listed.message };
			const files = filesOf(listed.worktree);
			return imageMockFileChange(files, listed.worktree, structuredClone(request), path => worktreeFiles.read(listed.worktree.path, path, files, true));
		},
		async readChangedFile(request) {
			const listed = listedForChanges(request.repository, request.worktree, NO_CHANGES_READ);
			if (!listed.ok) return { outcome: listed.outcome, message: listed.message };
			return textMockChangedFile(filesOf(listed.worktree), listed.worktree, structuredClone(request));
		},
		stageFiles: request => writeIndex("stage", request),
		unstageFiles: request => writeIndex("unstage", request),
		discardFiles,
		stashFiles,
		stashAction,
		resolveConflict,
		finishOperation,
		failIndexWrites(message) {
			indexWriteFailure = message;
		},
		indexWrites: () => structuredClone(indexWriteLog),
		commitStaged,
		failCommits(message) {
			commitFailure = message;
		},
		setCommitDelay(milliseconds) {
			commitDelay = milliseconds;
		},
		setOperation(path, operation) {
			if (operation !== "rebase") endOperation(path);
			if (operation !== null) operations.set(path, operation);
		},
		setNoCommit(path, none) {
			if (none) noCommit.add(path);
			else noCommit.delete(path);
		},
		commits: () => structuredClone(commitLog),
		async generateText(request) {
			const listed = listedForChanges(request.repository, request.worktree, NOT_GENERATED);
			if (!listed.ok) return { outcome: "refused", message: listed.message };
			return mockGenerate.generate(structuredClone(request), {
				worktree: listed.worktree,
				agents: preferences.agents,
				locations: await terminals.locateAgents(),
				choice: preferences.generateWith,
				staged: compareMockFiles(filesOf(listed.worktree), "uncommitted").filter(file => file.change.area === "staged").length,
				operation: operations.get(listed.worktree.path) ?? null,
			});
		},
		stopGenerating: id => mockGenerate.stop(id),
		...mockGenerate.controls,
		async readWorktreeFile(request) {
			const listed = listedForChanges(request.repository, request.worktree, FILE_NOT_READ);
			if (!listed.ok) return { outcome: listed.outcome, message: listed.message };
			return worktreeFiles.read(listed.worktree.path, request.path, filesOf(listed.worktree));
		},
		async readFileOutside(request) {
			return worktreeFiles.readOutside(request.path);
		},
		async readImageFile(request) {
			if (!("worktree" in request)) return worktreeFiles.readOutside(request.path, true);
			const listed = listedForChanges(request.repository, request.worktree, FILE_NOT_READ);
			if (!listed.ok) return { outcome: listed.outcome, message: listed.message };
			return worktreeFiles.read(listed.worktree.path, request.path, filesOf(listed.worktree), true);
		},
		async readFileStamp(request) {
			// The pretend disk has no times: the stamp is what a read as a picture would answer, which holds every byte, so any change of the bytes or the kind counts.
			if (!("worktree" in request)) return JSON.stringify(worktreeFiles.readOutside(request.path, true));
			const listed = listedForChanges(request.repository, request.worktree, FILE_NOT_READ);
			return listed.ok ? JSON.stringify(worktreeFiles.read(listed.worktree.path, request.path, filesOf(listed.worktree), true)) : "not-listed";
		},
		async writeWorktreeFile(request) {
			const listed = listedForChanges(request.repository, request.worktree, NOT_SAVED);
			if (!listed.ok) return { outcome: listed.outcome, message: listed.message };
			if (writeDelay > 0) await new Promise(resolve => setTimeout(resolve, writeDelay));
			const files = filesOf(listed.worktree);
			const before = worktreeFiles.read(listed.worktree.path, request.path, files);
			const answer = worktreeFiles.write(request, listed.worktree.path, files);
			mockLineBlame.saving(listed.worktree.path, request.path, before);
			const rewritten = before.outcome === "read" && before.content.kind === "text" && before.content.text === request.text;
			if (answer.outcome === "saved" && !rewritten && !mockIgnored(request.path)) {
				if (before.outcome === "read" && before.content.kind === "text") markSaved(request.repository, listed.worktree, request.path, before.content.text, request.text);
				else markModified(request.repository, listed.worktree.path, request.path);
			}
			return answer;
		},
		async createWorktreeFile(request) {
			const listed = listedForChanges(request.repository, request.worktree, NOT_CREATED);
			if (!listed.ok) return { outcome: listed.outcome, message: listed.message };
			const answer = worktreeFiles.create(listed.worktree.path, request.path, filesOf(listed.worktree));
			if (answer.outcome === "created" && !mockIgnored(request.path)) markUntracked(request.repository, listed.worktree.path, request.path);
			return answer;
		},
		async listWorktreeFolder(request) {
			const listed = listedForChanges(request.repository, request.worktree, "The folder was not listed.");
			if (!listed.ok) return { outcome: listed.outcome, message: listed.message };
			return worktreeFiles.list(listed.worktree.path, request.folder, filesOf(listed.worktree), request.ignored);
		},
		async listWorktreeFiles(request) {
			const listed = listedForChanges(request.repository, request.worktree, "The files were not listed.");
			if (!listed.ok) return { outcome: listed.outcome, message: listed.message };
			return worktreeFiles.files(listed.worktree.path, filesOf(listed.worktree), request.ignored);
		},
		async searchWorktreeText(request) {
			textSearchQueries.push(request.query);
			const answer = searchTextNow(request);
			const hold = heldTextSearches.get(request.query);
			if (hold === undefined) return answer;
			await hold.promise;
			return answer;
		},
		async blameLine(request) {
			const listed = listedForChanges(request.repository, request.worktree, "Git was not asked about the line.");
			if (!listed.ok) return { outcome: "unknown", message: listed.message };
			const files = filesOf(listed.worktree);
			const read = worktreeFiles.read(listed.worktree.path, request.path, files);
			const tracked = !mockIgnored(request.path) && !files.some(({ change }) => change.path === request.path && change.area === "untracked");
			return mockLineBlame.blame(request, tracked && read.outcome === "read" && read.content.kind === "text" ? read.content.text : null);
		},
		...mockLineBlame.controls,
		...mockHistory,
		...branchDelete,
		setTimberStatus(status) {
			timberNow = status;
		},
		async replaceWorktreeText(request) {
			const problem = replaceRequestProblem(request);
			if (problem !== null) return { outcome: "failed", message: `${problem} ${NOT_REPLACED}` };
			const listed = listedForChanges(request.repository, request.worktree, NOT_REPLACED);
			if (!listed.ok) return { outcome: listed.outcome, message: listed.message };
			const { repository, worktree } = request;
			const written: { path: string; count: number }[] = [];
			const skipped: { path: string; reason: string }[] = [];
			for (const { path, version, matches } of request.files) {
				const before = worktreeFiles.read(listed.worktree.path, path, filesOf(listed.worktree));
				// Saved as a file tab saves, so the rows and the Changes list follow.
				const count = await replaceMockFile(before, request, { path, version, matches }, text => engine.writeWorktreeFile({ repository, worktree, path, text, expected: version }));
				if (count === null) skipped.push({ path, reason: CHANGED_SINCE });
				else written.push({ path, count });
			}
			return { outcome: "replaced", files: written, skipped };
		},
		stopWorktreeTextSearch() {
			textSearchStops++;
		},
		holdTextSearch(query) {
			if (!heldTextSearches.has(query)) heldTextSearches.set(query, Promise.withResolvers<void>());
		},
		releaseTextSearch(query) {
			heldTextSearches.get(query)?.resolve();
			heldTextSearches.delete(query);
		},
		textSearches: () => ({ queries: [...textSearchQueries], stops: textSearchStops }),
		watchWorktreeFolders(folders) {
			watchedFolders = folders === null ? null : structuredClone(folders);
		},
		watchedWorktreeFolders: () => structuredClone(watchedFolders),
		watchShownFiles(watch) {
			watchedShown = structuredClone(watch);
		},
		watchedShownFiles: () => structuredClone(watchedShown),
		tellShownFile: news => emit("shownFileNews", structuredClone(news)),
		changeWorktreeFolder,
		async listChops(request) {
			return listMockChops(request.repository);
		},
		async readChopOptions(repository) {
			if (!current.some(candidate => candidate.path === repository)) return null;
			return chopOptionsOf(preferences, repository, preferences.agents, await terminals.locateAgents(), pickOf(repositoryAgents, repository));
		},
		async runChop(request) {
			// The pretend terminals check the worktree is listed, with its folder there, as the main process does.
			// The default agent is looked for as the pretend terminals look (their `missing` executables), with the agents as saved now.
			const agents = preferences.agents;
			return chopFiles.run(structuredClone(request), listMockChops(request.repository), terminals, agents, await terminals.locateAgents(), preferences.playChopSounds, pickOf(repositoryAgents, request.repository));
		},
		...chopFiles.controls,
		async readPorts(request) {
			// As the main process: nothing is read while the window is hidden.
			if (attended?.visible === false) return { outcome: "hidden" };
			const repository = current.find(candidate => candidate.path === request.repository);
			const worktrees = repository?.available ? asRead(repository).worktrees : [];
			const target = repository?.available && asRead(repository).failure === null ? worktrees.find(candidate => candidate.path === request.worktree) : undefined;
			if (!target || !target.pathExists) return { outcome: "not-listed", message: `Timber lists no worktree at ${request.worktree} in ${request.repository}. No ports were read.` };
			return portReader.read(target, worktrees);
		},
		async readContainers({ repository }) {
			if (attended?.visible === false) return { outcome: "hidden" };
			const asked = current.find(candidate => candidate.path === repository);
			if (!asked) return { outcome: "not-listed", message: `${repository} is not a repository in this app's list. No containers were read.` };
			if (!asked.available) return { outcome: "not-listed", message: `Git could not list the worktrees of ${repository}. No containers were read.` };
			// Git lists the worktrees also while Timber cannot, so a pretend Timber failure hides none here.
			return portReader.readContainers(repository, current);
		},
		actOnContainers: request => portReader.actOnContainers(request),
		...portReader.controls,
		setFileChanges(path, files) {
			if (files === null) fileChangeLists.delete(path);
			else fileChangeLists.set(path, structuredClone(files));
		},
		failFileChanges(message) {
			fileChangeFailure = message;
		},
		setWorktreeFile(worktree, path, file) {
			worktreeFiles.set(worktree, path, structuredClone(file));
			if (file !== null && typeof file !== "string" && file.kind === "bytes") rewritePicture(worktree, path, file.bytes);
			const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
			changeWorktreeFolder(worktree, folder);
		},
		readWorktreeFileNow(worktree, path) {
			const result = worktreeFiles.read(worktree, path, []);
			return result.outcome === "read" && result.content.kind === "text" ? result.content.text : null;
		},
		delayFileSaves(milliseconds) {
			writeDelay = milliseconds;
		},
		setChanges(path, files) {
			if (files.ignored) ignored.set(path, files.ignored);
			current = current.map(repository => ({
				...repository,
				worktrees: repository.worktrees.map(candidate => {
					if (candidate.path !== path) return candidate;
					const before = candidate.changes.kind === "known" ? candidate.changes : { modified: [], untracked: [] };
					return { ...candidate, changes: { kind: "known", modified: files.modified ?? before.modified, untracked: files.untracked ?? before.untracked } };
				}),
			}));
		},
		expirePreviewsAfter(milliseconds) {
			previewLifetime = milliseconds;
		},
		failBranchDeletion(fail) {
			branchDeletionFails = fail;
		},
		refuseRemovals(path, diagnostic) {
			if (diagnostic === null) removalRefusals.delete(path);
			else removalRefusals.set(path, diagnostic);
		},
		refuseReviewDeletion(branch, diagnostic) {
			if (diagnostic === null) reviewDeletionRefusals.delete(branch);
			else reviewDeletionRefusals.set(branch, diagnostic);
		},
		setDoneDelay(milliseconds) {
			doneDelay = milliseconds;
		},
		setRepositories(next) {
			current = next;
			for (const repository of next) onDisk.set(repository.path, repository);
		},
		pickFolder(folder) {
			picked = folder;
		},
		attention: () => attended,
		notices: () => structuredClone(notices),
		alertSounds: () => structuredClone(alertSounds),
		previewSounds: () => structuredClone(previews),
		pickSoundFile(path) {
			pickedSound = path;
		},
		endSoundPreviews(outcome) {
			previewEnding = outcome;
		},
		async chooseSoundFile(): Promise<ChooseSoundResult> {
			if (pickedSound === null) return { outcome: "cancelled" };
			// As the main process does: only a path the preference would accept.
			const read = readSoundChoice({ kind: "custom", path: pickedSound });
			return read?.kind === "custom" ? { outcome: "chosen", path: read.path } : { outcome: "refused", message: "The app cannot play that file. Choose a WAV, Ogg, FLAC, MP3, or AIFF file." };
		},
		async playSound(choice) {
			previews.push(structuredClone(choice));
			return { outcome: previewEnding };
		},
		clickNotice(id) {
			const repository = crewNoticeRepository(id);
			if (repository === null) emit("showSession", id);
			else emit("showOrchestration", repository);
		},
		typeTimberNew(path, name, agent, { setup, workflow, session } = {}) {
			const repository = current.find(candidate => candidate.path === path && candidate.available);
			// Timber in a terminal works in any repository, listed or not; one not in the list makes a pretend worktree beside it.
			let worktree = `${path}-worktrees/${name}`;
			if (repository) {
				const { created } = actOutNew(repository, { repository: path, name, base: null }, "succeeds");
				if (!created) return null;
				const changed = { ...repository, worktrees: inTimberOrder([...repository.worktrees, created]) };
				current = current.map(candidate => candidate === repository ? changed : candidate);
				onDisk.set(path, changed);
				worktree = created.path;
			}
			const handoff: WorktreeHandoff = { repository: path, worktree, agent, ...(workflow === undefined ? {} : { workflow }), ...(setup === undefined ? {} : { setup }), ...(session === undefined ? {} : { session }) };
			emit("worktreeHandedOff", structuredClone(handoff));
			return handoff;
		},
		announceChange: announce,
		announceChangesEvery(path, milliseconds, adding = false) {
			if (changeTimer !== null) clearInterval(changeTimer);
			changeTimer = null;
			if (milliseconds === null || !(milliseconds > 0)) return;
			changeTimer = setInterval(() => {
				if (adding) addAgentFile(path);
				announce(path);
			}, milliseconds);
		},
		fetchStatuses: async () => current.filter(repository => repository.available).map(repository => structuredClone(fetchOf(repository.path))),
		fetchNow(path) {
			const ongoing = running.get(path);
			if (ongoing) return ongoing;
			if (!current.some(repository => repository.path === path && repository.available)) {
				return Promise.resolve({ outcome: "not-listed", message: `${path} is not a repository in this app's list. Nothing was fetched.` });
			}
			const nothing = current.some(repository => repository.path === path && repository.nothingToFetch === true);
			const run = (async (): Promise<FetchResult> => {
				tellFetch({ ...fetchOf(path), fetching: true });
				if (fetchDelay > 0) await new Promise(resolve => setTimeout(resolve, fetchDelay));
				const before = fetchOf(path);
				// As the main process does: nothing reaches a network, it does not count as a fetch that worked, and an old failure goes.
				if (nothing) {
					const fetch = { ...before, fetching: false, failure: null };
					tellFetch(fetch);
					return { outcome: "nothing-to-fetch", fetch: structuredClone(fetch) };
				}
				if (fetchEnding === "fetches") {
					const fetch = { ...before, fetching: false, lastFetched: Date.now(), failure: null };
					tellFetch(fetch);
					// As the main process does: a fetch asks the remote, and a new answer has the repository read again.
					const forgotten = forgottenHeads.get(path);
					if (forgotten !== undefined && !forgotten.asked) {
						forgotten.asked = true;
						announce(path);
					}
					return { outcome: "fetched", fetch: structuredClone(fetch) };
				}
				const fetch = { ...before, fetching: false, failure: { kind: fetchEnding, message: MOCK_FETCH_FAILURES[fetchEnding], at: Date.now() } };
				tellFetch(fetch);
				return { outcome: "failed", fetch: structuredClone(fetch) };
			})();
			running.set(path, run);
			// Taken away once it ended, which can be before this line when it does not wait.
			void run.finally(() => {
				if (running.get(path) === run) running.delete(path);
			});
			return run;
		},
		announcePullRequestsChange: repository => emit("pullRequestsChanged", repository),
		// Kept as the main process keeps it, for `readBotOverview`.
		async shareBotOverview(repository, overview) {
			const read = readBotOverview(overview);
			if (read !== null && current.some(each => each.path === repository)) botOverviews.set(repository, read);
		},
		readBotOverview: async repository => current.some(each => each.path === repository) ? structuredClone(botOverviews.get(repository) ?? UNREAD_BOTS) : botsNotListed(repository),
		announceBotsChange: repository => emit("botsChanged", repository),
		announceAgentUsageChange: () => emit("agentUsageChanged"),
		statusSeen: ({ id, kind }) => terminals.see(id, kind),
		forcePushSeen(next) {
			seen.push(structuredClone(next));
			// As the main process does: told only when a mark went, and only the mark of that time.
			let cleared = false;
			changeSync(next.repository, next.branch, sync => {
				if (sync?.kind !== "tracking" || sync.forcePushed?.at !== next.at) return sync;
				cleared = true;
				const { forcePushed: _seen, ...rest } = sync;
				return rest;
			});
			if (cleared) announce(next.repository);
		},
		endFetches(next) {
			// Called from the browser console too, where nothing checks the word.
			if (!FETCH_ENDINGS.includes(next)) throw new Error(`Unknown ending: ${String(next)}`);
			fetchEnding = next;
		},
		setFetchDelay(milliseconds) {
			fetchDelay = milliseconds;
		},
		forcePush(path, branch) {
			const at = Date.now();
			const found = changeSync(path, branch, sync => sync?.kind === "tracking"
				? { ...sync, behind: Math.max(1, sync.behind), forcePushed: { at } }
				: { kind: "tracking", upstream: `origin/${branch}`, ahead: 0, behind: 1, forcePushed: { at } });
			if (!found) return null;
			announce(path);
			return at;
		},
		rewriteUpstream(path, branch, by) {
			const found = changeSync(path, branch, sync => {
				const { rewrittenBy: _by, forcePushed: _seen, ...tracking } = sync?.kind === "tracking" ? sync : { kind: "tracking" as const, upstream: `origin/${branch}`, ahead: 0, behind: 0 };
				return withSampleTarget({ ...tracking, ahead: Math.max(1, tracking.ahead), behind: Math.max(1, tracking.behind), ...(by === null ? {} : { rewrittenBy: by }) });
			});
			if (found) announce(path);
			return found;
		},
		forgetRemoteHead(path, remoteDefault) {
			if (!current.some(repository => repository.path === path)) return false;
			forgottenHeads.set(path, { remoteDefault, asked: false });
			announce(path);
			return true;
		},
		seenForcePushes: () => structuredClone(seen),
		reviewSeen(next) {
			seenRounds.push(structuredClone(next));
			// As the main process does: told only when the mark went.
			let cleared = false;
			changeWorktree(next.repository, next.branch, worktree => {
				if (worktree.newReview === undefined || worktree.newReview.round > next.round) return worktree;
				cleared = true;
				const { newReview: _seen, ...rest } = worktree;
				return rest;
			});
			if (cleared) announce(next.repository);
		},
		markNewReview(path, branch, round, by) {
			const review = { round, by };
			const found = changeWorktree(path, branch, worktree => ({ ...worktree, review, newReview: review }));
			if (found) announce(path);
			return found;
		},
		seenReviewRounds: () => structuredClone(seenRounds),
		failReads(message) {
			failure = message;
		},
		failTimber(path, diagnostic) {
			if (diagnostic === null) timberFailures.delete(path);
			else timberFailures.set(path, diagnostic);
		},
	};
	// As the desktop engine does, a read that throws answers its own failure (issue 802).
	return withUnansweredReads(engine);
}
