import type { Terminal } from "@xterm/xterm";
import nacl from "tweetnacl";
import type { AgentId } from "./agent-registry";
import type { StatusKind } from "./program-status";
import { type TerminalSession, runningAgent } from "./terminal";

/**
 * Reads the question an agent waits on, and its choices, from the rows its terminal shows (issue 1163, see
 * docs/phone.md). The phone's answer buttons and the Orchestration board's cards (issue 1228) read with this one.
 * Claude Code and Codex say over the Program Status Protocol that they wait, and for what, but not what the choices
 * are: those are only on the screen. The forms here are the ones Claude Code 2.1.355 and Codex CLI 0.179.0 drew on
 * 2026-12-22 (tests/fixtures/agent-questions). In each, the choice's digit answers at once, with no Enter.
 *
 * Anything that is not exactly such a form is null, and then no buttons show: another agent, several choices at once, a
 * dialog cut off by a short terminal, and one whose text field takes what is typed, where a digit would be a letter.
 * Pure, so it is tested on recorded screens.
 */
export interface AgentQuestion {
	choices: AgentChoice[];
	/** The dialog's words over its choices, such as the command it asks about, a line each as the terminal has them. */
	asked: string;
	/** Which question it is, by every row of its dialog: the same choices under another command are another question. However it is wrapped, and whichever choice is marked, it stays the same. */
	id: string;
}

/** What the terminal shows: the program's rows from the top, and its cursor. */
export interface TerminalScreenRows {
	rows: readonly string[];
	cursor: { x: number; y: number };
	/** How each row's text is colored (`screenLooks`), where a reader needs it: only ./question-taps.ts does. */
	looks?: readonly string[];
}

/** A terminal that draws a session, as far as a question is read from it. */
export interface QuestionScreen {
	/** Null while it is not to be read: something is still being drawn. */
	screen(): TerminalScreenRows | null;
	/** Hears each time it drew. Returns the function that stops. */
	onDrawn(listener: () => void): () => void;
}

export interface AgentChoice {
	/** The digit that picks it. */
	key: string;
	label: string;
	/** What the agent says about it, or "". */
	detail: string;
}

export interface Form {
	/** The mark in front of the picked choice. */
	marker: string;
	/** The dialog's first row, looked for upward from the choices. */
	top: RegExp;
	/** What the last rows say, as its parts, while a digit picks a choice. */
	foot(parts: readonly string[]): boolean;
	/** Where a choice's label ends and what is said about it begins, given its rows with the indent off. */
	words(rows: readonly string[]): Pick<AgentChoice, "label" | "detail">;
	/** The choices with a button, or null when these are not the ones the form has. */
	offered(choices: AgentChoice[]): AgentChoice[] | null;
	/** While a digit picks a choice the cursor is on the mark. In a text field it is behind the text. */
	cursorOnMark: boolean;
}

const wrapped = (rows: readonly string[]) => rows.join(" ").replace(/\s+/g, " ").trim();
/** All its rows are the label. */
const labelOnly = (rows: readonly string[]) => ({ label: wrapped(rows), detail: "" });
const every = (choices: AgentChoice[]) => choices;

/** Claude Code draws a rule over a dialog, from the screen's left edge to its right one. */
const CLAUDE_TOP = /^[─▔]{10,}$/;
const CLAUDE_CANCEL = "esc to cancel";
/** Picking one of these opens a text field instead of answering. */
const CLAUDE_TYPES = { question: "Type something else", plan: "Tell Claude what to change" } as const;

const CLAUDE_PERMISSION: Form = {
	marker: "❯",
	top: CLAUDE_TOP,
	foot: parts => parts.at(-1) === CLAUDE_CANCEL,
	words: labelOnly,
	offered: choices => choices.filter(({ label }) => !label.startsWith(CLAUDE_TYPES.plan)),
	cursorOnMark: true,
};

const CLAUDE_QUESTION: Form = {
	marker: "❯",
	top: CLAUDE_TOP,
	foot: parts => parts.at(-1) === CLAUDE_CANCEL && parts.includes("enter to select"),
	words: rows => ({ label: rows[0]!.trim(), detail: wrapped(rows.slice(1)) }),
	// A question ends with the choice to type an answer. Several questions end with a screen of their own, to submit.
	offered(choices) {
		if (choices.at(-1)?.label === CLAUDE_TYPES.question) return choices.slice(0, -1);
		return choices.map(choice => choice.label).join() === "Submit answers,Cancel" ? choices : null;
	},
	cursorOnMark: true,
};

