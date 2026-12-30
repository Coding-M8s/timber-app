// A real repository with a bare remote, branches to land, and a landing runner over the installed Timber.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type LandingRunner, type LandingRunnerOptions, createLandingRunner, createLandingStore } from "../../src/bun/landing";
import { createLandingSetUp } from "../../src/bun/landing-setup";
import { createRepositoryReader } from "../../src/bun/repository-reader";
import { createWorktreeCommands } from "../../src/bun/worktree-commands";
import { type Landing, type LandingPlan, type MergeFileAside, landingPullRequestCommand } from "../../src/shared/landing";
import type { PullRequest, PullRequestState } from "../../src/shared/pull-requests";
import type { CreatePullRequestRequest, CreatePullRequestResult } from "../../src/shared/timber-pr";
import { git, gitIdentity, isolatedEnvironment, makeRepository, ready, realTimber } from "./timber";

export interface World {
	root: string;
	repository: string;
	remote: string;
	environment: Record<string, string | undefined>;
	/** A new branch off `from` with these files (null removes one), one commit each call; main is checked out again. */
	branch(name: string, files: Record<string, string | null>, from?: string): void;
	/** Commits on main and pushes it, as someone else's merge would. */
	advanceMain(files: Record<string, string | null>): void;
	/** Every branch but the landing's, and the primary checkout: what a landing must not write. */
	originals(): string;
	remove(): void;
}

function write(folder: string, files: Record<string, string | null>): void {
	for (const [file, text] of Object.entries(files)) {
		if (text === null) rmSync(join(folder, file));
		else {
			mkdirSync(dirname(join(folder, file)), { recursive: true });
			writeFileSync(join(folder, file), text);
		}
	}
}

/** Lines apart enough for Git to merge changes to different ones. */
export const LINES = Array.from({ length: 12 }, (_, index) => `line ${index}\n`).join("");

export function makeWorld(files: Record<string, string> = { "shared.txt": LINES }): World {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "timber-landing-")));
	const repository = makeRepository(root, "sample", files);
	const remote = join(root, "remote.git");
	git(root, "init", "--bare", "--initial-branch=main", remote);
	git(repository, "remote", "add", "origin", remote);
	git(repository, "push", "--quiet", "origin", "main");
	git(repository, "remote", "set-head", "origin", "main");
	const commit = (changes: Record<string, string | null>, message: string) => {
		write(repository, changes);
		git(repository, "add", "-A");
		git(repository, "commit", "--quiet", "-m", message);
	};
	return {
		root,
		repository,
		remote,
		environment: { ...isolatedEnvironment(root), ...gitIdentity },
		branch(name, changes, from = "main") {
			const exists = git(repository, "for-each-ref", `refs/heads/${name}`) !== "";
			git(repository, "checkout", "--quiet", ...(exists ? [name] : ["-b", name, from]));
			commit(changes, `Change on ${name}`);
			git(repository, "checkout", "--quiet", "main");
		},
		advanceMain(changes) {
			commit(changes, "Main moves");
			git(repository, "push", "--quiet", "origin", "main");
		},
		originals() {
			const refs = git(repository, "for-each-ref", "refs/heads").split("\n").filter(line => !line.includes("refs/heads/landing/"));
			const own = readdirSync(repository).filter(name => name !== ".git").sort().map(name => `${name} ${readFileSync(join(repository, name), "utf8")}`);
			return [...refs, git(repository, "rev-parse", "HEAD"), git(repository, "status", "--porcelain"), ...own].join("\n");
		},
		remove: () => rmSync(root, { recursive: true, force: true }),
	};
}

export interface Harness {
	landings: LandingRunner;
	/** The pull requests asked of Timber: recorded here, never run. */
	asked: CreatePullRequestRequest[];
	/** Every state told, newest last. */
	told: (Landing | null)[];
	/** Plans, and starts what the plan showed. Returns the plan. */
	start(branches: string[], check: string): Promise<LandingPlan>;
	/** The landing once nothing runs. */
	finished(): Promise<Landing>;
}

export interface HarnessOptions {
	store?: string;
	merge?: MergeFileAside;
	watch?: (landing: Landing, landings: LandingRunner) => void;
	/** Waited for before Timber makes the worktree, so that a test can act meanwhile. */
	beforeCreate?: () => Promise<void>;
	/** Runs the repository's real setup scripts; otherwise there are none to run. */
	setUp?: boolean;
	/** What the host says of the worktrees' pull requests, and what closing one answers. No host is ever asked. */
	pullRequests?: LandingRunnerOptions["pullRequests"];
	closePullRequest?: LandingRunnerOptions["closePullRequest"];
}

export function harness(world: World, options: HarnessOptions = {}): Harness {
	const { repository, environment } = world;
	const status = async () => ready(realTimber!);
	const reader = createRepositoryReader(status, environment);
	const commands = createWorktreeCommands({ timber: status, isListed: async path => path === repository, findRepository: path => reader.reload(path), environment });
	const asked: CreatePullRequestRequest[] = [];
	const told: (Landing | null)[] = [];
	const timber: LandingRunnerOptions["timber"] = {
		create: async request => {
			await options.beforeCreate?.();
			return commands.create(request);
		},
		pullRequest: async request => {
			asked.push(request);
			return { outcome: "created", number: 7, url: "https://github.com/a/b/pull/7", base: "main", published: true, reviewers: [] } satisfies CreatePullRequestResult;
		},
	};
	const landings: LandingRunner = createLandingRunner({
		timber,
		repository: async path => (path === repository ? reader.reload(path) : null),
		setUp: options.setUp ? createLandingSetUp({ timber: status, environment }) : async () => null,
		...(options.merge === undefined ? {} : { merge: options.merge }),
		store: createLandingStore(options.store),
		changed: landing => {
			told.push(landing);
			if (landing) options.watch?.(landing, landings);
		},
		environment,
		...(options.pullRequests && { pullRequests: options.pullRequests }),
		...(options.closePullRequest && { closePullRequest: options.closePullRequest }),
	});
	const finished = async () => {
		await landings.settled(repository);
		return (await landings.read(repository))!;
	};
	return {
		landings,
		asked,
		told,
		finished,
		async start(branches, check) {
			const answer = await landings.plan({ repository, branches });
			if (answer.outcome !== "planned") throw new Error(answer.message);
			const { plan } = answer;
			const started = await landings.start({ repository, branches: plan.branches, main: plan.main, branch: plan.branch, check, command: plan.command });
			if (started.outcome !== "done") throw new Error(started.message);
			return plan;
		},
	};
}

/** A pull request as the host would tell of it, with only what finishing a landing reads filled in. */
export const hostPullRequest = (number: number, state: PullRequestState, headCommit?: string): PullRequest => ({
	number, url: `https://github.com/a/b/pull/${number}`, title: "Work", state, baseBranch: "main",
	checks: { summary: "none", passing: 0, failing: 0, pending: 0, runs: [] }, review: "none", reviewers: [], reviewersComplete: true,
	description: "", viewerIsAuthor: true, ...(headCommit === undefined ? {} : { headCommit }),
});

/** The approval of a ready landing, as the screen would send it. */
export function approval(landing: Landing) {
	const title = "Land";
	const body = "Body";
	return { repository: landing.repository, id: landing.id, commit: landing.commit!, title, body, command: landingPullRequestCommand(landing, title, body) };
}

/** What is in the landing worktree's commits, newest first, as `subject|author`. */
export const landedLog = (landing: Landing): string[] => git(landing.worktree!, "log", "--format=%s|%an", `${landing.main.commit}..HEAD`).trim().split("\n");
