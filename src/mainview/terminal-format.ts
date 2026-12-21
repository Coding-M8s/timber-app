import { type AgentBrand, type ShownStatus, agentBrand, describeNotableChildren, describeSessionState, describeSessionStatus, endedProgram, hasStatusMark, statusName, sessionInitials, shortMessage, shownStatus, urgencyRank } from "../shared/session-status";
import { agentById } from "../shared/agent-registry";
import { type EndedSetup, type TerminalSession, WORKTREE_SETUP_SESSION_NAME, describeAgentExit, describeTerminalExit, sessionKindName } from "../shared/terminal";
import { type SeenStatuses, isSeen } from "./seen-status";
import { type RowReview, type RowSubagents, describeReview, describeSubagents } from "./row-activity-format";
import { type Chord, type ChordKeys, DEFAULT_SHORTCUTS, matchesChord } from "../shared/shortcuts";

/** A line for the terminals that end with the app, as when it quits to uninstall or restart, or null when none runs. */
export function describeEndingTerminals(live: number): string | null {
	if (live <= 0) return null;
	return live === 1 ? "1 terminal is running and will be ended." : `${live} terminals are running and will be ended.`;
}

/** How many terminal and agent sessions the app itself runs, which end when it quits. Kept sessions are counted by `keptTerminalCount`. */
export function liveTerminalCount(sessions: readonly TerminalSession[]): number {
	return sessions.filter(session => session.state.kind === "running" && session.kept !== true).length;
}

/** How many kept terminal and agent sessions run in the session host, which go on when the app quits or restarts. */
export function keptTerminalCount(sessions: readonly TerminalSession[]): number {
	return sessions.filter(session => session.state.kind === "running" && session.kept === true).length;
}

/** A line for the kept sessions that go on when the app restarts or quits, or null when there are none. */
export function describeKeepingTerminals(kept: number): string | null {
	if (kept <= 0) return null;
	return kept === 1 ? "1 session keeps running in the background." : `${kept} sessions keep running in the background.`;
}

type Keys = ChordKeys;

/**
 * Copy and paste keys. In a terminal, Ctrl+C and Ctrl+V belong to the
 * program unless a setting shares them (`ctrlClipboardKey`), so on Linux and
 * Windows copying is Ctrl+Shift+C and pasting is Ctrl+Shift+V, as in most
 * terminals. On macOS they are Cmd+C and Cmd+V.
 */
export function clipboardKey(event: Keys, mac: boolean): "copy" | "paste" | null {
	if (event.type !== "keydown" || event.altKey) return null;
	const modified = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && event.shiftKey && !event.metaKey;
	if (!modified) return null;
	const key = event.key.toLowerCase();
	return key === "c" ? "copy" : key === "v" ? "paste" : null;
}

export const COPY_PASTE_GROUP_TITLE = "Copy and paste";
export const CTRL_COPY_PASTE_LABEL = "Copy and paste with Ctrl+C and Ctrl+V";
export const CTRL_COPY_PASTE_HINT = "Ctrl+C copies selected text; with nothing selected it stops the program, as before. Ctrl+V pastes text; with an image on the clipboard the program gets the key. Ctrl+Shift+C and Ctrl+Shift+V work either way.";
export const CTRL_COPY_PASTE_MAC = "For Linux and Windows. On macOS, Cmd+C and Cmd+V copy and paste.";
export const PROGRAM_COPY_LABEL = "Let programs copy to the clipboard";
export const PROGRAM_COPY_HINT = "For programs that copy through the terminal (OSC 52), such as Neovim, tmux, and agents over SSH. Anything that prints to a terminal, on a remote computer too, can then replace what is on the clipboard. No program can read it this way.";

export const EMOJI_GROUP_TITLE = "Emoji";
export const EMOJI_WIDTH_LABEL = "Count emoji as agents do";
export const EMOJI_WIDTH_HINT = "An emoji with a skin tone, one joined from several, and newer ones each take two columns, as Claude Code and Codex count them, so text after them lines up. zsh counts them the old way, so a command line with one can be drawn wrong there while you edit it. Applies to what is printed after you save, on phones once they open the terminal again.";

/**
 * Ctrl+C and Ctrl+V as copy and paste keys, while the
 * `terminalCtrlCopyPaste` preference is on (issue 901). Never on macOS.
 */
