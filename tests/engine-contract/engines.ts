import { memorySessionStorage } from "../../src/mainview/engine/mock-session-storage";
import { createArenaCommands } from "../../src/bun/arenas";
import { isRestoreTag } from "../../src/shared/saved-sessions";
import { createTerminalRecordings } from "../../src/bun/terminal-recordings";
import { afterAll, beforeAll, expect } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { windows } from "../support/runtime";
import { agentKeysFilePath, createAgentKeys } from "../../src/bun/agent-keys";
import { createChops } from "../../src/bun/chops";
import { createRemovals } from "../../src/bun/removals";
import { createBackupCommands } from "../../src/bun/backups";
import { createBranchDelete } from "../../src/bun/branch-delete";
import { BRANCH_DELETE_TIMBER_VERSION } from "../../src/shared/timber-branch-delete";
import { createPhonePairing, phoneFilePath } from "../../src/bun/phone-pairing";
import { shakeHands } from "../../src/bun/computer-link";
import { computersFilePath, createComputerStore } from "../../src/bun/computers";
import { createComputers } from "../../src/shared/computers";
import { type OtherComputer, startOtherComputer } from "../support/other-computer";
import { createKeyPlaces, createKeyUnlock, createSecretKeeper } from "../../src/bun/secret-store";
import { createSlackTokens, slackTokensFilePath } from "../../src/bun/slack-tokens";
import { type By, type WindowCore, createEngineCore } from "../../src/bun/engine-core";
import type { PhoneCore } from "../../src/bun/phone-handlers";
import { createWorktreeCommands } from "../../src/bun/worktree-commands";
import { createDispatchedWorkers } from "../../src/bun/dispatched-workers";
import { createShownLimits, readAnew } from "../../src/bun/shown-limits";
import { createUsageReader } from "../../src/bun/agent-usage";
import { createAppOrchestration, createLandingParts, createListParts, createSessionParts } from "../../src/bun/engine-parts";
import type { Orchestration } from "../../src/shared/orchestration-wiring";
import { type SettingsHolder, createSettingsHolder } from "../../src/bun/settings";
import { createSavedWatchRecords } from "../../src/bun/watch-records";
import { type WatchRunner, createWatchRunner } from "../../src/bun/watch-runner";
import { type BotEntry, type BotList, withBotApproval, withBotEnabled } from "../../src/shared/bots";
import { programByName } from "../../src/shared/dispatch-offer";
import { readBranches } from "../../src/bun/git-engine";
import { createAlignReader } from "../../src/bun/align";
import { createContainers } from "../../src/bun/containers";
import { listWorktreePaths } from "../../src/bun/worktree-paths";
import { createForcePushReader } from "../../src/bun/force-push";
import { createFetcher } from "../../src/bun/fetcher";
import { createHostFolders } from "../../src/bun/host-folders";
import { createRepositoryUpkeep } from "../../src/bun/repository-upkeep";
import { createReviewsSeen } from "../../src/bun/reviews-seen";
import { createSidebarTags } from "../../src/bun/sidebar-tags";
import { createBaseRefs } from "../../src/bun/base-refs";
import { createGitRunner } from "../../src/bun/fetch-git";
import { createRepositoryTurns } from "../../src/bun/repository-turns";
import { createReviewArtifacts } from "../../src/bun/review-artifacts";
import { findTimber } from "../../src/bun/timber";
import { createSpeechModelStore } from "../../src/bun/speech-model";
import { createMockEngine } from "../../src/mainview/engine/mock";
import type { SpeechControls, SpeechDownloadEnding } from "../../src/mainview/engine/mock-speech";
import { mockContainer } from "../../src/mainview/engine/mock-ports";
import { mockPatch } from "../../src/mainview/engine/mock-patch";
import { mockHash } from "../../src/mainview/engine/mock-history";
import type { AgentSetting } from "../../src/shared/agent";
import type { Engine } from "../../src/shared/engine";
import type { BranchSuggestion, Repository, Worktree } from "../../src/shared/model";
import type { MultiplexerSetting } from "../../src/shared/multiplexer";
import { PORTS_GAP_MILLISECONDS } from "../../src/shared/ports";
import { SPEECH_MODEL } from "../../src/shared/speech";
import { createSpeechService, followSpeechSwitch } from "../../src/shared/speech-service";
import type { TerminalChange } from "../../src/shared/terminal";
import type { WorkflowList } from "../../src/shared/workflows";
import { fakeEngineParts } from "../support/engine-parts";
import { createWorktreeFiles } from "../../src/bun/worktree-files";
import { createWorktreeTextReplace } from "../../src/bun/worktree-text-replace";
import { createPhoneReports, phoneReportsFolder } from "../../src/bun/phone-reports";
import { LEFTOVER, bunStandIn, git, isolatedEnvironment } from "../support/timber";
import { DOCKER_SCRIPT, containerId } from "../support/docker";
import { quietWatcher } from "../support/upkeep";
import { LANDING, LANDING_LIST, MERGING, OVERLAPPING, SCENE, type Scene, makeScene, removeScene, sceneFingerprint, REMOTE } from "./scene";

/**
 * The requests the contract suites ask. A new request of the `Engine`
 * contract that the main process answers from its own parts goes into
 * `createEngineCore` (src/bun/engine-core.ts) and gets its case in a suite here.
 */
export type ContractEngine = Pick<Engine,
	| "listRepositories" | "loadRepository" | "previewBranchDelete" | "deleteBranch" | "listBranches" | "readFileChanges" | "readFileDiff" | "readFileImage" | "readCommitImage" | "readFileOverlaps" | "stageFiles" | "unstageFiles" | "stashFiles" | "stashAction"
	| "resolveConflict" | "finishOperation" | "readCommitHistory" | "readCommitFiles" | "readCommitFileDiff"
	| "readLocalBranches" | "readStashes" | "readRepositoryCounts" | "readRemoteBranches" | "listTerminals" | "openTerminal" | "readTerminal" | "renameTerminal" | "saveTerminalRecording" | "closeTerminal" | "answerTerminal" | "planWithOrchestrator" | "listSleepingSessions" | "listSleepingWorktrees" | "readSleepingSaved" | "wakeSession"
	| "listSessionStarts" | "readChopOptions" | "shareBotOverview" | "readBotOverview" | "readBase" | "fetchBaseBranch" | "syncBase" | "undoSyncBase" | "readAlign" | "readForcePush" | "readContainers" | "actOnContainers" | "readWatchJobs" | "runWatchJob" | "dispatchIssues" | "readDispatches" | "readShowOrchestration" | "readMergedName" | "readPlanLimits" | "changeDispatchQueue"
	| "savePreferences" | "readDispatchAgents" | "listArenaModels" | "listArenaTools" | "speechStatus" | "downloadSpeechModel" | "cancelSpeechDownload" | "removeSpeechModel" | "transcribeClip" | "cancelTranscription" | "keyPlaces" | "unlockKeys" | "listComputers" | "addComputer" | "renameComputer" | "removeComputer" | "checkComputer"
	| "readBackups" | "deleteBackup" | "readCrewQuestions" | "answerCrewQuestion" | "readOrchestrator" | "readCrewPlan" | "decideCrewPlan" | "decideCrewTask" | "changeCrewWorkers" | "pauseCrew" | "changeCrewMerge" | "readFollowUps" | "changeFollowUp" | "readWorkerLimits" | "changeWorkerLimit" | "readOrchestratorSwitch" | "changeOrchestrator" | "pickOrchestrator" | "readReviewLoops" | "changeReviewLoop" | "readScorecard" | "clearScorecard"
	| "planLanding" | "readLanding" | "startLanding" | "changeLanding" | "approveLanding" | "readLandingMerge" | "suggestLandingCheck"
	| "listPhoneReports" | "useUsageReset" | "refreshPlanLimits" | "runChop"
	| "readReview" | "decideReview" | "syncReview" | "readReviewRound" | "readReviewShot" | "readReviewSend" | "sendReviewDecisions"
	| "mergeInBase" | "timberStatus"
	| "removeRepository" | "listSidebarTags" | "setWorktreeTag" | "fetchNow"
	| "searchWorktreeText" | "replaceWorktreeText"
