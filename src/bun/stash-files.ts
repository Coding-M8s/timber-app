/**
 * The stash commit of some files (issue 1607), built as `git stash push` builds
 * one, so Git applies it as its own: a commit of the files on disk, whose
 * parents are HEAD, a commit of what was staged, and, with untracked files, a
 * commit of those. Each tree comes from an index of its own, starting at HEAD,
 * so no other file's change gets in. This writes only objects: no ref, not the
 * real index, and no file of the worktree.
 */

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { messageOf } from "../shared/error-message";
import { MAX_STATUS_BYTES, isCommitHash } from "../shared/file-changes";
import { type StashPlan, stashLine } from "../shared/stash-files";
import { readGit } from "./read-git";

export interface StashBuild {
	git: string;
	/** The worktree's path. */
	cwd: string;
	timeoutMs: number;
	plan: StashPlan;
	/** The typed message, or empty. */
	message: string;
	/** The branch as `stashBranch` names it. */
	branch: string;
}

type Run = (args: readonly string[], more?: { input?: string; environment?: Record<string, string> }) => Promise<string>;

/** Git, answering what it printed, and throwing its own message when it fails or prints more than can be read whole. */
function runner({ git, cwd, timeoutMs }: StashBuild): Run {
	return async (args, { input, environment } = {}) => {
		const answer = await readGit(args, {
			git,
			cwd,
			timeoutMs,
			limitBytes: MAX_STATUS_BYTES,
			stderrBytes: 4096,
			environment: { ...environment, GIT_LITERAL_PATHSPECS: "1" },
			...(input === undefined ? {} : { input }),
		});
		if (!answer.started) throw new Error(`Could not start Git: ${messageOf(answer.error)}`);
		if (answer.timedOut) throw new Error(`Git took too long to run git ${args.join(" ")}`);
		if (answer.truncated) throw new Error("Git printed more than can be read whole");
		if (answer.exitCode !== 0) throw new Error(answer.stderr.trim() || `Git ended with exit code ${answer.exitCode}`);
		return answer.stdout;
	};
}

interface RawChange {
	oldMode: string;
	mode: string;
	id: string;
	path: string;
}

/** The entries of `git diff --raw -z --no-renames`: `:<old mode> <new mode> <old id> <new id> <status>` NUL `<path>` NUL. */
export function parseRawChanges(output: string): RawChange[] {
	const fields = output.split("\0");
	const changes: RawChange[] = [];
	for (let at = 0; at + 1 < fields.length; at += 2) {
		const [oldMode = "", mode = "", , id = ""] = fields[at]!.slice(1).split(" ");
		changes.push({ oldMode, mode, id, path: fields[at + 1]! });
	}
	return changes;
}

const RAW = ["--raw", "-z", "--no-renames", "--no-abbrev", "--no-ext-diff", "--ignore-submodules=none"];
const SUBMODULE = "160000";

/**
 * What is staged, against `head`, for the tracked files that go. Throws for a
 * submodule, staged or not: a stash cannot put one back.
 */
async function stagedEntries(run: Run, head: string, tracked: readonly string[]): Promise<RawChange[]> {
	const quiet = ["-c", "diff.autoRefreshIndex=false"];
	const [staged, unstaged] = await Promise.all([run([...quiet, "diff", "--cached", ...RAW, head, "--"]), run([...quiet, "diff", ...RAW, "--"])]);
	const picked = new Set(tracked);
	const submodule = [...parseRawChanges(staged), ...parseRawChanges(unstaged)].find(change => picked.has(change.path) && (change.mode === SUBMODULE || change.oldMode === SUBMODULE));
	if (submodule !== undefined) throw new Error(`${submodule.path} is a submodule, which a stash cannot put back. Select the other files`);
	return parseRawChanges(staged).filter(change => picked.has(change.path));
}

/** The variables that name the person for `git commit-tree`: none when Git knows them, else the ones `git stash` falls back to. */
async function identity(run: Run): Promise<Record<string, string>> {
	try {
		await Promise.all([run(["var", "GIT_AUTHOR_IDENT"]), run(["var", "GIT_COMMITTER_IDENT"])]);
		return {};
	} catch {
		return { GIT_AUTHOR_NAME: "git stash", GIT_AUTHOR_EMAIL: "git@stash", GIT_COMMITTER_NAME: "git stash", GIT_COMMITTER_EMAIL: "git@stash" };
	}
}

const nulEnded = (paths: readonly string[]) => paths.map(path => `${path}\0`).join("");

/** The hash of a new stash commit of `plan`'s files and the line it is saved with. Nothing points at the commit yet. */
export async function buildStash(build: StashBuild): Promise<{ commit: string; line: string }> {
	const { plan } = build;
	const run = runner(build);
	const head = (await run(["rev-parse", "--verify", "HEAD^{commit}"])).trim();
	const last = (await run(["log", "-1", "--no-show-signature", "--no-color", "--format=%h %s", head, "--"])).trim();
	const line = stashLine(build.message, build.branch, last);
	const about = stashLine("", build.branch, last).slice("WIP on ".length);
	const person = await identity(run);
	const commit = async (tree: string, parents: readonly string[], message: string): Promise<string> => {
		const made = (await run(["commit-tree", "--no-gpg-sign", tree.trim(), ...parents.flatMap(parent => ["-p", parent]), "-m", message], { environment: person })).trim();
		if (!isCommitHash(made)) throw new Error("Git did not answer with a commit");
		return made;
	};
	const folder = await mkdtemp(join(tmpdir(), "timber-stash-index-"));
	try {
		const inIndex = (name: string) => (args: readonly string[], input?: string) =>
			run(["-c", "core.splitIndex=false", ...args], { environment: { GIT_INDEX_FILE: join(folder, name) }, ...(input === undefined ? {} : { input }) });
		const index = inIndex("index");
		await index(["read-tree", head]);
		const entries = await stagedEntries(run, head, plan.tracked);
		// A mode of 000000 takes the file out.
		await index(["update-index", "-z", "--index-info"], entries.map(({ mode, id, path }) => `${mode} ${id}\t${path}\0`).join(""));
		const indexCommit = await commit(await index(["write-tree"]), [head], `index on ${about}`);
		const parents = [head, indexCommit];
		if (plan.untracked.length > 0) {
			const untracked = inIndex("untracked");
			// Without --remove: a file that is gone by now fails here, before anything is saved.
			await untracked(["update-index", "--add", "-z", "--stdin"], nulEnded(plan.untracked));
			parents.push(await commit(await untracked(["write-tree"]), [], `untracked files on ${about}`));
		}
		// Last, so an edit made meanwhile is as likely as can be to be in the stash.
		await index(["update-index", "--add", "--remove", "-z", "--stdin"], nulEnded(plan.tracked));
		return { commit: await commit(await index(["write-tree"]), parents, line), line };
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
}