export function ctrlClipboardKey(event: Keys, mac: boolean, on: boolean): "copy" | "paste" | null {
	if (!on || mac || event.type !== "keydown" || !event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) return null;
	const key = event.key.toLowerCase();
	return key === "c" ? "copy" : key === "v" ? "paste" : null;
}

/** What Alt+Enter sends: ESC then CR, which agent CLIs and shells read as a new line rather than a submit. */
export const NEW_LINE_INPUT = "\x1b\r";

/**
 * Shift+Enter with no other modifier adds a new line, the same as Alt+Enter,
 * as in chat boxes. Only the key press counts, so one press adds one line.
 */
export function newLineKey(event: Keys): boolean {
	return event.type === "keydown" && event.key === "Enter" && event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey;
}

/** A link in a terminal opens on a click with Ctrl held, or Cmd on macOS, so a click to select text never opens one. */
export function opensLink(event: Pick<MouseEvent, "ctrlKey" | "metaKey">, mac: boolean): boolean {
	return mac ? event.metaKey : event.ctrlKey;
}

/**
 * Keys a terminal leaves to the app, to move between sessions without
 * leaving the keyboard: the previous or next session of the worktree, and
 * the chips, since Tab belongs to the program. Ctrl+PageUp and Ctrl+PageDown
 * as in most terminals and browsers; on macOS Cmd+Shift+[ and Cmd+Shift+].
 * The chips' key is the chord set in Settings, Shortcuts, Ctrl+Shift+S
 * (Cmd+Shift+S on macOS) until another is.
 */
export function sessionKey(event: Keys, mac: boolean, chipsChord: Chord = DEFAULT_SHORTCUTS["session-chips"]): "previous" | "next" | "chips" | null {
	if (matchesChord(event, chipsChord, mac)) return "chips";
	if (event.type !== "keydown" || event.altKey) return null;
	return mac ? macSessionKey(event) : otherSessionKey(event);
}

/** On macOS: Cmd+Shift+[ for the previous session and Cmd+Shift+] for the next, with no Ctrl. */
export function macSessionKey(event: Keys): "previous" | "next" | null {
	if (!event.metaKey || event.ctrlKey || !event.shiftKey) return null;
	const key = event.key;
	if (key === "[" || key === "{") return "previous";
	return key === "]" || key === "}" ? "next" : null;
}

/** On Linux and Windows: Ctrl+PageUp for the previous session and Ctrl+PageDown for the next, with no other modifier. */
export function otherSessionKey(event: Keys): "previous" | "next" | null {
	if (!event.ctrlKey || event.metaKey || event.shiftKey) return null;
	const key = event.key;
	return key === "PageUp" ? "previous" : key === "PageDown" ? "next" : null;
}

/**
 * The session a key on a focused chip moves to, from `current` among `ids`:
 * the arrows step and wrap around, Home and End jump to the first and the
 * last. Null for any other key.
 */
export function chipAfterKey(ids: readonly string[], current: string, key: string): string | null {
	const count = ids.length;
	const index = ids.indexOf(current);
	if (count === 0 || index === -1) return null;
	switch (key) {
		case "ArrowRight":
			return ids[(index + 1) % count]!;
		case "ArrowLeft":
			return ids[(index + count - 1) % count]!;
		case "Home":
			return ids[0]!;
		case "End":
			return ids[count - 1]!;
		default:
			return null;
	}
}

/** What another key on a focused chip does, as for closable tabs: Delete closes, F2 renames. */
export function chipCommand(key: string): "close" | "rename" | null {
	return key === "Delete" ? "close" : key === "F2" ? "rename" : null;
}

/** What a mouse button other than the main one does on a chip: a middle click closes it, as for tabs in a browser. */
export function chipButtonCommand(button: number): "close" | null {
	return button === 1 ? "close" : null;
}

/**
 * What closing a chip shows and where the keyboard goes. Closing the shown
 * chip shows the next open one after it, else the one before; closing another
 * keeps the shown one, which takes the focus. `show` is null when the shown
 * session stays, `focus` is null when no chip is left (then "+" takes it).
 * Null for a chip already being closed: that close does nothing.
 */
export function chipAfterClose(
	ids: readonly string[],
	id: string,
	{ shownId, closing, closingIds }: { shownId: string; closing: boolean; closingIds: readonly string[] },
): { show: string | null; focus: string | null } | null {
	if (closing) return null;
	if (id !== shownId) return { show: null, focus: shownId };
	const at = ids.indexOf(id);
	const open = (candidate: string) => !closingIds.includes(candidate);
	const next = ids.slice(at + 1).find(open) ?? ids.slice(0, at).reverse().find(open) ?? null;
	return { show: next, focus: next };
}

