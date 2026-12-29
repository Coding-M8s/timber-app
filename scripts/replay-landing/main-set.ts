// The main set (issue 1537): for two groups A then B on main that touched one file, A is "ours", "B without A" is
// "theirs", and main after B is the answer. A case is a pair that Git cannot merge.
import { type Entry, type Group, groupsOf, LOG_ARGS, type Pair, pairsOf, parseLog } from "./groups";
import { git, gitParts, type Objects, readObjects } from "./git";
import { unreadable } from "./readable";
import { commitWriter, type CommitWriter, type Merge, mergeAll, type NewCommit, type Written, writeCommits } from "./scratch";
import type { CaseWriter } from "./store";
import { count, type Tally } from "./tally";
import { isSpecial, linesOf, textOf } from "./text";
import type { CleanPair } from "./types";
import { type Hunk, parseHunks, withoutA } from "./without";

/** The ref of commits only this build reads: with no gc in the clone, their ids stay good. */
const SCRATCH = "refs/replay/scratch";

/** One shared file of a pair: X before A, Y after A, Z after B (null when B removed it). */
interface Shared {
	path: string;
	x: Entry;
	y: Entry;
	z: Entry | null;
}

interface Candidate {
	pair: Pair;
	files: Shared[];
}

/** One side of a file: its blob in the clone, null when there is no file there. */
interface Side {
	mode: string;
	oid: string | null;
}

/** A pair as built: paths, modes and blob ids, and no text of any file. */
interface Built {
	pair: Pair;
	files: { path: string; base: Side; ours: Side; theirs: Side; landed: Side }[];
}

const idOf = ({ a, b }: Pair) => `main-${a.last.slice(0, 9)}-${b.last.slice(0, 9)}`;

function sharedFile(pair: Pair, path: string): Shared | string {
	const x = pair.a.files.get(path)!.before;
	const y = pair.a.files.get(path)!.after;
	const z = pair.b.files.get(path)!.after;
	if (!x || !y) return "A made or removed the file";
	if ([x, y, z].some(file => file && isSpecial(file.mode))) return "a symlink or submodule";
	return { path, x, y, z };
}

/** The pairs whose files all exist where they must, the others counted. */
function candidatesOf(pairs: Pair[], left: Tally): Candidate[] {
	return pairs.flatMap(pair => {
		if (pair.a.issue === null) {
			count(left, "the earlier change names no issue");
			return [];
		}
		const files = pair.paths.map(path => sharedFile(pair, path));
		const reason = files.find(file => typeof file === "string");
		if (reason !== undefined) {
			count(left, reason);
			return [];
		}
		return [{ pair, files: files as Shared[] }];
	});
}

async function textAt(objects: Objects, oid: string): Promise<string | null> {
	return textOf((await objects.read(oid))!.data);
}

/** The candidates whose files are all text, the others counted. Of each blob only that answer is kept. */
async function readableOf(objects: Objects, candidates: Candidate[], left: Tally): Promise<Candidate[]> {
	const text = new Map<string, boolean>();
	const readable: Candidate[] = [];
	for (const candidate of candidates) {
		const oids = candidate.files.flatMap(({ x, y, z }) => [x.oid, y.oid, ...(z ? [z.oid] : [])]);
		for (const oid of oids) if (!text.has(oid)) text.set(oid, (await textAt(objects, oid)) !== null);
		if (oids.every(oid => text.get(oid))) readable.push(candidate);
		else count(left, "a file is not text");
	}
	return readable;
}

const ALGORITHMS = ["histogram", "myers"] as const;

/** The hunks of the pairs of blobs numbered 0 to `total`, in that order and one pair at a time. */
async function* hunksOf(clone: string, algorithm: string, before: string, after: string, total: number): AsyncGenerator<Hunk[]> {
	const args = ["diff-tree", "-r", "-p", "-U0", "--no-renames", "--no-ext-diff", "--no-textconv", "--text", "--no-color", "--inter-hunk-context=0", "--indent-heuristic", `--diff-algorithm=${algorithm}`, before, after];
	let at = 0;
	for await (const patch of gitParts(clone, args, "diff --git a/")) {
		const text = patch.toString();
		// A pair of the same blob has no patch.
		for (const number = Number.parseInt(text, 10); at < number; at++) yield [];
		yield parseHunks(text);
		at++;
	}
	for (; at < total; at++) yield [];
}

/**
 * The hunks of each pair of blobs the files need, X with Y and then Y with Z, with each algorithm. One `git diff`
 * for each pair would be thousands of processes, so two commits hold all the old and all the new blobs at paths
 * numbered alike, padded so that Git's order of names is the order the candidates use them in.
 */
