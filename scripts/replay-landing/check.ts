// The second step of scoring (issue 1537): a result that is not byte for byte what landed must typecheck
// and pass the tests that cover it, in a checkout of the landed commit with the merge's files in it.
import type { CaseAnswer, CaseKind, CaseScore, CleanPair, KeptScore } from "./types";

export interface Written {
	path: string;
	/** Null: the file is removed. */
	text: string | null;
}

/** The checkout the checks run in. */
export interface Checker {
	/** Check out the commit, install what it needs, and write these files over it. */
	load(commit: string, files: Written[]): Promise<void>;
	/** Whether the checkout typechecks. */
	typecheck(): Promise<boolean>;
	/** The test files that cover how the checkout differs from the commit, or why that cannot be told. */
	choose(commit: string): Promise<{ files: string[] } | { why: string }>;
	/** What failed in one test file. */
	run(file: string): Promise<string[]>;
}

interface Verdict {
	result: "passed" | "failed" | "unknown";
	said: string;
}

/** More covering files than this are not run, one at a time, on a person's computer: the case stays unchecked. */
export const MOST_TESTS = 50;

const failed = (said: string): Verdict => ({ result: "failed", said });
const unknown = (said: string): Verdict => ({ result: "unknown", said });

/**
 * What fails twice with the merged files, does not without them, and fails once
 * more with them afterwards: a test that fails now and then, as one in a browser
 * does on a busy computer, would else be blamed on the merge when its one run on
 * the landed commit happens to pass.
 */
async function blamed(checker: Checker, commit: string, files: Written[], test: string): Promise<boolean> {
	const first = await checker.run(test);
	if (first.length === 0) return false;
	const again = await checker.run(test);
	const both = first.filter(name => again.includes(name));
	if (both.length === 0) return false;
	await checker.load(commit, []);
	const landed = await checker.run(test);
	await checker.load(commit, files);
	const only = both.filter(name => !landed.includes(name));
	if (only.length === 0) return false;
	const after = await checker.run(test);
	return only.some(name => after.includes(name));
}

async function typed(checker: Checker, commit: string, files: Written[]): Promise<Verdict | null> {
	await checker.load(commit, files);
	if (await checker.typecheck()) return null;
	await checker.load(commit, []);
	return await checker.typecheck() ? failed("typecheck failed") : unknown("typecheck fails on the landed commit too");
}

async function verdict(checker: Checker, commit: string, files: Written[]): Promise<Verdict> {
	const broken = await typed(checker, commit, files);
	if (broken) return broken;
	const chosen = await checker.choose(commit);
	if ("why" in chosen) return unknown(`typecheck passed; the covering tests could not be chosen: ${chosen.why}`);
	if (chosen.files.length > MOST_TESTS) return unknown(`typecheck passed; ${chosen.files.length} test files cover the change, too many to run here`);
	for (const test of chosen.files) {
		if (await blamed(checker, commit, files, test)) return failed(`typecheck passed; ${test} failed`);
	}
	if (chosen.files.length === 0) return { result: "passed", said: "typecheck passed; no test covers the change" };
	return { result: "passed", said: `typecheck and ${chosen.files.length} test files passed: ${chosen.files.join(", ")}` };
}

/** A wrong result stays wrong, and what the checks said is why it matters or not. */
function judged(score: CaseScore, { result, said }: Verdict): CaseScore {
	if (score.outcome === "wrong") return { ...score, evidence: said };
	const outcome = result === "passed" ? "right" : result === "failed" ? "wrong" : "unchecked";
	return { ...score, outcome, evidence: said };
}

/** The merge's files, as they are written over the landed commit. */
function written(score: CaseScore): Written[] {
	return score.files.flatMap(file => file.answer.ok ? [{ path: file.path, text: file.answer.text }] : []);
}

/** The first line of what was thrown, short enough for a report. */
function whyOf(error: unknown): string {
	const said = (error instanceof Error ? error.message : String(error)).trim().split("\n")[0]!.trim();
	return said.length > 300 ? `${said.slice(0, 300)}...` : said || "no reason was given";
}

export async function checkCase(checker: Checker, score: CaseScore, answer: CaseAnswer): Promise<CaseScore> {
	try {
		return judged(score, await verdict(checker, answer.commit, written(score)));
	} catch (error) {
		return judged(score, unknown(`the checks could not run: ${whyOf(error)}`));
	}
}

/** The results that need checking, equivalent ones first. */
export function toCheck<T extends KeptScore>(scores: T[]): T[] {
	const open = scores.filter(score => !score.exact && score.outcome !== "refused");
	return [...open.filter(score => score.outcome !== "wrong"), ...open.filter(score => score.outcome === "wrong")];
}

async function typechecks(checker: Checker, commit: string): Promise<boolean> {
	await checker.load(commit, []);
	return checker.typecheck();
}

/** The pairs that merge cleanly and typecheck alone, though not together. */
export async function failTogether(checker: Checker, pairs: CleanPair[]): Promise<{ id: string; kind: CaseKind }[]> {
	const found: { id: string; kind: CaseKind }[] = [];
	for (const { id, kind, merged, ours, theirs } of pairs) {
		// A pair whose commit cannot be set up tells nothing.
		const together = await typechecks(checker, merged)
			.then(async fine => !fine && await typechecks(checker, ours) && await typechecks(checker, theirs))
			.catch(() => false);
		if (together) found.push({ id, kind });
	}
	return found;
}
