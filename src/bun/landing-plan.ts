// What a landing would do (issue 1537), worked out without changing a file, the index, or a ref. Objects Git
// makes to try the merges go into a temporary folder that is removed again.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { REMOTE_HEADS_FORMAT, REMOTE_HEADS_PATTERN, parseRemoteHeads } from "../shared/fallback-base";
import type { LandingBranch, LandingConflict, SetAside } from "../shared/landing";
import { landingOrder } from "../shared/landing-order";
import type { Repository, Worktree } from "../shared/model";
import { type Git, type GitOptions, conflictFiles, mergeMany } from "./landing-git";
import type { LandingMemory } from "./landing-store";

export interface Planned {
	/** The chosen branches that exist, at their commits. */
	branches: LandingBranch[];
	main: { ref: string; commit: string };
	conflicts: LandingConflict[];
	order: string[];
	setAside: SetAside[];
	deps: LandingMemory["deps"];
}

/** The ref a landing lands on: what Timber would rebase onto, as far as can be told offline. */
export async function mainRefOf(git: Git, repository: Repository): Promise<string | null> {
	if (repository.fallbackBase !== null) return repository.fallbackBase;
	const listed = await git.run(repository.path, ["for-each-ref", `--format=${REMOTE_HEADS_FORMAT}`, REMOTE_HEADS_PATTERN]);
	const heads = parseRemoteHeads(listed);
	const cached = heads.get("origin") ?? (heads.size === 1 ? [...heads.values()][0] : undefined);
	if (cached !== undefined) return cached;
	const primary = repository.worktrees.find(worktree => worktree.primary)?.branch;
	return primary === undefined || primary === null ? null : `refs/heads/${primary}`;
}

