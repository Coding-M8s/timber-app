import { CHOPS_DEFINITION, CHOPS_FAVORITES_HEADING, CHOPS_REST_HEADING } from "../mainview/chops-panel-format";
import { PROMPT_WAITS_WARNING, describeChopsFile, describeNewAgentChoice } from "../mainview/chop-format";
import { type PromptTarget, promptTarget, runningAgents, waitsOnPerson } from "../mainview/agent-sessions";
import { messageOf } from "../shared/error-message";
import { arrangeChops } from "../shared/chop-order";
import { CHOP_KINDS, type ChopKind, type ChopList, type ChopOptions, type ChopSource, type ListedChop, shownChop } from "../shared/chops";
import { PHONE_COLS, PHONE_ROWS } from "../shared/phone/action-params";
import type { PhoneEngine } from "../shared/phone/methods";
import type { TerminalSession } from "../shared/terminal";

/**
 * What the phone's Chops view shows and runs (issue 916), without React: the
 * desktop's chops, read-only, in the groups and order of its panel, with a
 * tab for each kind.
 */

const KIND_LABELS: Record<ChopKind, string> = { command: "Commands", prompt: "Prompts" };

/** Where a chop comes from, in a row's few words. */
const SOURCE_WORDS: Record<ChopSource, string> = {
	"repository-file": ".timber",
	"personal-repository": "this repository",
	"personal-every": "every repository",
};

/** A repository's chops and what the settings say about them, read together. */
export interface ChopsRead {
	list: ChopList;
	/** Null for a repository not in the app's list, which `list` says too. */
	options: ChopOptions | null;
}

export async function readChops(engine: Pick<PhoneEngine, "listChops" | "readChopOptions">, repository: string): Promise<ChopsRead> {
	const [list, options] = await Promise.all([engine.listChops({ repository }), engine.readChopOptions(repository)]);
	return { list, options };
}

export interface ChopRow {
	chop: ListedChop;
	/** Where it comes from, in a few words. */
	source: string;
	/** What it does: its description, or the first line of its text. */
	detail: string;
}

export interface ChopGroup {
	/** "Favorites" or "Other chops", or null when no chop of the kind is a favorite, as in the panel. */
	heading: string | null;
	rows: ChopRow[];
}

export type ChopsView =
	/** Nothing to list, and why. `problem` for a failure. */
	| { shows: "note"; text: string; problem: boolean }
	| { shows: "chops"; kinds: { kind: ChopKind; label: string; count: number }[]; groups: ChopGroup[]; empty: string | null; fileProblem: string | null };

export const CHOPS_OFF = "Chops are off. Turn on Use chops in Settings, Chops on the desktop.";

/** The chops of one kind as the desktop's panel lists them: favorites first, each part in the person's order. */
export function chopsView({ list, options }: ChopsRead, kind: ChopKind): ChopsView {
	if (list.outcome !== "listed") return { shows: "note", text: list.message, problem: true };
	if (options === null) return { shows: "note", text: "The chops could not be read.", problem: true };
	if (!options.use) return { shows: "note", text: CHOPS_OFF, problem: false };
	const file = describeChopsFile(list.file, list.path);
	const fileProblem = file?.tone === "problem" ? file.text : null;
	const arranged = arrangeChops(list.chops, options.arrangement).filter(({ chop }) => chop.kind === kind);
	const rowsOf = (favorite: boolean) => arranged.filter(entry => entry.favorite === favorite).map(({ chop }) => rowOf(chop));
	const favorites = rowsOf(true);
	const rest = rowsOf(false);
	const groups: ChopGroup[] = [];
	if (favorites.length > 0) groups.push({ heading: CHOPS_FAVORITES_HEADING, rows: favorites });
	if (rest.length > 0) groups.push({ heading: favorites.length > 0 ? CHOPS_REST_HEADING : null, rows: rest });
	return {
		shows: "chops",
		kinds: CHOP_KINDS.map(each => ({ kind: each, label: KIND_LABELS[each], count: list.chops.filter(chop => chop.kind === each).length })),
		groups,
		empty: groups.length > 0 ? null : list.chops.length === 0 ? `${CHOPS_DEFINITION} None yet. Make one on the desktop.` : `No ${KIND_LABELS[kind].toLowerCase()} yet. Make one on the desktop.`,
		fileProblem,
	};
}

