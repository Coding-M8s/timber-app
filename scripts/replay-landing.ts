// Replay the conflicts that really happened here and score a merge over them (issue 1537).
//   bun scripts/replay-landing.ts [--merge <module>] [--check] [--salt <text> [--held-out]]
//     [--main <ref>] [--cache <folder>] [--out <folder>] [--rebuild]
// Exit 0 when it scored, whatever the score; 2 for bad arguments.
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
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
import type { CaseInput, CaseKind, Cases, CaseScore, CleanPair } from "./replay-landing/types";

const GIT_MERGE = join(import.meta.dir, "replay-landing/git-merge.ts");
/** Past this much code the page shows no more of it. */
const MOST_CODE = 12_000_000;

const OPTIONS = {
	merge: { type: "string", default: GIT_MERGE },
	salt: { type: "string" },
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

/** What was asked for, or what is wrong with it. */
function parse(args: string[], repository: string): Arguments | string {
	let values;
	try {
		({ values } = parseArgs({ args, options: OPTIONS }));
	} catch (error) {
		return (error as Error).message;
	}
	const salted = values.salt === "" ? "--salt needs a text" : values["held-out"] && !values.salt ? "--held-out needs --salt" : null;
	if (salted !== null) return salted;
	const cache = resolve(values.cache ?? defaultCache());
	const out = resolve(values.out ?? join(cache, "out"));
	const misplaced = folders(repository, cache, out);
	if (misplaced !== null) return misplaced;
	return { merge: values.merge, salt: values.salt, heldOut: values["held-out"], check: values.check, main: values.main, cache, out, rebuild: values.rebuild };
}

interface Selected {
	inputs: CaseInput[];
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

async function score(cases: Cases, inputs: CaseInput[], module: string): Promise<CaseScore[]> {
	const merger = startMerge(module);
	try {
		const scores: CaseScore[] = [];
		for (const input of inputs) {
			const answers: MergeAnswer[] = [];
			for (const file of input.files) answers.push(await merger.merge(file));
			scores.push(scoreCase(input, cases.answers.get(input.id)!, answers));
		}
		return scores;
	} finally {
		merger.close();
	}
}

interface Checked {
	scores: CaseScore[];
	failTogether: { id: string; kind: CaseKind }[];
}

async function check(cases: Cases, selected: Selected, scores: CaseScore[], args: Arguments, deps: Deps): Promise<Checked> {
	const checker = (deps.checker ?? checkoutChecker)(cases.clone, join(args.cache, "checkout"));
	const open = toCheck(scores);
	const done = new Map<string, CaseScore>();
	for (const [index, each] of open.entries()) {
		// A held-out case is counted, never named.
		deps.print(`Checking ${index + 1} of ${open.length}${args.heldOut ? "" : `: ${each.id}`}`);
		done.set(each.id, await checkCase(checker, each, cases.answers.get(each.id)!));
	}
	deps.print(`Typechecking ${selected.pairs.length} clean merges`);
	return { scores: scores.map(each => done.get(each.id) ?? each), failTogether: await failTogether(checker, selected.pairs) };
}

function excerpts(cases: Cases, scores: CaseScore[], redact: (text: string) => string): Excerpts {
	const inputs = new Map(cases.inputs.map(input => [input.id, input]));
	const found: Excerpts = new Map();
	let size = 0;
	// What is wrong is shown first, so it is the last to lose its code.
	for (const one of [...scores].sort((a, b) => Number(b.outcome === "wrong") - Number(a.outcome === "wrong"))) {
		const landed = new Map(cases.answers.get(one.id)!.files.map(file => [file.path, file.text]));
		found.set(one.id, one.files.map((file, index): Excerpt | null => {
			if (size > MOST_CODE) return null;
			const shown = redactAll(excerpt({ ...inputs.get(one.id)!.files[index]!, answer: file.answer.ok ? file.answer.text : undefined, landed: landed.get(file.path)! }), redact);
			size += JSON.stringify(shown).length;
			return shown;
		}));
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
function write(cases: Cases, selected: Selected, scores: CaseScore[], report: Report, args: Arguments): string[] {
	const redact = redactor(cases.people);
	const clean = redactAll(report, redact);
	mkdirSync(args.out, { recursive: true });
	const files: [string, string][] = [
		["report.json", `${JSON.stringify(clean, null, "\t")}\n`],
		["index.html", page(clean, args.heldOut ? new Map() : excerpts(cases, scores, redact))],
	];
	if (args.salt !== undefined && !args.heldOut) files.push(["open-cases.json", `${JSON.stringify(selected.inputs.map(input => input.id), null, "\t")}\n`]);
	return files.map(([name, text]) => {
		writeFileSync(join(args.out, name), text);
		return join(args.out, name);
	});
}

async function replay(args: Arguments, deps: Deps): Promise<void> {
	// With a salt, what the builder says may name a held-out case.
	const log = args.salt === undefined ? deps.print : () => {};
	const cases = await deps.loadCases({ repository: deps.repository, main: args.main, cache: args.cache, rebuild: args.rebuild, log });
	const selected = select(cases, args, deps.isHeldOut);
	const scores = await score(cases, selected.inputs, args.merge);
	const checked = args.check ? await check(cases, selected, scores, args, deps) : { scores, failTogether: [] };
	const report = reportOf(cases, selected, checked, args);
	const paths = write(cases, selected, checked.scores, report, args);
	for (const line of [...summary(report), ...paths]) deps.print(line);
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