>;

/** The round `publishReview` publishes for the linked worktree's branch, as `timber review publish` takes it. */
export const REVIEW = {
	version: 1,
	verdict: { state: "changes", text: "One thing to fix." },
	score: { value: 90, deductions: [{ points: 10, reason: "The text is wrong." }] },
	ranBy: "someone",
	reviewers: [{ agent: "claude" }],
	findings: [{ slug: "a", label: "Wrong text", severity: "issue", path: "tracked.txt", line: 1, problem: "It says two." }],
};

const reviewOfScene = (commit: string) => ({ ...REVIEW, target: { branch: "feat/x", commit, base: "main", mergeBase: commit, diff: { files: 1, additions: 1, deletions: 1 } } });

/** Who makes the commits Timber writes on a review's ref, in an environment with no Git configuration. */
const IDENTITY = { GIT_AUTHOR_NAME: "Timber Test", GIT_AUTHOR_EMAIL: "test@example.invalid", GIT_COMMITTER_NAME: "Timber Test", GIT_COMMITTER_EMAIL: "test@example.invalid" };

/** The name of the shell that sleeps in the linked worktree. */
export const ASLEEP = "Asleep";

export interface RunningEngine {
	engine: ContractEngine;
	/** What the main process's engine told the listeners of a terminal change. The mock has none. */
	heard?: HeardTerminalChanges;
	/** Decide the containers Docker lists from now on. There are none at first. */
	setContainers(containers: readonly PretendContainer[]): void;
	/** Decide how the speech model's later downloads end, and what the pretend speech engine hears; null fails. */
	speech: Pick<SpeechControls, "endSpeechDownloads" | "setSpeech">;
	/** Have a report arrive as a paired phone sends one (issue 1188). */
	receiveReport(phone: string, note: string): void;
	/** Another computer of this name, which can be paired with (issue 1648): the same one each time it is asked for. */
	computer(name: string): ContractComputer;
	/** Run `timber crew add` in a running session, as Timber does. */
	crewAdd(session: string, worker: string, text?: string): Promise<CrewRun>;
	/** Write a file of a worktree of the scene as the person's editor would. */
	edit(worktree: string, path: string, text: string): Promise<void>;
	/** What a suite needs to drive a landing that the `Engine` contract does not say. */
	landings: LandingDriver;
	/** Have the upstream of the linked worktree's branch rewritten, and a fetch find that. */
	forcePush(): Promise<void>;
	/**
	 * Leave the repository with no cached default branch, its `main` diverged from `origin/main` by an amend here, on a
	 * remote whose default is `remoteDefault`. Nothing is fetched.
	 */
	divergeMainWithNoPointer(remoteDefault: string): Promise<void>;
	/**
	 * Remove the linked worktree, so no listing names it again. The main process's engine removes it with Git, outside the
	 * app, so the next listing is what forgets it. The mock goes through Done, which drops its tag itself.
	 */
	removeWorktree(): Promise<void>;
	/** Say that the window waits to remove the linked worktree, or no longer does. */
	awaitRemoval(waits: boolean): void;
	/** Publish `REVIEW` on the review remote for the linked worktree's branch, as a teammate's machine would. */
	publishReview(): void;
	/** What was told of the decisions and syncs that ran (`reviewChanged`), in order. */
	reviewChanges(): unknown[];
	/** End what the engine started, such as terminal sessions. */
	close(): Promise<void>;
}

/** What a suite does to another computer. */
export interface ContractComputer {
	/** A new link, as its Connect a computer dialog copies it. */
	link(): string;
	turnOff(): void;
	/** Press Revoke there for this computer. */
	revoke(): void;
}

/** A container of the pretend Docker both engines read, which publishes, or asks for, its port 80. */
export interface PretendContainer {
	name: string;
	state: "running" | "exited";
	/** Its Compose project's folder, or null when Compose did not start it. */
	workingDir: string | null;
	port: number;
	/** What Docker says when it is asked to act on it, which it does not do. */
	stuck?: string;
}

export interface LandingDriver {
	/** Keep the next landing from running through by itself, where the engine would: the mock's runs at once. */
	hold(): void;
	release(): void;
	/** Resolves when the repository's landing runs no more, or waits to be let go on. */
	settled(repository: string): Promise<void>;
	/** Give main a commit, as when a teammate's pull request is merged. */
	moveMain(): void;
}

/** A crew command that was run. */
export interface CrewRun {
	id: string;
	/**
	 * Have the app handle the command, and answer its reply, or null when it waits
	 * for the person. Once read it is gone, as Timber removes it.
	 */
	reply(): Promise<Record<string, unknown> | null>;
}

/** Makes an engine over a scene. Each suite calls it once, with a scene of its own. */
export type EngineFactory = (scene: Scene) => Promise<RunningEngine>;

export interface SceneEngine {
	scene(): Scene;
	engine(): ContractEngine;
	/** What the engine told the listeners of a terminal change, for an engine that says (see `RunningEngine.heard`). */
	heard(): HeardTerminalChanges | undefined;
	speech(): RunningEngine["speech"];
	receiveReport: RunningEngine["receiveReport"];
	computer: RunningEngine["computer"];
	setContainers: RunningEngine["setContainers"];
	landings(): LandingDriver;
	publishReview: RunningEngine["publishReview"];
	forcePush: RunningEngine["forcePush"];
	divergeMainWithNoPointer: RunningEngine["divergeMainWithNoPointer"];
	removeWorktree: RunningEngine["removeWorktree"];
	awaitRemoval: RunningEngine["awaitRemoval"];
	reviewChanges: RunningEngine["reviewChanges"];
	crewAdd: RunningEngine["crewAdd"];
	/** Write a file of the scene (see `RunningEngine.edit`). */
	edit: RunningEngine["edit"];
	/** Ask `read`, and check that the repositories are exactly as they were. */
	readOnly<Answer>(read: () => Promise<Answer>): Promise<Answer>;
}

/**
 * A scene of its own and an engine over it, for the `describe` this is called in: made before its tests, ended and removed
 * after them. With `merging`, the linked worktree is in a merge stopped on a conflict (`MERGING`); with `overlapping`, the
 * primary checkout changes a file the linked worktree changes too (`OVERLAPPING`).
 */
