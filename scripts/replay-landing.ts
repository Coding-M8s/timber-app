// Replay the conflicts that really happened here and score a merge over them (issue 1537).
//   bun scripts/replay-landing.ts [--merge <module>] [--check] [--salt-file <path> [--held-out]]
//     [--main <ref>] [--cache <folder>] [--out <folder>] [--rebuild]
// The salt is read from a file, so that it never shows in a list of processes.
// Exit 0 when it scored, whatever the score; 2 for bad arguments.
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { MergeAnswer } from "../src/shared/landing";
import type { LoadOptions } from "./replay-landing/build";
import { type Checker, checkCase, failTogether, toCheck } from "./replay-landing/check";
import { checkoutChecker } from "./replay-landing/checkout";
import { type Excerpt, excerpt } from "./replay-landing/excerpt";
import { startMerge } from "./replay-landing/merge";
import { page } from "./replay-landing/page";
import { redactAll, redactor } from "./replay-landing/redact";
import { type Excerpts, GIT_NOTE, goalLine, type Report, reportCase, summary } from "./replay-landing/report";
import { scoreCase, totalsOf } from "./replay-landing/score";
import type { CaseKind, Cases, CaseScore, CleanPair, KeptScore } from "./replay-landing/types";

const GIT_MERGE = join(import.meta.dir, "replay-landing/git-merge.ts");
/** Past this much code the page shows no more of it. */
const MOST_CODE = 12_000_000;

const OPTIONS = {
	merge: { type: "string", default: GIT_MERGE },
	"salt-file": { type: "string" },
	"held-out": { type: "boolean", default: false },
	check: { type: "boolean", default: false },
	main: { type: "string", default: "origin/main" },
	cache: { type: "string" },
	out: { type: "string" },
	rebuild: { type: "boolean", default: false },
} as const;

export interface Deps {
	repository: string;
	loadCases(options: LoadOptions): Promise<Cases>;
	isHeldOut(id: string, salt: string): boolean;
	print(line: string): void;
	checker?(clone: string, dir: string): Checker;
}

interface Arguments {
	merge: string;
	salt: string | undefined;
	heldOut: boolean;
	check: boolean;
	main: string;
	cache: string;
	out: string;
	rebuild: boolean;
}

/** The path with its links followed, as far as it exists. */
function real(path: string): string {
	try {
		return realpathSync(path);
	} catch {
		const up = dirname(path);
		return up === path ? path : join(real(up), basename(path));
	}
}

const inside = (folder: string, path: string): boolean => !relative(real(folder), real(path)).startsWith("..");

const defaultCache = (): string => join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "timber-replay-landing");

/** What is wrong with where the files would go: a cache holds every answer, so never where a merge is written. */
function folders(repository: string, cache: string, out: string): string | null {
	if (inside(repository, cache)) return "--cache must be outside the repository";
	const artifacts = inside(join(repository, "artifacts"), out);
	return inside(repository, out) && !artifacts ? "--out must be outside the repository, or in its artifacts/" : null;
}

/** The salt in a file, without the end of its line; an error's words never hold it. */
function readSalt(path: string): { salt: string } | { wrong: string } {
	try {
		const salt = readFileSync(path, "utf8").replace(/\r?\n$/, "");
		return salt === "" ? { wrong: "--salt-file names an empty file" } : { salt };
	} catch {
		return { wrong: "--salt-file cannot be read" };
	}
}

/** What was asked for, or what is wrong with it. */
function parse(args: string[], repository: string): Arguments | string {
	let values;
	try {
		({ values } = parseArgs({ args, options: OPTIONS }));
	} catch (error) {
		return (error as Error).message;
	}
	const file = values["salt-file"];
	if (values["held-out"] && file === undefined) return "--held-out needs --salt-file";
	const read = file === undefined ? { salt: undefined } : readSalt(file);
	if ("wrong" in read) return read.wrong;
	const cache = resolve(values.cache ?? defaultCache());
	const out = resolve(values.out ?? join(cache, "out"));
	const misplaced = folders(repository, cache, out);
	if (misplaced !== null) return misplaced;
	return { merge: values.merge, salt: read.salt, heldOut: values["held-out"], check: values.check, main: values.main, cache, out, rebuild: values.rebuild };
}