/**
 * The icon a chip shows, or null for the shell's `>_` (or an agent's star
 * without a brand). A chip shows what runs in it now, so a shell an agent left
 * behind (`endedAgent`) does not keep the agent's icon, unlike rows, which do.
 */
export function chipBrand(session: Pick<TerminalSession, "kind" | "shell" | "status"> & Partial<Pick<TerminalSession, "endedAgent" | "program" | "state" | "typed">>): AgentBrand | null {
	const typed = typedAgentName(session) === null ? undefined : session.typed;
	if (typed !== undefined) return typed.program;
	const { endedAgent: _ended, typed: _typed, ...running } = session;
	return agentBrand(running);
}

/** The name of the agent running in a Terminal chip, such as "Claude Code", or null when none was typed there or the session ended. */
export function typedAgentName(session: Pick<TerminalSession, "kind"> & Partial<Pick<TerminalSession, "state" | "typed">>): string | null {
	if (session.kind !== "terminal" || session.typed === undefined || session.state?.kind === "exited") return null;
	return agentById(session.typed.program).name;
}

/** The element id of a session's chip, so focus can be put on it from anywhere. */
export function sessionChipId(id: string): string {
	return `session-chip-${id}`;
}

/**
 * The short mark on the chip of a session that ended, such as "exit 0". A
 * running session has none, also a shell that went on after its agent ended:
 * nothing on the chip has exited, and how the agent ended is in the chip's
 * description. When the shell ends, the mark is the shell's.
 */
export function shortExit(state: TerminalSession["state"]): string | null {
	if (state.kind === "running") return null;
	if (state.exitCode !== null) return `exit ${state.exitCode}`;
	return state.signal ?? "ended";
}

/**
 * The words for a session's state beside its chips. A running agent still
 * waiting to be ready for its prompt chop or review says so, unless it waits
 * on the person. A session with a status mark says its status, such as
 * "Needs you: approval"; another says whether it runs or how it ended.
 */
export function describeTerminalState(session: Pick<TerminalSession, "state"> & Partial<Pick<TerminalSession, "kind" | "status" | "children" | "prompt" | "endedAgent" | "endedSetup">>): string {
	const waiting = pendingPromptWords(session);
	if (waiting !== null) return waiting;
	if (session.kind !== undefined && session.status !== undefined) {
		const marked = markedStateWords(statusSession({ ...session, kind: session.kind, status: session.status }));
		if (marked !== null) return marked;
	}
	return session.state.kind === "running" ? "Running" : describeTerminalExit(session.state);
}

/** A session as the status helpers read it: its children always listed, and how its agent ended only when it did. */
function statusSession(session: Pick<TerminalSession, "kind" | "state" | "status"> & Partial<Pick<TerminalSession, "children" | "endedAgent" | "endedSetup">>): Pick<TerminalSession, "kind" | "state" | "status" | "children"> & Partial<Pick<TerminalSession, "endedAgent" | "endedSetup">> {
	return { kind: session.kind, state: session.state, status: session.status, children: session.children ?? [], ...(session.endedAgent ? { endedAgent: session.endedAgent } : {}), ...(session.endedSetup ? { endedSetup: session.endedSetup } : {}) };
}

/** What a running agent still waiting to be ready for its prompt chop or review says, or null when it is not waiting. */
export function pendingPromptWords(session: Pick<TerminalSession, "state"> & Partial<Pick<TerminalSession, "status" | "prompt">>): string | null {
	// Waiting is said until the text went, unless the agent asks the person something meanwhile, such as whether to trust the folder.
	if (session.state.kind !== "running" || session.prompt?.state !== "pending" || session.status?.state === "blocked") return null;
	return session.prompt.what === "review" ? "Waiting to paste the review" : "Waiting to send the prompt";
}

/** The status words of a session with a status mark, such as "Needs you: approval", or null for one without. */
export function markedStateWords(full: ReturnType<typeof statusSession>): string | null {
	if (!hasStatusMark(full)) return null;
	const status = shownStatus(full);
	// How it ended is said in the same words as for any session, so a crash names its code.
	if (status.kind === "crashed" && full.state.kind === "exited") return `Crashed. ${describeTerminalExit(full.state)}`;
	const ended = endedProgram(full);
	if (status.kind === "crashed" && ended !== undefined) return `Crashed. ${describeAgentExit(ended)}`;
	// No count here: this is a live region, and a count would be spoken at every change of the children.
	return describeSessionState(full);
}

