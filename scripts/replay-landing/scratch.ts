// The scratch clone (issue 1537): a bare one outside the repository, where the replay writes its commits and
// merges them. Nothing is ever written in the repository it copies.
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { git, inParallel, tryGit } from "./git";

/** Makes the clone when there is none, and brings `main` of the repository into it. */
export async function prepareClone(repository: string, clone: string, main: string, origin: string): Promise<void> {
	if (!existsSync(clone)) {
		await git(repository, ["clone", "--bare", "--no-hardlinks", "--quiet", repository, clone]);
		for (const [key, value] of [["remote.origin.url", origin], ["gc.auto", "0"], ["maintenance.auto", "false"]] as const) {
			await git(clone, ["config", key, value]);
		}
	}
	await git(clone, ["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", repository, `+${main}:refs/replay/main`]);
}

const FETCH_CHUNK = 60;

/** One fetch of these commits; a failed one is halved, so a commit the origin lost costs only itself. */
async function fetchHalving(clone: string, commits: string[]): Promise<void> {
	const result = await tryGit(clone, ["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "origin", ...commits]);
	if (result.code === 0 || commits.length < 2) return;
	const half = Math.ceil(commits.length / 2);
	await fetchHalving(clone, commits.slice(0, half));
	await fetchHalving(clone, commits.slice(half));
}

/** Fetches the commits from the origin, a few chunks at a time. */
export async function fetchCommits(clone: string, commits: string[]): Promise<void> {
	const chunks = Array.from({ length: Math.ceil(commits.length / FETCH_CHUNK) }, (_, at) => commits.slice(at * FETCH_CHUNK, (at + 1) * FETCH_CHUNK));
	await inParallel(chunks, chunk => fetchHalving(clone, chunk), 6);
}

/** A file of a commit to write: a blob by id or its text, or null to remove it. */
export interface Written {
	path: string;
	mode: string;
	content: { oid: string } | { text: string | Buffer } | null;
}

/** A commit holding only `files`, or with `from` that commit's files with these changed. */
export interface NewCommit {
	ref: string;
	from?: string;
	files: Written[];
}

const quoted = (path: string) => `"${path.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("\n", "\\n")}"`;

function fileCommand({ path, mode, content }: Written): (string | Buffer)[] {
	if (content === null) return [`D ${quoted(path)}\n`];
	if ("oid" in content) return [`M ${mode} ${content.oid} ${quoted(path)}\n`];
	const data = Buffer.from(content.text);
	return [`M ${mode} inline ${quoted(path)}\ndata ${data.length}\n`, data, "\n"];
}

function commitCommand(commit: NewCommit, mark: number): (string | Buffer)[] {
	const start = commit.from ? `from ${commit.from}\n` : "deleteall\n";
	return [
		// Without the reset, a commit on a ref already written would take it as its parent.
		`reset ${commit.ref}\ncommit ${commit.ref}\nmark :${mark}\ncommitter replay <replay@localhost> 0 +0000\ndata 0\n`,
		start,
		...commit.files.flatMap(fileCommand),
		"\n",
	];
}

/** Writes all the commits through one `git fast-import`, and gives their ids in order. */
export async function writeCommits(clone: string, commits: NewCommit[]): Promise<string[]> {
	if (commits.length === 0) return [];
	const marks = join(clone, "replay-marks");
	const stream = Buffer.concat(commits.flatMap((commit, at) => commitCommand(commit, at + 1)).map(part => Buffer.from(part)));
	await git(clone, ["fast-import", "--quiet", "--force", `--export-marks=${marks}`], stream);
	const ids = new Map(readFileSync(marks, "utf8").trim().split("\n").map(line => line.split(" ") as [string, string]));
	rmSync(marks);
	return commits.map((_, at) => ids.get(`:${at + 1}`)!);
}

export interface Stage {
	mode: string;
	oid: string;
	/** 1: the base, 2: ours, 3: theirs. */
	stage: number;
	path: string;
}

export interface Merge {
	clean: boolean;
	tree: string;
	stages: Stage[];
}

export interface Sides {
	base: string;
	ours: string;
	theirs: string;
}

/** `git merge-tree --stdin` gives, for each merge: status, tree, the conflicted stages, and an empty field. */
function parseMerges(output: string): Merge[] {
	const fields = output.split("\0");
	const merges: Merge[] = [];
	let at = 0;
	while (at + 1 < fields.length) {
		const merge: Merge = { clean: fields[at] === "1", tree: fields[at + 1]!, stages: [] };
		for (at += 2; fields[at]; at++) {
			const [, mode, oid, stage, path] = /^(\d+) (\w+) (\d)\t([\s\S]*)$/.exec(fields[at]!)!;
			merge.stages.push({ mode: mode!, oid: oid!, stage: Number(stage), path: path! });
		}
		at++;
		merges.push(merge);
	}
	return merges;
}

const PROCESSES = 8;

/** Merges each of the sides, through a few processes. The commit ids are the labels on conflict markers. */
export async function mergeAll(clone: string, sides: Sides[]): Promise<Merge[]> {
	const size = Math.ceil(sides.length / PROCESSES);
	const parts = Array.from({ length: size && Math.ceil(sides.length / size) }, (_, at) => sides.slice(at * size, (at + 1) * size));
	return (await inParallel(parts, part => mergePart(clone, part))).flat();
}

async function mergePart(clone: string, sides: Sides[]): Promise<Merge[]> {
	const input = sides.map(({ base, ours, theirs }) => `${base} -- ${ours} ${theirs}\n`).join("");
	const merges = parseMerges(await git(clone, ["merge-tree", "--write-tree", "--stdin", "--no-messages"], input));
	if (merges.length !== sides.length) throw new Error(`git merge-tree answered ${merges.length} of ${sides.length} merges`);
	return merges;
}
