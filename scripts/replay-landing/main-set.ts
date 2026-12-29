// The main set (issue 1537): for two groups A then B on main that touched one file, A is "ours", "B without A" is
// "theirs", and main after B is the answer. A case is a pair that Git cannot merge.
import { type Entry, type Group, groupsOf, LOG_ARGS, type Pair, pairsOf, parseLog } from "./groups";
import { git, inParallel, readObjects } from "./git";
import { type Merge, mergeAll, type NewCommit, type Written, writeCommits } from "./scratch";
import { count, type Tally } from "./tally";
import { isSpecial, linesOf, textOf } from "./text";
import type { CaseAnswer, CaseInput, CleanPair } from "./types";
import { type Hunk, parseHunks, withoutA } from "./without";

export interface Found {
	inputs: CaseInput[];
	answers: CaseAnswer[];
	cleanPairs: CleanPair[];
}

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

interface Side {
	mode: string;
	text: string | null;
	/** The blob the clone already holds, which then need not be written again. */
	oid?: string;
}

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

async function readTexts(clone: string, candidates: Candidate[]): Promise<Map<string, string | null>> {
	const oids = candidates.flatMap(candidate => candidate.files.flatMap(({ x, y, z }) => [x.oid, y.oid, ...(z ? [z.oid] : [])]));
	const blobs = await readObjects(clone, oids);
	return new Map([...blobs].map(([oid, blob]) => [oid, textOf(blob!.data)]));
}

const isText = (texts: Map<string, string | null>, { x, y, z }: Shared) => [x, y, ...(z ? [z] : [])].every(file => texts.get(file.oid) !== null);

const ALGORITHMS = ["histogram", "myers"] as const;
const diffKey = (algorithm: string, from: string, to: string) => `${algorithm} ${from} ${to}`;

/**
 * The hunks of every pair of blobs the candidates need, with each algorithm. One `git diff` for each pair would
 * be thousands of processes, so two commits hold all the old and all the new blobs at paths numbered alike.
 */
