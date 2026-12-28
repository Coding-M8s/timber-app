/**
 * The words and marks for what a session's program reported about itself
 * through the Program Status Protocol (see ./program-status.ts), and
 * for how the session ended. Everything here is pure.
 */
import { AGENTS, type AgentId, executableName } from "./agent-registry";
import type { ChildStatus, StatusKind, StatusRecords } from "./program-status";
import { type EndedAgent, type TerminalSession, WORKTREE_SETUP_SESSION_NAME } from "./terminal";

/**
 * A session's status as shown. The process exit is the source of truth:
 * once it exited, it is stopped or crashed, whatever the last report said.
 * A running session that never reported is `unknown`, shown as running.
 */
export type ShownStatus =
	| { kind: "working"; progress: number | null }
	| { kind: "needs-you"; reason: StatusKind | null }
	| { kind: "done" }
	| { kind: "idle" }
	| { kind: "error" }
	| { kind: "stopped" }
	/** The process ended with a code other than 0, or a signal stopped it. */
	| { kind: "crashed"; exitCode: number | null; signal: string | null }
	| { kind: "unknown" };

export type ShownStatusKind = ShownStatus["kind"];

export function shownStatus(session: Pick<TerminalSession, "state" | "status"> & Partial<Pick<TerminalSession, "endedAgent" | "endedSetup">>): ShownStatus {
	const { state, status } = session;
	if (state.kind === "exited") {
		return state.exitCode === 0 ? { kind: "stopped" } : { kind: "crashed", exitCode: state.exitCode, signal: state.signal };
	}
	if (status === null) {
		// An agent or setup that ended and left a shell: how it ended is shown until a program in the shell reports something.
		const ended = endedProgram(session);
		if (ended !== undefined) return ended.exitCode === 0 ? { kind: "stopped" } : { kind: "crashed", exitCode: ended.exitCode, signal: ended.signal };
		return { kind: "unknown" };
	}
	switch (status.state) {
		case "working":
			return { kind: "working", progress: status.progress };
		case "blocked":
			return { kind: "needs-you", reason: status.kind };
		default:
			return { kind: status.state };
	}
}

/** How the program a running shell took over from ended: an agent's (`endedAgent`), or a worktree's setup (`endedSetup`, issue 885). */
export function endedProgram(session: Partial<Pick<TerminalSession, "endedAgent" | "endedSetup">>): Pick<EndedAgent, "exitCode" | "signal"> | undefined {
	return session.endedAgent ?? session.endedSetup;
}

/**
 * Whether a session gets a status mark of its own on the sidebar row and its
 * chip: every agent session, a running shell left behind by an agent or a
 * worktree's setup that crashed (ended with a code other than 0, or by a
 * signal), and any other running session whose program reported a status. A
 * plain shell with no status stays a count, as does a shell an agent or
 * setup left with exit 0, and a shell that exits, so its exit is never told
 * as an agent's crash.
 */
export function hasStatusMark(session: Pick<TerminalSession, "kind" | "state" | "status"> & Partial<Pick<TerminalSession, "children" | "endedAgent" | "endedSetup">>): boolean {
	return session.kind === "agent" || (session.state.kind === "running" && (crashedAgent(session) || session.status !== null || notableChildren(session).length > 0));
}

/** Whether a session is a shell left behind by an agent or setup that did not end with exit code 0. */
function crashedAgent(session: Partial<Pick<TerminalSession, "endedAgent" | "endedSetup">>): boolean {
	const ended = endedProgram(session);
	return ended !== undefined && ended.exitCode !== 0;
}

/** A child record's status as shown. A child has no process of its own, so it is what it reported. */
export function shownChildStatus(child: ChildStatus): ShownStatus {
	switch (child.state) {
		case "working":
			return { kind: "working", progress: child.progress };
		case "blocked":
			return { kind: "needs-you", reason: child.kind };
		default:
			return { kind: child.state };
	}
}

/**
 * The children still at work: Working or Needs you, while the session runs.
 * Done, Idle, and Error children are listed but not counted, and an exited
 * session has none: its process, the source of truth, ended.
 */