interface Selected {
	inputs: Cases["inputs"];
	pairs: CleanPair[];
	/** How many cases are held out; null without a salt. */
	heldOut: number | null;
}

/** Without a salt every case; with one, those held out or those not. */
function select(cases: Cases, args: Arguments, isHeldOut: Deps["isHeldOut"]): Selected {
	const { salt } = args;
	if (salt === undefined) return { inputs: cases.inputs, pairs: cases.cleanPairs, heldOut: null };
	const wanted = ({ id }: { id: string }) => isHeldOut(id, salt) === args.heldOut;
	return { inputs: cases.inputs.filter(wanted), pairs: cases.cleanPairs.filter(wanted), heldOut: cases.inputs.filter(input => isHeldOut(input.id, salt)).length };
}

/**
 * A copy of plain data with strings of its own. A string cut from a text keeps the whole text in memory, so
 * whatever is kept of a case while others are read goes through this.
 */
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const kept = ({ files, ...score }: CaseScore): KeptScore => fresh({ ...score, files: files.map(({ answer: _, ...file }) => file) });

interface Scored {
	scores: KeptScore[];
	/** The merge's answers for a case's files, in their order, read from where they were put. */
	answersOf(id: string): MergeAnswer[];
}

/** Scores one case at a time; the merge's answers go to files in `folder`, named by the case's place. */
async function score(cases: Cases, inputs: Cases["inputs"], module: string, folder: string): Promise<Scored> {
	const merger = startMerge(module);
	const files = new Map<string, string>();
	try {
		const scores: KeptScore[] = [];
		for (const [at, { id }] of inputs.entries()) {
			const input = cases.input(id);
			const answers: MergeAnswer[] = [];
			for (const file of input.files) answers.push(await merger.merge(file));
			files.set(id, join(folder, `${at}.json`));
			writeFileSync(files.get(id)!, JSON.stringify(answers));
			scores.push(kept(scoreCase(input, cases.answer(id), answers)));
		}
		return { scores, answersOf: id => JSON.parse(readFileSync(files.get(id)!, "utf8")) as MergeAnswer[] };
	} finally {
		merger.close();
	}
}

interface Checked {
	scores: KeptScore[];
	failTogether: { id: string; kind: CaseKind }[];
}

async function check(cases: Cases, selected: Selected, scored: Scored, args: Arguments, deps: Deps): Promise<Checked> {
	const checker = (deps.checker ?? checkoutChecker)(cases.clone, join(args.cache, "checkout"));
	const open = toCheck(scored.scores);
	const done = new Map<string, KeptScore>();
	for (const [index, each] of open.entries()) {
		// A held-out case is counted, never named.
		deps.print(`Checking ${index + 1} of ${open.length}${args.heldOut ? "" : `: ${each.id}`}`);
		const answers = scored.answersOf(each.id);
		const whole: CaseScore = { ...each, files: each.files.map((file, at) => ({ ...file, answer: answers[at]! })) };
		done.set(each.id, kept(await checkCase(checker, whole, cases.answer(each.id))));
	}
	deps.print(`Typechecking ${selected.pairs.length} clean merges`);
	return { scores: scored.scores.map(each => done.get(each.id) ?? each), failTogether: await failTogether(checker, selected.pairs) };
}

/** The excerpts of one case's files, and how much code they hold. */
function excerptsOf(cases: Cases, { id }: KeptScore, answers: MergeAnswer[], redact: (text: string) => string, size: number) {
	const landed = new Map(cases.answer(id).files.map(file => [file.path, file.text]));
	const found = cases.input(id).files.map((file, index): Excerpt | null => {
		if (size > MOST_CODE) return null;
		const answer = answers[index]!;
		const shown = fresh(redactAll(excerpt({ ...file, answer: answer.ok ? answer.text : undefined, landed: landed.get(file.path)! }), redact));
		size += JSON.stringify(shown).length;
		return shown;
	});
	return { found, size };
}