async function diffsOf(clone: string, candidates: Candidate[]): Promise<AsyncGenerator<Hunk[]>[]> {
	const pairs = candidates.flatMap(candidate => candidate.files).flatMap(({ x, y, z }) => (z ? [[x.oid, y.oid], [y.oid, z.oid]] : []));
	const [before, after] = await writeCommits(
		clone,
		[0, 1].map(side => ({ ref: SCRATCH, files: pairs.map((pair, at) => ({ path: String(at).padStart(8, "0"), mode: "100644", content: { oid: pair[side]! } })) })),
	);
	return ALGORITHMS.map(algorithm => hunksOf(clone, algorithm, before!, after!, pairs.length));
}

/** A file's hunks of X with Y and of Y with Z, under one algorithm. */
type Diffs = readonly [Hunk[], Hunk[]];

/** The next file's hunks, under each algorithm. */
async function takeDiffs(streams: AsyncGenerator<Hunk[]>[]): Promise<Diffs[]> {
	return Promise.all(streams.map(async stream => [(await stream.next()).value!, (await stream.next()).value!] as const));
}

/** The texts of one file: X, Y and Z, null when B removed it. */
interface Texts {
	x: string;
	y: string;
	z: string | null;
}

async function textsOf(objects: Objects, { x, y, z }: Shared): Promise<Texts> {
	return { x: (await textAt(objects, x.oid))!, y: (await textAt(objects, y.oid))!, z: z ? (await textAt(objects, z.oid))! : null };
}

/** "B without A" of one file, the same under both algorithms, or why there is none. */
function theirsOf({ x, y, z }: Texts, hunks: Diffs[]): { text: string | null } | string {
	if (z === null) return { text: null };
	// Most files have the same hunks under both, which can only give the same file.
	const different = JSON.stringify(hunks[0]) === JSON.stringify(hunks[1]) ? hunks.slice(0, 1) : hunks;
	const [first, second = first] = different.map(([a, b]) => withoutA(linesOf(x), linesOf(y), linesOf(z), a, b));
	if (JSON.stringify(first) !== JSON.stringify(second)) return "the two diff algorithms disagree";
	return first!.ok ? { text: first!.text } : first!.reason;
}

/** The sides of one file as they are written: blobs the clone holds by id, "B without A" as its text. */
function sidesOf({ path, x, y, z }: Shared, theirs: string | null): Record<"base" | "ours" | "theirs", Written> {
	const mode = z?.mode ?? x.mode;
	return {
		base: { path, mode: x.mode, content: { oid: x.oid } },
		ours: { path, mode: y.mode, content: { oid: y.oid } },
		theirs: { path, mode, content: theirs === null ? null : { text: theirs } },
	};
}

/** Base, ours and theirs of one candidate, or why it is not built. Takes its files' hunks either way. */
async function sidesFor(objects: Objects, { files }: Candidate, streams: AsyncGenerator<Hunk[]>[]) {
	const hunks: Diffs[][] = [];
	for (const file of files) hunks.push(file.z ? await takeDiffs(streams) : []);
	const sides: ReturnType<typeof sidesOf>[] = [];
	for (const [at, file] of files.entries()) {
		const theirs = theirsOf(await textsOf(objects, file), hunks[at]!);
		if (typeof theirs === "string") return theirs;
		sides.push(sidesOf(file, theirs.text));
	}
	return sides;
}

/** Writes the three commits of each candidate that can be built, and gives those candidates. */
async function writeSides(objects: Objects, candidates: Candidate[], streams: AsyncGenerator<Hunk[]>[], writer: CommitWriter, left: Tally): Promise<Candidate[]> {
	const built: Candidate[] = [];
	for (const candidate of candidates) {
		const sides = await sidesFor(objects, candidate, streams);
		if (typeof sides === "string") {
			count(left, sides);
			continue;
		}
		for (const side of ["base", "ours", "theirs"] as const) {
			await writer.add({ ref: SCRATCH, files: sides.map(file => file[side]).filter(file => file.content !== null) });
		}
		built.push(candidate);
	}
	// Each must end well.
	for (const stream of streams) await stream.next();
	return built;
}

/** The candidate with the blob Git made of each "B without A". */
async function builtOf(objects: Objects, { pair, files }: Candidate, theirs: string): Promise<Built> {
	const built: Built = { pair, files: [] };
	for (const { path, x, y, z } of files) {
		const mode = z?.mode ?? x.mode;
		built.files.push({
			path,
			base: { mode: x.mode, oid: x.oid },
			ours: { mode: y.mode, oid: y.oid },
			theirs: { mode, oid: (await objects.info(`${theirs}:${path}`))?.oid ?? null },
			landed: { mode, oid: z?.oid ?? null },
		});
	}
	return built;
}

