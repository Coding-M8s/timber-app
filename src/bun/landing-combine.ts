// One branch put on the landing as one commit (issue 1537). Git merges what it can; the rest goes to the merge.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LandedBranch, MergeAnswer, MergeFile, MergedFile, MergeFileAside, MergeInput } from "../shared/landing";
import { type Git, type MergedTree, type Stage, conflictFiles, parseMerge } from "./landing-git";

export const refuseEveryFile: MergeFile = () => ({ ok: false, reason: "Git cannot merge it, and there is no merge for it yet" });

/** The conflicts a merge of file texts can decide. Every other one is about more than a file's text. */
const TEXT_CONFLICTS = new Set(["CONFLICT (contents)", "CONFLICT (add/add)", "CONFLICT (modify/delete)"]);
const TEXT_MODES = new Set(["100644", "100755"]);

export type Combined =
	| { kind: "landed"; landed: LandedBranch }
	| { kind: "nothing" }
	| { kind: "refused"; file: string; why: string };

export interface CombineInput {
	git: Git;
	/** The repository's primary checkout. */
	cwd: string;
	branch: string;
	head: string;
	/** The commit this one goes on. */
	tip: string;
	main: string;
	/** The heads of the chosen branches this one is built on, which are in the landing already. */
	below: readonly string[];
	merge: MergeFileAside;
	/** A stop: it ends a merge that runs. */
	signal: AbortSignal;
}

interface Refusal {
	file: string;
	why: string;
}

/** Why Git's conflicts are not all about the text of files, or null when they are. */
function notText(merged: MergedTree): Refusal | null {
	const binary = merged.messages.find(message => message.type === "CONFLICT (binary)");
	if (binary) return { file: binary.paths[0]!, why: "It is not a text file" };
	const other = merged.messages.find(message => message.type.startsWith("CONFLICT") && !TEXT_CONFLICTS.has(message.type));
	if (other) return { file: other.paths[0]!, why: `Git reports ${other.type.slice("CONFLICT ".length)}` };
	if (merged.stages.length === 0) return { file: conflictFiles(merged)[0] ?? "a file", why: "Git names no versions to merge" };
	return null;
}

/** The mode the merged file gets, or null when the two sides changed it differently. */
function modeOf(stages: readonly Stage[]): string | null {
	const [base, ours, theirs] = [1, 2, 3].map(number => stages.find(stage => stage.stage === number)?.mode);
	if (ours === undefined || theirs === undefined) return ours ?? theirs ?? null;
	if (ours === theirs) return ours;
	if (ours === base) return theirs;
	return theirs === base ? ours : null;
}

/** The text of a blob, or null when it is not UTF-8 text. */
function textOf(bytes: Uint8Array): string | null {
	if (bytes.includes(0)) return null;
	try {
		return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
	} catch {
		return null;
	}
}

/** The three versions of one conflicted file, or why they cannot be merged as text. */
function inputOf(path: string, stages: readonly Stage[], blobs: ReadonlyMap<string, Uint8Array>): { input: MergeInput; mode: string } | Refusal {
	if (path.includes("�")) return { file: path, why: "Its name is not UTF-8" };
	if (!stages.every(stage => TEXT_MODES.has(stage.mode))) return { file: path, why: "It is not a regular file" };
	const mode = modeOf(stages);
	if (mode === null) return { file: path, why: "Both sides changed whether it can be run" };
	const texts = [1, 2, 3].map(number => {
		const stage = stages.find(candidate => candidate.stage === number);
		return stage === undefined ? null : textOf(blobs.get(stage.id)!) ?? undefined;
	});
	if (texts.includes(undefined)) return { file: path, why: "It is not a UTF-8 text file" };
	const [base, ours, theirs] = texts as (string | null)[];
	return { input: { path, base: base!, ours: ours!, theirs: theirs! }, mode };
}

/** A merge that throws refuses the file. A stop is no refusal: it is thrown on. */
async function ask(merge: MergeFileAside, input: MergeInput, signal: AbortSignal): Promise<MergeAnswer> {
	let answer: MergeAnswer;
	try {
		answer = await merge(input, signal);
	} catch (error) {
		answer = { ok: false, reason: `The merge failed: ${error instanceof Error ? error.message : String(error)}` };
	}
	signal.throwIfAborted();
	return answer;
}

interface Decided {
	path: string;
	mode: string;
	text: string | null;
	rules: string[];
	/** The blobs of the three versions; the result's is known once it is written. */
	objects: MergedFile["objects"];
}

