import { type Form, type TerminalScreenRows, FORMS, choicesOf, footOf, groupsOf, questionId, spansOf } from "./agent-question";
import type { AgentId } from "./agent-registry";
import type { StatusKind } from "./program-status";

/**
 * Where on a terminal's screen a tap answers the question an agent waits on, and which keys it takes (issue 1209, see
 * docs/phone.md). The phone's Terminal screen reads with this. Its numbered forms are those of ./agent-question.ts,
 * which the answer buttons read; this adds what a button cannot do: ticking several answers, the field for typed text,
 * a dialog with no numbers, and the question cards of Grok Build and OpenCode.
 *
 * The forms are the ones recorded on 2026-12-22 and 2026-12-27 (tests/fixtures/agent-questions and
 * agent-question-taps). Anything else gives no target, and a tap then sends nothing. Pure, so it is tested on recorded
 * screens.
 */

export const ARROW_UP = "\x1b[A";
export const ARROW_DOWN = "\x1b[B";

export interface TapTarget {
	/** Finds it again once the screen is drawn anew. */
	name: string;
	/** The rows of the program's screen it takes, both inside, and its columns, the last one outside. */
	top: number;
	bottom: number;
	left: number;
	right: number;
	/** The arrow that has to go first, to bring the agent's mark to it, or null when the mark does not matter or is there. */
	arrow: typeof ARROW_UP | typeof ARROW_DOWN | null;
	/** Then this key, or none: the mark on a typed choice opens its field. */
	key: string | null;
	/** Whether the key answers. A tick, the next question, and opening a field do not. */
	answers: boolean;
	/** It takes typed text: the phone's keyboard opens for it. */
	types: boolean;
	/** What it showed: a box "x" or "-", what sends them one of those for each box, and else "". A tap sends nothing once this is another. */
	seen: string;
}

export interface QuestionTaps {
	/** Which question it is. The same while boxes are ticked, the mark moves, and text is typed into its field. */
	id: string;
	/** A field for typed text is open, so what is typed goes into the question. */
	field: boolean;
	/** The row of the choice the agent's mark is on, where the arrows move it (Claude Code), or null. */
	mark: number | null;
	targets: TapTarget[];
}

type Reader = (screen: TerminalScreenRows) => QuestionTaps | null;
type Span = [top: number, bottom: number];

const WHOLE = { left: 0, right: Number.MAX_SAFE_INTEGER };
const row = ([top, bottom]: Span) => ({ top, bottom, ...WHOLE });
/** A word of one row that is a target, or null when the row has it not. */
function word(rows: readonly string[], y: number, pattern: RegExp): { top: number; bottom: number; left: number; right: number } | null {
	const found = pattern.exec(rows[y] ?? "");
	return found === null ? null : { top: y, bottom: y, left: found.index, right: found.index + found[0].length };
}
const toward = (from: number, to: number): TapTarget["arrow"] => from === to ? null : from < to ? ARROW_DOWN : ARROW_UP;
/** A box as a target shows it, however its agent draws it. */
const shownBox = (box: string): string => /[x✓✔]/.test(box) ? "x" : "-";

/* Claude Code */

const CLAUDE_TOP = /^[─▔]{10,}$/;
const TRUST = "Trust this folder?";
const TRUST_ROW = /^( *)(?:❯ )? *(No, exit|Yes, I trust this folder)$/;

/** The foot, and the paragraph over it, under one of Claude Code's dialog rules. */
function claudeDialog(rows: readonly string[]) {
	const foot = footOf(rows);
	if (foot === null || foot.parts.at(-1) !== "esc to cancel") return null;
	const end = foot.start - 1;
	const start = rows.slice(0, Math.max(end, 0)).lastIndexOf("") + 1;
	const top = rows.slice(0, start).findLastIndex(line => CLAUDE_TOP.test(line));
	return top === -1 ? null : { foot, start, top, block: rows.slice(start, Math.max(end, start)) };
}

type Dialog = NonNullable<ReturnType<typeof claudeDialog>>;

