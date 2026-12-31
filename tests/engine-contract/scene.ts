import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fingerprint, git, makeRepository } from "../support/timber";

/**
 * What every engine contract suite runs on: one repository, `sample`, on
 * `main` with one commit, its linked worktree `feat/x`, and a local branch
 * `spare` that no worktree has checked out. In the linked worktree,
 * `tracked.txt` is modified and `new.txt` is untracked. The primary checkout
 * is clean.
 *
 * Both engines get the same scene: the Bun engine reads it from disk, and the
 * mock engine is given it as its pretend data (./engines.ts), built from the
 * description here and never from what the Bun engine read, so a suite checks
 * the mock and does not copy it.
 */
export const SCENE = {
	name: "sample",
	branches: ["feat/x", "main", "spare"],
	worktrees: [
		{ branch: "main", primary: true, modified: [] as string[], untracked: [] as string[] },
		{ branch: "feat/x", primary: false, modified: ["tracked.txt"], untracked: ["new.txt"] },
	],
} as const;

/**
 * The scene with a merge stopped on a conflict, for the suite that resolves
 * one: `main` and `feat/x` each committed their own `tracked.txt`, and `main`
 * is being merged into `feat/x` in the linked worktree. Nothing else is changed.
 */
export const MERGING = { operation: "merge", conflicted: "tracked.txt" } as const;

/** What the scene has modified in the primary checkout too, for the suite of files two worktrees both change. */
export const OVERLAPPING = "tracked.txt";

/**
 * The finished branches of a scene to land: `one` and `other` each write `tracked.txt` their own way, and
 * `notes` adds a file. `list` and `more` each add an entry to the list of `LANDING_LIST`, which only the merge by
 * structure can put together.
 */
export const LANDING = { one: "land/one", other: "land/other", notes: "land/notes", list: "land/list", more: "land/more" } as const;

const listOf = (...names: string[]) => `export const names = [\n${names.map(name => `\t"${name}",\n`).join("")}];\n`;

/** The list on main, as each of the two branches leaves it, and merged. */
export const LANDING_LIST = { path: "list.ts", base: listOf("a"), ours: listOf("a", "b"), theirs: listOf("a", "c"), merged: listOf("a", "b", "c") } as const;

/** What main has beside the scene's own file, so that a check is suggested: `bun run test`. */
const LANDING_MAIN = { [LANDING_LIST.path]: LANDING_LIST.base, "package.json": '{ "scripts": { "test": "bun test" } }\n', "bun.lock": "" };

/**
 * A scene for Merge in: both worktrees are clean, `main` has a commit that `feat/x` lacks, and `feat/x` is published
 * as `origin/feat/x`. `merge` gives `feat/x` a commit of its own, so the merge needs a merge commit; `forward` gives it
 * none; `conflict` has it write the same file as main's commit does.
 */
export type Updating = "merge" | "forward" | "conflict";

export interface Scene {
	/** Set for a scene to merge `main` into `feat/x` (see `Updating`). */
	updating: Updating | null;
	/** Whether the branches of `LANDING` are there, and the repository says who commits. */
	landing: boolean;
	/** Whether the linked worktree is in the merge `MERGING` describes, in place of its modified and untracked files. */
	merging: boolean;
	/** Whether the primary checkout has `OVERLAPPING` modified, as the linked worktree does. */
	overlapping: boolean;
	/** Whether the primary checkout has the remote of `REMOTE`. */
	remote: boolean;
	/** The temporary folder that holds everything below. Removed by `removeScene`. */
	root: string;
	/** The primary checkout, as Git reports it (links resolved). */
	primary: string;
	/** The linked worktree `feat/x`. */
	linked: string;
	/** A folder outside the repositories for what an engine keeps of its own: settings, a home, terminals' files. */
	app: string;
	/** A Git repository that is not in the app's list. */
	unlisted: string;
}

/** Make the scene in a new temporary folder. Each suite makes its own, so a write in one never reaches another. */
export function makeScene({ merging = false, overlapping = false, landing = false, remote = false, updating = null as Updating | null } = {}): Scene {
	// Git reports real paths, so resolve the temporary folder once (it is a link on macOS).
	const root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-contract-")));
	const primary = makeRepository(root, SCENE.name);
	const linked = join(root, `${SCENE.name}-worktrees`, "feat-x");
	git(primary, "worktree", "add", "-b", "feat/x", linked);
	git(primary, "branch", "spare");
	if (merging) startMerge(primary, linked);
	else if (updating !== null) moveMainOn(primary, linked, updating);
	else {
		writeFileSync(join(linked, "tracked.txt"), "two\n");
		writeFileSync(join(linked, "new.txt"), "new\n");
	}
	if (overlapping) writeFileSync(join(primary, OVERLAPPING), "three\n");
	if (landing) makeLandingBranches(primary);
	if (remote) addRemote(primary);
	const unlisted = makeRepository(root, "unlisted");
	const app = join(root, "app");
	mkdirSync(app);
	return { updating, landing, merging, overlapping, remote, root, primary, linked, app, unlisted };
}