export function runningChildren(session: Pick<TerminalSession, "state"> & Partial<Pick<TerminalSession, "children">>): ChildStatus[] {
	if (session.state.kind !== "running") return [];
	return (session.children ?? []).filter(child => child.state === "working" || child.state === "blocked");
}

/**
 * Whether a child's name says it reviews (issue 559): one of its words is
 * "review" or "reviewer", in any case, where words are split at anything
 * but a letter and where a lower-case letter meets an upper-case one, so
 * `code_review`, `codeReview`, and `agent-2/review` count, and `preview` and
 * `reviews` do not.
 */
function namesReviewer(name: string): boolean {
	return name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z]+/).some(word => word === "review" || word === "reviewer");
}

/**
 * The running children that review, by their name (`childName`): a child
 * record carries no role, so its title, or its path without one, is the only
 * sign that works for every agent. One named otherwise is only counted.
 */
export function reviewChildren(session: Pick<TerminalSession, "state"> & Partial<Pick<TerminalSession, "children">>): ChildStatus[] {
	return runningChildren(session).filter(child => namesReviewer(childName(child)));
}

/** The words for a number of child records, such as "1 task" or "3 tasks". A child can be a subagent or any background task, and the protocol does not say which. */
export function describeTaskCount(count: number): string {
	return count === 1 ? "1 task" : `${count} tasks`;
}

/**
 * The children that call for a look: the running ones, and those that
 * reported an error, while the session runs. They are what the count beside
 * the mark counts and what the descriptions say. Done and Idle ones are only
 * listed.
 */
export function notableChildren(session: Pick<TerminalSession, "state"> & Partial<Pick<TerminalSession, "children">>): ChildStatus[] {
	if (session.state.kind !== "running") return [];
	return (session.children ?? []).filter(child => child.state === "working" || child.state === "blocked" || child.state === "error");
}

/** The notable children's statuses summed up, such as "1 needs you, 1 error, 2 working", the most urgent first. Empty when there are none. */
export function summarizeChildren(session: Pick<TerminalSession, "state"> & Partial<Pick<TerminalSession, "children">>): string {
	return summarizeStatuses(notableChildren(session).map(shownChildStatus));
}

/**
 * The notable children in words, such as "4 tasks: 1 needs you, 1 error, 2
 * working", the most urgent first. Empty when there are none.
 */
export function describeNotableChildren(session: Pick<TerminalSession, "state"> & Partial<Pick<TerminalSession, "children">>): string {
	const notable = notableChildren(session);
	return notable.length === 0 ? "" : `${describeTaskCount(notable.length)}: ${summarizeChildren(session)}`;
}

/** Whether the root says Done or Idle while children still run, so "done" does not hide work going on. */
export function stillWorking(session: Pick<TerminalSession, "state" | "status"> & Partial<Pick<TerminalSession, "children" | "endedAgent" | "endedSetup">>): boolean {
	const kind = shownStatus(session).kind;
	return (kind === "done" || kind === "idle") && runningChildren(session).length > 0;
}

/** The small count beside a session's mark: how many children run or reported an error, and the most urgent of their statuses. Null when there are none. */
export function childBadge(session: Pick<TerminalSession, "state"> & Partial<Pick<TerminalSession, "children">>): { count: number; status: ShownStatus } | null {
	const statuses = notableChildren(session).map(shownChildStatus);
	const urgent = mostUrgent(statuses);
	if (urgent === null) return null;
	return { count: statuses.length, status: statuses.find(status => status.kind === urgent)! };
}

/**
 * The status that counts for alerts, the waiting list, and a collapsed
 * header, and the child it comes from, if any. A child that needs the person
 * counts as the session needing them. In order: an exited session is its
 * exit; a root that needs you; the first child, by path, that needs you; a
 * root that is done or reported an error; the first child that reported an
 * error; otherwise the root. Children never make a session Working, so a
 * background server cannot hold back a Done. Notifications keep following
 * the task they told about while it holds the same status (see
 * ./status-notices.ts), so they can name another task than this one; the
 * status is the same.
 */