/** "Trust this folder?": two choices with no numbers, one marked, which the arrows move and Enter confirms. */
function claudeTrust(rows: readonly string[], cursor: TerminalScreenRows["cursor"], { foot, start, top, block }: Dialog): QuestionTaps | null {
	if (rows[top + 1]?.trim() !== TRUST || !foot.parts.includes("enter to confirm") || block.length !== 2) return null;
	const labels = block.map(line => TRUST_ROW.exec(line)?.[2]);
	const marks = block.flatMap((line, at) => line.trimStart().startsWith("❯ ") ? [at] : []);
	if (labels.includes(undefined) || labels[0] === labels[1] || marks.length !== 1) return null;
	const mark = marks[0]!;
	if (cursor.y !== start + mark || cursor.x !== block[mark]!.indexOf("❯")) return null;
	return {
		id: questionId(rows.slice(top, foot.start), "❯"),
		field: false,
		mark,
		targets: labels.map((label, at) => ({ name: `trust:${label!}`, ...row([start + at, start + at]), arrow: toward(mark, at), key: "\r", answers: true, types: false, seen: "" })),
	};
}

const SUBMIT_ROW = /^ *(?:❯ )? *(Submit|Next)$/;
const BOX = /^\[([ ✔])\] /;

/** The numbered boxes of a question with several answers, and the row that sends them or goes on. */
function claudeBoxes({ start, block }: Dialog) {
	const send = SUBMIT_ROW.exec(block.at(-1) ?? "")?.[1];
	const first = block.findIndex(line => /^ *(?:❯ )? *1\. \[[ ✔]\] /.test(line));
	if (send === undefined || first === -1) return null;
	const digitAt = block[first]!.indexOf("1.");
	const groups = groupsOf(block.slice(first, -1), digitAt, "❯");
	if (groups === null || groups.length < 2 || !groups.every(group => BOX.test(group[0]!)) || block.at(-1)!.indexOf(send) !== digitAt + 3) return null;
	const spans = [...spansOf(groups, start + first), [start + block.length - 1, start + block.length - 1] as Span];
	const boxes = groups.map(group => shownBox(BOX.exec(group[0]!)![1]!));
	return { digitAt, spans, boxes };
}

/** Which row has the mark, the numbered ones and then the sending one, or null when not just one has it. */
function markedOf(rows: readonly string[], spans: readonly Span[]): number | null {
	const marks = spans.flatMap(([top], at) => rows[top]!.trimStart().startsWith("❯ ") ? [at] : []);
	return marks.length === 1 ? marks[0]! : null;
}

/** Whether the cursor and the foot are those of the mark's kind of row: a box, the typed one with its field open, or the sending one. */
function claudeMarkShown(cursor: TerminalScreenRows["cursor"], parts: readonly string[], y: number, x: number, kind: "box" | "field" | "send"): boolean {
	if (kind === "box") return cursor.y === y && cursor.x === x && parts.includes("space to toggle");
	if (!parts.includes("enter to confirm")) return false;
	return kind === "send" || (cursor.y === y && cursor.x > x);
}

/**
 * Whether the last box is the typed choice, with its field shut: by its words, or, where the person's text took their
 * place, ticked as typing ticks it while no other box has the words.
 */
function claudeTypedBox(labels: readonly string[], boxes: readonly string[]): boolean {
	const worded = labels.findLastIndex(label => label.startsWith(CLAUDE_TYPED.question!));
	return worded === labels.length - 1 || (worded === -1 && boxes.at(-1) === "x");
}

/**
 * A question with several answers: a digit ticks a box, and Enter on the unnumbered row sends them or goes on. The
 * last box is the typed choice, whose field is open while it is marked. A digit goes only from another box.
 */
