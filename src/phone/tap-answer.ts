import { ANSWER_TEXT, type ShownQuestion, answerQuestion, takesTap } from "../shared/answer-question";
import { type QuestionTaps, type TapTarget, targetAt } from "../shared/question-taps";
import type { AnswerTerminalRequest, AnswerTerminalResult } from "../shared/terminal-answer";

/**
 * Taps on the choices of a question in the terminal (issue 1209, see docs/phone.md), each from the finger to the last
 * key it takes. Each key goes through the desktop's checked answer, and after one that does not answer, nothing more
 * goes until the screen shows what it did. Pure, so it is tested without a page.
 */

export const TAP_TEXT = {
	unseen: "The terminal did not show what the tap did. Nothing more was sent.",
	early: "The question only just showed. Nothing was sent. Tap again.",
	dropped: "Something was typed, so the taps that waited were dropped.",
} as const;

/** How long the screen is let to show what a key did. */
export const TAP_EFFECT_MILLISECONDS = 2000;
const TAP_WAIT_MILLISECONDS = 100;
/** How long after a tap did not go nothing that sends boxes is taken, as it was likely meant to follow that tap. */
export const TAP_MISSED_MILLISECONDS = 1000;

/** The choice a tap was aimed at, and what it showed. */
export interface TapAim {
	id: string;
	name: string;
	seen: string;
}

export interface TapParts {
	/** The question on the screen now, null for none, or undefined while output is still being drawn. */
	read(): QuestionTaps | null | undefined;
	seq(): number | null;
	send(request: Omit<AnswerTerminalRequest, "id">): Promise<AnswerTerminalResult>;
	drawn(milliseconds: number): Promise<void>;
	/** Whether the screen went, can no longer send, or the tap was given up. */
	gone(): boolean;
	now(): number;
}

export interface TapOutcome {
	/** Why it did not all go, or null. */
	problem: string | null;
	/** Its question was answered. */
	answered: boolean;
	/** What the last key that did not answer was, for the next tap to follow it at once. */
	after: number | undefined;
}

/** The aimed choice on a screen, while it is the same question and shows what it did. */
function aimed(taps: QuestionTaps | null | undefined, aim: TapAim): TapTarget | undefined {
	return taps?.id === aim.id ? taps.targets.find(target => target.name === aim.name && target.seen === aim.seen) : undefined;
}

/** Waits until the screen shows something `seen` takes, and answers whether it did in time. */
async function shows(parts: Pick<TapParts, "read" | "drawn" | "gone" | "now">, seen: (taps: QuestionTaps | null) => boolean): Promise<boolean> {
	const until = parts.now() + TAP_EFFECT_MILLISECONDS;
	for (;;) {
		const taps = parts.read();
		if (taps !== undefined && seen(taps)) return true;
		if (parts.gone() || parts.now() >= until) return false;
		await parts.drawn(TAP_WAIT_MILLISECONDS);
	}
}

/** What the screen shows once a key that does not answer did its work: the mark moved, the field open, the box ticked, or the next question. */
function didWhat(aim: TapAim, target: TapTarget, mark: number | null): (taps: QuestionTaps | null) => boolean {
	if (target.arrow !== null) return taps => taps?.id === aim.id && taps.mark !== mark && taps.mark !== null;
	if (target.types) return taps => taps?.field === true;
	if (target.seen !== "") return taps => taps?.id === aim.id && taps.targets.some(one => one.name === aim.name && one.seen !== aim.seen);
	return taps => taps !== null && taps.id !== aim.id;
}

/**
 * For a finger that saw no drawn screen: whether the first one drawn has the same choice under it. The cell is asked
 * again there, from the finger's point: one worked out while drawing is a row off once the program scrolled.
 */
async function drawnUnder(parts: Pick<TapParts, "read" | "drawn" | "gone" | "now">, aim: TapAim, at: () => Cell): Promise<boolean> {
	await shows(parts, taps => taps !== null);
	return stillThere(parts.read(), at(), aim) !== null;
}

