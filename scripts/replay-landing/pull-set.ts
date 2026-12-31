// The pull set (issue 1537): a pull request's head before and after it was rebased onto a newer main. The head
// before, its merge base and the new base are what a merge gets; the head after is the answer.
import { beyondConflict } from "./conflict";
import { git, inParallel, type Objects, readObjects, tryGit } from "./git";
import type { PushEvent } from "./github";
import { unreadable, type Versions } from "./readable";
import { fetchCommits, type Merge, mergeAll, type Sides } from "./scratch";
import type { CaseWriter } from "./store";
import { count, type Tally } from "./tally";
import { isSpecial, textOf } from "./text";
import type { CleanPair } from "./types";

interface Push {
	pr: number;
	before: string;
	after: string;
}

/** A push that rebased onto a newer main: `base` the old base, `ours` the new one, `theirs` the head before. */
export interface Rebase extends Sides {
	push: Push;
}

const idOf = ({ pr, before, after }: Push) => `pull-${pr}-${before.slice(0, 9)}-${after.slice(0, 9)}`;

/** The events whose two commits are in the clone, fetched when they are not. */
async function pushesHere(clone: string, objects: Objects, events: PushEvent[], left: Tally): Promise<Push[]> {
	const named = events.filter((event): event is Push => event.before !== null && event.after !== null);
	if (named.length < events.length) count(left, "GitHub no longer names the commit", events.length - named.length);
	const names = named.flatMap(push => [push.before, push.after]).map(sha => `${sha}^{commit}`);
	const absent = async () => {
		const found = new Set<string>();
		for (const name of new Set(names)) if (!(await objects.info(name))) found.add(name.replace("^{commit}", ""));
		return found;
	};
	await fetchCommits(clone, [...(await absent())]);
	const lost = await absent();
	const here = named.filter(push => !lost.has(push.before) && !lost.has(push.after));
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

/** One conflicted file as a case file, or why the push makes no case. */
async function fileCase(objects: Objects, rebase: Rebase, tree: string, file: Conflicted): Promise<Versions | string> {
	if (file.modes.some(isSpecial)) return "a symlink or submodule";
	if (!file.oids[2] && !file.oids[3]) return "the file was renamed two ways";
	const landed = `${rebase.push.after}:${file.path}`;
	const merged = `${tree}:${file.path}`;
	const names = [file.oids[1], file.oids[2], file.oids[3], landed, merged].filter(name => name !== undefined);
	const read = new Map<string, string | null | undefined>();
	for (const name of names) {
		const found = await objects.read(name);
		read.set(name, found ? textOf(found.data) : undefined);
	}
	const texts = [file.oids[1], file.oids[2], file.oids[3], landed, merged].map(name => (name ? read.get(name) : undefined));
	if (texts.includes(null)) return "a file is not text";
	const [base, ours, theirs, after, marked] = texts.map(text => text ?? null) as (string | null)[] as [string | null, string | null, string | null, string | null, string | null];
	const labels = { base: rebase.base, ours: rebase.ours, theirs: rebase.theirs };
	return beyondConflict(after, marked, labels, [base, ours, theirs]) ?? { path: file.path, base, ours, theirs, landed: after };
}

/** The files of a conflicted push, or why it makes no case. */
export async function caseFiles(clone: string, objects: Objects, rebase: Rebase, merge: Merge): Promise<Versions[] | string> {
	const conflicted = conflictedOf(merge);
	const paths = new Set(conflicted.map(file => file.path));
	const differ = (await git(clone, ["diff-tree", "-r", "-z", "--name-only", "--no-renames", merge.tree, rebase.push.after])).split("\0").filter(Boolean);
	if (differ.some(path => !paths.has(path))) return "the push also changed other files";
	const files: Versions[] = [];
	for (const file of conflicted) {
		const built = await fileCase(objects, rebase, merge.tree, file);
		if (typeof built === "string") return built;
		files.push(built);
	}
	return files;
}

/** `seen` holds a hash of each case's files, not the files. */
export function addCase(cases: CaseWriter, seen: Set<string>, rebase: Rebase, files: Versions[], left: Tally): void {
	const same = new Bun.CryptoHasher("sha256").update(JSON.stringify(files)).digest("hex");
	if (seen.has(same)) return count(left, "same as another push");
	seen.add(same);
	const reason = unreadable(files);
	if (reason !== null) return count(left, reason);
	const id = idOf(rebase.push);
	cases.add(
		{ id, kind: "pull", files: files.map(({ path, base, ours, theirs }) => ({ path, base, ours, theirs })) },
		{ id, commit: rebase.push.after, files: files.map(({ path, landed }) => ({ path, text: landed })), ci: "unknown" },
	);
}

/** A clean merge: counted, and kept as a clean pair when the push holds more than it. */
async function addClean(clone: string, pairs: CleanPair[], rebase: Rebase, merge: Merge, after: string, left: Tally): Promise<void> {
	if (merge.tree === after) return count(left, "merges without a conflict");
	count(left, "merges without a conflict, and the push changed more");
	const commit = await git(clone, ["-c", "user.name=replay", "-c", "user.email=replay@localhost", "-c", "commit.gpgsign=false", "commit-tree", "-m", "merged", merge.tree]);
	const merged = commit.trim();
	// A ref keeps it: nothing else names it.
	await git(clone, ["update-ref", `refs/replay/${idOf(rebase.push)}/merged`, merged]);
	pairs.push({ id: idOf(rebase.push), kind: "pull", ours: rebase.ours, theirs: rebase.theirs, merged });
}

async function rebasesOf(clone: string, main: string, pushes: Push[], left: Tally): Promise<Rebase[]> {
	const results = await inParallel(pushes, push => rebaseOf(clone, main, push));
	return results.flatMap(result => {
		if (typeof result !== "string") return [result];
		count(left, result);
		return [];
	});
}

/** Writes the cases of the rebases to `cases`, one at a time, and gives the clean pairs. */
export async function pullSet(clone: string, main: string, events: PushEvent[], left: Tally, cases: CaseWriter): Promise<CleanPair[]> {
	const objects = readObjects(clone);
	try {
		const rebases = await rebasesOf(clone, main, await pushesHere(clone, objects, events, left), left);
		const merges = await mergeAll(clone, rebases);
		const pairs: CleanPair[] = [];
		const seen = new Set<string>();
		for (const [at, rebase] of rebases.entries()) {
			const merge = merges[at]!;
			if (merge.clean) {
				await addClean(clone, pairs, rebase, merge, (await objects.info(`${rebase.push.after}^{tree}`))!.oid, left);
				continue;
			}
			const files = await caseFiles(clone, objects, rebase, merge);
			if (typeof files === "string") count(left, files);
			else addCase(cases, seen, rebase, files, left);
		}
		return pairs;
	} finally {
		await objects.close();
	}
}