export function alertStatus(session: Pick<TerminalSession, "state" | "status"> & Partial<Pick<TerminalSession, "children" | "endedAgent" | "endedSetup">>): { status: ShownStatus; child: ChildStatus | null } {
	const root = shownStatus(session);
	if (session.state.kind !== "running" || root.kind === "needs-you") return { status: root, child: null };
	const children = session.children ?? [];
	const blocked = children.find(child => child.state === "blocked");
	if (blocked !== undefined) return { status: shownChildStatus(blocked), child: blocked };
	if (root.kind === "done" || root.kind === "error") return { status: root, child: null };
	const failed = children.find(child => child.state === "error");
	if (failed !== undefined) return { status: shownChildStatus(failed), child: failed };
	return { status: root, child: null };
}

/** Whether a session is shown as Needs you, agent or not, itself or through one of its children. */
export function isWaiting(session: Pick<TerminalSession, "state" | "status"> & Partial<Pick<TerminalSession, "children">>): boolean {
	return alertStatus(session).status.kind === "needs-you";
}

/** How many of the sessions are shown as Needs you (`isWaiting`): the number on the phone's icon (issue 828). A seen session still counts. */
export function waitingCount(sessions: readonly (Pick<TerminalSession, "state" | "status"> & Partial<Pick<TerminalSession, "children">>)[]): number {
	return sessions.filter(isWaiting).length;
}

/**
 * A session as changed, with when it became Working (`workingSince`): kept
 * from `before` while it stays Working, the time `now` when it starts
 * Working, and left out once it stops. Working is as `alertStatus` tells it,
 * so a child that needs the person ends it. When a spell of Working ends, its
 * length, `now` less where it began, is added to `worked` (issue 920): the
 * spell's start is `before`'s while that was Working, else the one `after`
 * carries, as when a caller passes no `before` and spreads the old session
 * into `after`. A spell is added once, since the start is left out at the
 * same time; `worked` stays while the session is Working again. Answers
 * `after` itself when that is right already.
 */
export function withWorkingSince(before: TerminalSession | null, after: TerminalSession, now: number): TerminalSession {
	const worked = after.worked ?? before?.worked;
	const kept = before !== null && alertStatus(before).status.kind === "working" ? before.workingSince : undefined;
	if (alertStatus(after).status.kind !== "working") return withSpellEnded(after, kept ?? after.workingSince, worked, now);
	const since = kept ?? after.workingSince ?? now;
	return since === after.workingSince ? withWorked(after, worked) : withWorked({ ...after, workingSince: since }, worked);
}

/** A session that is not Working, with the spell that began at `began`, if one did, added to its total. */
function withSpellEnded(session: TerminalSession, began: number | undefined, worked: number | undefined, now: number): TerminalSession {
	if (began === undefined) return withWorked(session, worked);
	const { workingSince: _gone, ...rest } = session;
	return { ...rest, worked: (worked ?? 0) + Math.max(0, now - began) };
}

/** The session with this total, or itself when it has it. */
const withWorked = (session: TerminalSession, worked: number | undefined): TerminalSession =>
	worked === undefined || worked === session.worked ? session : { ...session, worked };

/** The states that turn quiet once seen. */
export const SEEABLE_KINDS: readonly ShownStatusKind[] = ["done", "error", "crashed"];

export function canBeSeen(kind: ShownStatusKind): kind is NonNullable<TerminalSession["seen"]> {
	return SEEABLE_KINDS.includes(kind);
}

/** A session as changed, without its `seen` mark once it is no longer in the state it was seen in. Answers `session` itself when that is right already. */
export function withoutStaleSeen(session: TerminalSession): TerminalSession {
	if (session.seen === undefined || shownStatus(session).kind === session.seen) return session;
	const { seen: _gone, ...rest } = session;
	return rest;
}

/**
 * A session with how its prompt chop stands (issue 1455): it runs once the
 * agent works on it, still does while the agent asks the person something, and
 * ends with the turn, so a later prompt typed by hand is not the chop's.
 * Answers `session` itself when that is right already.
 */
