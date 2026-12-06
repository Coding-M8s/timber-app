import { alertStatus } from "../shared/session-status";
import type { TerminalSession } from "../shared/terminal";
import { typedAgentName } from "./terminal-format";
import { DEFAULT_SHORTCUTS, type Chord, describeChord } from "../shared/shortcuts";

/**
 * The agents at work, across every repository, in the order they started
 * working, and the words for them (issue 561): agent sessions, and agents
 * typed into a Terminal chip (issue 693). Everything here is pure. The
 * title bar's working button and its menu, the palette, and the
 * next-working shortcut all read this order. It is kept apart from the
 * sessions that need the person or are done (./waiting.ts), which have a
 * button and a shortcut of their own.
 *
 * When each started working comes from the main process (`workingSince` on
 * the session), so the order and the times hold after the window reloads.
 */

/** A working agent as the menu and the palette show it: the session, and its repository's name and its worktree's branch. */
export interface WorkingAgent {
	session: TerminalSession;
	repository: string;
	branch: string;
}

/**
 * Whether a session is an agent at work: an agent session, or a Terminal
 * chip with an agent typed into it (`typedAgentName`, which the main process
 * reads on Linux only), that runs and whose status, as alerts count it, is
 * Working (issue 693). A child that needs the person makes it Needs you
 * instead. A plain terminal is never one, even when its program reports
 * working, and a sleeping session is not in the list of sessions at all.
 */
export function isWorkingAgent(session: Pick<TerminalSession, "kind" | "state" | "status"> & Partial<Pick<TerminalSession, "children" | "typed">>): boolean {
	const agent = session.kind === "agent" || typedAgentName(session) !== null;
	return agent && session.state.kind === "running" && alertStatus(session).status.kind === "working";
}

/**
 * The working agents by id, the one that has worked longest first. One the
 * main process sent no time for comes after those it did, in the order the
 * sessions started.
 */
export function workingOrder(terminals: readonly TerminalSession[]): string[] {
	return terminals
		.filter(isWorkingAgent)
		.map((session, started) => ({ id: session.id, since: session.workingSince ?? Number.POSITIVE_INFINITY, started }))
		.sort((one, other) => (one.since === other.since ? one.started - other.started : one.since < other.since ? -1 : 1))
		.map(entry => entry.id);
}

/** The words for the working agents, such as "3 working", or empty when none works. */
export function describeWorking(count: number): string {
	return count <= 0 ? "" : `${count} working`;
}

/**
 * How long an agent has worked, short enough for a menu: "45s" under a
 * minute, "14m" under an hour, then "2h 5m". Empty when the time is not known.
 */
export function describeWorkingFor(since: number | undefined, now: number): string {
	if (since === undefined) return "";
	const seconds = Math.floor(Math.max(0, now - since) / 1000);
	if (seconds < 60) return `${seconds}s`;
	const minutes = Math.floor(seconds / 60);
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.floor(minutes / 60);
	const left = minutes % 60;
	return left === 0 ? `${hours}h` : `${hours}h ${left}m`;
}

/** Where an agent works, as its menu entry and palette row say it, such as "timber / feat/login". */
export function describeWorkingWhere(repository: string, branch: string): string {
	return `${repository} / ${branch}`;
}

export const WORKING_LABEL = "Show next working agent";
export const NONE_WORKING = "No agent is working.";
/** The menu's name, for assistive technology. */
export const WORKING_MENU_LABEL = "Working agents";

/**
 * The palette's entry for one working agent, such as "Go to agent: Claude
 * Code", or "Go to agent: Terminal 2 (Codex)" for an agent typed into a
 * Terminal chip, whose name does not say which agent runs there (issue 693).
 */
export function goToAgentLabel(name: string, typed: string | null = null): string {
	return typed === null ? `Go to agent: ${name}` : `Go to agent: ${name} (${typed})`;
}

/** The title bar button's tooltip, which names the next-working key as set, for this platform. */
export function workingHint(mac: boolean, chord: Chord = DEFAULT_SHORTCUTS["next-working"]): string {
	return `Show working agents (${describeChord(chord, mac)})`;
}

/** The button's name for assistive technology, such as "3 working agents". */
export function describeWorkingButton(count: number): string {
	return count === 1 ? "1 working agent" : `${count} working agents`;
}
