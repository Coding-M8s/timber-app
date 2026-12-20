import { afterAll, beforeAll, expect } from "bun:test";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createBotOverviews } from "../../src/bun/bot-overviews";
import { type EngineCore, createEngineCore } from "../../src/bun/engine-core";
import { createCommitHistory } from "../../src/bun/commit-history";
import { createFileChanges } from "../../src/bun/file-changes";
import { createGitWrites } from "../../src/bun/git-writes";
import { createSavedPreferences } from "../../src/bun/preferences";
import { createRecentListings } from "../../src/bun/recent-listings";
import { createRepositoryList } from "../../src/bun/repository-list";
import { createRepositoryReader } from "../../src/bun/repository-reader";
import { createRepositoryTurns } from "../../src/bun/repository-turns";
import { createSettingsHolder } from "../../src/bun/settings";
import { createTerminalSessions } from "../../src/bun/terminals";
import { createTrialSections } from "../../src/bun/trial-sections";
import { findTimber } from "../../src/bun/timber";
import { createMockEngine } from "../../src/mainview/engine/mock";
import { mockHash } from "../../src/mainview/engine/mock-history";
import type { AgentSetting } from "../../src/shared/agent";
import type { Repository, Worktree } from "../../src/shared/model";
import type { MultiplexerSetting } from "../../src/shared/multiplexer";
import type { WorkflowList } from "../../src/shared/workflows";
import { isolatedEnvironment } from "../support/timber";
import { MERGING, SCENE, type Scene, makeScene, removeScene, sceneFingerprint } from "./scene";

/**
 * The requests the contract suites ask. A new request of the `Engine`
 * contract that the main process answers from its own parts goes into
 * `EngineCore` (src/bun/engine-core.ts) and gets its case in a suite here.
 */
export type ContractEngine = EngineCore;

export interface RunningEngine {
	engine: ContractEngine;
	/** End what the engine started, such as terminal sessions. */
	close(): Promise<void>;
}

/** Makes an engine over a scene. Each suite calls it once, with a scene of its own. */
export type EngineFactory = (scene: Scene) => Promise<RunningEngine>;

export interface SceneEngine {
	scene(): Scene;
	engine(): ContractEngine;
	/** Ask `read`, and check that the repositories are exactly as they were. */
	readOnly<Answer>(read: () => Promise<Answer>): Promise<Answer>;
}

/**
 * A scene of its own and an engine over it, for the `describe` this is called in: made before its tests, ended and removed
 * after them. With `merging`, the linked worktree is in a merge stopped on a conflict (`MERGING`).
 */
export function onScene(factory: EngineFactory, { merging = false } = {}): SceneEngine {
	let scene: Scene | undefined;
	let running: RunningEngine | undefined;
	beforeAll(async () => {
		scene = makeScene(merging);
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
];
export const CONTRACT_MULTIPLEXERS: MultiplexerSetting[] = [{ name: "tmux", command: "tmux new-session -A -s {session}" }];

/**
 * The one workflow both engines read, `implement`, whose own agent command is
 * `claude` with a prompt (issue 1043). The mock finds it on its pretend PATH;
 * the main process's engine finds the pretend Claude Code that
 * `contractClaude` writes, which prints its arguments and waits for a line.
 */
export const CONTRACT_WORKFLOWS: WorkflowList = { ok: true, workflows: [{ name: "implement", description: null, agent: { kind: "command", command: "claude", args: ["fix it"] } }] };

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
		locked: false, prunable: false, pathExists: true, changes: scene.merging
			? { kind: "known", modified: primary ? [] : [MERGING.conflicted], untracked: [] }
			: { kind: "known", modified: [...modified], untracked: [...untracked] },
		base: null, issue: null, sync: null, baseCounts: null,
	};
}