const CODEX_PERMISSION: Form = {
	marker: "›",
	top: /^ {2}Would you like to /,
	foot: parts => parts.join() === "Press enter to confirm or esc to cancel",
	words: labelOnly,
	offered: every,
	// Codex leaves its cursor anywhere. Its foot says when a field is open.
	cursorOnMark: false,
};

const CODEX_QUESTION: Form = {
	marker: "›",
	top: /^ {2}Question \d+\/\d+ \(/,
	// With its notes open, a digit is a letter of them, and the foot begins otherwise.
	foot: parts => parts[0] === "tab to add notes" && parts.at(-1) === "esc to interrupt" && parts.some(part => part === "enter to submit answer" || part === "enter to submit all"),
	words(rows) {
		const [first = "", ...more] = rows;
		const [label = "", ...about] = first.split(/\s{2,}/);
		return { label, detail: wrapped([...about, ...more]) };
	},
	offered: every,
	// Codex leaves its cursor anywhere. Its foot says when a field is open.
	cursorOnMark: false,
};

export const FORMS: Partial<Record<AgentId, Partial<Record<StatusKind, Form>>>> = {
	claude: { permission: CLAUDE_PERMISSION, question: CLAUDE_QUESTION },
	codex: { permission: CODEX_PERMISSION, question: CODEX_QUESTION },
};

/** Whether an agent's questions are read at all, so nothing looks at the screen of any other. */
export const readsQuestionsOf = (agent: AgentId | undefined): boolean => agent !== undefined && FORMS[agent] !== undefined;

/** What the session's agent waits for, or null while its question is not to be read: it does not say that it waits, or the terminal takes nothing. */
export function askedOf(session: TerminalSession, takes: boolean, reads: (agent: AgentId | undefined) => boolean = readsQuestionsOf): { agent: AgentId; kind: StatusKind } | null {
	const agent = runningAgent(session);
	const kind = session.status?.state === "blocked" ? session.status.kind : null;
	return takes && kind !== null && agent !== undefined && reads(agent) ? { agent, kind } : null;
}

/** The question on the screen, or null when it is not read with certainty. */
export function readAgentQuestion(agent: AgentId, kind: StatusKind | null, screen: TerminalScreenRows): AgentQuestion | null {
	const form = kind === null ? undefined : FORMS[agent]?.[kind];
	if (form === undefined) return null;
	const rows = screen.rows.map(row => row.trimEnd());
	const foot = footOf(rows);
	if (foot === null || !form.foot(foot.parts)) return null;
	const list = choicesOf(rows, foot.start, form);
	if (list === null || (form.cursorOnMark && (screen.cursor.y !== list.mark.y || screen.cursor.x !== list.mark.x))) return null;
	const top = rows.slice(0, list.start).findLastIndex(row => form.top.test(row));
	const offered = top === -1 ? null : form.offered(list.choices);
	if (offered === null || offered.length === 0) return null;
	return { choices: offered, asked: askedWords(rows.slice(top, list.start)), id: questionId(rows.slice(top, foot.start), form.marker) };
}

/** A dialog's rows without its rules, the bar beside a quoted question, and their common indent, and with one blank row where there were several. */
function askedWords(rows: readonly string[]): string {
	const words = rows.filter(row => !/^\s*[─▔╌]+$/.test(row)).map(row => row.replace(/^(\s*)│ ?/, "$1").trimEnd());
	const indent = Math.min(...words.filter(row => row !== "").map(row => row.length - row.trimStart().length));
	return words.map(row => row.slice(indent)).join("\n").replace(/\n{3,}/g, "\n\n").replace(/^\n+|\n+$/g, "");
}

/** A short name for a dialog's rows, without its rules, its mark, and where its lines break. Not its foot, which says more in a wide terminal. */
export function questionId(rows: readonly string[], marker: string): string {
	const said = rows.map(row => row.trimStart().startsWith(`${marker} `) ? row.replace(marker, " ") : row).join(" ").replace(/[─▔╌│]/g, " ").replace(/\s+/g, " ").trim();
	// As base64url writes it, which the phone's own channel has a helper for: nothing of the phone's is brought in here.
	return btoa(String.fromCharCode(...nacl.hash(new TextEncoder().encode(said)).slice(0, 16))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The rows of the program's own screen in xterm, whatever part of its history is in view. */
export function screenRows(terminal: Pick<Terminal, "rows" | "buffer">): TerminalScreenRows {
	const { active } = terminal.buffer;
	return {
		rows: Array.from({ length: terminal.rows }, (_, row) => active.getLine(active.baseY + row)?.translateToString(true) ?? ""),
		cursor: { x: active.cursorX, y: active.cursorY },
	};
}

/** How each of those rows is colored: the colors of its text from left to right, each once per run. */
export function screenLooks(terminal: Pick<Terminal, "rows" | "buffer">): string[] {
	const { active } = terminal.buffer;
	return Array.from({ length: terminal.rows }, (_, row) => {
		const line = active.getLine(active.baseY + row);
		const runs: string[] = [];
		for (let col = 0; col < (line?.length ?? 0); col += 1) {
			const cell = line!.getCell(col)!;
			const look = `${cell.getFgColorMode()} ${cell.getFgColor()} ${cell.isDim()}`;
			if (cell.getChars().trim() !== "" && runs.at(-1) !== look) runs.push(look);
		}
		return runs.join(",");
	});
}

/** The last paragraph on the screen, as its parts, which a narrow terminal wraps between two of them. */
export function footOf(rows: readonly string[]): { start: number; end: number; parts: string[] } | null {
	const end = rows.findLastIndex(row => row !== "") + 1;
	if (end === 0) return null;
	const start = rows.slice(0, end).lastIndexOf("") + 1;
	return { start, end, parts: rows.slice(start, end).flatMap(row => row.trim().split(/ [·|] /)) };
}

/**
 * The choices right over the foot, a blank row between: numbered from 1 in one column, one of them marked, and
 * under each only rows indented as its label is. A row of any other kind, such as the "1 more line" of a dialog that does not fit, is none of it.
 */
export function choicesOf(rows: readonly string[], foot: number, form: Form): { start: number; mark: { x: number; y: number }; choices: AgentChoice[]; spans: [top: number, bottom: number][] } | null {
	const end = foot - 1;
	const start = rows.slice(0, Math.max(end, 0)).lastIndexOf("") + 1;
	const block = rows.slice(start, Math.max(end, start));
	const marked = block.flatMap((row, at) => row.trimStart().startsWith(`${form.marker} `) ? [at] : []);
	const digitAt = /^\s*\S (?=\d\. )/.exec(block[marked[0] ?? 0] ?? "")?.[0].length;
	if (marked.length !== 1 || digitAt === undefined) return null;
	const first = block.findIndex(row => numberOf(row, digitAt, form.marker) === 1);
	if (first === -1) return null;
	const grouped = groupsOf(block.slice(first), digitAt, form.marker);
	if (grouped === null || grouped.length < 2) return null;
	return { start: start + first, mark: { x: digitAt - 2, y: start + marked[0]! }, choices: grouped.map((own, at) => ({ key: String(at + 1), ...form.words(own) })), spans: spansOf(grouped, start + first) };
}

/** The first and last screen row of each group of rows, the first group starting at `top`. */
export function spansOf(groups: readonly (readonly string[])[], top: number): [top: number, bottom: number][] {
	let at = top;
	return groups.map(group => [at, (at += group.length) - 1]);
}

/** The number a row's choice has, when its digit is in the choices' column with nothing but the mark before it, or null. */
function numberOf(row: string, digitAt: number, marker: string): number | null {
	const before = row.slice(0, digitAt).trim();
	const digit = /^([1-9])\. \S/.exec(row.slice(digitAt))?.[1];
	return digit === undefined || (before !== "" && before !== marker) ? null : Number(digit);
}

/** Each choice's rows, with the indent off, or null when the numbers do not follow each other or a row belongs to no choice. */
export function groupsOf(rows: readonly string[], digitAt: number, marker: string): string[][] | null {
	const groups: string[][] = [];
	const labelAt = digitAt + "1. ".length;
	for (const row of rows) {
		const number = numberOf(row, digitAt, marker);
		if (number === groups.length + 1) groups.push([row.slice(labelAt)]);
		else if (number === null && row.slice(0, labelAt).trim() === "") groups.at(-1)?.push(row.slice(labelAt));
		else return null;
	}
	return groups;
}
