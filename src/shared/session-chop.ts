import type { Chop, ListedChop, PersonalChop } from "./chops";
import { sameChopName } from "./chops";
import { alertStatus } from "./session-status";
import type { SessionChop, TerminalSession } from "./terminal";

/**
 * The chop a session runs (issue 1455): how a session records it, whether it
 * runs now, and which listed chop it is. Pure, and the same for the main
 * process, the mock engine, and the window.
 *
 * A name alone does not say which chop it is: one can be deleted and another
 * made with its name, or hide it. So a session records the chop's kind and a
 * mark of its text too.
 */

type Known = Pick<Chop, "name" | "kind" | "text">;

/** A short mark of a chop's text, so a session need not carry up to 10,000 characters: two 32-bit FNV-1a hashes and the length. Only tells texts apart; nothing is trusted for matching it. */
export function chopTextMark(text: string): string {
	let one = 0x811c9dc5;
	let other = 0x1000193;
	for (let index = 0; index < text.length; index += 1) {
		const code = text.charCodeAt(index);
		one = Math.imul(one ^ code, 0x01000193);
		other = Math.imul(other ^ code, 0x5bd1e995);
	}
	return [one, other, text.length].map(part => (part >>> 0).toString(36)).join("-");
}

/** What a session records of the chop it starts with. */
export function sessionChopOf({ name, kind, text }: Known): SessionChop {
	return { name, kind, mark: chopTextMark(text) };
}

const isChop = (recorded: SessionChop, chop: Known) => recorded.kind === chop.kind && sameChopName(recorded.name, chop.name) && recorded.mark === chopTextMark(chop.text);

/**
 * Whether the chop a session records runs in it now. A command runs until the
 * shell reads its next line; a prompt while the agent is Working on it. False
 * where the app cannot tell.
 */
export function chopRuns(session: TerminalSession): boolean {
	if (session.state.kind !== "running" || session.chop?.state !== "running") return false;
	return session.chop.kind === "command" || alertStatus(session).status.kind === "working";
}

/** The session a listed chop runs in now in a worktree, the one opened last when there are several, or null. */
export function runningChopSession(sessions: readonly TerminalSession[], worktree: string, chop: Pick<ListedChop, "name" | "kind" | "text">): TerminalSession | null {
	return sessions.findLast(session => session.worktree === worktree && chopRuns(session) && isChop(session.chop!, chop)) ?? null;
}

/** A session with its chop in this state, or with none, once it no longer runs. Answers `session` itself when nothing changes. */
export function withChopState(session: TerminalSession, state: NonNullable<SessionChop["state"]> | null): TerminalSession {
	const { chop } = session;
	if (chop === undefined || (chop.state ?? null) === state) return session;
	const { state: _was, ...rest } = chop;
	return { ...session, chop: state === null ? rest : { ...rest, state } };
}

/**
 * The chop a session records, after the person's chops were saved. It follows
 * a chop saved under another name, or with another text under its own name.
 * One deleted stays as it was, so it is no other chop. `undefined` when
 * nothing changes.
 */
export function chopAfterSave({ chop, repository }: Pick<TerminalSession, "chop" | "repository">, before: readonly PersonalChop[], after: readonly PersonalChop[]): SessionChop | undefined {
	if (chop === undefined) return undefined;
	const was = before.filter(saved => isChop(chop, saved) && (saved.repository === null || saved.repository === repository));
	// The one for this repository hides one for every repository.
	const own = was.find(saved => saved.repository !== null) ?? was[0];
	if (own === undefined) return undefined;
	const scoped = after.filter(saved => saved.kind === own.kind && saved.repository === own.repository);
	if (scoped.some(saved => isChop(chop, saved))) return undefined;
	const renamed = scoped.find(saved => saved.text === own.text && !before.some(old => old.repository === saved.repository && sameChopName(old.name, saved.name) && old.text === saved.text));
	// One of its name with a text another chop had is that chop, which took the name.
	const edited = scoped.find(saved => sameChopName(saved.name, own.name) && !before.some(old => old.text === saved.text && !sameChopName(old.name, own.name)));
	const next = renamed ?? edited;
	return next === undefined ? undefined : { ...chop, ...sessionChopOf(next) };
}
