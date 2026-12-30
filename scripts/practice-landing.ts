// Conflicts of other projects to learn the merge by structure from (issue 1550), and their score.
//   bun scripts/practice-landing.ts mine <name> <url> [--most <cases>] [--cache <folder>]
//   bun scripts/practice-landing.ts score <folder>... [--part learn|aside|all] [--merge <module>] [--out <folder>]
// `mine` clones a public repository bare and reads only its Git objects: nothing of it is installed or run.
// `score` reads folders of cases, each with inputs/ and answers/. Of the part kept aside it prints totals only.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import type { MergeAnswer } from "../src/shared/landing";
import { git } from "./replay-landing/git";
import { startMerge } from "./replay-landing/merge";
import { isAside, practiceSet } from "./replay-landing/practice-set";
import { scoreCase, totalsOf } from "./replay-landing/score";
import { caseWriter, readCases } from "./replay-landing/store";
import type { CaseAnswer, CaseInput, KeptScore } from "./replay-landing/types";

const STRUCTURE = join(import.meta.dir, "../src/shared/structural-merge.ts");
const SIDES = ["base", "ours", "theirs"] as const;

export type Part = "learn" | "aside" | "all";

export const inPart = (id: string, part: Part): boolean => part === "all" || isAside(id) === (part === "aside");

interface Folder {
	ids: string[];
	input(id: string): CaseInput;
	answer(id: string): CaseAnswer;
}

function filesUnder(folder: string): string[] {
	if (!existsSync(folder)) return [];
	return readdirSync(folder, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile()).map(entry => relative(folder, join(entry.parentPath, entry.name)).split(sep).join("/"));
}

const textAt = (path: string): string | null => (existsSync(path) ? readFileSync(path, "utf8") : null);

/** A folder of cases without an index: a file that is not there is missing on that side. Paths are told with "/" on every system. */
function plainFolder(folder: string): Folder {
	const inputs = join(folder, "inputs");
	const pathsOf = (id: string) => [...new Set(SIDES.flatMap(side => filesUnder(join(inputs, id, side))))].sort();
	return {
		ids: readdirSync(inputs, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).sort(),
		input: id => ({
			id, kind: id.startsWith("pull-") ? "pull" : "main",
			files: pathsOf(id).map(path => ({ path, base: textAt(join(inputs, id, "base", path)), ours: textAt(join(inputs, id, "ours", path)), theirs: textAt(join(inputs, id, "theirs", path)) })),
		}),
		answer: id => ({ id, commit: "", ci: "unknown", files: pathsOf(id).map(path => ({ path, text: textAt(join(folder, "answers", id, path)) })) }),
	};
}

export function readFolder(folder: string): Folder {
	const cases = existsSync(join(folder, "inputs", "inputs.json")) ? readCases(folder, "") : null;
	return cases ? { ids: cases.inputs.map(each => each.id), input: cases.input, answer: cases.answer } : plainFolder(folder);
}

async function mine(name: string, url: string, most: number, cache: string): Promise<string[]> {
	const clone = join(cache, "repos", `${name}.git`);
	mkdirSync(dirname(clone), { recursive: true });
	if (!existsSync(clone)) await git(cache, ["clone", "--bare", "--quiet", "--no-tags", "--single-branch", url, clone]);
	const to = join(cache, "sets", name);
	const writer = caseWriter(`${to}.tmp-${process.pid}`);
	try {
		const left = await practiceSet(clone, "HEAD", most, writer);
		const cases = writer.count("pull");
		writer.finish(to, { main: (await git(clone, ["rev-parse", "HEAD"])).trim(), cleanPairs: [], left, people: [] }, () => "unknown");
		return [`${name}: ${cases} cases`, ...left.map(each => `  left out, ${each.reason}: ${each.count}`)];
	} catch (error) {
		writer.discard();
		throw error;
	}
}

interface Scored {
	scores: KeptScore[];
	/** By folder and case: what the merge answered, for the parts a person may read. */
	answers: { folder: string; id: string; answers: MergeAnswer[] }[];
}

async function scoreFolders(folders: string[], part: Part, module: string): Promise<Scored> {
	const merger = startMerge(module);
	const scored: Scored = { scores: [], answers: [] };
	try {
		for (const folder of folders) {
			const cases = readFolder(folder);
			for (const id of cases.ids.filter(each => inPart(each, part))) {
				const input = cases.input(id);
				const answers: MergeAnswer[] = [];
				for (const file of input.files) answers.push(await merger.merge(file));
				const { files, ...score } = scoreCase(input, cases.answer(id), answers);
				scored.scores.push({ ...score, files: files.map(({ answer: _, ...file }) => file) });
				if (part !== "aside") scored.answers.push({ folder, id, answers });
			}
		}
		return scored;
	} finally {
		merger.close();
	}
}

export function totalLine(scores: KeptScore[]): string {
	const { all } = totalsOf(scores).cases;
	const percent = (count: number) => (all.all === 0 ? "0.0" : ((100 * count) / all.all).toFixed(1));
	return `${all.all} cases: ${all.right} exactly as landed (${percent(all.right)}%), ${all.unchecked} the same but for order or formatting (${percent(all.unchecked)}%), ${all.wrong} different, ${all.refused} refused`;
}

/** The details a person may read: each case's outcome, and each merged text beside its folder's name. */
function writeDetails(out: string, { scores, answers }: Scored): void {
	rmSync(out, { recursive: true, force: true });
	mkdirSync(out, { recursive: true });
	writeFileSync(join(out, "scores.json"), JSON.stringify(scores.map((score, at) => ({ folder: answers[at]!.folder, ...score })), null, 1));
	for (const [at, { id, answers: texts }] of answers.entries()) {
		for (const [index, answer] of texts.entries()) {
			if (!answer.ok || answer.text === null || scores[at]!.files[index]!.outcome === "exact") continue;
			const path = join(out, "merged", id, scores[at]!.files[index]!.path);
			mkdirSync(dirname(path), { recursive: true });
			writeFileSync(path, answer.text);
		}
	}
}

const OPTIONS = {
	most: { type: "string", default: "150" },
	cache: { type: "string", default: join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "timber-landing-practice") },
	part: { type: "string", default: "learn" },
	merge: { type: "string", default: STRUCTURE },
	out: { type: "string" },
} as const;

const USAGE = "Usage: bun scripts/practice-landing.ts mine <name> <url> | score <folder>... [--part learn|aside|all]";

async function score(folders: string[], part: Part, module: string, out: string | undefined, say: Say): Promise<number> {
	const scored = await scoreFolders(folders.map(folder => resolve(folder)), part, module);
	say(totalLine(scored.scores));
	// What is kept aside is a score only: its cases are not written out.
	if (out !== undefined && part !== "aside") writeDetails(resolve(out), scored);
	return 0;
}

type Say = (line: string) => void;

const isPart = (part: string): part is Part => part === "learn" || part === "aside" || part === "all";

/** Runs the command, says its lines, and answers the exit code. */
export async function main(args: string[], say: Say = console.log): Promise<number> {
	const { values, positionals } = parseArgs({ args, options: OPTIONS, allowPositionals: true });
	const [command, ...rest] = positionals;
	if (command === "mine" && rest.length === 2 && /^[\w.-]+$/.test(rest[0]!)) {
		for (const line of await mine(rest[0]!, rest[1]!, Number(values.most), resolve(values.cache))) say(line);
		return 0;
	}
	if (command === "score" && rest.length > 0 && isPart(values.part)) return score(rest, values.part, values.merge, values.out, say);
	say(USAGE);
	return 2;
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