/** The mock engine, given the scene as its pretend data. */
export const mockEngine: EngineFactory = async scene => {
	const repository: Repository = {
		path: scene.primary, name: SCENE.name, available: true, failure: null, setup: "none", fallbackBase: null, nothingToFetch: true, remotes: [],
		worktrees: SCENE.worktrees.map(worktree => mockWorktree(scene, worktree)),
	};
	const worktreeBranches = new Set<string>(SCENE.worktrees.map(worktree => worktree.branch));
	const spare = SCENE.branches.filter(branch => !worktreeBranches.has(branch)).map(selector => ({ selector, kind: "local" as const }));
	const engine = createMockEngine([repository], undefined, { spareBranches: { [scene.primary]: spare } });
	if (scene.merging) {
		const conflict = { ours: true, theirs: true, submodule: false };
		engine.setFileChanges(scene.linked, [{ change: { area: "conflicted", kind: "conflicted", path: MERGING.conflicted, previousPath: null, added: null, removed: null, version: "", conflict }, patch: "" }]);
		engine.setOperation(scene.linked, MERGING.operation);
	}
	// One commit, "Initial commit", adding tracked.txt, with every branch on it (as `makeRepository` and `makeScene` make it).
	engine.setHistory(scene.primary, {
		commits: [{
			hash: mockHash("Initial commit"), parents: [], author: "Timber Test", at: 0, subject: "Initial commit", branches: [...SCENE.branches],
			files: [{ kind: "added", path: "tracked.txt", previousPath: null, added: 1, removed: 0 }],
			patches: { "tracked.txt": "diff --git a/tracked.txt b/tracked.txt\nnew file mode 100644\n--- /dev/null\n+++ b/tracked.txt\n@@ -0,0 +1 @@\n+one\n" },
		}],
		stashes: [],
	});
	const saved = await engine.savePreferences({ agents: CONTRACT_AGENTS, multiplexers: CONTRACT_MULTIPLEXERS });
	if (saved.outcome !== "saved") throw new Error(`The mock's agents were not saved: ${JSON.stringify(saved)}`);
	engine.setWorkflows(scene.primary, CONTRACT_WORKFLOWS);
	// The mock finds every full path; the one that is not on disk is acted out as missing.
	engine.missingExecutables([CONTRACT_AGENTS[1]!.command]);
	return {
		engine,
		async close() {
			for (const session of await engine.listTerminals()) await engine.closeTerminal(session.id);
		},
	};
};

/**
 * The main process's engine over the scene on disk: the parts `src/bun/index.ts`
 * builds, built the same way, with the requests answered by `createEngineCore`
 * as the app's handlers answer them. How the parts are built is written twice,
 * here and in src/bun/index.ts: change both. Left out here: the repository
 * watch and the listing pace of the recent listings, so `findKnown` always
 * reads again and the kept-listing path of issue 867 is not run, and what a
 * Git write tells the watch. Needs the installed Timber, and a
 * pseudo terminal for the terminal suite.
 */
export const bunEngine: EngineFactory = async scene => {
	const environment = isolatedEnvironment(scene.app);
	const timber = await findTimber(environment);
	if (timber.state !== "ready") throw new Error(`Timber is not ready: ${JSON.stringify(timber)}`);
	const listings = createRecentListings(createRepositoryReader(async () => timber, environment));
	const settingsFile = join(scene.app, "config", "timber-app", "settings.json");
	const settings = createSettingsHolder(settingsFile);
	const preferences = createSavedPreferences(settings, environment);
	const repositories = createRepositoryList({
		settingsFile,
		settings,
		pickFolder: async () => scene.primary,
		reader: listings,
		environment,
		warn: () => {},
	});
	const added = await repositories.add();
	if (added.outcome !== "added") throw new Error(`The scene was not added: ${JSON.stringify(added)}`);
	const writes = createGitWrites({ findRepository: path => repositories.find(path), turns: createRepositoryTurns() });
	const fileChanges = createFileChanges({
		findRepository: { known: path => repositories.findKnown(path), fresh: path => repositories.findRecent(path) },
		writes,
	});
	const bin = contractClaude(scene);
	// A shell of its own, so nothing of this machine's shell setup runs (as tests/editor-session.test.ts does).
	const terminals = createTerminalSessions({
		findRepository: path => repositories.find(path),
		findKnownRepository: path => repositories.findKnown(path),
		onOutput: () => {},
		onChange: () => {},
		environment: { PATH: `${bin}:/usr/bin:/bin`, HOME: environment.HOME, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8" },
		closeMilliseconds: 500,
		agents: async () => CONTRACT_AGENTS,
		multiplexers: async () => CONTRACT_MULTIPLEXERS,
		workflows: async () => CONTRACT_WORKFLOWS,
	});
	const botOverviews = createBotOverviews({ includes: path => repositories.includes(path), tellPhones: () => {}, tellWindow: () => {} });
	return {
		engine: createEngineCore({
			repositories, fileChanges, terminals,
			commitHistory: createCommitHistory({ findRepository: { known: path => repositories.findKnown(path), fresh: path => repositories.findRecent(path) } }),
			trialSections: createTrialSections({ findRepository: { known: path => repositories.findKnown(path), fresh: path => repositories.findRecent(path) } }),
			preferences,
			botOverviews,
		}),
		async close() {
			await terminals.closeAll();
		},
	};
};