/** The blob of one stage of a file, or null when that side has no file. */
const blobOf = (stages: readonly Stage[], number: number): string | null => stages.find(stage => stage.stage === number)?.id ?? null;

async function decide({ git, cwd, merge, signal }: CombineInput, merged: MergedTree): Promise<Decided[] | Refusal> {
	const refusal = notText(merged);
	if (refusal) return refusal;
	const blobs = await git.blobs(cwd, [...new Set(merged.stages.map(stage => stage.id))]);
	const decided: Decided[] = [];
	for (const path of conflictFiles(merged)) {
		const stages = merged.stages.filter(stage => stage.path === path);
		const read = inputOf(path, stages, blobs);
		if ("why" in read) return read;
		const answer = await ask(merge, read.input, signal);
		if (!answer.ok) return { file: path, why: answer.reason };
		const objects = { base: blobOf(stages, 1), ours: blobOf(stages, 2), theirs: blobOf(stages, 3), result: null };
		decided.push({ path, mode: read.mode, text: answer.text, rules: answer.rules, objects });
	}
	return decided;
}

/** The merged tree with each decided file in place of the one with conflict marks, built in an index of its own. */
async function writeTree({ git, cwd }: CombineInput, tree: string, decided: readonly Decided[]): Promise<string> {
	const folder = mkdtempSync(join(tmpdir(), "timber-landing-index-"));
	const options = { environment: { GIT_INDEX_FILE: join(folder, "index") } };
	try {
		await git.run(cwd, ["read-tree", tree], options);
		let entries = "";
		for (const file of decided) {
			const { path, mode, text } = file;
			if (text === null) entries += `0 ${"0".repeat(tree.length)}\t${path}\0`;
			else {
				file.objects.result = (await git.run(cwd, ["hash-object", "-w", "--stdin", "--no-filters"], { input: text })).trim();
				entries += `${mode} ${file.objects.result}\t${path}\0`;
			}
		}
		await git.run(cwd, ["update-index", "-z", "--index-info"], { ...options, input: entries });
		return (await git.run(cwd, ["write-tree"], options)).trim();
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

interface Written {
	name: string;
	email: string;
	date: string;
	message: string;
}

/** The branch's own commits, oldest first; its last commit when all of its own are merges. */
async function commitsOf({ git, cwd, head, below, main }: CombineInput): Promise<Written[]> {
	const format = ["log", "-z", "--reverse", "--topo-order", "--format=%an%x00%ae%x00%aI%x00%B"];
	let output = await git.run(cwd, [...format, "--no-merges", head, ...[main, ...below].map(commit => `^${commit}`)]);
	if (output === "") output = await git.run(cwd, [...format, "-1", head]);
	const fields = output.split("\0");
	const commits: Written[] = [];
	for (let at = 0; at + 3 < fields.length; at += 4) commits.push({ name: fields[at]!, email: fields[at + 1]!, date: fields[at + 2]!, message: fields[at + 3]!.trim() });
	return commits;
}

/**
 * Programs that commit under their own name are not co-authors. Told apart by their own addresses, or by a whole name
 * that is an assistant's: a person may be called Claude, or have "cursor" in a name.
 */
const MACHINE_EMAIL = /\[bot\]|^(noreply@(anthropic\.com|openai\.com|x\.ai)|cursoragent@cursor\.com|(\d+\+)?copilot@users\.noreply\.github\.com)$/i;
const MACHINE_NAME = /\[bot\]$|^(claude( code| (opus|sonnet|haiku|fable)( [\d.]+)?)?|(openai )?codex|chatgpt|(github )?copilot|cursor agent|gemini( code assist)?|grok)$/i;

const isMachine = ({ name, email }: Pick<Written, "name" | "email">): boolean => MACHINE_EMAIL.test(email) || MACHINE_NAME.test(name.trim());

const CO_AUTHOR = /^co-authored-by:\s*([^<]*?)\s*(?:<([^<>]*)>)?\s*$/i;
const TRAILER = /^[A-Za-z][\w-]*: \S/;

/** A commit's message without the people it names as co-authors, and those people. */
function readMessage(message: string): { text: string; people: Pick<Written, "name" | "email">[] } {
	const people: Pick<Written, "name" | "email">[] = [];
	const lines = message.split("\n").filter(line => {
		const found = CO_AUTHOR.exec(line.trim());
		if (found) people.push({ name: found[1]!, email: found[2] ?? "" });
		return !found;
	});
	return { text: lines.join("\n").trim(), people };
}

/** Text whose last paragraph is only trailers, such as `Fixes: 12`, in two: Git reads them only at the very end. */
function splitTrailers(text: string): { body: string; trailers: string[] } {
	const at = text.lastIndexOf("\n\n");
	const last = at < 0 ? [] : text.slice(at + 2).split("\n");
	return last.length > 0 && last.every(line => TRAILER.test(line)) ? { body: text.slice(0, at).trimEnd(), trailers: last } : { body: text, trailers: [] };
}

/** Who the one commit is by, and what it says. */
export function squashed(commits: readonly Written[], branch: string): { author: Written; message: string } {
	const counts = new Map<string, number>();
	for (const commit of commits) counts.set(commit.email, (counts.get(commit.email) ?? 0) + 1);
	const most = Math.max(...counts.values());
	const author = commits.find(commit => counts.get(commit.email) === most)!;
	const read = commits.map(commit => readMessage(commit.message));
	const [first, ...rest] = read.map(({ text }) => text);
	const { body, trailers } = splitTrailers(first!);
	const listed = rest.map(text => `- ${text.split("\n")[0]}`).join("\n");
	const known = new Set([author.email.toLowerCase()]);
	for (const person of [...commits, ...read.flatMap(({ people }) => people)]) {
		const id = (person.email || person.name).toLowerCase();
		if (id === "" || known.has(id) || isMachine(person)) continue;
		known.add(id);
		trailers.push(`Co-authored-by: ${person.name}${person.email === "" ? "" : ` <${person.email}>`}`);
	}
	return { author, message: [body || `Land ${branch}`, listed, trailers.join("\n")].filter(part => part !== "").join("\n\n") };
}

/** One commit on `tip`, by the branch's author and committed by the repository's identity. No hook runs, nothing is signed. */
async function commit(input: CombineInput, tree: string): Promise<string> {
	const { git, cwd, branch, tip } = input;
	const { author, message } = squashed(await commitsOf(input), branch);
	const made = await git.run(cwd, ["commit-tree", "--no-gpg-sign", tree, "-p", tip], {
		input: `${message}\n`,
		environment: { GIT_AUTHOR_NAME: author.name, GIT_AUTHOR_EMAIL: author.email, GIT_AUTHOR_DATE: author.date },
	});
	return made.trim();
}

/** Nobody's: the commit is only merged with, and no branch ever holds it. */
const NOBODY = { GIT_AUTHOR_NAME: "timber", GIT_AUTHOR_EMAIL: "timber@localhost", GIT_COMMITTER_NAME: "timber", GIT_COMMITTER_EMAIL: "timber@localhost" };

/**
 * What the branch is merged with. The landing holds the branches below it as commits of its own, so for Git to
 * find where they and main last met this branch, the tip is given their heads as parents too. One of them as the
 * only merge base would count what the branch took from a newer main as its own change.
 */
async function withHistory({ git, cwd, tip, below }: CombineInput): Promise<string> {
	if (below.length === 0) return tip;
	const parents = [tip, ...below].flatMap(parent => ["-p", parent]);
	return (await git.run(cwd, ["commit-tree", "--no-gpg-sign", `${tip}^{tree}`, ...parents, "-m", "landing"], { environment: NOBODY })).trim();
}

export async function combine(input: CombineInput): Promise<Combined> {
	const { git, cwd, branch, head, tip } = input;
	const ran = await git.attempt(cwd, ["merge-tree", "--write-tree", "-z", await withHistory(input), head]);
	if (ran.code > 1) throw new Error(`git merge-tree could not merge ${branch}: ${ran.stderr.trim()}`);
	const merged = parseMerge(ran.stdout, ran.code);
	let { tree } = merged;
	let files: LandedBranch["merged"] = [];
	if (!merged.clean) {
		const decided = await decide(input, merged);
		if (!Array.isArray(decided)) return { kind: "refused", ...decided };
		tree = await writeTree(input, tree, decided);
		files = decided.map(({ path, rules, objects }) => ({ path, rules, objects }));
	}
	if (tree === (await git.run(cwd, ["rev-parse", `${tip}^{tree}`])).trim()) return { kind: "nothing" };
	return { kind: "landed", landed: { branch, commit: await commit(input, tree), merged: files } };
}
