import { taskKey, taskName } from "../shared/dispatch";
import type { FirstChecks } from "../shared/pull-request-history";
import type { ScorecardEntry } from "../shared/scorecard";

/**
 * How the scorecard counts (issue 1248), and its words. Pure. A row is one
 * agent, model, and effort level. Issues are distinct tasks in the row; the
 * other numbers are over its merged pull requests, each over only those that
 * say, so what is not known is never counted as zero.
 */
export const SCORECARD_PERIODS = [
	{ id: "week", days: 7, label: "Last 7 days" },
	{ id: "month", days: 30, label: "Last 30 days" },
	{ id: "quarter", days: 90, label: "Last 90 days" },
	{ id: "all", days: null, label: "All time" },
] as const;

export type ScorecardPeriod = typeof SCORECARD_PERIODS[number]["id"];

/** Fewer issues or pull requests than this are too few to compare. */
export const SCORECARD_FEW = 5;

export const SCORECARD_TEXT = {
	button: "Scorecard",
	heading: "Scorecard",
	back: "Back to the board",
	period: "Merged in",
	loading: "Reading the scorecard\u2026",
	unreadable: "The scorecard could not be read.",
	empty: "No merged pull request of a dispatched worker in this period.",
	columns: { agent: "Agent", model: "Model", effort: "Effort", issues: "Issues", rounds: "Review loop rounds", checks: "Checks passed first time", merge: "Time to merge" },
	unknown: "Not known",
	noChecks: "No checks",
	ownModel: "Agent's default",
	ownEffort: "Agent's default",
	fewIssues: "Too few issues to compare",
	few: "too few",
	pulls: "Pull requests",
	notes: [
		"Only merged pull requests of workers Dispatch made are counted. One closed without merging is left out, so an agent whose work is often thrown away can look better than it is.",
		"Issues are distinct tasks in a row. The other numbers are over its pull requests; time to merge is the middle one, from opened to merged.",
		"A task several agents worked on counts for the agent that had it last, or the one picked in a race. A task with pull requests from two agents is in both rows.",
		"A check run again on the same commit replaces its first result, so one that passed on a rerun counts as passed.",
	],
	local: "Kept on this computer. Not sent anywhere or used to train a model.",
	clear: "Clear record",
	confirmClear: "Clear what has merged so far? This cannot be undone. Open pull requests are counted when they merge.",
	confirm: "Clear",
	cancel: "Cancel",
} as const;

export interface ScorecardPull {
	url: string;
	label: string;
	task: string;
	rounds: string;
	checks: string;
	merge: string;
}

export interface ScorecardCell {
	text: string;
	/** Over fewer than enough to compare. */
	few: boolean;
}

export interface ScorecardRow {
	key: string;
	agent: string;
	model: string;
	effort: string;
	issues: number;
	few: boolean;
	/** How many of its issues more than one agent worked on. */
	several: number;
	rounds: ScorecardCell;
	checks: ScorecardCell;
	merge: ScorecardCell;
	pulls: ScorecardPull[];
}

export interface ScorecardTable {
	rows: ScorecardRow[];
	/** Merged pull requests left out of a period because when they merged is not known. */
	undated: number;
}

const agentName = ({ agent, workflow }: ScorecardEntry) => agent ?? (workflow === null ? SCORECARD_TEXT.unknown : `The ${workflow} workflow's agent`);

const mergedAt = ({ merged, seen }: ScorecardEntry): number | null => {
	const at = merged ?? seen;
	return at === undefined ? null : Date.parse(at);
};

/** How long, to the largest unit that says it. */
export function describeDuration(milliseconds: number): string {
	const minutes = Math.round(milliseconds / 60_000);
	if (minutes < 60) return `${Math.max(minutes, 1)} min`;
	const hours = milliseconds / 3_600_000;
	if (hours < 48) return `${Math.round(hours * 10) / 10} h`;
	return `${Math.round(hours / 2.4) / 10} days`;
}