export async function commitOf(git: Git, cwd: string, ref: string): Promise<string | null> {
	const found = await git.attempt(cwd, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`]);
	return found.code === 0 ? found.stdout.trim() : null;
}

/** Local branches and their commits, by exact name. */
export async function localHeads(git: Git, cwd: string): Promise<Map<string, string>> {
	const listed = await git.run(cwd, ["for-each-ref", "--format=%(objectname) %(refname)", "refs/heads"]);
	return new Map(listed.split("\n").filter(line => line !== "").map(line => {
		const at = line.indexOf(" ");
		return [line.slice(at + 1 + "refs/heads/".length), line.slice(0, at)];
	}));
}

/** `landing/<date>`, with a number when a local branch or a known remote one has the name. */
export async function landingBranchName(git: Git, cwd: string, date: Date): Promise<string> {
	const two = (value: number) => String(value).padStart(2, "0");
	const stem = `landing/${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
	const refs = (await git.run(cwd, ["for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes"])).split("\n");
	const taken = (name: string) => refs.some(ref => ref === `refs/heads/${name}` || (ref.startsWith("refs/remotes/") && ref.endsWith(`/${name}`)));
	let name = stem;
	for (let number = 2; taken(name); number++) name = `${stem}-${number}`;
	return name;
}

/** The files Git keeps in a worktree's Git folder while it is in the middle of something. */
const OPERATIONS = ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "BISECT_LOG", "rebase-merge", "rebase-apply"];

/** The branch a worktree is on or is rebasing, and whether it has work that is not committed. */
async function stateOf(git: Git, worktree: Worktree): Promise<{ branch: string | null; busy: boolean }> {
	const folder = (await git.run(worktree.path, ["rev-parse", "--absolute-git-dir"])).trim();
	const operation = OPERATIONS.some(name => existsSync(join(folder, name)));
	const rebasing = ["rebase-merge", "rebase-apply"].map(name => join(folder, name, "head-name")).find(file => existsSync(file));
	const branch = worktree.branch ?? (rebasing === undefined ? null : readFileSync(rebasing, "utf8").trim().replace(/^refs\/heads\//, ""));
	if (operation) return { branch, busy: true };
	const status = await git.run(worktree.path, ["status", "--porcelain", "-z", "--untracked-files=normal"]);
	return { branch, busy: status !== "" };
}

/** The chosen branches that are checked out with uncommitted work, and where. */
async function uncommittedBranches(git: Git, repository: Repository, chosen: ReadonlySet<string>): Promise<Map<string, string>> {
	const found = new Map<string, string>();
	await Promise.all(repository.worktrees.filter(worktree => worktree.pathExists && !worktree.prunable).map(async worktree => {
		const { branch, busy } = await stateOf(git, worktree);
		if (busy && branch !== null && chosen.has(branch)) found.set(branch, worktree.path);
	}));
	return found;
}

/** Why a branch cannot take part as it is, or null when it can. */
async function unfit(git: Git, cwd: string, head: string, main: string): Promise<SetAside["reason"] | null> {
	if ((await git.attempt(cwd, ["merge-base", "--is-ancestor", head, main])).code === 0) return { kind: "nothing-to-land" };
	if ((await git.attempt(cwd, ["merge-base", head, main])).code !== 0) return { kind: "unreadable", why: "It shares no history with main" };
	return null;
}

/** For each branch, the chosen ones whose commits it holds and main does not. */
export async function dependencies(git: Git, cwd: string, branches: readonly LandingBranch[], main: string): Promise<LandingMemory["deps"]> {
	if (branches.length === 0) return {};
	const listed = await git.run(cwd, ["rev-list", "--parents", ...branches.map(branch => branch.head), `^${main}`]);
	const parents = new Map(listed.split("\n").filter(line => line !== "").map(line => {
		const [commit, ...rest] = line.split(" ");
		return [commit!, rest];
	}));
	const byHead = new Map(branches.map(branch => [branch.head, branch.name]));
	const all = new Map(branches.map(({ name, head }) => {
		const reached = new Set([head]);
		for (const commit of reached) for (const parent of parents.get(commit) ?? []) if (parents.has(parent)) reached.add(parent);
		return [name, [...reached].flatMap(commit => (commit === head ? [] : byHead.get(commit) ?? []))];
	}));
	return Object.fromEntries(branches.map(({ name }) => {
		const own = all.get(name)!;
		// The nearest is one that no other of them is built on.
		const base = own.find(candidate => !own.some(other => all.get(other)!.includes(candidate))) ?? null;
		return [name, { all: own, base }];
	}));
}

/** The environment in which new objects go to `folder` and the repository's are only read. */
async function temporaryObjects(git: Git, cwd: string, folder: string): Promise<GitOptions> {
	const objects = (await git.run(cwd, ["rev-parse", "--path-format=absolute", "--git-path", "objects"])).trim();
	const file = join(objects, "info", "alternates");
	const more = existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(line => line !== "" && !line.startsWith("#")).map(line => resolve(objects, line)) : [];
	return {
		environment: {
			GIT_OBJECT_DIRECTORY: folder,
			GIT_ALTERNATE_OBJECT_DIRECTORIES: [objects, ...more].join(delimiter),
			// These commits are thrown away: they need no one's name.
			GIT_AUTHOR_NAME: "timber", GIT_AUTHOR_EMAIL: "timber@localhost", GIT_COMMITTER_NAME: "timber", GIT_COMMITTER_EMAIL: "timber@localhost",
		},
	};
}

/** Each branch with main, then each pair on top of main. */
async function predict(git: Git, cwd: string, main: string, branches: readonly LandingBranch[], deps: LandingMemory["deps"]): Promise<LandingConflict[]> {
	const folder = mkdtempSync(join(tmpdir(), "timber-landing-objects-"));
	try {
		const options = await temporaryObjects(git, cwd, folder);
		const withMain = await mergeMany(git, cwd, branches.map(branch => `${main} ${branch.head}`), options);
		const conflicts: LandingConflict[] = branches.flatMap(({ name }, index) => (withMain[index]!.clean ? [] : [{ branch: name, with: null, files: conflictFiles(withMain[index]!) }]));
		const clean: { name: string; commit: string }[] = [];
		for (const [index, { name }] of branches.entries()) {
			const merged = withMain[index]!;
			if (merged.clean) clean.push({ name, commit: (await git.run(cwd, ["commit-tree", "--no-gpg-sign", merged.tree, "-p", main, "-m", "landing"], options)).trim() });
		}
		const built = (a: string, b: string) => deps[a]!.all.includes(b) || deps[b]!.all.includes(a);
		const pairs = clean.flatMap((second, index) => clean.slice(0, index).filter(first => !built(first.name, second.name)).map(first => [first, second] as const));
		const merged = await mergeMany(git, cwd, pairs.map(([first, second]) => `${main} -- ${first.commit} ${second.commit}`), options);
		pairs.forEach(([first, second], index) => {
			if (!merged[index]!.clean) conflicts.push({ branch: second.name, with: first.name, files: conflictFiles(merged[index]!) });
		});
		return conflicts;
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

export interface PlanInput {
	git: Git;
	repository: Repository;
	names: readonly string[];
	main: { ref: string; commit: string };
}

/** The plan for landing `names` on `main`. */
export async function planBranches({ git, repository, names, main }: PlanInput): Promise<Planned> {
	const cwd = repository.path;
	const heads = await localHeads(git, cwd);
	const chosen = [...new Set(names)];
	const uncommitted = await uncommittedBranches(git, repository, new Set(chosen));
	const setAside: SetAside[] = [];
	const branches: LandingBranch[] = [];
	const taking: LandingBranch[] = [];
	for (const name of chosen) {
		const head = heads.get(name);
		if (head === undefined) {
			setAside.push({ branch: name, reason: { kind: "unreadable", why: "There is no local branch of this name" } });
			continue;
		}
		branches.push({ name, head });
		const worktree = uncommitted.get(name);
		const reason = worktree !== undefined ? { kind: "uncommitted" as const, worktree }
			: taking.some(other => other.head === head) ? { kind: "nothing-to-land" as const }
			: await unfit(git, cwd, head, main.commit);
		if (reason === null) taking.push({ name, head });
		else setAside.push({ branch: name, reason });
	}
	const deps = await dependencies(git, cwd, taking, main.commit);
	const conflicts = await predict(git, cwd, main.commit, taking, deps);
	const order = landingOrder({ branches: taking.map(branch => branch.name), conflicts, dependsOn: new Map(Object.entries(deps).map(([name, { all }]) => [name, all])) });
	// A branch built on one that cannot take part would land that one's work anyway.
	const held = await dependencies(git, cwd, branches, main.commit);
	const out = new Set(setAside.filter(entry => entry.reason.kind !== "nothing-to-land").map(entry => entry.branch));
	for (const name of order) {
		const needed = held[name]!.all.find(other => out.has(other));
		if (needed === undefined) continue;
		out.add(name);
		setAside.push({ branch: name, reason: { kind: "needs", branch: needed } });
	}
	return { branches, main, conflicts, order: order.filter(name => !out.has(name)), setAside, deps };
}