function claudeMulti(rows: readonly string[], cursor: TerminalScreenRows["cursor"], dialog: Dialog): QuestionTaps | null {
	const boxed = claudeBoxes(dialog);
	if (boxed === null) return null;
	const { digitAt, spans, boxes } = boxed;
	const typed = boxes.length - 1;
	const mark = markedOf(rows, spans);
	if (mark === null) return null;
	const kind = mark === boxes.length ? "send" : mark === typed ? "field" : "box";
	if (!claudeMarkShown(cursor, dialog.foot.parts, spans[mark]![0], digitAt - 2, kind)) return null;
	if (kind !== "field" && !claudeTypedBox(spans.slice(0, boxes.length).map(([first]) => rows[first]!.slice(digitAt + 7)), boxes)) return null;
	// Without the boxes' marks, the mark a ticked question gets among several in the tabs above, and the typed text, which change while it is the same question.
	const said = rows.slice(dialog.top, dialog.foot.start).flatMap((line, at) => {
		const y = dialog.top + at;
		if (y > spans[typed]![0] && y <= spans[typed]![1]) return [];
		return [y === spans[typed]![0] ? `${typed + 1}.` : line.replace(/\[[ ✔]\] /, "").replace(/ ✔/g, "")];
	});
	const box = boxes.map((ticked, at) => ({
		name: String(at + 1), ...row(spans[at]!), arrow: kind === "box" ? null : toward(mark, at), key: String(at + 1), answers: false, types: false, seen: ticked,
	}));
	return {
		id: questionId(said, "❯"),
		field: kind === "field",
		mark,
		targets: [
			...box.slice(0, typed),
			{ ...box[typed]!, name: "type", arrow: toward(mark, typed), key: null, types: true, seen: "" },
			{ name: "submit", ...row(spans[boxes.length]!), arrow: toward(mark, boxes.length), key: "\r", answers: true, types: false, seen: boxes.join("") },
		],
	};
}

/** What Claude Code's choice for typed text says before anything is typed. */
const CLAUDE_TYPED: Partial<Record<StatusKind, string>> = { question: "Type something else", permission: "Tell Claude what to change" };

type List = NonNullable<ReturnType<typeof choicesOf>>;

/** Whether the foot offers the person's editor, whatever it is called, as a plan's does. */
const editsPlan = (parts: readonly string[]) => parts.some(part => part.startsWith("ctrl+g to edit in "));

/** Whether a question's last choice is one Claude Code was recorded to draw: the typed one, by its words or with its field open. */
function claudeQuestionEnds(list: List, field: boolean): boolean {
	return field || list.choices.at(-1)!.label.startsWith(CLAUDE_TYPED.question!) || list.choices.map(choice => choice.label).join() === "Submit answers,Cancel";
}

/** Which of the choices takes typed text, or null: a question's last one, and a plan's, whose foot names the editor. */
function claudeTypedAt(kind: StatusKind, list: List, parts: readonly string[]): number | null {
	const last = list.choices.length - 1;
	if (kind === "permission") return list.choices[last]!.label.startsWith(CLAUDE_TYPED.permission!) || editsPlan(parts) ? last : null;
	const submits = list.choices.map(choice => choice.label).join() === "Submit answers,Cancel";
	return !submits && (parts.includes("enter to select") || parts.includes("enter to submit")) ? last : null;
}

/** Whether the typed choice's field is open: marked, with the cursor in its text. Null when cursor and foot fit neither that nor a marked choice. */
function claudeField(kind: StatusKind, { mark }: List, marked: number, typed: number | null, cursor: TerminalScreenRows["cursor"], parts: readonly string[]): boolean | null {
	if (cursor.y !== mark.y) return null;
	if (cursor.x === mark.x) return kind !== "question" || parts.includes("enter to select") ? false : null;
	const open = marked === typed && cursor.x > mark.x && (kind === "question" ? parts.includes("enter to submit") : editsPlan(parts));
	return open ? true : null;
}

/** The dialog's rows as they were before anything was typed, so that typing does not make it another question, and the buttons' name for it stays. */
function untyped(rows: readonly string[], kind: StatusKind, { mark, spans }: List, typed: number, top: number, foot: number): readonly string[] {
	const [first, last] = spans[typed]!;
	const label = `${rows[first]!.slice(0, mark.x + 5)}${CLAUDE_TYPED[kind]!}`;
	if (rows[first]!.startsWith(label)) return rows.slice(top, foot);
	// A plan's choice says a row about itself under the label; a question's has nothing but what was typed.
	return [...rows.slice(top, first), label, ...rows.slice(kind === "question" ? last + 1 : first + 1, foot)];
}

