/**
 * Pop, Apply, and Drop of a stash in the main process (issue 1608), in the
 * repository's turn (./git-writes.ts). What runs and what is said are in
 * ../shared/stash-actions.ts.
 *
 * Git leaves two things undone that are done here:
 *
 * - `git stash apply --index` resets the index before it merges, so when the
 *   merge is then refused, what was staged is no longer staged. It is not run
 *   when the stash has staged changes and something is staged already.
 * - A merge refused over local changes still puts the stash's untracked files
 *   back. Those are taken out again, only ones that were not there before and
 *   that hold exactly what the kept stash holds.
 */

import { readlink, rmdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { messageOf } from "../shared/error-message";
import { INCOMPLETE_REQUEST } from "../shared/change-writes";
import { type GitCommand, MAX_ARGUMENT_CHARACTERS, describeGitCommand } from "../shared/index-writes";
import {
	KEPT, LIST_MOVED_AFTER, NOTHING_CHANGED, STAGED_NOT_BACK, type StashActionRequest, type StashActionResult,
	applyCommand, conflictsMessage, dropCommand, stashActionProblem, stashActionReadable,
} from "../shared/stash-actions";
import type { GitStep, GitWrites } from "./git-writes";
import { firstOnTheWay } from "./put-back";
import { gitRunner } from "./read-git";

/** Putting back a large stash may take longer than a stage does. */
const APPLY_MILLISECONDS = 60_000;
const ANSWER_BYTES = 16 * 1024 * 1024;

export interface StashActionDependencies {
	writes: GitWrites;
	/** The Git executable. Tests may pass another. */
	git?: string;
	/** How long Git may take. Tests shorten it. */
	timeoutMilliseconds?: number;
}

/** A file only on disk that the stash holds, in its third parent. */
interface Untracked {
	path: string;
	mode: string;
	id: string;
}

/** Git reads in a worktree (`gitRunner`). */
type Read = ReturnType<typeof gitRunner>;

const nulSeparated = (text: string) => text.split("\0").filter(part => part !== "");

const stashHashes = async (read: Read) => (await read(["stash", "list", "--no-color", "--no-show-signature", "--format=%H"])).text.split("\n").filter(line => line !== "");

/** The files in conflict, each once. */
const conflictedPaths = async (read: Read) => [...new Set(nulSeparated((await read(["ls-files", "-u", "-z"])).text).map(entry => entry.slice(entry.indexOf("\t") + 1)))];

/** The tracked files that differ, with how. */
const trackedState = async (read: Read) => (await read(["-c", "core.fsmonitor=false", "status", "--porcelain", "-z", "--untracked-files=no"])).text;

const differs = async (read: Read, args: string[]) => (await read(["diff", "--quiet", "--no-ext-diff", "--ignore-submodules=none", ...args], { okExits: [0, 1] })).exit === 1;

async function untrackedOf(read: Read, hash: string): Promise<Untracked[]> {
	const third = await read(["rev-parse", "--verify", "--quiet", `${hash}^3`], { okExits: [0, 1] });
	if (third.exit !== 0) return [];
	return nulSeparated((await read(["ls-tree", "-r", "-z", "--full-tree", third.text.trim()])).text).map(entry => {
		const tab = entry.indexOf("\t");
		const [mode = "", , id = ""] = entry.slice(0, tab).split(" ");
		return { mode, id, path: entry.slice(tab + 1) };
	});
}

/**
 * Where the stash's untracked files go: the folders that are not there yet,
 * deepest first, or what stands in the way. Git applies the tracked files and
 * only then fails over one that exists, so this is asked first.
 */
async function placeFor(worktree: string, files: readonly Untracked[]): Promise<{ ok: true; folders: string[] } | { ok: false; message: string }> {
	const folders = new Set<string>();
	for (const { path } of files) {
		const { at, what } = await firstOnTheWay(worktree, path);
		if (what !== null) return { ok: false, message: `Git would not restore ${path}: ${at} already exists. ${NOTHING_CHANGED}` };
		const parts = path.split("/");
		for (let depth = at.split("/").length; depth < parts.length; depth += 1) folders.add(parts.slice(0, depth).join("/"));
	}
	return { ok: true, folders: [...folders].sort((one, other) => other.length - one.length) };
}

/** The paths in groups that each fit one command line. */
function commandSized(paths: readonly string[]): string[][] {
	const groups: string[][] = [];
	let length = MAX_ARGUMENT_CHARACTERS;
	for (const path of paths) {
		length += path.length + 1;
		if (length > MAX_ARGUMENT_CHARACTERS) {
			groups.push([]);
			length = path.length + 1;
		}
		groups.at(-1)!.push(path);
	}
	return groups;
}

/** The files that hold exactly what the stash holds of them. Git hashes many at once, with each path's filters. */
async function holdingStashed(read: Read, worktree: string, files: readonly Untracked[]): Promise<Set<string>> {
	const holding = new Set<string>();
	const ids = new Map(files.map(file => [file.path, file.id]));
	for (const file of files.filter(file => file.mode === "120000")) {
		if ((await readlink(join(worktree, file.path))) === (await read(["cat-file", "blob", file.id])).text) holding.add(file.path);
	}
	for (const group of commandSized(files.filter(file => file.mode !== "120000").map(file => file.path))) {
		const hashed = (await read(["hash-object", "--", ...group])).text.split("\n");
		group.forEach((path, at) => {
			if (hashed[at] === ids.get(path)) holding.add(path);
		});
	}
	return holding;
}

/** Take out the untracked files a refused apply put back, and the folders it made for them. Gives the paths left there. */
async function takeOut(read: Read, worktree: string, files: readonly Untracked[], folders: readonly string[]): Promise<string[]> {
	const there: Untracked[] = [];
	for (const file of files) {
		if ((await firstOnTheWay(worktree, file.path)).what !== null) there.push(file);
	}
	// What cannot be read is left.
	const holding = await holdingStashed(read, worktree, there).catch(() => new Set<string>());
	const left: string[] = [];
	for (const { path } of there) {
		if (!holding.has(path)) left.push(path);
		else await unlink(join(worktree, path)).catch(() => left.push(path));
	}
	// Only an empty folder goes.
	for (const folder of folders) await rmdir(join(worktree, folder)).catch(() => {});
	return left;
}

/** Whether something the stash had staged is not staged as it was. */
async function stagedLost(read: Read, hash: string): Promise<boolean> {
	const [theirs, unlike] = await Promise.all([
		read(["diff", "--name-only", "-z", "--no-renames", "--no-ext-diff", `${hash}^1`, `${hash}^2`]),
		read(["diff", "--cached", "--name-only", "-z", "--no-renames", "--no-ext-diff", `${hash}^2`]),
	]);
	const other = new Set(nulSeparated(unlike.text));
	return nulSeparated(theirs.text).some(path => other.has(path));
}

/** How an apply that ran went. */
interface Applied {
	step: GitStep;
	/** Whether the stash had staged changes. */
	staged: boolean;
	/** Whether it ran with `--index`, which brings them back staged. */
	withIndex: boolean;
	/** The tracked files before it. */
	before: string;
	untracked: Untracked[];
	/** The folders the untracked files need that were not there. */
	folders: string[];
}

/** Apply a stash by its hash, with `--index` where that loses nothing, or why it may not run. */
async function applyStash(read: Read, step: (command: GitCommand) => Promise<GitStep>, worktree: string, hash: string): Promise<Applied | { refused: string }> {
	const [staged, untracked, before] = await Promise.all([differs(read, [`${hash}^1`, `${hash}^2`]), untrackedOf(read, hash), trackedState(read)]);
	// A name Git read as other bytes than it has would not be found on disk.
	const unreadable = untracked.find(file => file.path.includes("\uFFFD"));
	if (unreadable !== undefined) return { refused: `${unreadable.path} has a name that is not UTF-8. Apply the stash in a terminal. ${NOTHING_CHANGED}` };
	// `--index` with something staged already, `git add -N` too, could lose it: see above.
	const intended = before.split("\0").some(entry => entry.startsWith(" A "));
	let withIndex = !(staged && (intended || await differs(read, ["--cached"])));
	const place = await placeFor(worktree, untracked);
	if (!place.ok) return { refused: place.message };
	let applied = await step(applyCommand(hash, withIndex));
	// Git stops before it writes anything here, and says to try without.
	if (applied.ran.outcome === "failed" && !applied.timedOut && withIndex && applied.stderr.includes("conflicts in index")) {
		withIndex = false;
		applied = await step(applyCommand(hash, false));
	}
	return { step: applied, staged, withIndex, before, untracked, folders: place.folders };
}

/** How an apply that Git did not finish ended: in conflicts, or with what it put back taken out again. */
async function notApplied(read: Read, worktree: string, { untracked, folders, before }: Applied, failure: string, command: string, lost: () => Promise<boolean>): Promise<StashActionResult> {
	const conflicts = await conflictedPaths(read);
	if (conflicts.length > 0) return { outcome: "conflicts", command, message: conflictsMessage(conflicts, await lost()) };
	const partly = `Some of the stash may be applied: look at Changes. The stash is kept.`;
	// With tracked files changed, as when rerere resolved a conflict, the untracked ones belong with them.
	if ((await trackedState(read)) !== before) return { outcome: "failed", command, message: `${failure}\n${partly}`, unsure: true };
	const left = await takeOut(read, worktree, untracked, folders);
	if (left.length === 0) return { outcome: "failed", command, message: `${failure}\n${NOTHING_CHANGED}` };
	return { outcome: "failed", command, message: `${failure}\n${partly} Left as they are: ${left.join(", ")}.`, unsure: true };
}

export async function runStashAction({ writes, git = "git", timeoutMilliseconds }: StashActionDependencies, request: StashActionRequest): Promise<StashActionResult> {
	if (!stashActionReadable(request)) return { outcome: "refused", message: `${INCOMPLETE_REQUEST} ${NOTHING_CHANGED}` };
	const { repository, worktree, action, stash } = request;
	const limit = timeoutMilliseconds ?? APPLY_MILLISECONDS;

	return writes.inTurn<StashActionResult>({ repository, worktree, consequence: NOTHING_CHANGED, timeoutMilliseconds: limit }, async (listed, run) => {
		const read = gitRunner({ git, cwd: listed.path, timeoutMs: limit, limitBytes: ANSWER_BYTES });
		const lines: string[] = [];
		const step = (command: GitCommand): Promise<GitStep> => {
			lines.push(describeGitCommand(command));
			return run(command);
		};
		const ran = () => lines.join("\n");

		/** Drop the stash, and put back any other one Git dropped, as happens when the list moves as it runs. Gives what went wrong. */
		const drop = async (): Promise<{ message: string; unsure: boolean } | null> => {
			const dropped = await step(dropCommand(stash.index));
			if (dropped.ran.outcome === "failed") return { message: dropped.ran.message, unsure: dropped.timedOut };
			const other = /^Dropped \S+ \(([0-9a-f]+)\)/m.exec(dropped.stdout)?.[1];
			if (other === undefined || other === stash.hash) return null;
			const moved = "The stash list moved as Git dropped it, so another stash was dropped";
			// Its hash must be told whatever else goes wrong.
			const stored = await read(["log", "-1", "--no-show-signature", "--no-color", "--format=%s", other, "--"])
				.then(line => step({ args: ["stash", "store", "-m", line.text.trim(), other], input: null }))
				.catch(() => null);
			const message = stored?.ran.outcome === "written"
				? `${moved} and put back. The one you chose is still there.`
				: `${moved}. Put it back with git stash store ${other}.`;
			return { message, unsure: false };
		};

		/** What went wrong after a command ran, which is never a refusal: Git may have written. */
		const unread = (error: unknown): StashActionResult => ({ outcome: "failed", command: ran(), message: `${messageOf(error)}. Look at Changes and Stashes: it may be partly done.`, unsure: true });

		const dropIt = async (): Promise<StashActionResult> => {
			const problem = await drop();
			if (problem === null) return { outcome: "done", command: ran(), note: null };
			return { outcome: "failed", command: ran(), message: problem.message, ...(problem.unsure ? { unsure: true as const } : {}) };
		};

		/** After a Pop's apply brought everything back: the drop, only while the list has not moved. */
		const dropPopped = async (): Promise<string | null> => {
			if ((await stashHashes(read))[stash.index] !== stash.hash) return LIST_MOVED_AFTER;
			const problem = await drop();
			if (problem === null) return null;
			return `The changes were applied, but the stash ${problem.unsure ? "may not have been" : "was not"} dropped.\n${problem.message}`;
		};

		const apply = async (): Promise<StashActionResult> => {
			const applied = await applyStash(read, step, listed.path, stash.hash);
			if ("refused" in applied) return { outcome: "refused", message: applied.refused };
			try {
				const lost = async () => applied.staged && !applied.withIndex && await stagedLost(read, stash.hash);
				const { ran: how, timedOut } = applied.step;
				if (how.outcome === "failed") {
					return timedOut ? unread(how.message.replace(/\.$/, "")) : await notApplied(read, listed.path, applied, how.message, ran(), lost);
				}
				const unstaged = await lost();
				if (action === "apply") return { outcome: "done", command: ran(), note: unstaged ? STAGED_NOT_BACK : null };
				const note = unstaged ? `${STAGED_NOT_BACK} ${KEPT}` : await dropPopped();
				// Read after the drop, so it names it.
				return { outcome: "done", command: ran(), note };
			} catch (error) {
				return unread(error);
			}
		};

		try {
			const [hashes, conflicts] = await Promise.all([stashHashes(read), conflictedPaths(read)]);
			const problem = stashActionProblem(request, { hashes, conflicted: conflicts.length > 0 });
			if (problem !== null) return { outcome: "refused", message: problem };
			return await (action === "drop" ? dropIt() : apply());
		} catch (error) {
			return lines.length === 0 ? { outcome: "refused", message: `${messageOf(error)}. ${NOTHING_CHANGED}` } : unread(error);
		}
	});
}
