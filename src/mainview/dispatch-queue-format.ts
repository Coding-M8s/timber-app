import type { ModelChoice } from "../shared/agent-model";
import { type DispatchState, type IssueRef, type PlanLimit, type QueueLine, WORKERS_AT_ONCE_MOST, dispatchWorktreeRequest, isFix, sameTask } from "../shared/dispatch";
import { placesOf } from "../shared/racers";
import { type IssueWait, type QueuedIssue, WORKERS_AT_ONCE, waitLeft, waitsForNothing } from "../shared/dispatch-queue";
import { resetText } from "./agent-usage-format";
import { newWorktreeCommand } from "./base-read-format";
import { mergeBaseCommand } from "../shared/stacked-start";
import { TRACKER_NAMES, issueKeyLabel } from "./issue-format";
import { briefTitle } from "../shared/quick-fix";
import { BLOCKERS_NAMED, blockerLabel, joinNames } from "./start-work-format";

/**
 * The queue of dispatched issues and quick fixes (issue 1092) in words: the limit, what an
 * issue waits for, and each line of the board's Queued group. Pure, so it is
 * tested without a window.
 */

export const LIMIT_LABEL = "Workers at once";
export const LIMIT_HINT = "The rest wait their turn.";
/** When the queue goes on, under the limit in the dialog. */
export const QUEUE_RUNS_TEXT = "The queue goes on only while the app is open. After a restart it goes on where it was.";
export const START_NOW = "Start now";
/** What the button of an issue its plan holds says (issue 1230). */
export const START_ANYWAY = "Start anyway";
export const PLAN_UNKNOWN = "Plan limit unknown";
export const REMOVE_FROM_QUEUE = "Remove";
export const STARTS_WITH_PLACE = "Starts when a place is free";
/** A held issue's way on (issue 1232): another saved agent, picked at the desktop. */
export const GIVE_AGENT = "Give it another agent";
export const PICK_AGENT = "Pick an agent";
export const NO_OTHER_AGENT = "No other agent in Settings, Agents can take it.";
export const HELD_ON_PHONE = "Give it another agent at the desktop, or remove it and dispatch it again.";
/** The same for a held race (issue 1244), whose agents are not changed where it waits. */
export const HELD_RACE_ON_PHONE = "Remove it and dispatch it again.";

/** The limits that can be chosen. */
export const LIMIT_CHOICES: readonly number[] = Array.from({ length: WORKERS_AT_ONCE_MOST }, (_, index) => index + 1);

/** A repository's limit, as last read. */
export const limitOf = (state: Pick<DispatchState, "limit"> | undefined) => state?.limit ?? WORKERS_AT_ONCE;

/** The words around the limit in the board's header: the one workflow every dispatched worker runs is named. */
export function limitWords(state: Pick<DispatchState, "workers"> | undefined): { workflow: string | null; before: string } {
	// One added to the plan that Dispatch did not make (issue 1341) runs no workflow of Dispatch's.
	const workflows = new Set((state?.workers ?? []).flatMap(worker => worker.added === "outside" ? [] : [worker.workflow]));
	const [only] = workflows;
	return workflows.size === 1 && typeof only === "string" ? { workflow: only, before: "at most" } : { workflow: null, before: "At most" };
}

/** The issues or the reason an issue waits for, or null for nothing: "#51 and #52". */
function waitNames(issue: IssueRef & { url: string | null }, wait: IssueWait): string | null {
	if (wait.on !== "blockers") return null;
	const names = wait.blockers.map(blocker => blockerLabel({ tracker: issue.tracker, url: issue.url ?? "" }, blocker));
	return joinNames(names.length > BLOCKERS_NAMED ? [...names.slice(0, BLOCKERS_NAMED), `${names.length - BLOCKERS_NAMED} more`] : names);
}

/** What an issue waits for, in a few words, or null for nothing but a place: "Waits for #51 and #52". */
export function describeWait(issue: IssueRef & Pick<QueuedIssue, "url" | "wait" | "unread" | "from">): string | null {
	const { unread } = issue;
	// The blocker it starts from the branch of is waited for no more (issue 1241).
	const wait = waitLeft(issue.wait, issue.from);
	const known = wait === null ? null
		: wait.on === "blockers" ? `Waits for ${waitNames(issue, wait)}`
		: wait.on === "label" ? "Labeled blocked"
		: `Blocked in ${TRACKER_NAMES[issue.tracker]}`;
	if (unread === null) return known;
	return `${known === null ? "" : `${known}. `}Keeps waiting, because what blocks it could not be read: ${unread}`;
}

/** What Start now does not wait for: ", before #51 and #52". */
function passedOver(issue: QueuedIssue): string {
	const wait = waitLeft(issue.wait, issue.from);
	if (wait === null) return "";
	if (wait.on === "blockers") return `, before ${waitNames(issue, wait)}`;
	return wait.on === "label" ? ", though labeled blocked" : `, though blocked in ${TRACKER_NAMES[issue.tracker]}`;
}