export function withPromptChopTurn(session: TerminalSession): TerminalSession {
	const { chop } = session;
	if (chop?.kind !== "prompt" || chop.state === undefined) return session;
	const { kind } = alertStatus(session).status;
	if (chop.state === "sent") return kind === "working" ? { ...session, chop: { ...chop, state: "running" } } : session;
	if (kind === "working" || kind === "needs-you") return session;
	const { state: _ended, ...rest } = chop;
	return { ...session, chop: rest };
}

/** A session as the main process records a change: `withWorkingSince`, then `withoutStaleSeen` and `withPromptChopTurn`. */
export function withRecordChange(before: TerminalSession | null, after: TerminalSession, now: number): TerminalSession {
	return withPromptChopTurn(withoutStaleSeen(withWorkingSince(before, after, now)));
}

/**
 * A session marked seen (issue 815), in the state it shows now. With `kind`,
 * only when it still shows that state, so a mark made on a list that is a
 * moment old does not stick to a newer state. Answers `session` itself when
 * nothing changes: the state cannot be seen, is not `kind`, or is seen already.
 */
export function withSeen(session: TerminalSession, kind?: ShownStatusKind): TerminalSession {
	const shown = shownStatus(session).kind;
	if (!canBeSeen(shown) || (kind !== undefined && kind !== shown) || session.seen === shown) return session;
	return { ...session, seen: shown };
}

/** The name a child goes by: its title, or its path when it gave none. */
export function childName(child: Pick<ChildStatus, "id" | "title">): string {
	return child.title ?? child.id;
}

/** One child in words, such as "review: Needs you: approval. approve Write: src/a.ts". */
export function describeChild(child: ChildStatus): string {
	const words = `${childName(child)}: ${describeShownStatus(shownChildStatus(child))}`;
	return child.message === null ? words : `${words}. ${shortMessage(child.message)}`;
}

/** One row of the list of children: the child, how far it is indented, and what it is called there. */
export interface ChildRow {
	child: ChildStatus;
	depth: number;
	/** Its title, or its path from the record it sits under, such as `tests` under `review`. */
	label: string;
}

/**
 * The children as rows of a tree by path. A child sits under the nearest
 * record above it on its path; with none, it is at the top and its label is
 * its whole path. Children arrive ordered by path, so each comes after the
 * record it sits under.
 */
export function childRows(children: readonly ChildStatus[]): ChildRow[] {
	const depths = new Map<string, number>();
	return children.map(child => {
		const segments = child.id.split("/");
		let parent: string | null = null;
		for (let length = segments.length - 1; length > 0 && parent === null; length -= 1) {
			const path = segments.slice(0, length).join("/");
			if (depths.has(path)) parent = path;
		}
		const depth = parent === null ? 0 : depths.get(parent)! + 1;
		depths.set(child.id, depth);
		const path = parent === null ? child.id : child.id.slice(parent.length + 1);
		return { child, depth, label: child.title ?? path };
	});
}

const REASONS: Record<StatusKind, string> = { permission: "approval", question: "question", auth: "sign-in" };

/** The words for a status, such as "Working, 40%", "Needs you: approval", or "Crashed, exit 1". */
export function describeShownStatus(status: ShownStatus): string {
	switch (status.kind) {
		case "working":
			return status.progress === null ? "Working" : `Working, ${status.progress}%`;
		case "needs-you":
			return status.reason === null ? "Needs you" : `Needs you: ${REASONS[status.reason]}`;
		case "done":
			return "Done";
		case "idle":
			return "Idle";
		case "error":
			return "Error";
		case "stopped":
			return "Stopped";
		case "crashed":
			return status.exitCode !== null ? `Crashed, exit ${status.exitCode}` : status.signal ? `Crashed, ${status.signal}` : "Crashed";
		case "unknown":
			return "Running";
	}
}

/** The short words in a summary of several, such as "needs you" in "2 needs you". */
const SUMMARY_WORDS: Partial<Record<ShownStatusKind, string>> = {
	"needs-you": "needs you",
	"crashed": "crashed",
	"error": "error",
	"working": "working",
	"done": "done",
	"idle": "idle",
};