/** Sends one key, while the screen still shows the choice as it was, and the choice still takes that key. */
async function sendKey(parts: TapParts, aim: TapAim, mark: number | null, request: Omit<AnswerTerminalRequest, "id" | "seq">): Promise<{ problem: string | null; input: number | undefined }> {
	let input: number | undefined;
	const problem = await answerQuestion({
		read() {
			const taps = parts.read();
			if (taps === undefined) return undefined;
			const target = aimed(taps, aim);
			return target !== undefined && (target.arrow ?? target.key) === request.key && taps?.mark === mark ? { id: aim.id } : null;
		},
		seq: parts.seq,
		send: async seq => {
			const result = await parts.send({ ...request, seq });
			if (result.outcome === "sent") input = result.input;
			return result;
		},
		drawn: parts.drawn,
		gone: parts.gone,
		now: parts.now,
	}, aim.id);
	return { problem, input };
}

/** What one key of a tap left: what the next one follows, and how the tap ended when it took the last. */
interface Turn {
	after: number | undefined;
	end?: { problem: string | null; answered: boolean };
}

const ends = (after: number | undefined, problem: string | null, answered = false): Turn => ({ after, end: { problem, answered } });

/** The next key the aimed choice takes: an arrow while the agent's mark is not on it, and then its own. */
async function nextKey(parts: TapParts, aim: TapAim, after: number | undefined): Promise<Turn> {
	await shows(parts, () => true);
	const taps = parts.read();
	const target = aimed(taps, aim);
	if (!taps || !target) return ends(after, ANSWER_TEXT.changed);
	const key = target.arrow ?? target.key;
	// A typed choice with no key of its own is done once the mark is there, its field open.
	if (key === null) return ends(after, taps.field ? null : ANSWER_TEXT.changed);
	const step = target.arrow !== null || !target.answers;
	const { problem, input } = await sendKey(parts, aim, taps.mark, { question: aim.id, key, ...(step ? { step: true as const } : {}), ...(after === undefined ? {} : { after }) });
	if (problem !== null) return ends(after, problem);
	if (!step) return ends(after, null, true);
	// The next tap waits as after any typing: this key may still be on its way.
	if (!await shows(parts, didWhat(aim, target, taps.mark))) return ends(undefined, TAP_TEXT.unseen);
	return target.arrow === null ? ends(input, null) : { after: input };
}

/** Every key the aimed choice takes, one after the other. */
export async function tapAnswer(parts: TapParts, aim: TapAim, last: number | undefined): Promise<TapOutcome> {
	let turn: Turn = { after: last };
	while (turn.end === undefined) turn = await nextKey(parts, aim, turn.after);
	return { ...turn.end, after: turn.after };
}

/** A cell of the program's screen, or null for no such cell. */
type Cell = { row: number; col: number } | null;

/**
 * What a lift does where a finger went down on a choice: `at` answers the cell under it, as the screen is when asked,
 * and `keyboard` opens the phone's, inside the touch.
 */
export type ChoiceTap = (at: () => Cell, keyboard: () => void) => void;

/** What the taps of one screen ask of it, besides what one tap asks. */
export interface TapHost extends Pick<TapParts, "read" | "seq" | "send" | "drawn" | "now"> {
	/** Whether the agent still waits and the terminal takes keys. */
	asking(): boolean;
	/** The question as last read of a drawn screen, and since when it shows. */
	shown(): ShownQuestion<QuestionTaps> | null;
	/** What is still to be typed goes in first. */
	before(): void;
	/** Keeps what is typed until a field opened, or did not (`TypedOutput.hold`). */
	hold(): (send: boolean) => void;
	/** Why the last tap did not all go, or null. */
	note(problem: string | null): void;
}

export interface TapQueue {
	/** A finger went down on this cell: what its lift does, or null where there is no choice. */
	aim(cell: Cell): ChoiceTap | null;
	/** Something else was typed: taps that still wait are given up. */
	typed(): void;
	/** The agent no longer waits, so its next question may look like the last. */
	over(): void;
}

/** A box a tap here ticks, counted from 0, and what it then shows. */
interface Tick {
	box: number;
	shows: string;
}

interface Waiting extends TapAim {
	answers: boolean;
	/** The box it ticks, or null when it ticks none. */
	tick: Tick | null;
	/** The round it was tapped in: a failure or other typing starts another, which drops it. */
	round: number;
	/** Lets go of what was typed while its field opened. */
	release: ((send: boolean) => void) | null;
	/** For a finger that saw no drawn screen, whether the first one drawn agreed (`drawnUnder`). Else null. */
	agreed: Promise<boolean> | null;
}