/** The shell's name, such as `zsh` for `/usr/bin/zsh`. */
export function shellName(shell: string): string {
	return shell.split(/[\\/]/).filter(Boolean).at(-1) ?? shell;
}

/** What the close control of a session says it does. */
export function closeTerminalLabel(session: Pick<TerminalSession, "state" | "name"> & Partial<Pick<TerminalSession, "kind">>): string {
	// Closing a multiplexer's chip hangs up on the client only; its server keeps the sessions.
	if (session.state.kind === "running" && session.kind === "multiplexer") return `Close ${session.name}. Its multiplexer sessions keep running`;
	return session.state.kind === "running" ? `Close ${session.name} and end its processes` : `Dismiss ${session.name}`;
}

/** The mark of a kind of session on its chip and in the "+" menu: `>_` for a shell, a star for an agent, a small 2x2 grid for a multiplexer. */
export function sessionKindMark(kind: TerminalSession["kind"]): string {
	return kind === "agent" ? "\u2726" : kind === "multiplexer" ? "\u229E" : ">_";
}

/**
 * What a chip says to assistive technology, beyond its name: its kind, how
 * it ended, whether the person has seen its status, and whether it printed
 * since it was last on screen. The same words are the chip's tooltip.
 */
export function describeSessionChip(session: Pick<TerminalSession, "kind" | "name" | "state" | "shell"> & Partial<Pick<TerminalSession, "status" | "children" | "endedAgent" | "endedSetup" | "typed">>, unseen: boolean, seen = false): string {
	const running = typedAgentName(session);
	const parts = [`${sessionKindName(session.kind)}, ${shellName(session.shell)}${running === null ? "" : `, running ${running}`}`];
	const status = session.status === undefined ? null : statusSession({ ...session, status: session.status });
	const ended = session.state.kind === "running" ? endedProgram(session) : undefined;
	// A shell that took over from an agent or setup says so, in the words the agent's end has everywhere else.
	if (ended !== undefined) parts.push(`${session.endedAgent?.name ?? WORKTREE_SETUP_SESSION_NAME} ended`, describeAgentExit(ended), "Now a shell");
	parts.push(...chipStatusParts(session.state, status, ended, seen));
	if (unseen) parts.push("New output since you last looked");
	return parts.join(". ");
}

/** The chip's words for its status, after its kind and how its agent ended: what a running session reports, or how an ended one ended. */
export function chipStatusParts(state: TerminalSession["state"], status: ReturnType<typeof statusSession> | null, ended: Pick<EndedSetup, "exitCode" | "signal"> | undefined, seen: boolean): string[] {
	if (status !== null && hasStatusMark(status) && state.kind === "running") return runningStatusParts(status, ended, seen);
	if (status !== null && hasStatusMark(status) && shownStatus(status).kind === "crashed" && state.kind === "exited") {
		return [seen ? `Crashed, seen. ${describeTerminalExit(state)}` : `Crashed. ${describeTerminalExit(state)}`];
	}
	return state.kind === "exited" ? [describeTerminalExit(state)] : [];
}

/** What a running session with a status mark reports: its status, what the program said, and its children that need saying. */
function runningStatusParts(status: ReturnType<typeof statusSession>, ended: Pick<EndedSetup, "exitCode" | "signal"> | undefined, seen: boolean): string[] {
	const parts: string[] = [];
	// A running agent that never reported says nothing more, as before the protocol. The end of an agent was said just above.
	const shown = shownStatus(status);
	if (shown.kind !== "unknown" && !(ended !== undefined && status.status === null)) parts.push(describeSessionState(status, seen));
	// What the program said, such as "approve Write: src/a.ts". It was cleaned up when it was read.
	if (status.status?.message) parts.push(shortMessage(status.status.message));
	// Its children that run or reported an error, such as "3 tasks: 1 needs you, 2 working".
	const children = describeNotableChildren(status);
	if (children !== "") parts.push(children);
	return parts;
}