function excerpts(cases: Cases, scores: KeptScore[], answersOf: Scored["answersOf"], redact: (text: string) => string): Excerpts {
	const found: Excerpts = new Map();
	let size = 0;
	// What is wrong is shown first, so it is the last to lose its code.
	for (const one of [...scores].sort((a, b) => Number(b.outcome === "wrong") - Number(a.outcome === "wrong"))) {
		// Past the most code, a case need not be read.
		if (size > MOST_CODE) {
			found.set(one.id, one.files.map(() => null));
			continue;
		}
		const shown = excerptsOf(cases, one, answersOf(one.id), redact, size);
		found.set(one.id, shown.found);
		size = shown.size;
	}
	return found;
}

function reportOf(cases: Cases, selected: Selected, checked: Checked, args: Arguments): Report {
	const totals = totalsOf(checked.scores);
	const together = args.check ? checked.failTogether : null;
	const named = args.heldOut ? null : { left: cases.left, failTogether: together, cases: checked.scores.map(reportCase) };
	return {
		scored: args.salt === undefined ? "all" : args.heldOut ? "held out" : "open",
		totals,
		heldOut: selected.heldOut,
		goal: goalLine(totals),
		note: args.merge === GIT_MERGE ? GIT_NOTE : null,
		failingTogether: together?.length ?? null,
		named,
	};
}

/** Write the JSON, the page, and with a salt the list of the open cases; answers their paths. */
function write(cases: Cases, selected: Selected, scored: Scored, report: Report, args: Arguments): string[] {
	const redact = redactor(cases.people);
	const clean = redactAll(report, redact);
	mkdirSync(args.out, { recursive: true });
	const files: [string, string][] = [
		["report.json", `${JSON.stringify(clean, null, "\t")}\n`],
		["index.html", page(clean, args.heldOut ? new Map() : excerpts(cases, scored.scores, scored.answersOf, redact))],
	];
	if (args.salt !== undefined && !args.heldOut) files.push(["open-cases.json", `${JSON.stringify(selected.inputs.map(input => input.id), null, "\t")}\n`]);
	return files.map(([name, text]) => {
		writeFileSync(join(args.out, name), text);
		return join(args.out, name);
	});
}

/** Scores, checks and writes, with the merge's answers in a folder of the cache that is gone afterwards. */
async function scoreAndWrite(cases: Cases, selected: Selected, args: Arguments, deps: Deps): Promise<void> {
	mkdirSync(args.cache, { recursive: true });
	const folder = mkdtempSync(join(args.cache, "answers-"));
	try {
		const scored = await score(cases, selected.inputs, args.merge, folder);
		const checked = args.check ? await check(cases, selected, scored, args, deps) : { scores: scored.scores, failTogether: [] };
		const report = reportOf(cases, selected, checked, args);
		const paths = write(cases, selected, { ...scored, scores: checked.scores }, report, args);
		for (const line of [...summary(report), ...paths]) deps.print(line);
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

async function replay(args: Arguments, deps: Deps): Promise<void> {
	// With a salt, what the builder says may name a held-out case.
	const log = args.salt === undefined ? deps.print : () => {};
	const cases = await deps.loadCases({ repository: deps.repository, main: args.main, cache: args.cache, rebuild: args.rebuild, log });
	await scoreAndWrite(cases, select(cases, args, deps.isHeldOut), args, deps);
}

export async function main(argv: string[], deps: Deps): Promise<number> {
	const args = parse(argv, deps.repository);
	if (typeof args === "string") {
		deps.print(args);
		return 2;
	}
	try {
		await replay(args, deps);
		return 0;
	} catch (error) {
		// An error's words may name a held-out case.
		if (!args.heldOut) throw error;
		deps.print("The replay failed on the held-out cases.");
		return 1;
	}
}

if (import.meta.main) {
	const { loadCases } = await import("./replay-landing/build");
	const { isHeldOut } = await import("./replay-landing/held-out");
	const repository = resolve(import.meta.dir, "..");
	process.exitCode = await main(process.argv.slice(2), { repository, loadCases, isHeldOut, print: line => console.log(line) });
}
