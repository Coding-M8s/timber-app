import { readdir, stat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { messageOf } from "../shared/error-message";
import { parseBranchSync } from "../shared/git-parse";
import {
	type TrialSectionsRequest, type TrialSectionsResult, branchSyncArguments, parseObjectSize, parseRefDates, parseStashes, refDatesArguments,
	sizeArguments, stashArguments, trialBranches,
} from "../shared/trial-sections";
import { type FindRepository, type LaunchFinders, findListedWorktree } from "./listed-worktree";
import { type ReadGitRun, readGit } from "./read-git";

const NOT_READ = "The sections were not read.";
const ANSWER_BYTES = 4 * 1024 * 1024;
const TIME_LIMIT_MS = 15_000;

export interface TrialSectionsDependencies {
	findRepository: FindRepository | LaunchFinders;
	/** The Git executable. Tests may pass another. */
	git?: string;
}

function runProblem(run: ReadGitRun): string | null {
	if (!run.started) return `Could not run Git: ${messageOf(run.error)}`;
	if (run.timedOut) return "Git took too long.";
	if (run.exitCode !== 0) return run.stderr.trim() || "Git failed.";
	return null;
}

const output = (run: ReadGitRun): string => run.started ? run.stdout : "";

/** When a file was last written, or null when it is not there. */
async function writtenAt(path: string): Promise<number | null> {
	try {
		return (await stat(path)).mtimeMs;
	} catch {
		return null;
	}
}

/**
 * When anything was last fetched, or null before the first fetch: the
 * newest `FETCH_HEAD`. Each worktree has its own, so a fetch run in a linked
 * worktree writes the one under `worktrees/<name>` of the common folder.
 */
async function fetchedAt(worktree: string, commonDir: string): Promise<number | null> {
	const folder = isAbsolute(commonDir) ? commonDir : join(worktree, commonDir);
	const linked = await readdir(join(folder, "worktrees")).catch(() => [] as string[]);
	const times = await Promise.all([join(folder, "FETCH_HEAD"), ...linked.map(name => join(folder, "worktrees", name, "FETCH_HEAD"))].map(writtenAt));
	const known = times.filter(time => time !== null);
	return known.length === 0 ? null : Math.max(...known);
}

/** The trial sections' reads in the main process. */
export interface TrialSections {
	read(request: TrialSectionsRequest): Promise<TrialSectionsResult>;
}

/**
 * Reads what the Changes view's trial sections show (issue 836): every local
 * branch with its sync and commit time, the stashes, and the repository's
 * counts. Only a worktree Timber lists. Read-only: Git runs as an executable
 * with argument arrays, without optional locks, with time and byte limits.
 */
export function createTrialSections({ findRepository, git = "git" }: TrialSectionsDependencies): TrialSections {
	const run = (cwd: string, args: string[]) => readGit(args, { git, cwd, timeoutMs: TIME_LIMIT_MS, limitBytes: ANSWER_BYTES, stderrBytes: 2000 });

	async function read(request: TrialSectionsRequest): Promise<TrialSectionsResult> {
		const found = await findListedWorktree(findRepository, request.repository, request.worktree, NOT_READ);
		if (!found.ok) return { outcome: "not-listed", message: found.message };
		const cwd = request.worktree;
		const [syncs, dates, stashes, size, common] = await Promise.all([
			run(cwd, branchSyncArguments()),
			run(cwd, refDatesArguments()),
			run(cwd, stashArguments()),
			run(cwd, sizeArguments()),
			run(cwd, ["rev-parse", "--git-common-dir"]),
		]);
		const problem = runProblem(syncs) ?? runProblem(dates) ?? runProblem(stashes);
		if (problem !== null) return { outcome: "failed", message: problem };
		const refs = parseRefDates(output(dates));
		const commonDir = output(common).trim();
		return {
			outcome: "read",
			branches: trialBranches(refs.dates, parseBranchSync(output(syncs))),
			stashes: parseStashes(output(stashes)),
			counts: {
				localBranches: refs.localBranches,
				remoteBranches: refs.remoteBranches,
				tags: refs.tags,
				sizeKib: runProblem(size) === null ? parseObjectSize(output(size)) : null,
				fetchedAt: commonDir === "" ? null : await fetchedAt(cwd, commonDir),
			},
		};
	}

	return {
		async read(request) {
			try {
				return await read(request);
			} catch (error) {
				return { outcome: "failed", message: messageOf(error) };
			}
		},
	};
}