/** Base, ours and theirs of each pair as commits holding only the shared files, and their merges. */
async function mergeBuilt(clone: string, objects: Objects, candidates: Candidate[], left: Tally): Promise<{ built: Built[]; merges: Merge[] }> {
	const streams = await diffsOf(clone, candidates);
	const writer = commitWriter(clone);
	let written: Candidate[];
	let ids: string[];
	try {
		written = await writeSides(objects, candidates, streams, writer, left);
		ids = await writer.finish();
	} finally {
		await writer.close();
		for (const stream of streams) await stream.return(undefined);
	}
	const built: Built[] = [];
	for (const [at, candidate] of written.entries()) built.push(await builtOf(objects, candidate, ids[at * 3 + 2]!));
	const merges = await mergeAll(clone, built.map((_, at) => ({ base: ids[at * 3]!, ours: ids[at * 3 + 1]!, theirs: ids[at * 3 + 2]! })));
	return { built, merges };
}

/** A pair that merges cleanly to something else, with the merged blobs of the merged tree. */
interface Differing {
	one: Built;
	merged: (string | null)[];
}

async function addCase(objects: Objects, cases: CaseWriter, one: Built, conflicted: Set<string>, left: Tally): Promise<void> {
	const id = idOf(one.pair);
	const text = async ({ oid }: Side) => (oid === null ? null : textAt(objects, oid));
	const files = [];
	for (const file of one.files.filter(each => conflicted.has(each.path))) {
		files.push({ path: file.path, base: await text(file.base), ours: await text(file.ours), theirs: await text(file.theirs), landed: await text(file.landed) });
	}
	const reason = unreadable(files);
	if (reason !== null) return count(left, reason);
	cases.add(
		{ id, kind: "main", files: files.map(({ path, base, ours, theirs }) => ({ path, base, ours, theirs })) },
		{ id, commit: one.pair.b.last, files: files.map(({ path, landed }) => ({ path, text: landed })), ci: "unknown" },
	);
}

/** Sorts each merge into a case, a clean pair that differs from what landed, or a count. */
async function sortMerges(objects: Objects, built: Built[], merges: Merge[], cases: CaseWriter, left: Tally): Promise<Differing[]> {
	const differing: Differing[] = [];
	for (const [at, one] of built.entries()) {
		const merge = merges[at]!;
		const conflicted = new Set(merge.stages.map(stage => stage.path));
		const merged: (string | null)[] = [];
		for (const file of one.files) merged.push((await objects.info(`${merge.tree}:${file.path}`))?.oid ?? null);
		const differs = one.files.some((file, n) => !conflicted.has(file.path) && merged[n] !== file.landed.oid);
		if (!merge.clean) {
			if (differs) count(left, "Git merges another file of it differently than it landed");
			else await addCase(objects, cases, one, conflicted, left);
		} else if (differs) {
			count(left, "merges without a conflict, though not to what landed");
			differing.push({ one, merged });
		} else count(left, "merges without a conflict");
	}
	return differing;
}

function written(path: string, { mode, oid }: Side): Written {
	return { path, mode, content: oid === null ? null : { oid } };
}

/** Full trees for the pairs that may fail typecheck together: main after B, with the shared files replaced. */
async function cleanPairsOf(clone: string, differing: Differing[]): Promise<CleanPair[]> {
	const commits: NewCommit[] = differing.flatMap(({ one, merged }) => {
		const id = idOf(one.pair);
		const from = one.pair.b.last;
		return [
			{ ref: `refs/replay/${id}/alone`, from, files: one.files.map(file => written(file.path, file.theirs)) },
			{ ref: `refs/replay/${id}/merged`, from, files: one.files.map((file, n) => written(file.path, { mode: file.landed.mode, oid: merged[n]! })) },
		];
	});
	const ids = await writeCommits(clone, commits);
	return differing.map(({ one }, at) => ({ id: idOf(one.pair), kind: "main", ours: one.pair.b.before!, theirs: ids[at * 2]!, merged: ids[at * 2 + 1]! }));
}

async function groupsOnMain(clone: string, main: string): Promise<Group[]> {
	return groupsOf(parseLog(await git(clone, [...LOG_ARGS, main])));
}

/** Writes the cases of the pairs on main to `cases`, and gives the clean pairs. */
export async function mainSet(clone: string, main: string, left: Tally, cases: CaseWriter): Promise<CleanPair[]> {
	const candidates = candidatesOf(pairsOf(await groupsOnMain(clone, main)), left);
	const objects = readObjects(clone);
	try {
		const { built, merges } = await mergeBuilt(clone, objects, await readableOf(objects, candidates, left), left);
		return await cleanPairsOf(clone, await sortMerges(objects, built, merges, cases, left));
	} finally {
		await objects.close();
	}
}
