// How a case came out, and what the cases add up to (issue 1537). Pure.
import type { MergeAnswer } from "../../src/shared/landing";
import { compareFile } from "./compare";
import type { CaseAnswer, CaseInput, CaseKind, CaseOutcome, CaseScore, FileOutcome, FileScore, KeptScore } from "./types";

export const NOT_CHECKED = "not checked: run with --check";

function scoreFile(input: CaseInput["files"][number], answer: MergeAnswer, landed: string | null): FileScore {
	const { path } = input;
	if (!answer.ok) return { path, outcome: "refused", reason: answer.reason, rules: [], answer };
	return { path, ...compareFile(input, answer.text, landed), rules: answer.rules, answer };
}

function outcomeOf(files: FileScore[]): CaseOutcome {
	const has = (outcome: FileOutcome) => files.some(file => file.outcome === outcome);
	if (has("refused")) return "refused";
	if (has("wrong")) return "wrong";
	return has("equivalent") ? "unchecked" : "right";
}

function evidenceOf(outcome: CaseOutcome, answer: CaseAnswer): string {
	if (outcome === "right") return `CI of the landed commit ${answer.commit.slice(0, 9)}: ${answer.ci}`;
	return outcome === "unchecked" ? NOT_CHECKED : "";
}

/** `answers` are the merge's, one for each of the case's files and in their order. */
export function scoreCase(input: CaseInput, answer: CaseAnswer, answers: MergeAnswer[]): CaseScore {
	const landed = new Map(answer.files.map(file => [file.path, file.text]));
	const files = input.files.map((file, index) => {
		const text = landed.get(file.path);
		if (text === undefined) throw new Error(`Case ${input.id} has no landed text for a file`);
		return scoreFile(file, answers[index]!, text);
	});
	const outcome = outcomeOf(files);
	return { id: input.id, kind: input.kind, outcome, exact: files.every(file => file.outcome === "exact"), files, evidence: evidenceOf(outcome, answer) };
}

export interface Tally {
	all: number;
	right: number;
	exact: number;
	equivalent: number;
	unchecked: number;
	wrong: number;
	refused: number;
	/** Of the wrong ones, those with nothing wrong but files marked "own headings". */
	ownHeadings: number;
}

export interface Totals {
	cases: Record<CaseKind | "all", Tally>;
	/** The same for files, since a wrong file can hide in a refused case. An equivalent file counts as equivalent, checked or not. */
	files: Record<CaseKind | "all", Tally>;
	/** Cases right out of all cases, in percent. */
	percentRight: number;
	goalMet: boolean;
}

/** The goal: at least this share of all cases right, and none wrong. */
export const GOAL_PERCENT = 90;

const empty = (): Tally => ({ all: 0, right: 0, exact: 0, equivalent: 0, unchecked: 0, wrong: 0, refused: 0, ownHeadings: 0 });

function countCase(tally: Tally, score: KeptScore): void {
	tally.all++;
	tally[score.outcome]++;
	if (score.outcome === "right") tally[score.exact ? "exact" : "equivalent"]++;
	if (score.outcome === "wrong" && score.files.every(file => file.outcome !== "wrong" || file.mark)) tally.ownHeadings++;
}

function countFile(tally: Tally, file: KeptScore["files"][number]): void {
	tally.all++;
	tally[file.outcome]++;
	if (file.mark) tally.ownHeadings++;
}

export function totalsOf(scores: KeptScore[]): Totals {
	const cases = { all: empty(), main: empty(), pull: empty() };
	const files = { all: empty(), main: empty(), pull: empty() };
	for (const score of scores) {
		for (const key of ["all", score.kind] as const) {
			countCase(cases[key], score);
			for (const file of score.files) countFile(files[key], file);
		}
	}
	const percentRight = cases.all.all === 0 ? 0 : (100 * cases.all.right) / cases.all.all;
	return { cases, files, percentRight, goalMet: percentRight >= GOAL_PERCENT && cases.all.wrong === 0 };
}
