// The pull set (issue 1537): a pull request's head before and after it was rebased onto a newer main. The head
// before, its merge base and the new base are what a merge gets; the head after is the answer.
import { beyondConflict } from "./conflict";
import { git, inParallel, readObjects, tryGit } from "./git";
import type { PushEvent } from "./github";
import type { Found } from "./main-set";
import { fetchCommits, type Merge, mergeAll, type Sides } from "./scratch";
import { count, type Tally } from "./tally";
import { isSpecial, textOf } from "./text";
import type { CaseInput } from "./types";

interface Push {
	pr: number;
	before: string;
	after: string;
}

/** A push that rebased onto a newer main: `base` the old base, `ours` the new one, `theirs` the head before. */
interface Rebase extends Sides {
	push: Push;
}

const idOf = ({ pr, before, after }: Push) => `pull-${pr}-${before.slice(0, 9)}-${after.slice(0, 9)}`;

/** The events whose two commits are in the clone, fetched when they are not. */
async function pushesHere(clone: string, events: PushEvent[], left: Tally): Promise<Push[]> {
	const named = events.filter((event): event is Push => event.before !== null && event.after !== null);
	if (named.length < events.length) count(left, "GitHub no longer names the commit", events.length - named.length);
	const names = named.flatMap(push => [push.before, push.after]).map(sha => `${sha}^{commit}`);
	const missing = [...(await readObjects(clone, names))].filter(([, found]) => !found).map(([name]) => name.replace("^{commit}", ""));
	await fetchCommits(clone, missing);
	const commits = await readObjects(clone, names);
	const here = named.filter(push => commits.get(`${push.before}^{commit}`) && commits.get(`${push.after}^{commit}`));
	if (here.length < named.length) count(left, "GitHub no longer has the commit", named.length - here.length);
	return here;
}

async function mergeBase(clone: string, a: string, b: string): Promise<string | null> {
	const result = await tryGit(clone, ["merge-base", a, b]);
	return result.code === 0 ? result.stdout.toString().trim() : null;
}

async function rebaseOf(clone: string, main: string, push: Push): Promise<Rebase | string> {
	const ours = await mergeBase(clone, push.after, main);
	const base = ours && (await mergeBase(clone, push.before, ours));
	if (!ours || !base) return "no common history with main";
	// A head on main itself is not the branch rebased: main already holds it.
	if (ours === push.after || base === ours) return "not a rebase onto newer main";
	return { push, base, ours, theirs: push.before };
}

/** Each conflicted path's mode and content by side. */
interface Conflicted {
	path: string;
	modes: string[];
	oids: Partial<Record<1 | 2 | 3, string>>;
}

function conflictedOf(merge: Merge): Conflicted[] {
	const files = new Map<string, Conflicted>();
	for (const { path, mode, oid, stage } of merge.stages) {
		const file = files.get(path) ?? { path, modes: [], oids: {} };
		file.modes.push(mode);
		file.oids[stage as 1 | 2 | 3] = oid;
		files.set(path, file);
	}
	return [...files.values()];
}

interface FileCase {
	path: string;
	base: string | null;
	ours: string | null;
	theirs: string | null;
	landed: string | null;
}

/** One conflicted file as a case file, or why the push makes no case. */
async function fileCase(clone: string, rebase: Rebase, tree: string, file: Conflicted): Promise<FileCase | string> {
	if (file.modes.some(isSpecial)) return "a symlink or submodule";
	if (!file.oids[2] && !file.oids[3]) return "the file was renamed two ways";
	const landed = `${rebase.push.after}:${file.path}`;
	const merged = `${tree}:${file.path}`;
	const names = [file.oids[1], file.oids[2], file.oids[3], landed, merged].filter(name => name !== undefined);
	const objects = await readObjects(clone, names);
	const texts = [file.oids[1], file.oids[2], file.oids[3], landed, merged].map(name => {
		const found = name ? objects.get(name) : null;
		return found ? textOf(found.data) : undefined;
	});
	if (texts.includes(null)) return "a file is not text";
	const [base, ours, theirs, after, marked] = texts.map(text => text ?? null) as (string | null)[] as [string | null, string | null, string | null, string | null, string | null];
	const labels = { base: rebase.base, ours: rebase.ours, theirs: rebase.theirs };
	return beyondConflict(after, marked, labels, [base, ours, theirs]) ?? { path: file.path, base, ours, theirs, landed: after };
}