/** What a line's start button says. */
export const startLabel = ({ limit }: Pick<QueueLine, "limit">) => limit === undefined ? START_NOW : START_ANYWAY;

/** The limit that holds an issue, and when it resets: "Codex's 5-hour limit has 6% left. Resets 3:45 PM." */
export function describeLimit({ why, resetsAt }: PlanLimit, now = Date.now()): string {
	const reset = resetText(resetsAt, now);
	return reset === "" ? why : `${why} ${reset}.`;
}

/** An agent as a queued line names it, with the model and effort asked. */
function askedOf(agent: string, { model, effort }: ModelChoice): string {
	const asked = [model, effort].filter(part => part !== undefined).join(", ");
	return `${agent}${asked === "" ? "" : ` (${asked})`}`;
}

/** Who a queued line starts: its race's agents (issue 1244), or its one. */
const whoOf = (line: QueueLine) => line.racers === undefined
	? askedOf(line.agent ?? "The workflow's agent", line)
	: `Race of ${joinNames(line.racers.map(racer => askedOf(racer.agent, racer)))}`;

/** A queued issue's note: its agent and workflow, and what it waits for. */
export function describeQueued(line: QueueLine, now = Date.now()): string {
	if (line.now) return `${line.racers === undefined ? "Starting in a new worktree" : "Starting an arena"}${isFix(line) ? "" : passedOver(line)}`;
	const from = isFix(line) || line.from === undefined ? [] : [`from ${line.from.branch}`];
	const chosen = [whoOf(line), ...(line.workflow === null ? [] : [line.workflow]), ...from].join(", ");
	const wait = isFix(line) ? null : describeWait(line);
	const holds = line.held ?? (line.limit === undefined ? undefined : describeLimit(line.limit, now));
	if (holds !== undefined) return [`${chosen}. ${holds}`, wait].filter(part => part !== null).join(" ");
	const note = waitsForNothing(line) ? `${chosen}, when a place is free` : `${chosen}. ${wait}`;
	return line.limitUnknown === true ? `${note}. ${PLAN_UNKNOWN}` : note;
}

/** One line of the Queued group. */
export interface QueuedRow {
	line: QueueLine;
	/** The issue's key as the app writes it: "#41", "TIM-88"; a quick fix's branch. */
	label: string;
	title: string | null;
	note: string;
	/** The `timber new` it runs, by itself or with Start now, and what follows it for a start from a blocker's branch. */
	command: string;
	/** Whether it starts already, so its buttons are off. */
	starting: boolean;
}

/** What a queued line runs. A race's (issue 1244) is said by the desktop, which knows its agents' tools. */
function lineCommands(repository: string, line: QueueLine): readonly string[] {
	if (line.racers !== undefined) return line.commands ?? [];
	const request = dispatchWorktreeRequest(repository, line);
	return request === null ? [] : [newWorktreeCommand(request, null), ...(isFix(line) || line.from === undefined ? [] : [mergeBaseCommand(line.from)])];
}

/** The board's queued lines, in turn. One that starts by itself is in the line over the groups instead. */
export function queuedRows(state: Pick<DispatchState, "repository" | "queue" | "starting"> | undefined): QueuedRow[] {
	if (state === undefined) return [];
	return state.queue.filter(line => line.now || !state.starting.some(task => sameTask(task, line))).map(line => ({
		line, label: isFix(line) ? line.branch : issueKeyLabel(line.tracker, line.key), title: isFix(line) ? briefTitle(line.brief) : line.title, note: describeQueued(line),
		command: lineCommands(state.repository, line).join("\n"), starting: line.now,
	}));
}

/** How many more issues can start at once with a limit: not those the places taken and the ready ones in the queue use. */
export function freePlaces(state: Pick<DispatchState, "queue" | "taken" | "starting"> | undefined, limit: number): number {
	if (state === undefined) return limit;
	const ahead = state.queue.filter(line => line.held === undefined && line.limit === undefined && (line.now || waitsForNothing(line)) && !(state.starting[0] !== undefined && sameTask(state.starting[0], line)));
	// A race takes a place for each agent (issue 1244).
	return Math.max(0, limit - state.taken - ahead.reduce((sum, line) => sum + placesOf(line), 0));
}

/** What Settings says beside the Orchestration switch of the issues that wait, or null when none does. */
export function describeQueuedCount(states: readonly (Pick<DispatchState, "queue"> | undefined)[]): string | null {
	const lines = states.flatMap(state => state?.queue ?? []);
	const count = lines.length;
	if (count === 0) return null;
	// With a quick fix among them, not all are issues.
	const [one, many] = lines.some(isFix) ? ["task", "tasks"] : ["issue", "issues"];
	const [queued, none] = count === 1 ? [`1 ${one} is queued.`, "it does not start by itself"] : [`${count} ${many} are queued.`, "none of them starts by itself"];
	return `${queued} While this is off, ${none}.`;
}