/** One session with a status mark on a sidebar row: its initial, its status, and its name and status in words. */
export interface RowSessionMark {
	id: string;
	/** Such as "C" for "Codex", or "Co" beside "Claude Code" (see `sessionInitials`). */
	initial: string;
	/** The agent's icon to show instead of `initial`, or null for letters. */
	brand: AgentBrand | null;
	status: ShownStatus;
	/** Its subagents mark (issue 559): how many of its children run or reported an error, the most urgent of their statuses, and their words. Null when there are none. */
	subagents: RowSubagents | null;
	/** Its review mark (issue 559): its running children named as reviewers, or null when none runs. */
	review: RowReview | null;
	/** Whether the person has seen this Done, Error, or crash (see ../seen-status.ts). */
	seen: boolean;
	/** Whether it is a sleeping chip's agent, not started (issue 554): drawn dimmed, with no status. Its `status` is then unknown. */
	asleep: boolean;
	/** Such as "Codex: Needs you: approval. approve Write: src/a.ts. 2 subagents running: review working; tests working. Reviewing", "Codex: Done, seen", or "Codex: not started". */
	words: string;
}

/**
 * An agent's chip that sleeps on the row (issue 554): saved at the last quit
 * and not started yet, or put to sleep (issue 533). Nothing runs in it, so it
 * never counts as running.
 */
export interface SleepingRowSession {
	sleeping: true;
	/** The sleeping chip's id. */
	id: string;
	/** What its chip says, such as "Claude Code" (see `sleepingChipName`). */
	name: string;
	/** Its agent's icon (see `sleepingChipBrand`), or null for letters. */
	brand: AgentBrand | null;
}

/** What a row shows marks for: its sessions, and its sleeping agents' chips, in the order of its chips. */
export type RowSession = TerminalSession | SleepingRowSession;

/** The words for a mark of an agent not started, such as "Claude Code: not started". */
export function describeNotStarted(name: string): string {
	return `${name}: not started`;
}

function isAsleep(session: RowSession): session is SleepingRowSession {
	return "sleeping" in session;
}

/**
 * How many places a sidebar row has for marks. With more marks than that, one
 * place goes to a count of the rest, such as "+4", so the row stays inside a
 * narrow sidebar (issue 240).
 */
export const ROW_AGENT_MARKS = 3;

/**
 * What a sidebar row shows of its worktree's sessions: a mark for each agent
 * and each session whose program reported a status, in the order given (the
 * worktree's chips' order), a count of the other running sessions, and all of
 * it as one sentence for the row's description. `marks` holds every one. Past
 * `ROW_AGENT_MARKS`, the row shows only `shown`, the most urgent marks, the
 * first in that order first among equals, and `hidden` counts and names the rest. The
 * sentence always names every one.
 */
export function describeRowSessions(sessions: readonly RowSession[], seen: SeenStatuses = {}): { marks: RowSessionMark[]; shown: RowSessionMark[]; hidden: { count: number; words: string }; others: number; othersWords: string; sentence: string } {
	const marked = sessions.filter(session => isAsleep(session) || hasStatusMark(session));
	const brands = marked.map(session => isAsleep(session) ? session.brand : agentBrand(session));
	// Only the sessions shown as letters need telling apart by them.
	const lettered = marked.filter((_, index) => brands[index] === null);
	const initials = sessionInitials(lettered.map(session => session.name));
	const marks = marked.map((session, index): RowSessionMark => {
		const initial = brands[index] === null ? initials[lettered.indexOf(session)]! : "";
		if (isAsleep(session)) return { id: session.id, initial, brand: session.brand, status: { kind: "unknown" }, subagents: null, review: null, seen: false, asleep: true, words: describeNotStarted(session.name) };
		const wasSeen = isSeen(seen, session);
		const name = statusName(session);
		const subagents = describeSubagents(name, session);
		const review = describeReview(name, session);
		return {
			id: session.id,
			initial,
			brand: brands[index]!,
			status: shownStatus(session),
			subagents,
			review,
			seen: wasSeen,
			asleep: false,
			// The row says its children with their names, where the chip only counts them.
			words: describeSessionStatus(session, wasSeen, [subagents?.sentence, review?.sentence].filter(Boolean).join(". ")),
		};
	});
	const others = sessions.filter(session => !isAsleep(session) && !hasStatusMark(session) && session.state.kind === "running").length;
	const othersWords = others === 0 ? "" : marks.length > 0 ? describeOtherSessions(others) : describeRunningSessions(others);
	const parts = marks.map(mark => `${mark.words}.`);
	if (others > 0) parts.push(`${othersWords}.`);
	const { shown, hidden } = fitMarks(marks);
	return { marks, shown, hidden, others, othersWords, sentence: parts.join(" ") };
}