/** The files of a conflicted push, or why it makes no case. */
async function caseFiles(clone: string, rebase: Rebase, merge: Merge): Promise<FileCase[] | string> {
	const conflicted = conflictedOf(merge);
	const paths = new Set(conflicted.map(file => file.path));
	const differ = (await git(clone, ["diff-tree", "-r", "-z", "--name-only", "--no-renames", merge.tree, rebase.push.after])).split("\0").filter(Boolean);
	if (differ.some(path => !paths.has(path))) return "the push also changed other files";
	const files: FileCase[] = [];
	for (const file of conflicted) {
		const built = await fileCase(clone, rebase, merge.tree, file);
		if (typeof built === "string") return built;
		files.push(built);
	}
	return files;
}

function addCase(found: Found, seen: Set<string>, rebase: Rebase, files: FileCase[], left: Tally): void {
	const same = JSON.stringify(files);
	if (seen.has(same)) return count(left, "same as another push");
	seen.add(same);
	const id = idOf(rebase.push);
	const inputs: CaseInput["files"] = files.map(({ path, base, ours, theirs }) => ({ path, base, ours, theirs }));
	found.inputs.push({ id, kind: "pull", files: inputs });
	found.answers.push({ id, commit: rebase.push.after, files: files.map(({ path, landed }) => ({ path, text: landed })), ci: "unknown" });
}

/** A clean merge: counted, and kept as a clean pair when the push holds more than it. */
async function addClean(clone: string, found: Found, rebase: Rebase, merge: Merge, after: string, left: Tally): Promise<void> {
	if (merge.tree === after) return count(left, "merges without a conflict");
	count(left, "merges without a conflict, and the push changed more");
	const commit = await git(clone, ["-c", "user.name=replay", "-c", "user.email=replay@localhost", "-c", "commit.gpgsign=false", "commit-tree", "-m", "merged", merge.tree]);
	const merged = commit.trim();
	// A ref keeps it: nothing else names it.
	await git(clone, ["update-ref", `refs/replay/${idOf(rebase.push)}/merged`, merged]);
	found.cleanPairs.push({ id: idOf(rebase.push), kind: "pull", ours: rebase.ours, theirs: rebase.theirs, merged });
}

async function rebasesOf(clone: string, main: string, pushes: Push[], left: Tally): Promise<Rebase[]> {
	const results = await inParallel(pushes, push => rebaseOf(clone, main, push));
	return results.flatMap(result => {
		if (typeof result !== "string") return [result];
		count(left, result);
		return [];
	});
}

export async function pullSet(clone: string, main: string, events: PushEvent[], left: Tally): Promise<Found> {
	const rebases = await rebasesOf(clone, main, await pushesHere(clone, events, left), left);
	const merges = await mergeAll(clone, rebases);
	const trees = await readObjects(clone, rebases.map(rebase => `${rebase.push.after}^{tree}`));
	const files = await inParallel(rebases, async rebase => {
		const merge = merges[rebases.indexOf(rebase)]!;
		return merge.clean ? null : caseFiles(clone, rebase, merge);
	});
	const found: Found = { inputs: [], answers: [], cleanPairs: [] };
	const seen = new Set<string>();
	for (const [at, rebase] of rebases.entries()) {
		const built = files[at]!;
		if (built === null) await addClean(clone, found, rebase, merges[at]!, trees.get(`${rebase.push.after}^{tree}`)!.oid, left);
		else if (typeof built === "string") count(left, built);
		else addCase(found, seen, rebase, built, left);
	}
	return found;
}
