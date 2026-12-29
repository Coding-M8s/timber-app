// What the replay writes (issue 1537): the JSON, and what the page shows. Pure.
import type { Excerpt } from "./excerpt";
import { GOAL_PERCENT, type Totals } from "./score";
import type { CaseKind, CaseScore, Cases, KeptScore } from "./types";

export interface ReportFile {
	path: string;
	outcome: CaseScore["files"][number]["outcome"];
	reason?: string;
	mark?: "own headings";
	rules: string[];
}

export interface ReportCase extends Omit<CaseScore, "files"> {
	files: ReportFile[];
}

/** The parts that name cases. A run on the held-out cases has none of them. */
export interface Named {
	left: Cases["left"];
	/** Null: they were not collected. */
	failTogether: { id: string; kind: CaseKind }[] | null;
	cases: ReportCase[];
}

export interface Report {
	/** Which cases were scored. */
	scored: "all" | "open" | "held out";
	totals: Totals;
	/** How many cases are held out from this score; null when none are. */
	heldOut: number | null;
	goal: string;
	note: string | null;
	/** How many clean pairs typecheck alone but not together; null when not checked. */
	failingTogether: number | null;
	named: Named | null;
}

export const GIT_NOTE = "Every case was chosen because git conflicts in it, so plain git merge can be expected to get none right.";

export function reportCase({ files, ...score }: KeptScore): ReportCase {
	return { ...score, files: files.map(({ path, outcome, reason, mark, rules }) => ({ path, outcome, rules, ...(reason === undefined ? {} : { reason }), ...(mark === undefined ? {} : { mark }) })) };
}

export function goalLine({ percentRight, goalMet, cases }: Totals): string {
	return `Goal (right at least ${GOAL_PERCENT}% of all cases, wrong 0): ${goalMet ? "met" : "not met"}. Right ${percentRight.toFixed(1)}%, wrong ${cases.all.wrong}.`;
}

/** The totals as the terminal shows them. */
export function summary(report: Report): string[] {
	const { all } = report.totals.cases;
	const files = report.totals.files.all;
	return [
		`${all.all} cases (${report.scored}): ${all.right} right (${all.exact} exact, ${all.equivalent} equivalent), ${all.unchecked} unchecked, ${all.wrong} wrong, ${all.refused} refused.`,
		`${files.all} files: ${files.exact} exact, ${files.equivalent} equivalent, ${files.wrong} wrong, ${files.refused} refused.`,
		`${all.ownHeadings} wrong cases (${files.ownHeadings} files) differ only in "own headings": text stands under the heading its own side gave it, and landed under another.`,
		report.goal,
		...(report.heldOut === null ? [] : [`${report.heldOut} cases are held out${report.scored === "held out" ? " and were scored" : " and were not scored"}.`]),
		...(report.failingTogether === null ? [] : [`${report.failingTogether} pairs merge cleanly but fail typecheck together.`]),
		...(report.note === null ? [] : [report.note]),
	];
}

/** The excerpts of each case's files, in the order of its files; null when the page leaves them out to stay small. */
export type Excerpts = Map<string, (Excerpt | null)[]>;