/** The choice under a cell of a question, or null. */
const under = (taps: QuestionTaps, cell: Cell): TapTarget | null => cell === null ? null : targetAt(taps, cell);

/** The choice a lift is over, when it is the one the finger went down on, or null. */
function stillThere(taps: QuestionTaps | null | undefined, cell: Cell, aim: TapAim): TapTarget | null {
	const target = taps?.id === aim.id ? under(taps, cell) : null;
	return target?.name === aim.name ? target : null;
}

/** The box a tap on a choice ticks, or null when it is no box. */
const tickOf = ({ name, seen, answers }: TapTarget): Tick | null => !answers && seen !== "" ? { box: Number(name) - 1, shows: seen === "x" ? "-" : "x" } : null;

/**
 * What a choice has to show when its key goes, or null when something other than a tap here changed it under the
 * finger. A box shows what it showed as the finger went down. What sends them shows every box, a character each, and a
 * box ticked here since, or about to be, shows what that tap leaves.
 */
function expected(sends: boolean, down: string, now: string, ticks: readonly Tick[]): string | null {
	if (!sends || down === "") return now === down ? down : null;
	const mine = new Map(ticks.map(tick => [tick.box, tick.shows]));
	if (now.length !== down.length || [...down].some((was, box) => !mine.has(box) && now[box] !== was)) return null;
	return [...down].map((was, box) => mine.get(box) ?? was).join("");
}

/** What was so as a finger went down on a choice. */
interface Press {
	aim: TapAim;
	target: TapTarget;
	/** The screen was drawn, and read as a question. */
	drawn: boolean;
	round: number;
	/** How many boxes were ticked here by then. */
	ticked: number;
	at: number;
}