/** Which comes first, most urgent first. Stopped and unknown are not summed up. */
const URGENCY: readonly ShownStatusKind[] = ["needs-you", "crashed", "error", "working", "done", "idle"];

/**
 * A summary of several sessions' statuses for a collapsed repository header,
 * such as "1 needs you, 2 working", the most urgent first. Empty when none
 * of them has a state worth summing up.
 */
export function summarizeStatuses(statuses: readonly ShownStatus[]): string {
	return summaryParts(countStatuses(statuses)).map(part => part.words).join(", ");
}

/** How many of the statuses are of each kind that a summary sums up, most urgent first. Stopped and unknown are left out. */
export function countStatuses(statuses: readonly ShownStatus[]): { kind: ShownStatusKind; count: number }[] {
	const counts = new Map<ShownStatusKind, number>();
	for (const status of statuses) counts.set(status.kind, (counts.get(status.kind) ?? 0) + 1);
	return URGENCY.filter(kind => counts.has(kind)).map(kind => ({ kind, count: counts.get(kind)! }));
}

/** The counts in words, one part per kind, such as "2 working". */
export function summaryParts(counts: readonly { kind: ShownStatusKind; count: number }[]): { kind: ShownStatusKind; words: string }[] {
	return counts.map(({ kind, count }) => ({ kind, words: `${count} ${SUMMARY_WORDS[kind]}` }));
}

/** Where a status stands among the others, most urgent first: 0 for Needs you. Stopped and unknown come after every other. */
export function urgencyRank(kind: ShownStatusKind): number {
	const rank = URGENCY.indexOf(kind);
	return rank === -1 ? URGENCY.length : rank;
}

/** The most urgent of several statuses, for the color of a summary. Null when there is none to sum up. */
export function mostUrgent(statuses: readonly ShownStatus[]): ShownStatusKind | null {
	return URGENCY.find(kind => statuses.some(status => status.kind === kind)) ?? null;
}

/** An agent of the registry, which the interface draws with its own mark instead of letters. */
export type AgentBrand = AgentId;

/**
 * The agent a session runs, when the registry has it: known by the
 * `program` the main process gave an agent session, which is the agent
 * picked for its row in Settings when one was and then the executable's
 * name is not read, or else by its executable,
 * as the last part of its path (`claude`, `codex`, with `.exe` cut on
 * Windows; never a name other programs install too, such as `agent`), or by
 * the `app` a program reports, such as `claude-code` (the agent's `app`, or
 * that and a `-`, so `pine` is not Pi), each agent in the
 * registry's order. Null for anything else, which keeps its letters. A shell
 * that an ended agent left behind keeps the brand of the agent.
 */
export function agentBrand(session: Pick<TerminalSession, "kind" | "shell" | "status"> & Partial<Pick<TerminalSession, "endedAgent" | "program">>): AgentBrand | null {
	const executable = executableName(session.shell);
	const app = session.status?.app?.toLowerCase() ?? "";
	for (const agent of AGENTS) {
		const reported = agent.status.app !== null && (app === agent.status.app || app.startsWith(`${agent.status.app}-`));
		// The agent the main process gave the session takes the place of the executable's name, so a row picked as Codex whose command runs `claude` shows Codex.
		const runs = session.kind === "agent" && (session.program !== undefined ? session.program === agent.id : agent.executables.includes(executable));
		if (runs || reported) return agent.id;
	}
	// A shell an agent left behind keeps the agent's icon on rows; a chip shows what runs now (`chipBrand`).
	return session.endedAgent?.program ?? null;
}

/** The most of a program's message that is shown, in characters. The protocol allows 2048 bytes. */
export const MESSAGE_SHOWN_LIMIT = 200;

/** A program's message cut to fit a tooltip, a description, or a notification. */
export function shortMessage(message: string): string {
	const characters = Array.from(message);
	return characters.length <= MESSAGE_SHOWN_LIMIT ? message : `${characters.slice(0, MESSAGE_SHOWN_LIMIT - 3).join("").trimEnd()}...`;
}