export function onScene(factory: EngineFactory, options: Parameters<typeof makeScene>[0] = {}): SceneEngine {
	let scene: Scene | undefined;
	let running: RunningEngine | undefined;
	beforeAll(async () => {
		scene = makeScene(options);
		running = await factory(scene);
	});
	afterAll(async () => {
		await running?.close();
		if (scene) removeScene(scene);
	});
	const made = <Part>(part: Part | undefined): Part => {
		if (part === undefined) throw new Error("The scene is made before the suite's tests run.");
		return part;
	};
	return {
		scene: () => made(scene),
		engine: () => made(running).engine,
		heard: () => made(running).heard,
		speech: () => made(running).speech,
		landings: () => made(running).landings,
		publishReview: () => made(running).publishReview(),
		forcePush: () => made(running).forcePush(),
		divergeMainWithNoPointer: remoteDefault => made(running).divergeMainWithNoPointer(remoteDefault),
		removeWorktree: () => made(running).removeWorktree(),
		awaitRemoval: waits => made(running).awaitRemoval(waits),
		reviewChanges: () => made(running).reviewChanges(),
		receiveReport: (phone, note) => made(running).receiveReport(phone, note),
		setContainers: containers => made(running).setContainers(containers),
		computer: name => made(running).computer(name),
		crewAdd: (session, worker, text) => made(running).crewAdd(session, worker, text),
		edit: (worktree, path, text) => made(running).edit(worktree, path, text),
		async readOnly(read) {
			const before = sceneFingerprint(made(scene));
			const answer = await read();
			expect(sceneFingerprint(made(scene))).toBe(before);
			return answer;
		},
	};
}

/**
 * The agents and multiplexers both engines have saved, so `listSessionStarts` answers the same in each: an agent at a
 * full path that is there, one that is not, Codex CLI by its name, which Sign in can run the login of (issue 348), and
 * one multiplexer, which is never looked for.
 */
