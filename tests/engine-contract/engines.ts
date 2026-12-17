import { afterAll, beforeAll, expect } from "bun:test";
import { join } from "node:path";
import { type EngineCore, createEngineCore } from "../../src/bun/engine-core";
import { createFileChanges } from "../../src/bun/file-changes";
import { createGitWrites } from "../../src/bun/git-writes";
import { createSavedPreferences } from "../../src/bun/preferences";
import { createRecentListings } from "../../src/bun/recent-listings";
import { createRepositoryList } from "../../src/bun/repository-list";
import { createRepositoryReader } from "../../src/bun/repository-reader";
import { createRepositoryTurns } from "../../src/bun/repository-turns";
import { createSettingsHolder } from "../../src/bun/settings";
import { createTerminalSessions } from "../../src/bun/terminals";
import { findTimber } from "../../src/bun/timber";
import { createMockEngine } from "../../src/mainview/engine/mock";
import type { Repository, Worktree } from "../../src/shared/model";
import { isolatedEnvironment } from "../support/timber";
import { SCENE, type Scene, makeScene, removeScene, sceneFingerprint } from "./scene";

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

/** A scene of its own and an engine over it, for the `describe` this is called in: made before its tests, ended and removed after them. */
export function onScene(factory: EngineFactory): SceneEngine {
	let scene: Scene | undefined;
	let running: RunningEngine | undefined;
	beforeAll(async () => {
		scene = makeScene();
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

/** A worktree of the scene, as the mock is given it. Fields the suites do not compare get plain values. */
function mockWorktree(scene: Scene, { branch, primary, modified, untracked }: (typeof SCENE.worktrees)[number]): Worktree {
	const path = primary ? scene.primary : scene.linked;
	return {
		id: `contract:${path}`, path, canonicalPath: path, branch, head: null, primary, detached: false,
		locked: false, prunable: false, pathExists: true, changes: { kind: "known", modified: [...modified], untracked: [...untracked] },
		base: null, issue: null, sync: null, baseCounts: null,
	};
}

/** The mock engine, given the scene as its pretend data. */
export const mockEngine: EngineFactory = async scene => {
	const repository: Repository = {
		path: scene.primary, name: SCENE.name, available: true, failure: null, setup: "none", fallbackBase: null, nothingToFetch: true,
		worktrees: SCENE.worktrees.map(worktree => mockWorktree(scene, worktree)),
	};
	const worktreeBranches = new Set<string>(SCENE.worktrees.map(worktree => worktree.branch));
	const spare = SCENE.branches.filter(branch => !worktreeBranches.has(branch)).map(selector => ({ selector, kind: "local" as const }));
	const engine = createMockEngine([repository], undefined, { spareBranches: { [scene.primary]: spare } });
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
	// A shell of its own, so nothing of this machine's shell setup runs (as tests/editor-session.test.ts does).
	const terminals = createTerminalSessions({
		findRepository: path => repositories.find(path),
		findKnownRepository: path => repositories.findKnown(path),
		onOutput: () => {},
		onChange: () => {},
		environment: { PATH: "/usr/bin:/bin", HOME: environment.HOME, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8" },
		closeMilliseconds: 500,
	});
	return {
		engine: createEngineCore({ repositories, fileChanges, terminals, preferences }),
		async close() {
			await terminals.closeAll();
		},
	};
};