/**
 * What the window is told of a session's records: the root as it is, and
 * the children with each message cut to `MESSAGE_SHOWN_LIMIT`, so a change
 * carrying 255 children stays near 300 KB even with the longest titles.
 */
export function recordsForWindow(records: Pick<StatusRecords, "root" | "children">): Pick<TerminalSession, "status" | "children"> {
	return {
		status: records.root(),
		children: records.children().map(child => child.message === null ? child : { ...child, message: shortMessage(child.message) }),
	};
}

/**
 * Short labels for the marks on one row, in order: each session's first
 * letter, or as many of its first letters as tell it apart from the others,
 * up to three, so "Claude Code" and "Codex" are "Cl" and "Co".
 */
export function sessionInitials(names: readonly string[]): string[] {
	const letters = names.map(name => Array.from(name.replace(/\s+/g, "")));
	const label = (index: number, length: number) => {
		const shown = letters[index]!.slice(0, length).join("");
		return shown === "" ? "?" : shown[0]!.toUpperCase() + shown.slice(1).toLowerCase();
	};
	return letters.map((_, index) => {
		for (let length = 1; length < 3; length += 1) {
			const mine = label(index, length);
			if (letters.every((_, other) => other === index || label(other, length) !== mine)) return mine;
		}
		return label(index, 3);
	});
}

/**
 * A session's own status in words, with "seen" once the person has seen it,
 * and "tasks still running" when it says Done or Idle while children run,
 * such as "Done, seen, tasks still running". No count, so it can be a live
 * region that does not speak on every change.
 */
export function describeSessionState(session: Pick<TerminalSession, "state" | "status"> & Partial<Pick<TerminalSession, "children" | "endedAgent" | "endedSetup">>, seen = false): string {
	const shown = describeShownStatus(shownStatus(session));
	const words = seen ? `${shown}, seen` : shown;
	return stillWorking(session) ? `${words}, tasks still running` : words;
}

/**
 * What words about a session's status call it. A shell an agent left behind
 * (`endedAgent`) is a numbered terminal on its chip, but the agent's crash or
 * stop is still the agent's, so it is named by the agent while the shell has no
 * status of its own. A shell setup left behind (`endedSetup`) is named Setup,
 * also once the person renamed its chip.
 */
export function statusName(session: Pick<TerminalSession, "name" | "state" | "status"> & Partial<Pick<TerminalSession, "endedAgent" | "endedSetup">>): string {
	if (session.state.kind !== "running" || session.status !== null) return session.name;
	return session.endedAgent?.name ?? (session.endedSetup !== undefined ? WORKTREE_SETUP_SESSION_NAME : session.name);
}

/**
 * One session's status in words, with its name, such as "Codex: Needs you:
 * approval, approve Write: src/a.ts. 2 tasks: 2 working", or "Codex: Done,
 * seen" once the person has seen it. `children` takes the place of the
 * words for its children, as the sidebar row's own (issue 559).
 */
export function describeSessionStatus(session: Pick<TerminalSession, "name" | "state" | "status"> & Partial<Pick<TerminalSession, "children" | "endedAgent" | "endedSetup">>, seen = false, children = describeNotableChildren(session)): string {
	const words = describeSessionState(session, seen);
	const full = session.state.kind === "running" ? session.status?.message ?? null : null;
	const message = full === null ? null : shortMessage(full);
	return [`${statusName(session)}: ${words}`, message, children].filter(Boolean).join(". ");
}

/**
 * Whether an agent session's turn just ended: its program's own status (the
 * root record, not a task under it) went to Done or Needs you from something
 * else. The window then fetches its repository, since a turn may have opened
 * or merged a pull request, which leaves no trace in the local refs (issue
 * 495). A shell, and a session that goes to Working, never count.
 */
export function agentTurnEnded(before: Pick<TerminalSession, "kind" | "state" | "status">, after: Pick<TerminalSession, "kind" | "state" | "status">): boolean {
	if (after.kind !== "agent") return false;
	const now = shownStatus(after).kind;
	return (now === "done" || now === "needs-you") && shownStatus(before).kind !== now;
}