export const CONTRACT_AGENTS: AgentSetting[] = [
	{ name: "Plain", command: "/bin/sh" },
	{ name: "Gone", command: "/no/such/agent-executable" },
	{ name: "Codex", command: "codex --full-auto" },
	// One Dispatch does not offer (issue 1232), not on disk, so no list of the agents that can start holds it.
	{ name: "Cursor", command: "/no/such/cursor-agent" },
];
/** `CONTRACT_AGENTS` for the main process's engine, which looks on this machine: Windows has no `/bin/sh`, so Plain is a program that is there. The mock acts out a POSIX computer everywhere. */
const machineAgents: AgentSetting[] = windows
	? CONTRACT_AGENTS.map(agent => agent.name === "Plain" ? { ...agent, command: join(process.env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe") } : agent)
	: CONTRACT_AGENTS;
export const CONTRACT_MULTIPLEXERS: MultiplexerSetting[] = [{ name: "tmux", command: "tmux new-session -A -s {session}" }];

/**
 * The workflows both engines read: `implement`, whose own agent command is
 * `claude` with a prompt (issue 1043), `explore`, which sets no agent, and
 * `triage`, which turns the agent off (issue 1106). The mock finds Claude
 * Code on its pretend PATH; the main process's engine finds the pretend
 * Claude Code that `contractClaude` writes, which prints its arguments and
 * waits for a line.
 */
export const CONTRACT_WORKFLOWS: WorkflowList = {
	ok: true,
	workflows: [
		{ name: "implement", description: null, agent: { kind: "command", command: "claude", args: ["fix it"] } },
		{ name: "explore", description: null, agent: { kind: "not-set" } },
		{ name: "triage", description: null, agent: { kind: "none" } },
	],
};

/** Write the pretend Claude Code and Codex CLI into the scene's app folder, and answer its folder, for the PATH. Each prints its arguments and waits for a line. */
function contractClaude(scene: Scene): string {
	const bin = join(scene.app, "bin");
	mkdirSync(bin, { recursive: true });
	for (const name of ["claude", "codex"]) {
		const program = join(bin, name);
		writeFileSync(program, `#!/bin/sh\nprintf '${name} args'\nfor arg in "$@"; do printf ' [%s]' "$arg"; done\necho\nread line\n`);
		chmodSync(program, 0o755);
	}
	return bin;
}

/** A worktree of the scene, as the mock is given it. Fields the suites do not compare get plain values. */
function mockWorktree(scene: Scene, { branch, primary, modified, untracked }: (typeof SCENE.worktrees)[number]): Worktree {
	const path = primary ? scene.primary : scene.linked;
	return {
		id: `contract:${path}`, path, canonicalPath: path, branch, head: null, primary, detached: false,
		locked: false, prunable: false, pathExists: true, changes: scene.updating !== null ? { kind: "known", modified: [], untracked: [] } : scene.merging
			? { kind: "known", modified: primary ? [] : [MERGING.conflicted], untracked: [] }
			: { kind: "known", modified: primary && scene.overlapping ? [OVERLAPPING] : [...modified], untracked: [...untracked] },
		base: primary ? { kind: "unassigned" } : null, issue: null, sync: null, baseCounts: null,
	};
}

/**
 * The watch bot both engines have in the scene, on, approved, and connected to Slack (issue 1553). No released Timber lists
 * watch bots yet, so each engine is given the list: its job finds nothing, and its schedule comes round once a year.
 */
export const CONTRACT_WATCH = { bot: "vulnerability-watch", job: "daily" } as const;
const WATCH_APP = "A0CONTRACT1";
const WATCH_OWNER = "U0MOCK0001";
const WATCH_DIGESTS = { digest: "a".repeat(64), workflowDigest: "b".repeat(64) };
// Built so this file never holds a token kind literally, as src/shared/slack.ts does.
const slackToken = (kind: string) => `${kind}-1-contract`;

function watchBotEntry(repository: string): Extract<BotEntry, { error: null }> {
	const slack = { mode: "watch" as const, app: WATCH_APP, owner: WATCH_OWNER, channels: ["C0CONTRACT1"], direct: false, callers: [] };
	const noEvent = () => ({ status: null, fields: {}, comment: null });
	return {
		name: CONTRACT_WATCH.bot, path: `${repository}/.timber/bots/${CONTRACT_WATCH.bot}.md`, ...WATCH_DIGESTS, error: null,
		settings: {
			name: CONTRACT_WATCH.bot, level: null, trigger: null, claim: { kind: "none" }, agent: null, workflow: null, cap: 2, everyMs: 300_000, draft: true, tracker: null,
			events: { claimed: noEvent(), pr: noEvent(), done: noEvent() }, slack, instructions: "",
			watch: {
				timezone: "UTC", files: [],
				jobs: {
					[CONTRACT_WATCH.job]: {
						cron: "0 9 1 1 *", minutes: [0], hours: [9], days: [1], months: [1], weekdays: [0, 1, 2, 3, 4, 5, 6], agent: false, post: ["channel"],
						run: [process.execPath, "-e", "console.log(JSON.stringify({ schemaVersion: 1, findings: [] }))"],
					},
				},
			},
		},
	};
}

/** The main process's runner of the scene's watch bot, with a pretend Slack that keeps no token and posts nothing. */
function contractWatchRunner(scene: Scene, settings: SettingsHolder, isListed: (path: string) => Promise<boolean>): { runner: WatchRunner; listed: () => Promise<void> } {
	const approvals = withBotEnabled(withBotApproval({}, scene.primary, CONTRACT_WATCH.bot, WATCH_DIGESTS), scene.primary, CONTRACT_WATCH.bot, true);
	const listBots = async (repository: string): Promise<BotList> => {
		const list: BotList = { state: "listed", slack: true, bots: repository === scene.primary ? [{ ...watchBotEntry(repository), on: true, approval: "approved" }] : [] };
		runner.sync(repository, list);
		return list;
	};
	const runner = createWatchRunner({
		listBots,
		isListed,
		approvals: async () => approvals,
		tokens: { bot: () => ({ app: WATCH_APP, team: "T1", user: WATCH_OWNER, owner: WATCH_OWNER, botToken: slackToken("bot"), appToken: null }) },
		api: { post: async () => ({ ts: "1.0" }) },
		records: createSavedWatchRecords(settings),
		agents: async () => [],
		locate: () => ({ state: "not-found" }),
		repositoryAgent: async () => null,
		programOf: programByName,
		agentRules: async () => ({ agentFollowUpsOff: [], agentSignInKinds: {} }),
		changed: () => {},
		outdated: () => {},
		log: () => {},
	});
	return {
		runner,
		/** As the app's first list of the bots: the runner knows the schedule once it has read its records. */
		async listed() {
			await listBots(scene.primary);
			while ((await runner.jobs(scene.primary))[CONTRACT_WATCH.bot]?.[CONTRACT_WATCH.job]?.nextRunAt == null) await Bun.sleep(5);
		},
	};
}

/** The mock engine, given the scene as its pretend data. */
export const mockEngine: EngineFactory = async scene => {
	const repository: Repository = {
		path: scene.primary, name: SCENE.name, available: true, failure: null, setup: "none", fallbackBase: null, nothingToFetch: true, remotes: [],
		worktrees: SCENE.worktrees.map(worktree => mockWorktree(scene, worktree)),
	};
	if (scene.remote) repository.worktrees[0]!.sync = { kind: "tracking", upstream: `${REMOTE.name}/main`, ahead: 0, behind: 0 };
	if (scene.updating !== null) {
		const linked = repository.worktrees[1]!;
		linked.sync = { kind: "tracking", upstream: `${REMOTE.name}/feat/x`, ahead: 0, behind: 0 };
		linked.baseCounts = { kind: "counted", ahead: scene.updating === "forward" ? 0 : 1, behind: 1 };
	}
	const worktreeBranches = new Set<string>(SCENE.worktrees.map(worktree => worktree.branch));
	const spare: BranchSuggestion[] = SCENE.branches.filter(branch => !worktreeBranches.has(branch)).map(selector => ({ selector, kind: "local" as const }));
	const savedSessions = memorySessionStorage();
	savedSessions.write(JSON.stringify({ version: 1, worktrees: { [`contract:${scene.linked}`]: { shown: 0, sessions: [{ kind: "terminal", name: ASLEEP }] } } }));
	if (scene.landing) spare.push(...Object.values(LANDING).map(selector => ({ selector, kind: "local" as const })));
	if (scene.remote) spare.push(...REMOTE.branches.map(branch => ({ selector: `${REMOTE.name}/${branch}`, kind: "remote" as const })));
	// New enough for every command, so the suites hold the mock to what a current Timber does.
	const engine = createMockEngine([repository], { state: "ready", source: "path", path: "/home/sam/.local/bin/timber", version: BRANCH_DELETE_TIMBER_VERSION }, { spareBranches: { [scene.primary]: spare }, savedSessions });
	if (scene.remote) engine.setRemotes(scene.primary, [{ name: REMOTE.name, url: REMOTE.url }]);
	if (scene.landing) engine.setLandingConflicts(scene.primary, [
		{ branch: LANDING.other, with: LANDING.one, files: ["tracked.txt"] },
		{ branch: LANDING.more, with: LANDING.list, files: [LANDING_LIST.path], texts: [LANDING_LIST] },
	]);
	if (scene.merging) {
		const conflict = { ours: true, theirs: true, submodule: false };
		engine.setFileChanges(scene.linked, [{ change: { area: "conflicted", kind: "conflicted", path: MERGING.conflicted, previousPath: null, added: null, removed: null, version: "", conflict }, patch: "" }]);
		engine.setOperation(scene.linked, MERGING.operation);
	} else {
		// The texts `makeScene` writes, as Git shows them.
		const change = { previousPath: null, added: null, removed: null, version: "" };
		engine.setFileChanges(scene.linked, [
			{ change: { ...change, area: "unstaged", kind: "modified", path: "tracked.txt" }, patch: mockPatch("tracked.txt", "one\n", "two\n"), text: "two\n" },
			{ change: { ...change, area: "untracked", kind: "untracked", path: "new.txt" }, patch: mockPatch("new.txt", null, "new\n"), text: "new\n" },
		]);
	}
	// One commit, "Initial commit", adding tracked.txt, with every branch on it (as `makeRepository` and `makeScene` make it).
	engine.setHistory(scene.primary, {
		commits: [{
			hash: mockHash("Initial commit"), parents: [], author: "Timber Test", at: 0, subject: "Initial commit", branches: [...SCENE.branches],
			...(scene.remote ? { remotes: REMOTE.branches.map(branch => `${REMOTE.name}/${branch}`) } : {}),
			files: [{ kind: "added", path: "tracked.txt", previousPath: null, added: 1, removed: 0 }],
			patches: { "tracked.txt": "diff --git a/tracked.txt b/tracked.txt\nnew file mode 100644\n--- /dev/null\n+++ b/tracked.txt\n@@ -0,0 +1 @@\n+one\n" },
		}],
		stashes: [],
	});
	const saved = await engine.savePreferences({ agents: CONTRACT_AGENTS, multiplexers: CONTRACT_MULTIPLEXERS, showOrchestration: true });
	if (saved.outcome !== "saved") throw new Error(`The mock's agents were not saved: ${JSON.stringify(saved)}`);
	engine.setWorkflows(scene.primary, CONTRACT_WORKFLOWS);
	// One leftover of an interrupted backup, as the backups suite makes on disk.
	engine.setBackups(scene.primary, { state: "listed", backups: [], unfinished: [], notUsable: [{ name: LEFTOVER, reason: "incomplete creation left by an interrupted backup; not a usable backup", removable: true }], totalBytes: 0 });
	// No keys are saved yet, as in the main process's engine's scene.
	engine.setKeyPlaces({ phone: "none", agents: "none", slack: "none", computers: "none" });
	// The scene's watch bot, approved, on, and connected, as the main process's engine has it.
	engine.setBots(scene.primary, { state: "listed", slack: true, bots: [watchBotEntry(scene.primary)] });
	const watchBot = [scene.primary, CONTRACT_WATCH.bot] as const;
	await engine.approveBot(...watchBot, WATCH_DIGESTS.digest, WATCH_DIGESTS.workflowDigest);
	await engine.setBotEnabled(...watchBot, true);
	await engine.slackConnectStart(...watchBot, { configToken: slackToken("config"), refreshToken: slackToken("refresh") });
	const connected = await engine.slackConnectFinish(...watchBot, slackToken(["xo", "xb"].join("")), "");
	if (connected.outcome !== "connected") throw new Error(`The mock's watch bot was not connected: ${connected.message}`);
	// The mock finds every full path; the one that is not on disk is acted out as missing.
	engine.missingExecutables([CONTRACT_AGENTS[1]!.command, CONTRACT_AGENTS[3]!.command]);
	if (scene.updating === "conflict") engine.endMergeResults("conflicts");
	const reviewChanges: unknown[] = [];
	engine.onReviewChanged(change => void reviewChanges.push(change));
	return {
		engine,
		reviewChanges: () => reviewChanges,
		speech: engine,
		landings: {
			hold: () => engine.holdLanding(true),
			release: () => engine.holdLanding(false),
			settled: path => engine.landingSettled(path),
			moveMain: () => engine.moveLandingMain(scene.primary),
		},
		publishReview: () => engine.publishReviewRound(scene.linked, reviewOfScene(mockHash("Initial commit"))),
		async forcePush() {
			if (engine.forcePush(scene.primary, "feat/x") === null) throw new Error("No worktree is on feat/x.");
		},
		async divergeMainWithNoPointer(remoteDefault) {
			if (!engine.forgetRemoteHead(scene.primary, remoteDefault) || !engine.rewriteUpstream(scene.primary, "main", "you")) throw new Error("No worktree is on main.");
		},
		awaitRemoval: waits => engine.reportRemovals(waits ? [{ repository: scene.primary, path: scene.linked, status: "waiting" }] : []),
		async removeWorktree() {
			const preview = await engine.previewDone({ repository: scene.primary, path: scene.linked, options: { keepBranch: true, keepIgnored: false, base: null, review: "keep" } });
			if (preview.outcome !== "previewed") throw new Error(JSON.stringify(preview));
			const applied = await engine.applyDone({ repository: scene.primary, path: scene.linked, preview: preview.id });
			if (applied.outcome !== "removed") throw new Error(JSON.stringify(applied));
		},
		receiveReport: (phone, note) => engine.sendMockPhoneReport(phone, note),
		computer: name => ({
			link: () => engine.makeMockComputerLink(name),
			turnOff: () => engine.setMockComputerOff(name, true),
			revoke: () => engine.revokeOnMockComputer(name),
		}),
		setContainers: containers => {
			engine.setDocker(containers.map(({ name, state, workingDir, port }) => mockContainer(workingDir, name, [[port, 80]], { name, state, image: "nginx:1.29" })));
			for (const { name, stuck } of containers) engine.failContainer(name, stuck === undefined ? null : `Error response from daemon: ${stuck}`);
		},
		async edit(worktree, path, text) {
			const saved = await engine.writeWorktreeFile({ repository: scene.primary, worktree, path, text, expected: null });
			if (saved.outcome !== "saved") throw new Error(JSON.stringify(saved));
		},
		async crewAdd(session, worker, text) {
			const id = await engine.crewCommand(session, { command: "add", worker, ...(text === undefined ? {} : { text }) });
			if (id === null) throw new Error(`No session ${session} runs.`);
			return { id, reply: () => engine.crewReply(id) };
		},
		async close() {
			for (const session of await engine.listTerminals()) await engine.closeTerminal(session.id);
		},
	};
};

/** A stand-in `docker` for the main process's engine: this machine's own is never asked. */
function contractDocker(scene: Scene): { path: string; setContainers: RunningEngine["setContainers"] } {
	const folder = join(scene.app, "docker");
	mkdirSync(folder);
	const setContainers = (containers: readonly PretendContainer[]) => writeFileSync(join(folder, "inspect.txt"), containers.map(({ name, state, workingDir, port, stuck }) => {
		const ports = { "80/tcp": [{ HostIp: "", HostPort: String(port) }] };
		return JSON.stringify({
			id: containerId(name), stuck, name: `/${name}`, image: "nginx:1.29", state, startedAt: "2026-12-30T10:00:00Z", finishedAt: "0001-01-01T00:00:00Z", workingDir, service: workingDir === null ? null : name,
			ports: state === "running" ? ports : {}, bindings: ports,
		});
	}).join("\n"));
	setContainers([]);
	return { path: bunStandIn(folder, DOCKER_SCRIPT), setContainers };
}

/**
 * The main process's speech service over the real store, with a tiny model
 * whose download comes from a function here, and a pretend engine: the real
 * one's process is tests/speech-engine.test.ts's.
 */
function contractSpeech(scene: Scene, enabled: () => Promise<boolean>) {
	const text = "a tiny model";
	let ending: SpeechDownloadEnding = "whole";
	let words: Parameters<SpeechControls["setSpeech"]>[0] = null;
	const never = (signal: AbortSignal) => new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
	const service = createSpeechService({
		enabled,
		tell: () => {},
		model: createSpeechModelStore({
			folder: join(scene.app, "speech"),
			model: { ...SPEECH_MODEL, files: [{ name: "tokens.txt", bytes: text.length, sha256: new Bun.CryptoHasher("sha256").update(text).digest("hex") }] },
			fetcher: async (_url, { signal }) => ending === "holds" ? never(signal) : new Response(ending === "fails" ? "a wrong file" : text),
		}),
		engine: {
			problem: () => null,
			async transcribe(_audio, signal) {
				if (words === null) throw new Error("It could not read the clip.");
				return words === "holds" ? never(signal) : words.text;
			},
			stop: async () => {},
		},
	});
	const controls: RunningEngine["speech"] = { endSpeechDownloads: next => void (ending = next), setSpeech: next => void (words = next) };
	return { service, controls };
}

/** What the main process's engine told its listeners of a terminal change, for the terminal suite. */
export interface HeardTerminalChanges {
	/** How many times the saved sessions were told to write again. */
	layoutSaves: number;
	/** What the phones' alerts heard, in order. */
	phoneAlerts: TerminalChange[];
}

/**
 * The main process's engine over the scene on disk: the parts built as
 * src/bun/index.ts builds them (src/bun/engine-parts.ts), answered by the one
 * built handler set (`createEngineCore`). The window's build, or a phone's
 * (`by: "phone"`), which answers the requests a phone may ask from the phone's
 * build and those it may not (`WINDOW_ONLY`, such as
 * `saveTerminalRecording`) from the window's: the suites call `Engine`'s signatures,
 * so a phone's params checks (src/shared/phone/) are tests/phone-bridge.test.ts's.
 * Listing, adding, and removing go through the repository upkeep the app builds
 * (src/bun/repository-upkeep.ts). Left out here: its watch of the files, which a
 * stand-in takes the place of, so `findKnown` always reads again and the
 * kept-listing path of issue 867 is not run, and what a Git write tells the
 * upkeep. Parts the suites never reach are the stand-ins of tests/support/engine-parts.ts. Needs the installed
 * Timber, and a pseudo terminal for the terminal suite.
 */
function bunEngineBy(by: By): EngineFactory {
	return async scene => {
		const environment = isolatedEnvironment(scene.app);
		const timber = await findTimber(environment);
		if (timber.state !== "ready") throw new Error(`Timber is not ready: ${JSON.stringify(timber)}`);
		const settingsFile = join(scene.app, "config", "timber-app", "settings.json");
		const settings = createSettingsHolder(settingsFile);
		const listParts = createListParts({
			settingsFile,
			settings,
			pickFolder: async () => scene.primary,
			timber: async () => timber,
			environment,
			warn: () => {},
			bots: { tellPhones: () => {}, tellWindow: () => {} },
			listings: { listing: (path, task) => upkeep.listing(path, task), watching: path => upkeep.watching(path) },
			askedDefaults: path => fetcher.askedDefaults(path),
		});
		const { listings, repositories, preferences, botOverviews } = listParts;
		const sidebarTags = createSidebarTags(settings, environment);
		const dispatched = createDispatchedWorkers(settings, environment);
		const fetcher = createFetcher({ runGit: createGitRunner("git", environment), environment, onChanged: path => upkeep.heard(path), onStatus: () => {} });
		let orchestrationMade: Orchestration | undefined;
		const upkeep = createRepositoryUpkeep({
			repositories, listings, fetcher, sidebarTags, botOverviews,
			hostFolders: createHostFolders({ root: scene.root }),
			reviewsSeen: createReviewsSeen(settings, {}),
			workers: dispatched,
			// No chops file and no Slack bot is in the scene.
			chopsWatcher: { sync: () => {} },
			slackBots: { forget: () => {} },
			watchRunner: { forget: () => {} },
			orchestration: () => orchestrationMade!,
			announce: () => {},
			createWatcher: quietWatcher,
		});
		const added = await upkeep.add();
		if (added.outcome !== "added") throw new Error(`The scene was not added: ${JSON.stringify(added)}`);
		const watch = contractWatchRunner(scene, settings, path => repositories.includes(path));
		await watch.listed();
		// A phone is answered where Dispatch stands only while Orchestration is on (issue 1093).
		await preferences.save({ showOrchestration: true });
		const bin = contractClaude(scene);
		const heard: HeardTerminalChanges = { layoutSaves: 0, phoneAlerts: [] };
		let window: WindowCore | undefined;
		let crewHeard: Orchestration["crew"] | undefined;
		let crewAsked = 0;
		/** The last handling of each command the crew's beat handed on, by the command's id. */
		const handled = new Map<string, Promise<string | null>>();
		const crewRoot = join(scene.root, "crew");
		mkdirSync(crewRoot);
		const sessionParts = createSessionParts(listParts, {
			// A shell of its own, so nothing of this machine's shell setup runs (as tests/editor-session.test.ts does).
			terminals: {
				onOutput: () => {},
				onChange: change => window?.terminalChanged(change),
				environment: { PATH: `${bin}:/usr/bin:/bin`, HOME: environment.HOME, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8" },
				closeMilliseconds: 500,
				agents: async () => machineAgents,
				multiplexers: async () => CONTRACT_MULTIPLEXERS,
				workflows: async () => CONTRACT_WORKFLOWS,
			},
			// Folders of the scene's own, read only when asked: what they hold is tests/crew.test.ts's.
			crew: {
				root: crewRoot, mapFile: join(scene.app, "crew-folders.json"), onChange: () => {}, beatMilliseconds: 0,
				enabled: async () => (await preferences.load()).showOrchestration,
				// Not async: `reply` must await the very promise the crew writes the reply after.
				command: (caller, request) => {
					const handling = (async () => crewHeard?.command(caller, request) ?? null)();
					handled.set(request.id, handling);
					return handling;
				},
				present: (caller, ids) => crewHeard?.present(caller, ids),
			},
		});
		// Timber makes the landing worktrees beside the scene's, with the scene's home: nothing of this machine's is read.
		const landingTurns = createRepositoryTurns();
		const landings = createLandingParts({
			settingsFile,
			repositories,
			worktrees: createWorktreeCommands({ timber: async () => timber, isListed: path => repositories.includes(path), findRepository: path => repositories.find(path), turns: landingTurns, environment }),
			timber: async () => timber,
			turns: landingTurns,
			environment,
			changed: () => {},
		});
		const docker = contractDocker(scene);
		// Past the gap at every look, as a suite sets other containers right after a read.
		let clock = 0;
		const containers = createContainers({
			now: () => (clock += PORTS_GAP_MILLISECONDS),
			repositories: () => upkeep.targets().map(target => target.path), listWorktrees: path => listWorktreePaths(path), docker: () => docker.path,
			attention: () => ({ visible: true, focused: true, selected: null, session: null }),
		});
		const speech = contractSpeech(scene, async () => (await preferences.load()).speechToText);
		// Where a delete's result file is made.
		const temporaryRoot = join(scene.app, "temporary");
		mkdirSync(temporaryRoot);
		const backups = createBackupCommands({ timber: async () => timber, isListed: path => repositories.includes(path), environment, temporaryRoot });
		const branchDelete = createBranchDelete({ timber: async () => timber, isListed: path => repositories.includes(path), environment, temporaryRoot });
		// Off, as the setting is at first: what a recording holds is tests/terminal-recordings.test.ts's.
		const recordings = createTerminalRecordings({ folder: join(scene.root, "terminal-recordings"), sessions: () => [], read: id => sessionParts.terminals.read(id) });
		let reportsReceived = 0;
		const reviewChanges: unknown[] = [];
		/** The worktrees whose sleeping session was started. */
		const woken = new Set<string>();
		/** The worktree whose sleeping shell was last asked for: the one the saved sessions of the scene are in. */
		let asked: string | null = null;
		// The real stores over the scene's settings folder, with no keyring: the suites never reach the person's.
		const keeper = createSecretKeeper(null);
		const computerStore = createComputerStore(computersFilePath(settingsFile), keeper);
		// Another computer is the real phone bridge on this machine.
		const others = new Map<string, OtherComputer>();
		const otherComputer = (name: string): OtherComputer => {
			const made = others.get(name) ?? startOtherComputer(join(scene.root, "computers"), name);
			others.set(name, made);
			return made;
		};
		const keys = {
			phone: createPhonePairing({ file: phoneFilePath(settingsFile), keeper }).secrets,
			agents: createAgentKeys(agentKeysFilePath(settingsFile), keeper).secrets,
			slack: createSlackTokens(slackTokensFilePath(settingsFile), keeper).secrets,
			computers: computerStore.secrets,
		};
		const keyPlaces = createKeyPlaces(dirname(settingsFile), keys);
		const contractPreferences = { ...preferences, load: async () => ({ ...await preferences.load(), agents: machineAgents }) };
		const arenaCommands = createArenaCommands({ timber: async () => timber, isListed: path => repositories.includes(path), endSessionsIn: async () => [], runningIn: async () => [], environment });
		// The reads, the refusals, and Pause: the scene has no tracker, so no issue can be dispatched there. What each runner does is
		// its own tests', and how they are linked tests/orchestration-wiring.test.ts's.
		const orchestration = createAppOrchestration({ repositories, preferences: contractPreferences, terminals: sessionParts.terminals, crew: sessionParts.crew }, {
			saved: dispatched,
			create: async () => { throw new Error("The suites run no timber new."); },
			workflows: async () => CONTRACT_WORKFLOWS,
			setupWait: async () => null,
			changed: () => {},
			setMergeBase: async () => true,
			copy: { sessionsKnown: () => true, quitting: () => false, hostTaken: () => false, sessionsElsewhere: () => false, openedElsewhere: () => false },
			sleeping: () => [],
			sleepingOrchestrators: () => [],
			sleepingOrchestratorWorktrees: () => [],
			openPicked: (request, chop) => sessionParts.terminals.open(request, chop),
			unleadSleeping: () => {},
			usage: { planFor: async () => null, accountFor: () => null },
			listIssues: noTracker,
			readIssueDetails: noTracker,
			searchIssues: noTracker,
			arenas: arenaCommands,
			updateIssue: async () => ({ outcome: "failed", reason: "failed", message: "The scene has no tracker.", detail: null }),
			createIssue: async () => ({ outcome: "unsupported" }),
			trackers: async () => ({ ok: false, message: "The scene has no tracker." }),
			readPullRequests: async () => ({ ok: false, message: "The scene reads no pull request." }),
			history: async () => ({ ok: false, message: "The scene reads no history." }),
			readReview: async () => ({ ok: false, reason: null, message: "The scene reads no review.", unsupported: true }),
			checkLog: async () => null,
			readAgain: () => {},
			tellStuck: () => {},
			// The scene reads no GitHub: merging by itself (issue 1554) is tried in tests/auto-merge-runner.test.ts.
			merging: {
				unavailable: async () => null,
				read: async () => ({ ok: false, message: "The scene reads no pull request." }),
				merge: async () => { throw new Error("The suites merge nothing."); },
				rebase: async () => { throw new Error("The suites run no timber rebase for a merge."); },
				abort: async () => false,
				push: async () => { throw new Error("The suites push nothing for a merge."); },
			},
			landing: async () => null,
			tell: { dispatches: () => {}, followUps: () => {}, workerLimits: () => {}, reviewLoops: () => {}, crewPlan: () => {}, orchestratorSwitch: () => {}, crew: () => {} },
		});
		orchestrationMade = orchestration;
		crewHeard = orchestration.crew;
		// The window reads no plan limits here, so there are none to show a phone yet. The reader is the real one over no saved agent, so nothing is run and no vendor is asked.
		const planLimits = createShownLimits(() => {});
		const usage = createUsageReader({ agents: async () => [], locate: () => ({ state: "not-found" }), signIn: async () => null });
		const phoneReports = createPhoneReports({ folder: phoneReportsFolder(settingsFile), version: "0.0.0" });
		// The person's own chops, as the app builds them; the scene has no chops file.
		const chops = createChops({
			findRepository: path => repositories.findRecent(path),
			personal: async () => (await preferences.load()).chops,
			openTerminal: (request, chop, gate) => sessionParts.terminals.open(request, chop, undefined, gate),
			sendPrompt: (id, repository, worktree, text, chop) => sessionParts.terminals.sendPrompt(id, repository, worktree, text, chop),
			session: id => sessionParts.terminals.list().find(session => session.id === id) ?? null,
			agents: async () => machineAgents,
			locate: agent => sessionParts.terminals.locateAgent(agent),
		});
		// The app's record of removals. No phone's queue runs here, so what only it asks answers nothing.
		const removals = createRemovals({
			apply: async () => ({ outcome: "removed", review: null }),
			mayDeleteReview: () => false,
			paired: () => true,
			whyStopped: () => null,
			describe: async () => null,
			settled: () => {},
			tellWindow: () => {},
			tellPhones: () => {},
		});
		const worktreeFiles = createWorktreeFiles({ findRepository: path => repositories.findRecent(path) });
		const parts = fakeEngineParts({
			removals,
			chops,
			timber: async () => timber,
			worktrees: createWorktreeCommands({ timber: async () => timber, isListed: path => repositories.includes(path), findRepository: path => repositories.find(path), environment }),
			reads: { listChops: request => chops.list(request), fetchNow: repository => fetcher.fetchNow(repository) },
			...sessionParts,
			files: worktreeFiles,
			textReplace: createWorktreeTextReplace({ files: worktreeFiles }),
			phoneReports,
			planLimits,
			usage,
			readLimitsAgain: name => readAnew(planLimits, () => usage.read(name === undefined ? { fresh: true } : { fresh: true, name }), () => {}),
			// One shell sleeps in each worktree. What the saved sessions keep is tests/session-layout.test.ts's.
			saved: {
				sleepingIn: worktree => {
					asked = worktree;
					return woken.has(worktree) ? [] : [{ index: 0, session: { kind: "terminal", name: ASLEEP }, snoozed: false }];
				},
				restored: (tag, outcome) => {
					if (isRestoreTag(tag) && outcome === "opened") woken.add(tag.worktree);
				},
			},
			find: { known: path => repositories.findKnown(path), fresh: path => repositories.findRecent(path) },
			computers: createComputers({ read: computerStore.read, write: computerStore.write, handshake: shakeHands, ownKey: () => null, ownName: "contract", newId: () => crypto.randomUUID() }),
			keyPlaces,
			unlockKeys: createKeyUnlock(Object.values(keys), keyPlaces, () => {}),
			repositories,
			backups,
			branchDelete,
			shown: { list: upkeep.list, reload: upkeep.load },
			addRepositoryFolder: ({ folder }, whyNot) => upkeep.addFolder(folder, whyNot),
			removeRepository: upkeep.remove,
			sidebarTags,
			// A phone's removal asks it; no file tab is open here.
			unsavedOnDesktop: () => 0,
			readBranches,
			reviews: createReviewArtifacts({ timber: async () => timber, isListed: path => repositories.includes(path), environment, written: change => void reviewChanges.push(change) }),
			// Sync base and its fetch fetch nothing here: the suites check only their refusals; their runs are tests/base-refs.test.ts's.
			baseRefs: createBaseRefs({ includes: path => repositories.includes(path), runGit: createGitRunner(), turns: createRepositoryTurns(), fetch: async () => null }),
			readAlign: createAlignReader({ findRepository: path => repositories.find(path), runGit: createGitRunner() }),
			readForcePush: createForcePushReader({ findRepository: path => repositories.find(path), runGit: createGitRunner() }),
			watchRunner: watch.runner,
			readContainers: request => containers.read(request),
			actOnContainers: request => containers.act(request),
			// The saved agents as the terminals have them, so what each runs is answered beside whether it was found.
			preferences: { ...preferences, load: async () => ({ ...await preferences.load(), agents: machineAgents }) },
			// For the model lists alone: no suite runs an arena.
			arenas: arenaCommands,
			speech: speech.service,
			landings,
			afterPreferencesSaved: (before, after) => followSpeechSwitch(speech.service, before, after),
			recordings,
			botOverviews,
			orchestration,
			dispatches: orchestration.dispatches,
			crewPlans: orchestration.crewPlans,
			followUps: orchestration.followUps,
			workerLimits: orchestration.workerLimits,
			orchestratorSwitches: orchestration.orchestratorSwitches,
			reviewLoops: orchestration.reviewLoops,
			scorecard: orchestration.scorecard,
			sessionLayout: { attend: () => {}, changed: () => void (heard.layoutSaves += 1), sleepingOrchestratorWorktrees: () => [], asleep: () => asked === null || woken.has(asked) ? [] : [{ worktree: asked, snoozed: false, sessions: [{ index: 0, session: { kind: "terminal", name: ASLEEP } }] }] },
			phoneAlerts: { changed: change => void heard.phoneAlerts.push(change), review: () => {} },
		});
		window = createEngineCore(parts, { by: "window" });
		const engine: ContractEngine = by === "window" ? window : askedByPhone(window, createEngineCore(parts, { by: "phone" }));
		return {
			engine,
			heard,
			speech: speech.controls,
			landings: {
				hold: () => {},
				release: () => {},
				settled: path => landings.settled(path),
				moveMain: () => {
					const commit = git(scene.primary, "commit-tree", "main^{tree}", "-p", "main", "-m", "A teammate's commit").trim();
					git(scene.primary, "update-ref", "refs/heads/main", commit);
				},
			},
			reviewChanges: () => reviewChanges,
			publishReview() {
				const remote = join(scene.root, "review-remote.git");
				git(scene.root, "init", "-q", "--bare", remote);
				git(scene.primary, "remote", "add", "origin", remote);
				const file = join(scene.app, "review.json");
				writeFileSync(file, JSON.stringify(reviewOfScene(git(scene.linked, "rev-parse", "HEAD").trim())));
				const published = Bun.spawnSync([timber.path, "review", "publish", "--file", file], { cwd: scene.linked, env: { ...environment, ...IDENTITY }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
				if (published.exitCode !== 0) throw new Error(`The review was not published: ${published.stderr.toString()}`);
			},
			receiveReport: (phone, note) => {
				reportsReceived += 1;
				phoneReports.save({ deviceId: "contract", name: phone }, { id: `contract-report-${String(reportsReceived).padStart(6, "0")}`, note, text: "What the page saw." });
			},
			setContainers: docker.setContainers,
			computer: name => ({ link: () => otherComputer(name).link(), turnOff: () => otherComputer(name).turnOff(), revoke: () => otherComputer(name).revoke() }),
			async crewAdd(session, worker, text) {
				const folder = readdirSync(crewRoot).map(name => join(crewRoot, name)).find(each => (JSON.parse(readFileSync(join(each, "app"), "utf8")) as { session: string }).session === session);
				if (folder === undefined) throw new Error(`No session ${session} has a crew folder.`);
				const id = (crewAsked += 1).toString(16).padStart(32, "0");
				const request = join(folder, `add-${id}.request.json`);
				writeFileSync(request, JSON.stringify({ schemaVersion: 1, id, command: "add", session, worker, ...(text === undefined ? {} : { text }) }), { mode: 0o600 });
				const answer = join(folder, `${id}.reply.json`);
				return {
					id,
					async reply() {
						// The beat hands the command on without waiting for it, so its handling is awaited here, however long it takes.
						handled.delete(id);
						await sessionParts.crew.beat();
						const handling = handled.get(id);
						await handling;
						if (existsSync(answer)) {
							const read = JSON.parse(readFileSync(answer, "utf8")) as Record<string, unknown>;
							rmSync(request);
							rmSync(answer);
							return read;
						}
						// With no reply, null says the person is waited for, so the command must have been handled.
						if (handling === undefined) throw new Error(`The beat did not hand on command ${id}.`);
						return null;
					},
				};
			},
			edit: async (worktree, path, text) => writeFileSync(join(worktree, path), text),
			async forcePush() {
				const remote = join(scene.root, "upstream.git");
				git(scene.root, "init", "-q", "--bare", remote);
				git(scene.primary, "remote", "add", "origin", remote);
				git(scene.primary, "push", "-q", "-u", "origin", "feat/x");
				// Another history on the remote, as a teammate's rewrite leaves it: pushed aside first, so the remote has the commit.
				const rewritten = git(scene.primary, "commit-tree", "feat/x^{tree}", "-m", "Rewritten").trim();
				git(scene.primary, "push", "-q", "origin", `${rewritten}:refs/heads/rewritten`);
				git(remote, "update-ref", "refs/heads/feat/x", rewritten);
				const fetched = await fetcher.fetchNow(scene.primary);
				if (fetched.outcome !== "fetched") throw new Error(JSON.stringify(fetched));
			},
			async divergeMainWithNoPointer(remoteDefault) {
				const remote = join(scene.root, "upstream.git");
				git(scene.root, "init", "-q", "--bare", remote);
				git(scene.primary, "remote", "add", "origin", remote);
				git(scene.primary, "push", "-q", "-u", "origin", "main");
				if (remoteDefault !== "main") git(scene.primary, "push", "-q", "origin", `main:${remoteDefault}`);
				git(remote, "symbolic-ref", "HEAD", `refs/heads/${remoteDefault}`);
				git(scene.primary, "commit", "-q", "--amend", "--allow-empty", "-m", "Initial commit, amended");
			},
			removeWorktree: async () => void git(scene.primary, "worktree", "remove", "--force", scene.linked),
			awaitRemoval: waits => removals.windowRemoving(waits ? [{ repository: scene.primary, path: scene.linked, status: "waiting" }] : []),
			async close() {
				for (const each of others.values()) each.turnOff();
				watch.runner.stopAll();
				upkeep.stop();
				fetcher.stop();
				speech.service.stop();
				await landings.close();
				await sessionParts.terminals.closeAll();
			},
		};
	};
}

/** A phone's requests, asked as by one that stays paired, with the window's own for what a phone may not ask. */
const askedByPhone = (window: WindowCore, phone: PhoneCore): ContractEngine =>
	({
		...pick(window, WINDOW_ONLY), ...phone,
		dispatchIssues: request => phone.dispatchIssues(request, () => null),
		wakeSession: request => phone.wakeSession(request, () => null),
		// A phone starts an orchestrator only as it showed it, which the suites' requests do not say: those are the window's.
		openTerminal: request => request.orchestrator === undefined ? phone.openTerminal(request, () => null) : window.openTerminal(request),
		removeRepository: path => phone.removeRepository(path, () => null),
		planWithOrchestrator: request => phone.planWithOrchestrator(request, () => null),
		decideReview: request => phone.decideReview(request, () => null),
		syncReview: request => phone.syncReview(request, () => null),
		sendReviewDecisions: request => phone.sendReviewDecisions(request, () => null),
		decideCrewPlan: decision => phone.decideCrewPlan(decision, () => null),
		decideCrewTask: decision => phone.decideCrewTask(decision, () => null),
		changeCrewMerge: request => phone.changeCrewMerge(request, () => null),
	});

/** The scene has no tracker to read. */
const noTracker = async () => ({ ok: false as const, unsupported: false as const, message: "The scene has no tracker." });

/** The requests of the suites a phone may not ask. */
const WINDOW_ONLY = ["listComputers", "addComputer", "renameComputer", "removeComputer", "checkComputer", "previewBranchDelete", "deleteBranch", "readLocalBranches", "readStashes", "stashFiles", "stashAction", "readRepositoryCounts", "readRemoteBranches", "saveTerminalRecording", "shareBotOverview", "readBase", "fetchBaseBranch", "syncBase", "undoSyncBase", "readAlign", "readForcePush", "readContainers", "actOnContainers", "readWatchJobs", "runWatchJob", "savePreferences", "downloadSpeechModel", "cancelSpeechDownload", "removeSpeechModel", "transcribeClip", "cancelTranscription", "keyPlaces", "unlockKeys", "readBackups", "deleteBackup", "listPhoneReports", "readFileOverlaps", "readCrewQuestions", "answerCrewQuestion", "changeCrewWorkers", "readWorkerLimits", "changeWorkerLimit", "readSleepingSaved", "readOrchestratorSwitch", "changeOrchestrator", "pickOrchestrator", "readReviewLoops", "changeReviewLoop", "readScorecard", "clearScorecard", "planLanding", "readLanding", "startLanding", "changeLanding", "approveLanding", "readLandingMerge", "suggestLandingCheck", "replaceWorktreeText"] as const;

function pick<Source extends object, Key extends keyof Source>(source: Source, keys: readonly Key[]): Pick<Source, Key> {
	return Object.fromEntries(keys.map(key => [key, source[key]])) as Pick<Source, Key>;
}

/** The window's build. */
export const bunEngine = bunEngineBy("window");
/** A phone's build, the phone path through the same parts (issue 1036). */
export const phoneEngine = bunEngineBy("phone");
