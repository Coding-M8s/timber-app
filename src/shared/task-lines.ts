/**
 * Task lines (issue 1088): a program with no terminal of its own, such as a
 * wrapper script around a headless agent run, reports a task (a child
 * record) by appending one line to the file named in `TIMBER_APP_STATUS`,
 * the file status hooks write to (./status-hooks.ts). Everything here is pure.
 *
 * - A line is the pairs of an OSC 7501 report (./program-status.ts), read by
 *   the same rules, with `id` required: `id=advisor-review:state=working`.
 *   `state` may be `clear`, which removes the record and its descendants.
 * - It reports only state: `id`, `state`, `kind`, `progress`, and `app` are
 *   kept, and `title` and `msg` are dropped (a line whose `title` or `msg`
 *   breaks the rules, or takes it past `TASK_LINE_LIMIT`, is still dropped
 *   whole).
 * - A line with an `agent` key is a status hook's line and nothing else.
 * - It never touches the session's root record, never counts as the program
 *   reporting natively, and is taken whatever program the session runs.
 */
import { STATUS_LIMITS, type StatusRecords, type StatusReport, parseStatusReport } from "./program-status";
import { STATUS_LINE_LIMIT, type StatusLine, parseStatusLine } from "./status-hooks";

/** The longest task line read, in bytes: room for the longest `id` and `app`, and every other key, but not a `title`. */
export const TASK_LINE_LIMIT = 256;
/** The longest line of either kind a status file is read in. */
export const STATUS_FILE_LINE_LIMIT = Math.max(STATUS_LINE_LIMIT, TASK_LINE_LIMIT);

/** The most records a session may hold for a task line to add a new path: half of them, so the rest are left for what the program reports itself. */
export const TASK_RECORDS_LIMIT = STATUS_LIMITS.records / 2;

/** A task's report: a child record's, so its path is always given. */
export type TaskReport = StatusReport & { id: string };

/** A task line, read, with its text as written, which the session host passes on to the app as it came. */
export interface TaskLine {
	task: TaskReport;
	text: string;
}

/** One line of a status file, read: a status hook's or a task's. */
export type StatusFileLine = StatusLine | TaskLine;

export function isTaskLine(line: StatusFileLine): line is TaskLine {
	return "task" in line;
}

/** Whether any pair of the line has the key `agent`, white space around it removed. */
function hasAgentKey(line: string): boolean {
	return line.split(":").some(pair => pair.includes("=") && pair.slice(0, pair.indexOf("=")).trim() === "agent");
}

/** Read one task line, without its line break. Null when over the limit, a hook's line, or not a report of a path. */
export function parseTaskLine(line: string): TaskLine | null {
	if (new TextEncoder().encode(line).length > TASK_LINE_LIMIT || hasAgentKey(line)) return null;
	const report = parseStatusReport(line);
	if (report === null || report.id === null) return null;
	const task: TaskReport = report.state === "clear" ? { id: report.id, state: "clear" } : { ...report, id: report.id, title: null, message: null };
	return { task, text: line };
}

/** Read one line of a status file: a hook's line when it has an `agent` key, else a task line. */
export function parseStatusFileLine(line: string): StatusFileLine | null {
	return hasAgentKey(line) ? parseStatusLine(line) : parseTaskLine(line);
}

/**
 * Apply a task's report to a session's records. True when a record changed.
 * A new path is dropped once the session holds `TASK_RECORDS_LIMIT` records,
 * so task lines never push out a record, the root included, and leave half
 * the records for the program's own reports.
 */
export function applyTaskLine(records: StatusRecords, task: TaskReport): boolean {
	if (task.state !== "clear" && records.size() >= TASK_RECORDS_LIMIT && !records.children().some(child => child.id === task.id)) return false;
	return records.apply({ type: "report", report: task });
}