const timeToMerge = ({ opened, merged }: ScorecardEntry): number | null =>
	opened === undefined || merged === undefined ? null : Math.max(Date.parse(merged) - Date.parse(opened), 0);

function median(values: readonly number[]): number {
	const sorted = [...values].sort((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

/** A number with how many it is over, or that none says. */
function cell(count: number, text: () => string): ScorecardCell {
	return count === 0 ? { text: SCORECARD_TEXT.unknown, few: false } : { text: text(), few: count < SCORECARD_FEW };
}

function roundsCell(entries: readonly ScorecardEntry[]): ScorecardCell {
	const rounds = entries.flatMap(entry => entry.rounds ?? []);
	return cell(rounds.length, () => `${Math.round(rounds.reduce((sum, each) => sum + each, 0) / rounds.length * 10) / 10} (over ${rounds.length})`);
}

/** Only a result counts: no checks, checks that still run, and not known are none. */
function checksCell(entries: readonly ScorecardEntry[]): ScorecardCell {
	const results = entries.flatMap(entry => entry.firstChecks === "passing" || entry.firstChecks === "failing" ? [entry.firstChecks] : []);
	const passed = results.filter(result => result === "passing").length;
	return cell(results.length, () => `${Math.round(passed / results.length * 100)}% (${passed} of ${results.length})`);
}

function mergeCell(entries: readonly ScorecardEntry[]): ScorecardCell {
	const times = entries.flatMap(entry => timeToMerge(entry) ?? []);
	return cell(times.length, () => `${describeDuration(median(times))} (over ${times.length})`);
}

const CHECK_WORDS: Readonly<Record<FirstChecks, string>> = { passing: "Passed", failing: "Failed", pending: "Still running", none: SCORECARD_TEXT.noChecks };

function pullLine(entry: ScorecardEntry): ScorecardPull {
	const time = timeToMerge(entry);
	return {
		url: entry.url,
		label: `#${entry.number}`,
		task: taskName(entry.task),
		rounds: entry.rounds === undefined ? SCORECARD_TEXT.unknown : counted(entry.rounds, "round"),
		checks: entry.firstChecks === undefined ? SCORECARD_TEXT.unknown : CHECK_WORDS[entry.firstChecks],
		merge: time === null ? SCORECARD_TEXT.unknown : describeDuration(time),
	};
}

function row(key: string, entries: readonly ScorecardEntry[]): ScorecardRow {
	const [first] = entries;
	const tasks = new Set(entries.map(entry => taskKey(entry.task)));
	const several = new Set(entries.filter(entry => entry.several !== undefined).map(entry => taskKey(entry.task)));
	return {
		key,
		agent: agentName(first!),
		model: first!.model ?? SCORECARD_TEXT.ownModel,
		effort: first!.effort ?? SCORECARD_TEXT.ownEffort,
		issues: tasks.size,
		few: tasks.size < SCORECARD_FEW,
		several: several.size,
		rounds: roundsCell(entries),
		checks: checksCell(entries),
		merge: mergeCell(entries),
		pulls: entries.map(pullLine),
	};
}

/** The rows of the merged pull requests of a period, the agents with the most issues first. */
export function scorecardTable(entries: readonly ScorecardEntry[], period: ScorecardPeriod, now: number): ScorecardTable {
	const { days } = SCORECARD_PERIODS.find(each => each.id === period)!;
	const from = days === null ? null : now - days * 24 * 60 * 60_000;
	const groups = new Map<string, ScorecardEntry[]>();
	let undated = 0;
	for (const entry of entries) {
		const at = mergedAt(entry);
		if (from !== null && (at === null || at < from)) {
			if (at === null) undated += 1;
			continue;
		}
		const key = JSON.stringify([agentName(entry), entry.model ?? null, entry.effort ?? null]);
		groups.set(key, [...groups.get(key) ?? [], entry]);
	}
	const rows = [...groups].map(([key, group]) => row(key, group));
	return { rows: rows.sort((a, b) => b.issues - a.issues || a.agent.localeCompare(b.agent) || a.model.localeCompare(b.model)), undated };
}