async function diffsOf(clone: string, candidates: Candidate[]): Promise<Map<string, Hunk[]>> {
	const needed = new Map<string, [string, string]>();
	for (const { x, y, z } of candidates.flatMap(candidate => candidate.files)) {
		if (!z) continue;
		for (const [from, to] of [[x.oid, y.oid], [y.oid, z.oid]] as const) needed.set(`${from} ${to}`, [from, to]);
	}
	const pairs = [...needed.values()];
	const [before, after] = await writeCommits(
		clone,
		([0, 1] as const).map(side => ({ ref: SCRATCH, files: pairs.map((pair, at) => ({ path: String(at), mode: "100644", content: { oid: pair[side] } })) })),
	);
	const diffs = new Map<string, Hunk[]>();
	await inParallel([...ALGORITHMS], async algorithm => {
		const args = ["diff-tree", "-r", "-p", "-U0", "--no-renames", "--no-ext-diff", "--no-textconv", "--text", "--no-color", "--inter-hunk-context=0", "--indent-heuristic", `--diff-algorithm=${algorithm}`, before!, after!];
		const patches = (await git(clone, args)).split(/^diff --git a\//m).slice(1);
		const hunks = new Map(patches.map(patch => [Number.parseInt(patch, 10), parseHunks(patch)]));
		// A pair of the same blob has no patch.
		pairs.forEach(([from, to], at) => diffs.set(diffKey(algorithm, from, to), hunks.get(at) ?? []));
	});
	return diffs;
}

/** "B without A" of one file, the same under both algorithms, or why there is none. */
function theirsOf({ x, y, z }: Shared, lines: (oid: string) => string[], diffs: Map<string, Hunk[]>): { text: string | null } | string {
	if (!z) return { text: null };
	const hunks = ALGORITHMS.map(algorithm => [diffs.get(diffKey(algorithm, x.oid, y.oid))!, diffs.get(diffKey(algorithm, y.oid, z.oid))!] as const);
	// Most files have the same hunks under both, which can only give the same file.
	const different = JSON.stringify(hunks[0]) === JSON.stringify(hunks[1]) ? hunks.slice(0, 1) : hunks;
	const [first, second = first] = different.map(([a, b]) => withoutA(lines(x.oid), lines(y.oid), lines(z.oid), a, b));
	if (JSON.stringify(first) !== JSON.stringify(second)) return "the two diff algorithms disagree";
	return first!.ok ? { text: first!.text } : first!.reason;
}

/** The lines of a blob, split once however many pairs hold it. */
function linesByOid(texts: Map<string, string | null>): (oid: string) => string[] {
	const split = new Map<string, string[]>();
	return oid => {
		let lines = split.get(oid);
		if (!lines) split.set(oid, (lines = linesOf(texts.get(oid)!)));
		return lines;
	};
}

function build({ pair, files }: Candidate, texts: Map<string, string | null>, lines: (oid: string) => string[], diffs: Map<string, Hunk[]>): Built | string {
	const built: Built = { pair, files: [] };
	for (const file of files) {
		const theirs = theirsOf(file, lines, diffs);
		if (typeof theirs === "string") return theirs;
		const { path, x, y, z } = file;
		built.files.push({
			path,
			base: { mode: x.mode, oid: x.oid, text: texts.get(x.oid)! },
			ours: { mode: y.mode, oid: y.oid, text: texts.get(y.oid)! },
			theirs: { mode: z?.mode ?? x.mode, text: theirs.text },
			landed: { mode: z?.mode ?? x.mode, text: z ? texts.get(z.oid)! : null },
		});
	}
	return built;
}

function written(path: string, { mode, text, oid }: Side): Written {
	if (text === null) return { path, mode, content: null };
	return { path, mode, content: oid ? { oid } : { text } };
}

/** Base, ours and theirs of each pair as commits holding only the shared files, and their merges. */
async function mergeBuilt(clone: string, built: Built[]): Promise<Merge[]> {
	const commits: NewCommit[] = built.flatMap(one =>
		(["base", "ours", "theirs"] as const).map(side => ({
			ref: SCRATCH,
			files: one.files.filter(file => file[side].text !== null).map(file => written(file.path, file[side])),
		})),
	);
	const ids = await writeCommits(clone, commits);
	return mergeAll(clone, built.map((_, at) => ({ base: ids[at * 3]!, ours: ids[at * 3 + 1]!, theirs: ids[at * 3 + 2]! })));
}

/** A pair that merges cleanly to something else, with the merged files read from the merged tree. */
interface Differing {
	one: Built;
	merged: (string | null)[];
}

function addCase(found: Found, one: Built, conflicted: Set<string>): void {
	const id = idOf(one.pair);
	const files = one.files.filter(file => conflicted.has(file.path));
	found.inputs.push({ id, kind: "main", files: files.map(file => ({ path: file.path, base: file.base.text, ours: file.ours.text, theirs: file.theirs.text })) });
	found.answers.push({ id, commit: one.pair.b.last, files: files.map(file => ({ path: file.path, text: file.landed.text })), ci: "unknown" });
}

/** Sorts each merge into a case, a clean pair that differs from what landed, or a count. */
async function sortMerges(clone: string, built: Built[], merges: Merge[], found: Found, left: Tally): Promise<Differing[]> {
	const names = built.flatMap((one, at) => one.files.map(file => `${merges[at]!.tree}:${file.path}`));
	const objects = await readObjects(clone, names);
	const differing: Differing[] = [];
	built.forEach((one, at) => {
		const merge = merges[at]!;
		const conflicted = new Set(merge.stages.map(stage => stage.path));
		const merged = one.files.map(file => objects.get(`${merge.tree}:${file.path}`)?.data.toString() ?? null);
		const differs = one.files.some((file, n) => !conflicted.has(file.path) && merged[n] !== file.landed.text);
		if (!merge.clean) {
			if (differs) count(left, "Git merges another file of it differently than it landed");
			else addCase(found, one, conflicted);
		} else if (differs) {
			count(left, "merges without a conflict, though not to what landed");
			differing.push({ one, merged });
		} else count(left, "merges without a conflict");
	});
	return differing;
}

/** Full trees for the pairs that may fail typecheck together: main after B, with the shared files replaced. */
async function cleanPairsOf(clone: string, differing: Differing[]): Promise<CleanPair[]> {
	const commits: NewCommit[] = differing.flatMap(({ one, merged }) => {
		const id = idOf(one.pair);
		const from = one.pair.b.last;
		return [
			{ ref: `refs/replay/${id}/alone`, from, files: one.files.map(file => written(file.path, file.theirs)) },
			{ ref: `refs/replay/${id}/merged`, from, files: one.files.map((file, n) => written(file.path, { mode: file.landed.mode, text: merged[n]! })) },
		];
	});
	const ids = await writeCommits(clone, commits);
	return differing.map(({ one }, at) => ({ id: idOf(one.pair), kind: "main", ours: one.pair.b.before!, theirs: ids[at * 2]!, merged: ids[at * 2 + 1]! }));
}

async function groupsOnMain(clone: string, main: string): Promise<Group[]> {
	return groupsOf(parseLog(await git(clone, [...LOG_ARGS, main])));
}

export async function mainSet(clone: string, main: string, left: Tally): Promise<Found> {
	const candidates = candidatesOf(pairsOf(await groupsOnMain(clone, main)), left);
	const texts = await readTexts(clone, candidates);
	const readable = candidates.filter(candidate => {
		const all = candidate.files.every(file => isText(texts, file));
		if (!all) count(left, "a file is not text");
		return all;
	});
	const diffs = await diffsOf(clone, readable);
	const lines = linesByOid(texts);
	const built = readable.flatMap(candidate => {
		const one = build(candidate, texts, lines, diffs);
		if (typeof one !== "string") return [one];
		count(left, one);
		return [];
	});
	const found: Found = { inputs: [], answers: [], cleanPairs: [] };
	const differing = await sortMerges(clone, built, await mergeBuilt(clone, built), found, left);
	found.cleanPairs = await cleanPairsOf(clone, differing);
	return found;
}