/** The marks a row has places for, as `describeRowSessions` says, and the rest as a count with their words. */
function fitMarks(marks: readonly RowSessionMark[]): { shown: RowSessionMark[]; hidden: { count: number; words: string } } {
	if (marks.length <= ROW_AGENT_MARKS) return { shown: [...marks], hidden: { count: 0, words: "" } };
	// A child that needs the person makes its session need them too. An unseen status asks more of the person than the same status seen.
	// An agent not started asks nothing of the person, so it is the first to go behind the count.
	const rank = (mark: RowSessionMark) => mark.asleep ? Number.MAX_SAFE_INTEGER : Math.min(urgencyRank(mark.status.kind) * 2 + (mark.seen ? 1 : 0), mark.subagents ? urgencyRank(mark.subagents.status.kind) * 2 : Infinity);
	const kept = new Set([...marks].sort((one, other) => rank(one) - rank(other)).slice(0, ROW_AGENT_MARKS - 1));
	const rest = marks.filter(mark => !kept.has(mark));
	const words = `${rest.length} more: ${rest.map(mark => `${mark.words}.`).join(" ")}`;
	return { shown: marks.filter(mark => kept.has(mark)), hidden: { count: rest.length, words } };
}

/** The words for running sessions beside agents, such as "2 other sessions running". */
export function describeOtherSessions(count: number): string {
	return count === 1 ? "1 other session running" : `${count} other sessions running`;
}

/** The sidebar's words for how many sessions of a worktree run, such as "2 sessions running". */
export function describeRunningSessions(count: number): string {
	return count === 1 ? "1 session running" : `${count} sessions running`;
}

/** The warning in the Done dialog for a worktree where sessions still run. */
export function describeDoneSessionsWarning(running: number): string {
	return running === 1
		? "A session is running in this worktree. Removing the worktree ends it and everything running in it."
		: `${running} sessions are running in this worktree. Removing the worktree ends them and everything running in them.`;
}

/**
 * Whether output leaves the terminal on the alternate screen, which
 * full-screen programs such as vim, less, and htop draw on. They switch to it
 * with `CSI ? 1049 h` (or the older 1047 and 47) and back with `l`.
 */
export function leftInAlternateScreen(data: string): boolean {
	let on = -1;
	let off = -1;
	for (const mode of ["1049", "1047", "47"]) {
		on = Math.max(on, data.lastIndexOf(`\x1b[?${mode}h`));
		off = Math.max(off, data.lastIndexOf(`\x1b[?${mode}l`));
	}
	return on > off;
}

/**
 * Whether a drawn terminal changes its session's size for a moment after it
 * drew a part, so the program draws its whole screen again (issue 709). Only
 * after a part that starts the screen afresh: the session read once more, on
 * the first show, after more was kept off screen than the window holds, or
 * after the window fell behind. That text starts somewhere in the middle of
 * the output, so a full-screen program is drawn from half a picture. A part
 * that does not start afresh is the output as printed, and draws right.
 *
 * Full-screen means on the alternate screen, as vim, less, and htop are, or a
 * coding agent, which draws its whole screen in the normal one: an agent
 * session whose agent still runs, or an agent typed into a Terminal chip
 * (known on Linux only). A shell at its prompt is left alone: a size change
 * makes some shells print their prompt again. An empty read, as a session
 * that just started gives, has nothing to draw again.
 */
export function redrawsAfter(draw: { data: string; reset: boolean }, session: Pick<TerminalSession, "kind" | "state" | "endedAgent" | "typed"> | undefined): boolean {
	return draw.reset && draw.data !== "" && drawsWholeScreen(leftInAlternateScreen(draw.data), session);
}

/** Whether a session's program is a full-screen one, as `redrawsAfter` means it: `alternate` says that its terminal is on the alternate screen. */
export function drawsWholeScreen(alternate: boolean, session: Pick<TerminalSession, "kind" | "state" | "endedAgent" | "typed"> | undefined): boolean {
	// An ended session has no program to draw again.
	if (session?.state.kind === "exited") return false;
	if (alternate) return true;
	if (session === undefined) return false;
	return (session.kind === "agent" && session.endedAgent === undefined) || session.typed !== undefined;
}

/** The toast when running sessions ended because their worktree is no longer listed. One per worktree. */
export function describeOrphanTerminal(path: string, count = 1): string {
	const what = count === 1 ? "the session" : `${count} sessions`;
	return `Ended ${what} in ${path}, because Timber no longer lists that worktree`;
}