/** A numbered dialog: each digit answers, but the typed choice's, which the arrows go to, and which a digit would be text in. */
function claudeNumbered(rows: readonly string[], cursor: TerminalScreenRows["cursor"], kind: StatusKind, { foot, top }: Dialog): QuestionTaps | null {
	const form = FORMS.claude?.[kind];
	const list = form === undefined ? null : choicesOf(rows, foot.start, form);
	if (list === null || top >= list.start) return null;
	const marked = list.spans.findIndex(([first]) => first === list.mark.y);
	const typed = claudeTypedAt(kind, list, foot.parts);
	const field = claudeField(kind, list, marked, typed, cursor, foot.parts);
	if (kind === "question" && field !== null && !claudeQuestionEnds(list, field)) return null;
	if (field === null) return null;
	const said = typed === null ? rows.slice(top, foot.start) : untyped(rows, kind, list, typed, top, foot.start);
	// With the person's text in a question's open field, the screen is not read once the mark leaves it, so no tap starts that.
	const held = field && kind === "question" && !list.choices.at(-1)!.label.startsWith(CLAUDE_TYPED.question!);
	return {
		id: questionId(said, "❯"),
		field,
		mark: marked,
		targets: list.choices.flatMap(({ key }, at): TapTarget[] => {
			if (at === typed) return [{ name: "type", ...row(list.spans[at]!), arrow: toward(marked, at), key: null, answers: false, types: true, seen: "" }];
			return held ? [] : [{ name: key, ...row(list.spans[at]!), arrow: field ? toward(marked, at) : null, key, answers: true, types: false, seen: "" }];
		}),
	};
}

const claude = (kind: StatusKind): Reader => ({ rows, cursor }) => {
	const dialog = claudeDialog(rows);
	if (dialog === null) return null;
	if (kind === "permission" && rows[dialog.top + 1]?.trim() === TRUST) return claudeTrust(rows, cursor, dialog);
	if (kind === "question" && SUBMIT_ROW.test(dialog.block.at(-1) ?? "")) return claudeMulti(rows, cursor, dialog);
	return claudeNumbered(rows, cursor, kind, dialog);
};

/* Codex: its numbered forms, as the buttons read them. */

const codex = (form: Form): Reader => ({ rows }) => {
	const foot = footOf(rows);
	const list = foot !== null && form.foot(foot.parts) ? choicesOf(rows, foot.start, form) : null;
	const top = list === null ? -1 : rows.slice(0, list.start).findLastIndex(line => form.top.test(line));
	if (list === null || top === -1) return null;
	return {
		id: questionId(rows.slice(top, foot!.start), form.marker),
		field: false,
		mark: null,
		targets: list.choices.map(({ key }, at) => ({ name: key, ...row(list.spans[at]!), arrow: null, key, answers: true, types: false, seen: "" })),
	};
};

/* Cards with a bar down their left side, as Grok Build and OpenCode draw them. */

const BAR = /^ *┃/;

/** The rows of the card that holds row `at`, from its first to the one past its last. */
function cardAround(rows: readonly string[], at: number): { start: number; end: number } {
	let start = at;
	while (start > 0 && BAR.test(rows[start - 1]!)) start -= 1;
	let end = at;
	while (end < rows.length && BAR.test(rows[end]!)) end += 1;
	return { start, end };
}

/** A choice on a card: its row, and its digit or letter, its box when it has one, and its words. */
interface CardRow {
	y: number;
	key: string;
	box: string | null;
	span: Span;
}

const blankOnCard = (line: string) => line.replace(BAR, "").trim() === "";

/**
 * The card's choices: those of its last block of rows over the foot, so that a numbered line of the question's own
 * words is none of them. Each takes the rows down to the next one or a blank one.
 */
function cardRows(rows: readonly string[], start: number, end: number, pattern: RegExp): CardRow[] {
	let last = end;
	while (last > start && blankOnCard(rows[last - 1]!)) last -= 1;
	let first = last;
	while (first > start && !blankOnCard(rows[first - 1]!)) first -= 1;
	const found = rows.slice(first, last).flatMap((line, at) => {
		const parts = pattern.exec(line)?.groups;
		return parts === undefined ? [] : [{ y: first + at, key: parts["key"]!, box: parts["box"] ?? null }];
	});
	return found.map(({ y, key, box }, at) => {
		const next = found[at + 1]?.y ?? end;
		const blank = rows.slice(y + 1, next).findIndex(blankOnCard);
		return { y, key, box, span: [y, blank === -1 ? next - 1 : y + blank] };
	});
}

/** The card's words without its boxes' marks and what was typed, which change while it is the same question. */
function cardId(rows: readonly string[], start: number, end: number, choices: readonly CardRow[], typed: CardRow | undefined): string {
	const said = rows.slice(start, end).flatMap((line, at) => {
		const y = start + at;
		if (typed !== undefined && y >= typed.span[0] && y <= typed.span[1]) return y === typed.y ? [typed.key] : [];
		return [choices.some(choice => choice.y === y) ? line.replace(/\[[ x✓]\] |\((?:○|●)\) /, "") : line];
	});
	return questionId(said, "┃");
}

