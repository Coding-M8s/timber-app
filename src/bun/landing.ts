// The app's landings (issue 1537): the steps the shared runner (../shared/landing-runner.ts) takes, done with Git and
// Timber.
//
// The repository's turns are held only for the landing's own writes: Timber's commands take the same turns, and
// holding one around them would wait on itself.
import { randomUUID } from "node:crypto";
import type { Landing, MergeFileAside } from "../shared/landing";
import { type LandingCore, type LandingSteps, type LandingStore, createLandingCore } from "../shared/landing-runner";
import type { Repository } from "../shared/model";
import type { PullRequestList } from "../shared/pull-requests";
import { runCheck } from "./landing-check";
import { suggestedCheckIn } from "./landing-check-files";
import { combine, refuseEveryFile } from "./landing-combine";
import { finishFactsOf } from "./landing-finish";
import { readLandingMergeSides } from "./landing-merge-read";
import { createGit } from "./landing-git";
import { commitOf, landingFacts, localHeads, mainRefOf, takenBranchNames } from "./landing-plan";
import { type RepositoryTurns, createRepositoryTurns } from "./repository-turns";
import type { WorktreeCommands } from "./worktree-commands";

export { createLandingStore } from "./landing-store";

export interface LandingRunnerOptions {
	timber: Pick<WorktreeCommands, "create" | "pullRequest">;
	/** The worktrees of a repository in the app's list right now; null when it is not in the list. */
	repository(path: string): Promise<Repository | null>;
	/** Runs Timber's setup scripts in the new worktree; answers why they failed, or null. */
	setUp(repository: string, worktree: string, signal: AbortSignal): Promise<string | null>;
	/** Merges a file Git could not. Refuses every one by default; the app passes `createLandingMerge` (./landing-merge.ts). */
	merge?: MergeFileAside;
	store: LandingStore;
	changed(landing: Landing | null, repository: string): void;
	turns?: RepositoryTurns;
	environment?: Record<string, string | undefined>;
	now?: () => Date;
	/** Each worktree's pull request (issue 1552). */
	pullRequests?(repository: string): Promise<PullRequestList>;
	/** Runs `gh` with these arguments in the repository's folder; null when it worked, else why not. */
	closePullRequest?(repository: string, args: string[]): Promise<string | null>;
}

export interface LandingRunner extends LandingCore {
	/** A check command as the files of the repository name one, or null. */
	suggestCheck(repository: string): Promise<string | null>;
}

const REMOTE_ASK_MILLISECONDS = 60_000;

/** The landing's steps over real repositories. */
function gitSteps(options: LandingRunnerOptions): LandingSteps {
	const { timber, merge = refuseEveryFile } = options;
	const pullRequests = options.pullRequests ?? (async (): Promise<PullRequestList> => ({ ok: false, message: "The pull requests cannot be read here." }));
	const closePullRequest = options.closePullRequest ?? (async () => "Closing a pull request is not set up here.");
	const environment = options.environment ?? process.env;
	const turns = options.turns ?? createRepositoryTurns();
	const git = createGit(environment);

	async function trouble(landing: Landing, commits: ReadonlySet<string>): Promise<string | null> {
		const cwd = landing.worktree!;
		const on = await git.attempt(cwd, ["symbolic-ref", "--quiet", "HEAD"]);
		if (on.stdout.trim() !== `refs/heads/${landing.branch}`) return `The mass-merge worktree is no longer on ${landing.branch}.`;
		const head = await commitOf(git, cwd, "HEAD");
		if (head === null || !commits.has(head)) return `${landing.branch} moved since the mass-merge left it.`;
		const changes = await git.run(cwd, ["status", "--porcelain", "--untracked-files=no"]);
		return changes === "" ? null : `The mass-merge worktree has changed files:\n${changes.trimEnd()}`;
	}

	return {
		repository: options.repository,
		heads: repository => localHeads(git, repository),
		async mainNow(repository) {
			const ref = await mainRefOf(git, repository);
			const commit = ref === null ? null : await commitOf(git, repository.path, ref);
			return ref === null || commit === null ? null : { ref, commit };
		},
		async whereIsMain(repository, ref) {
			if (!ref.startsWith("refs/remotes/")) {
				const commit = await commitOf(git, repository, ref);
				if (commit === null) throw new Error(`${ref} is gone.`);
				return commit;
			}
			const name = ref.slice("refs/remotes/".length);
			const remotes = (await git.run(repository, ["remote"])).split("\n").filter(remote => remote !== "" && name.startsWith(`${remote}/`));
			const remote = remotes.sort((a, b) => b.length - a.length)[0];
			if (remote === undefined) throw new Error(`There is no remote for ${name}.`);
			const branch = `refs/heads/${name.slice(remote.length + 1)}`;
			const asked = await git.attempt(repository, ["ls-remote", "--", remote, branch], { timeoutMs: REMOTE_ASK_MILLISECONDS, environment: { GIT_TERMINAL_PROMPT: "0" } });
			const line = asked.stdout.split("\n").find(candidate => candidate.split("\t")[1] === branch);
			if (asked.code !== 0 || line === undefined) throw new Error(`Could not ask ${remote} where ${name} is now.`);
			return line.split("\t")[0]!;
		},
		takenNames: repository => takenBranchNames(git, repository),
		// A plan changes nothing and takes moments, so a stop waits for it.
		plan: (repository, names, main) => landingFacts({ git, repository, names, main }),
		combine: ({ landing, ...step }) => combine({ git, cwd: landing.repository, main: landing.main.commit, merge, ...step }),
		content: async (repository, commit) => (await git.run(repository, ["rev-parse", `${commit}^{tree}`])).trim(),
		commitAt: worktree => commitOf(git, worktree, "HEAD"),
		trouble,
		move: (landing, commit, commits) => turns.inTurn(landing.repository, async () => {
			const why = await trouble(landing, commits);
			if (why === null) await git.run(landing.worktree!, ["-c", "core.hooksPath=/dev/null", "reset", "--quiet", "--keep", commit, "--"]);
			return why;
		}),
		check: (landing, _commit, signal) => runCheck(landing.check, landing.worktree!, environment, signal),
		create: request => timber.create(request),
		pullRequest: request => timber.pullRequest(request),
		setUp: options.setUp,
		readMerge: (landing, landed, file) => readLandingMergeSides(git, landing, landed, file),
		pullRequests,
		finishFacts: (stored, repository) => finishFactsOf(git, stored, repository),
		closePullRequest: (repository, _branch, _number, args) => closePullRequest(repository, args),
	};
}

export function createLandingRunner(options: LandingRunnerOptions): LandingRunner {
	const { store, changed, now } = options;
	const core = createLandingCore({ steps: gitSteps(options), store, changed, newId: randomUUID, ...now && { now } });
	return {
		...core,
		async suggestCheck(path) {
			const repository = typeof path === "string" && path !== "" ? await options.repository(path) : null;
			const primary = repository?.worktrees.find(worktree => worktree.primary);
			return primary === undefined ? null : suggestedCheckIn(primary.path);
		},
	};
}