const rowOf = (chop: ListedChop): ChopRow => ({ chop, source: SOURCE_WORDS[chop.source], detail: chop.description !== "" ? chop.description : chop.text.trimStart().split("\n", 1)[0]! });

/** The choice of a new agent. No session id has this form. */
export const NEW_AGENT = "\0new";

/** Where a prompt would go if nobody is asked: a session's id, `NEW_AGENT`, or null when the person must choose. */
function placeOf(target: PromptTarget): string | null {
	return target.kind === "new" ? NEW_AGENT : target.kind === "session" ? target.session : null;
}

/** Where a prompt goes when its sheet opens, by the desktop's own rule (`promptTarget`). */
export const firstPlace = (sessions: readonly TerminalSession[], worktree: string): string | null => placeOf(promptTarget(sessions, worktree));

export interface PromptPlaces {
	choices: { id: string; label: string; blocked: string | null }[];
	/** The choice marked now, or null. */
	chosen: string | null;
	/** Why the prompt cannot be sent yet, or null. */
	blocker: string | null;
	/** What to know before sending to the chosen agent, or null. */
	warning: string | null;
}

/**
 * Where a prompt chop can go, and where it goes now. `tapped` is the person's
 * own choice; without one, `first` holds only while the desktop's rule still
 * gives it, so an agent that starts to wait on the person, or ends, is never
 * sent to, or replaced by another, without a tap.
 */
export function promptPlaces(chop: ListedChop, sessions: readonly TerminalSession[], worktree: string, options: ChopOptions | null, first: string | null, tapped: string | null): PromptPlaces {
	const running = runningAgents(sessions, worktree);
	// An agent the chop names may be missing on the desktop, which then says so; the default agent's reason is known here.
	const missing = chop.agent !== null ? null : options?.newAgent.reason ?? null;
	const choices = [
		...running.map(session => ({ id: session.id, label: session.name, blocked: null })),
		{ id: NEW_AGENT, label: describeNewAgentChoice(chop.agent ?? options?.newAgent.name ?? null), blocked: missing },
	];
	const wanted = tapped ?? (first === firstPlace(sessions, worktree) ? first : null);
	const chosen = choices.find(choice => choice.id === wanted && choice.blocked === null)?.id ?? null;
	const waiting = running.find(session => session.id === chosen && waitsOnPerson(session));
	return {
		choices, chosen,
		blocker: chosen !== null ? null : running.length === 0 && missing !== null ? missing : "Choose where the prompt goes.",
		warning: waiting === undefined ? null : PROMPT_WAITS_WARNING,
	};
}

/** What the run sheet says above the text: what the chop is for, and for one from the repository, whose text it is. */
export function chopNotes(chop: ListedChop, path: string): string[] {
	const notes = chop.description === "" ? [] : [chop.description];
	if (chop.source === "repository-file") notes.push(`It comes from ${path}, which anyone who can change the repository can change. It ${chop.kind === "prompt" ? "is sent" : "runs"} exactly as shown.`);
	return notes;
}

export type ChopRun =
	| { outcome: "started"; session: TerminalSession }
	/** The chop is another now: what to show before it can run. */
	| { outcome: "changed"; chop: ListedChop; message: string }
	| { outcome: "not-started"; message: string };

/** Runs a chop as it is shown, in a new session or, for a prompt, in the running agent `session` names. `defaultAgent` is the one the sheet named for a new session. An error, such as no answer, is a message in its own words. */
export async function runShownChop(engine: Pick<PhoneEngine, "runChop">, place: { repository: string; worktree: string }, chop: ListedChop, session: string | null, defaultAgent: string | null): Promise<ChopRun> {
	const told = chop.kind === "prompt" && chop.agent === null && session === null && defaultAgent !== null ? { newAgent: defaultAgent } : {};
	try {
		const result = await engine.runChop({ ...place, chop: chop.name, cols: PHONE_COLS, rows: PHONE_ROWS, shown: { ...shownChop(chop), ...told }, ...(session === null ? {} : { session }) });
		switch (result.outcome) {
			case "opened":
			case "sent":
				return { outcome: "started", session: result.session };
			case "changed":
				return { outcome: "changed", chop: result.chop, message: `${result.message} Read it again before you run it.` };
			case "needs-approval":
				return { outcome: "changed", chop: result.chop, message: `${result.chop.name} needs your approval. Read it again before you run it.` };
			default:
				return { outcome: "not-started", message: result.message };
		}
	} catch (error) {
		return { outcome: "not-started", message: messageOf(error) };
	}
}