/** The remote of a scene with `remote`: nothing is ever fetched from it. `main` follows its branch of that name; no branch follows `topic`. */
export const REMOTE = { name: "origin", url: "https://example.invalid/sample.git", branches: ["main", "topic"] } as const;

function addRemote(primary: string): void {
	git(primary, "remote", "add", REMOTE.name, REMOTE.url);
	for (const branch of REMOTE.branches) git(primary, "update-ref", `refs/remotes/${REMOTE.name}/${branch}`, "HEAD");
	git(primary, "symbolic-ref", `refs/remotes/${REMOTE.name}/HEAD`, `refs/remotes/${REMOTE.name}/main`);
	git(primary, "config", "branch.main.remote", REMOTE.name);
	git(primary, "config", "branch.main.merge", "refs/heads/main");
}

/** Say who commits in the repository, as a landing's commits need, and sign nothing. */
function setIdentity(primary: string): void {
	git(primary, "config", "user.name", "Timber Test");
	git(primary, "config", "user.email", "test@example.invalid");
	git(primary, "config", "commit.gpgsign", "false");
}

/** One commit on each branch of `LANDING`, made in the primary checkout, which ends on `main` as it was. */
function makeLandingBranches(primary: string): void {
	setIdentity(primary);
	for (const [file, text] of Object.entries(LANDING_MAIN)) writeFileSync(join(primary, file), text);
	git(primary, "add", ...Object.keys(LANDING_MAIN));
	git(primary, "commit", "--quiet", "-m", "A list and its test");
	for (const [branch, file, text] of [
		[LANDING.one, "tracked.txt", "one side\n"], [LANDING.other, "tracked.txt", "other side\n"], [LANDING.notes, "notes.txt", "notes\n"],
		[LANDING.list, LANDING_LIST.path, LANDING_LIST.ours], [LANDING.more, LANDING_LIST.path, LANDING_LIST.theirs],
	] as const) {
		git(primary, "switch", "--quiet", "-c", branch, "main");
		writeFileSync(join(primary, file), text);
		git(primary, "add", file);
		git(primary, "commit", "--quiet", "-m", `Write ${file}`);
		git(primary, "switch", "--quiet", "main");
	}
}

/** Commit another `tracked.txt` on each branch, and merge `main` into `feat/x`, which stops on it. */
function startMerge(primary: string, linked: string): void {
	// Continue commits as the app does, with the repository's own identity and no signing.
	setIdentity(primary);
	for (const [checkout, text] of [[primary, "main\n"], [linked, "feat\n"]] as const) {
		writeFileSync(join(checkout, MERGING.conflicted), text);
		git(checkout, "commit", "-am", `Write ${text.trim()}`);
	}
	try {
		git(linked, "merge", "main");
	} catch {
		// Git ends with an error when it stops on a conflict.
		return;
	}
	throw new Error("The merge did not stop on a conflict.");
}

/** Commit on `main` and, unless `forward`, on `feat/x`, and publish `feat/x` as it then is. */
function moveMainOn(primary: string, linked: string, updating: Updating): void {
	setIdentity(primary);
	const commit = (checkout: string, file: string, text: string) => {
		writeFileSync(join(checkout, file), text);
		git(checkout, "add", file);
		git(checkout, "commit", "--quiet", "-m", `Write ${file}`);
	};
	commit(primary, "tracked.txt", "main\n");
	if (updating !== "forward") commit(linked, updating === "conflict" ? "tracked.txt" : "feat.txt", "feat\n");
	git(primary, "remote", "add", REMOTE.name, REMOTE.url);
	git(primary, "update-ref", `refs/remotes/${REMOTE.name}/feat/x`, "refs/heads/feat/x");
	git(primary, "config", "branch.feat/x.remote", REMOTE.name);
	git(primary, "config", "branch.feat/x.merge", "refs/heads/feat/x");
}

export function removeScene(scene: Scene): void {
	rmSync(scene.root, { recursive: true, force: true });
}

/**
 * The files, refs, index, and worktree list of both checkouts. Equal before
 * and after a read means it changed nothing in the repository. Taken of each
 * checkout, since `fingerprint` asks Git about the folder it is given, and
 * never of `app`, which an engine writes to.
 */
export function sceneFingerprint(scene: Scene): string {
	return [fingerprint(scene.primary), fingerprint(scene.linked), fingerprint(scene.unlisted)].join("\n---\n");
}