/** Whether the choices are numbered 1, 2, 3 and on, none left out. */
const inOrder = (choices: readonly CardRow[]) => choices.every((choice, at) => choice.key === String(at + 1));

/** A choice with a digit: ticked where it has a box, and else the answer. */
const digitTarget = ({ key, box, span }: CardRow): TapTarget => ({ name: key, ...row(span), arrow: null, key, answers: box === null, types: false, seen: box === null ? "" : shownBox(box) });

const GROK_ROW = /^ *┃ *(?<key>[1-9]|z) (?:(?<box>\[[ x]\])|\((?:○|●)\)) /;
const GROK_FOOT = /↑\/↓ navigate.*Enter:(submit|select|next|edit) *$/;

/** What Enter sends the ticked boxes with, as the card's foot says it. Without a ticked box, Enter picks whatever row has the focus, which only its color shows. */
function grokSubmit(rows: readonly string[], foot: number, enter: string, choices: readonly CardRow[]): TapTarget[] {
	const boxes = choices.map(choice => shownBox(choice.box ?? "")).join("");
	const where = word(rows, foot, /Enter:(?:next|submit)/);
	return (enter === "next" || enter === "submit") && boxes.includes("x") && where !== null ? [{ name: "submit", ...where, arrow: null, key: "\r", answers: true, types: false, seen: boxes }] : [];
}

/**
 * Grok Build's question card. Which row has the focus is only a color, but the foot says what Enter does: "edit" is
 * the typed row, where a digit is text. `z` goes there, and there Enter opens its field.
 */
const grok: Reader = ({ rows }) => {
	const bar = rows.findLastIndex(line => line !== "");
	const open = rows[bar]?.includes("Esc:back") === true;
	const foot = rows.slice(0, Math.max(bar, 0)).findLastIndex(line => BAR.test(line) && GROK_FOOT.test(line));
	// With the focus off the card, its keys are not what the foot says.
	if (foot === -1 || (!open && !rows[bar]!.includes("Tab:next answer"))) return null;
	const { start } = cardAround(rows, foot);
	const choices = cardRows(rows, start, foot, GROK_ROW);
	const typed = choices.at(-1);
	if (typed?.key !== "z" || !inOrder(choices.slice(0, -1))) return null;
	const id = cardId(rows, start, foot, choices, typed);
	if (open) return { id, field: true, mark: null, targets: [] };
	const enter = GROK_FOOT.exec(rows[foot]!)![1]!;
	const onTyped = enter === "edit";
	const type: TapTarget = { name: "type", ...row(typed.span), arrow: null, key: onTyped ? "\r" : "z", answers: false, types: true, seen: "" };
	return { id, field: false, mark: null, targets: [...(onTyped ? [] : choices.filter(choice => choice !== typed).map(digitTarget)), type, ...grokSubmit(rows, foot, enter, choices)] };
};

const OPENCODE_ROW = /^ *┃  (?<key>[1-9])\. (?<box>\[[ ✓]\] )?/;
const OPENCODE_FOOT = /^ *┃ +(?:⇆ tab +)?(?:↑↓ select +)?enter (submit|toggle|confirm|edit|done) +esc (dismiss|close)$/;

/**
 * Whether a digit is a choice and not text. It is text while the typed row has the focus. A question with boxes says
 * that in its foot; one without shows it only by color, so the typed row has to look like another row, which
 * therefore does not have the focus either.
 */
function openCodeTakesDigits(enter: string, choices: readonly CardRow[], looks: readonly string[] | undefined): boolean {
	const typed = choices.at(-1)!;
	if (typed.box !== null) return enter === "toggle";
	const look = looks?.[typed.y];
	return (enter === "submit" || enter === "confirm") && look !== undefined && choices.slice(0, -1).some(choice => looks![choice.y] === look);
}