/** The taps of one screen, run one after the other. */
export function createTapQueue(host: TapHost): TapQueue {
	let round = 0;
	let waiting: Waiting[] = [];
	let chain = Promise.resolve();
	/** The question answered here, which takes no other tap. */
	let answered: string | null = null;
	/** The boxes ticked here, in the order they were. */
	const ticked: Tick[] = [];
	/** When a tap last did not go, and what was said then. */
	let missedAt = -Infinity;
	let said: string | null = null;
	/** The last key that did not answer, and of which question. */
	let last: { id: string; after: number | undefined } | null = null;

	/** Whether the choice may be tapped now: not twice while it waits, and nothing once an answer is on its way or has gone. */
	const free = (aim: TapAim) => answered !== aim.id && !waiting.some(one => one.round === round && (one.answers || one.name === aim.name));

	/** A question that only just showed takes no tap. */
	const settled = (aim: TapAim) => {
		const shown = host.shown();
		return takesTap(shown?.question.id === aim.id ? shown : null, host.now());
	};

	/** A tap did not go: said, and remembered for what is tapped to follow it. */
	const missed = (problem: string) => {
		missedAt = host.now();
		said = problem;
		host.note(problem);
	};

	/** One finished tap: what it leaves for the next, and what it lets go. */
	const finish = (tap: Waiting, outcome: TapOutcome) => {
		last = { id: tap.id, after: outcome.after };
		if (outcome.answered || outcome.problem === ANSWER_TEXT.lost) answered = tap.id;
		if (outcome.problem !== null) {
			// Those tapped after one that failed expected it to work.
			round += 1;
			missed(outcome.problem);
		} else if (tap.tick !== null) ticked.push(tap.tick);
		tap.release?.(outcome.problem === null);
	};

	const run = async (tap: Waiting) => {
		const given = () => tap.round !== round || !host.asking();
		if (given()) {
			waiting = waiting.filter(one => one !== tap);
			tap.release?.(false);
			return;
		}
		const parts: TapParts = { read: () => host.read(), seq: () => host.seq(), send: request => host.send(request), drawn: milliseconds => host.drawn(milliseconds), now: () => host.now(), gone: given };
		const keys = async (): Promise<TapOutcome> => tap.agreed !== null && !await tap.agreed
			? { problem: ANSWER_TEXT.changed, answered: false, after: undefined }
			: tapAnswer(parts, tap, last?.id === tap.id ? last.after : undefined);
		const outcome = await keys().catch((): TapOutcome => ({ problem: ANSWER_TEXT.lost, answered: false, after: undefined }));
		waiting = waiting.filter(one => one !== tap);
		finish(tap, outcome);
	};

	/** Takes a tap that was let go over its choice. */
	const take = (aim: TapAim, target: TapTarget, keyboard: () => void, unseen: (() => Cell) | null) => {
		host.note(null);
		const at = round;
		host.before();
		// What went in just now gave up the taps that waited, and this one was made after them.
		if (round !== at && waiting.some(one => one.round === at)) return;
		let release: Waiting["release"] = null;
		if (target.types) {
			keyboard();
			release = host.hold();
		}
		// The box as the finger went down on it: the question last shown, which a lift may read, can be older.
		// Asked now, not when the tap's turn comes: by then the dialog, or the view of it, may have moved.
		const agreed = unseen === null ? null : drawnUnder({ read: () => host.read(), drawn: milliseconds => host.drawn(milliseconds), now: () => host.now(), gone: () => !host.asking() }, aim, unseen).catch(() => false);
		const tap: Waiting = { ...aim, answers: target.answers, tick: tickOf({ ...target, seen: aim.seen }), round, release, agreed };
		waiting.push(tap);
		chain = chain.then(() => run(tap));
	};

	/** Whether a lift is not to be taken for what happened while the finger was down, or just before it went down. */
	const overtaken = (press: Press): boolean => {
		// A tap before it failed, or something was typed, while the finger was down.
		if (press.round !== round) {
			// A box left unticked this way did not go either. What was said since the finger went down stays.
			if (tickOf(press.target) !== null) missed(missedAt < press.at || said === null ? TAP_TEXT.dropped : said);
			return true;
		}
		// A tap that did not go was so lately that this Submit was meant to follow it.
		const sendsBoxes = press.target.answers && press.target.seen !== "";
		if (!sendsBoxes || press.at - missedAt >= TAP_MISSED_MILLISECONDS) return false;
		host.note(said);
		return true;
	};

	/** What a lift over a choice takes, unless its question only just showed, or the choice is taken already. */
	const takeSettled = (aim: TapAim, found: TapTarget, keyboard: () => void, unseen: (() => Cell) | null) => {
		if (settled(aim)) {
			if (free(aim)) take(aim, found, keyboard, unseen);
		} else if (tickOf(found) !== null) {
			// A choice of one answer is let be: a second tap on the last question ends here too.
			missed(TAP_TEXT.early);
		}
	};

	/** The finger lifts, after it went down on a choice. */
	const lift = (press: Press, at: () => Cell, keyboard: () => void) => {
		if (overtaken(press)) return;
		const cell = at();
		// While output is drawn only which choice is under the finger is asked of the question as last read: what it
		// shows is checked on the drawn screen, before a key goes.
		const now = host.read();
		const found = stillThere(now === undefined ? host.shown()?.question : now, cell, press.aim);
		// Another question or row came under the finger.
		if (found === null) return missed(ANSWER_TEXT.changed);
		const ticks = [...ticked.slice(press.ticked), ...waiting.flatMap(one => one.round === round && one.tick !== null ? [one.tick] : [])];
		const then = expected(found.answers, press.aim.seen, now === undefined ? press.aim.seen : found.seen, ticks);
		// A box ticked elsewhere.
		if (then === null) return missed(ANSWER_TEXT.changed);
		// With no drawn screen at the finger down or up, rows read before stood for it, and the next drawn one is asked.
		takeSettled({ ...press.aim, seen: then }, found, keyboard, !press.drawn && now === undefined ? at : null);
	};

	return {
		aim(cell) {
			// While output is drawn, or half a redraw reads as no question, the question as last read says what is under the
			// finger. A drawn screen then has to show the same choice there, at the lift or before the first key.
			const drawn = host.read();
			const down = drawn ?? host.shown()?.question;
			if (!down) return null;
			const target = under(down, cell);
			if (target === null) return null;
			const press: Press = { aim: { id: down.id, name: target.name, seen: target.seen }, target, drawn: Boolean(drawn), round, ticked: ticked.length, at: host.now() };
			return (lifted, keyboard) => lift(press, lifted, keyboard);
		},
		typed() {
			if (waiting.some(one => one.round === round)) missed(TAP_TEXT.dropped);
			round += 1;
		},
		over() {
			answered = null;
		},
	};
}