/** The words of the foot that are targets: the next tab, and on the screen that reviews the answers, sending them. */
function openCodeFoot(rows: readonly string[], foot: number, enter: string): TapTarget[] {
	const tab = word(rows, foot, /⇆ tab/);
	const submit = enter === "submit" && !rows[foot]!.includes("↑↓") ? word(rows, foot, /enter submit/) : null;
	const target = { arrow: null, types: false, seen: "" } as const;
	return [
		...(tab === null ? [] : [{ name: "tab", ...tab, ...target, key: "\t", answers: false }]),
		...(submit === null ? [] : [{ name: "submit", ...submit, ...target, key: "\r", answers: true }]),
	];
}

/** OpenCode's question card: digits pick or tick, and the foot's words go on and send. */
const openCode: Reader = ({ rows, looks }) => {
	const foot = rows.findLastIndex(line => OPENCODE_FOOT.test(line));
	if (foot === -1 || rows.slice(foot + 1).some(line => line !== "" && line.trim() !== "┃")) return null;
	const { start } = cardAround(rows, foot);
	if (!rows.slice(start, foot).some(line => line.replace(BAR, "").trim() === "Questions")) return null;
	const [, enter, esc] = OPENCODE_FOOT.exec(rows[foot]!)!;
	const choices = cardRows(rows, start, foot, OPENCODE_ROW).map(choice => ({ ...choice, box: choice.box?.trim() ?? null }));
	if (!inOrder(choices)) return null;
	const typed = choices.at(-1);
	const id = cardId(rows, start, foot, choices, typed);
	if (esc === "close") return { id, field: true, mark: null, targets: [] };
	const digits = typed !== undefined && openCodeTakesDigits(enter!, choices, looks)
		? [...choices.slice(0, -1).map(digitTarget), { ...digitTarget(typed), name: "type", answers: false, types: true, seen: "" }]
		: [];
	return { id, field: false, mark: null, targets: [...digits, ...openCodeFoot(rows, foot, enter!)] };
};

const READERS: Partial<Record<AgentId, Partial<Record<StatusKind, Reader>>>> = {
	claude: { permission: claude("permission"), question: claude("question") },
	codex: { permission: codex(FORMS.codex!.permission!), question: codex(FORMS.codex!.question!) },
	grok: { question: grok },
	opencode: { question: openCode },
};

/** Whether taps answer any question of this agent. */
export const tapsQuestionsOf = (agent: AgentId | undefined): boolean => agent !== undefined && READERS[agent] !== undefined;

/** The question on the screen and where a tap answers it, or null when it is not read with certainty. */
export function readQuestionTaps(agent: AgentId, kind: StatusKind | null, screen: TerminalScreenRows): QuestionTaps | null {
	const read = kind === null ? undefined : READERS[agent]?.[kind];
	// Not a spread: that would ask for the looks, which only some readers want.
	return read?.({ rows: screen.rows.map(line => line.trimEnd()), cursor: screen.cursor, get looks() { return screen.looks ?? []; } }) ?? null;
}

/** A card's circles and boxes, and what the last row of a dialog says about leaving or confirming it. */
const CARD_CHOICE = /^ *┃.*(?:\([○●]\)|\[[ x✓✔]\])/;
const DIALOG_FOOT = /esc to cancel|esc dismiss|enter to (?:submit|select)|press enter to (?:confirm|continue)/i;

/** The heading of OpenCode's card, which shows also where its foot wraps and it is not read. */
const CARD_HEADING = /^ *┃ *Questions *$/;

/** Whether the screen looks like a question, also one no reader takes. */
function looksAsked(rows: readonly string[]): boolean {
	const last = rows.findLast(line => line.trim() !== "") ?? "";
	return DIALOG_FOOT.test(last) || rows.some(line => CARD_CHOICE.test(line) || CARD_HEADING.test(line));
}

/**
 * Whether the screen shows a question of an agent, whatever it reports: its report and its drawing come apart, and a
 * click sent in between would answer it unchecked. A dialog Timber cannot read counts too.
 */
export function showsQuestion(agent: AgentId | undefined, screen: TerminalScreenRows): boolean {
	return agent !== undefined && (looksAsked(screen.rows) || (["permission", "question"] as const).some(kind => readQuestionTaps(agent, kind, screen) !== null));
}

/** The target at a cell of the program's screen. */
export function targetAt(taps: QuestionTaps | null, cell: { row: number; col: number }): TapTarget | null {
	return taps?.targets.find(target => cell.row >= target.top && cell.row <= target.bottom && cell.col >= target.left && cell.col < target.right) ?? null;
}
