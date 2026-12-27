import { describe, expect, test } from "bun:test";
import { TAP_MISSED_MILLISECONDS, TAP_TEXT, type TapHost, type TapParts, createTapQueue, tapAnswer } from "../src/phone/tap-answer";
import { ANSWER_TEXT } from "../src/shared/answer-question";
import { ARROW_DOWN, type QuestionTaps, type TapTarget } from "../src/shared/question-taps";
import type { AnswerTerminalRequest } from "../src/shared/terminal-answer";

type Sent = Omit<AnswerTerminalRequest, "id">;

const target = (name: string, over: Partial<TapTarget> = {}): TapTarget => ({
	name, top: 0, bottom: 0, left: 0, right: 80, arrow: null, key: name, answers: true, types: false, seen: "", ...over,
});
const question = (targets: TapTarget[], over: Partial<QuestionTaps> = {}): QuestionTaps => ({ id: "q", field: false, mark: null, targets, ...over });

/** A terminal that shows `screen`, and after each key what `draws` makes of it, a little later. Its clock only moves while it is waited for. */
function pretend(screen: QuestionTaps | null, draws: (sent: Sent) => (QuestionTaps | null | undefined)[] = () => []) {
	const sent: Sent[] = [];
	const frames: (QuestionTaps | null | undefined)[] = [];
	let shown: QuestionTaps | null | undefined = screen;
	let now = 0;
	let gone = false;
	const parts: TapParts = {
		read: () => shown,
		seq: () => sent.length,
		send: async request => {
			sent.push(request);
			frames.push(...draws(request));
			return request.step ? { outcome: "sent", input: 10 + sent.length } : { outcome: "sent" };
		},
		drawn: async milliseconds => {
			now += milliseconds;
			if (frames.length > 0) shown = frames.shift();
		},
		gone: () => gone,
		now: () => now,
	};
	return {
		parts, sent,
		show(next: QuestionTaps | null) {
			shown = next;
		},
		leave() {
			gone = true;
		},
		pass(milliseconds: number) {
			now += milliseconds;
		},
		keys: () => sent.map(request => request.key),
	};
}

describe("a tap on a choice (issue 1209)", () => {
	test("sends the choice's key once, and its question is answered", async () => {
		const one = question([target("1"), target("2")]);
		const terminal = pretend(one);
		expect(await tapAnswer(terminal.parts, { id: "q", name: "2", seen: "" }, undefined)).toEqual({ problem: null, answered: true, after: undefined });
		expect(terminal.sent).toEqual([{ question: "q", key: "2", seq: 0 }]);
	});

	test("moves the mark with arrows first, each once the last one shows, and then presses Enter", async () => {
		// "Do you trust this folder?": the mark two rows above the tapped choice.
		const at = (mark: number) => question([target("trust:Yes", mark === 2 ? { key: "\r" } : { key: "\r", arrow: ARROW_DOWN })], { mark });
		let mark = 0;
		// The screen blinks, and draws what it did late: nothing more goes meanwhile.
		const terminal = pretend(at(0), sent => sent.key === ARROW_DOWN ? [undefined, at(mark), at(++mark)] : []);
		expect(await tapAnswer(terminal.parts, { id: "q", name: "trust:Yes", seen: "" }, undefined)).toEqual({ problem: null, answered: true, after: 12 });
		expect(terminal.sent).toEqual([
			{ question: "q", key: ARROW_DOWN, step: true, seq: 0 },
			{ question: "q", key: ARROW_DOWN, step: true, after: 11, seq: 1 },
			{ question: "q", key: "\r", after: 12, seq: 2 },
		]);
	});

	test("ticks a box as a step, done once the box shows it", async () => {
		const boxed = (seen: string) => question([target("1", { answers: false, seen })]);
		const terminal = pretend(boxed("[ ]"), () => [boxed("[x]")]);
		expect(await tapAnswer(terminal.parts, { id: "q", name: "1", seen: "[ ]" }, 7)).toEqual({ problem: null, answered: false, after: 11 });
		expect(terminal.sent).toEqual([{ question: "q", key: "1", step: true, after: 7, seq: 0 }]);
	});

	test("opens a typed choice's field, and is done once it is open", async () => {
		const closed = question([target("type", { answers: false, types: true, key: "z" })]);
		const terminal = pretend(closed, () => [question([], { field: true })]);
		expect((await tapAnswer(terminal.parts, { id: "q", name: "type", seen: "" }, undefined)).problem).toBeNull();
		expect(terminal.sent).toEqual([{ question: "q", key: "z", step: true, seq: 0 }]);
	});

	test("goes on to the next question with a key that is done once another question shows", async () => {
		const tab = question([target("tab", { key: "\t", answers: false })]);
		const terminal = pretend(tab, () => [question([target("1")], { id: "next" })]);
		expect((await tapAnswer(terminal.parts, { id: "q", name: "tab", seen: "" }, undefined)).problem).toBeNull();
		expect(terminal.keys()).toEqual(["\t"]);
	});

	test("says so and sends nothing more when a key shows nothing", async () => {
		const terminal = pretend(question([target("1", { answers: false, seen: "[ ]" })]));
		expect((await tapAnswer(terminal.parts, { id: "q", name: "1", seen: "[ ]" }, undefined)).problem).toBe(TAP_TEXT.unseen);
		expect(terminal.keys()).toEqual(["1"]);
	});

	for (const [what, next] of [
		["another question shows", question([target("1", { seen: "[ ]" })], { id: "other" })],
		["the box was ticked elsewhere", question([target("1", { seen: "[x]" })])],
		["the question is gone", null],
	] as const) {
		test(`sends nothing when ${what}`, async () => {
			const terminal = pretend(next);
			expect((await tapAnswer(terminal.parts, { id: "q", name: "1", seen: "[ ]" }, undefined)).problem).toBe(ANSWER_TEXT.changed);
			expect(terminal.sent).toEqual([]);
		});
	}

	test("sends nothing more once it is given up between two keys", async () => {
		const at = (mark: number) => question([target("2", { arrow: mark === 0 ? ARROW_DOWN : null })], { mark });
		const terminal = pretend(at(0), () => {
			terminal.leave();
			return [at(1)];
		});
		await tapAnswer(terminal.parts, { id: "q", name: "2", seen: "" }, undefined);
		expect(terminal.keys()).toEqual([ARROW_DOWN]);
	});

	test("asks again while the session was typed into a moment ago", async () => {
		const terminal = pretend(question([target("1")]));
		const send = terminal.parts.send;
		let refusals = 2;
		terminal.parts.send = async request => refusals-- > 0 ? { outcome: "typed" } : send(request);
		expect((await tapAnswer(terminal.parts, { id: "q", name: "1", seen: "" }, undefined)).answered).toBe(true);
		expect(terminal.keys()).toEqual(["1"]);
	});
});

/** The queue over a pretend terminal whose rows are one choice each, in the order given. */
function queued(screen: QuestionTaps | null, draws?: (sent: Sent) => (QuestionTaps | null | undefined)[]) {
	const terminal = pretend(screen, draws);
	const notes: (string | null)[] = [];
	const held: (boolean | "held")[] = [];
	let before = 0;
	let asking = true;
	let since = -1000;
	let flush = false;
	const host: TapHost = {
		read: () => terminal.parts.read(),
		seq: () => terminal.parts.seq(),
		send: request => terminal.parts.send(request),
		drawn: milliseconds => terminal.parts.drawn(milliseconds),
		now: () => terminal.parts.now(),
		asking: () => asking,
		shown: () => screen === null ? null : { question: screen, since },
		before: () => {
			before += 1;
			if (flush) queue.typed();
			flush = false;
		},
		hold: () => {
			const at = held.push("held") - 1;
			return send => void (held[at] = send);
		},
		note: problem => void notes.push(problem),
	};
	const queue = createTapQueue(host);
	const keyboards: number[] = [];
	const cell = (row: number) => ({ row, col: 1 });
	return {
		...terminal, queue, notes, held,
		before: () => before,
		keyboards: () => keyboards.length,
		justShown: () => void (since = terminal.parts.now()),
		/** The next tap has something to type in first. */
		flushes: () => void (flush = true),
		/** Output is being drawn until the terminal is next waited for. */
		draw() {
			const { read } = terminal.parts;
			terminal.parts.read = () => {
				terminal.parts.read = read;
				return undefined;
			};
		},
		stop: () => void (asking = false),
		/** A finger down and up on one row, or up on another. */
		tap(row: number, lifted = row) {
			queue.aim(cell(row))?.(() => cell(lifted), () => void keyboards.push(row));
		},
		down: (row: number) => queue.aim(cell(row)),
		lift: (lift: ReturnType<typeof queue.aim>, row: number) => lift?.(() => cell(row), () => {}),
		settle: () => Bun.sleep(5),
	};
}

const rows = (targets: TapTarget[], over: Partial<QuestionTaps> = {}) => question(targets.map((each, at) => ({ ...each, top: at, bottom: at })), over);

/** A question with two boxes and Submit, as ticked. */
const boxes = (one: boolean, two = false, over: Partial<QuestionTaps> = {}) => {
	const box = (ticked: boolean) => ticked ? "x" : "-";
	return rows([
		target("1", { answers: false, seen: box(one) }),
		target("2", { answers: false, seen: box(two) }),
		target("submit", { key: "\r", seen: box(one) + box(two) }),
	], over);
};

/** A terminal that ticks what it is told to. */
const ticking = () => {
	const ticked = [false, false];
	return (sent: Sent) => {
		if (sent.key === "1" || sent.key === "2") ticked[Number(sent.key) - 1] = true;
		return [boxes(ticked[0]!, ticked[1])];
	};
};

describe("the taps of one screen (issue 1209)", () => {
	test("run one after the other, and Submit sends what the ticks before it left", async () => {
		const terminal = queued(boxes(false), ticking());
		for (const row of [0, 1, 2]) terminal.tap(row);
		await terminal.settle();
		expect(terminal.keys()).toEqual(["1", "2", "\r"]);
		expect([terminal.before(), terminal.notes.at(-1)]).toEqual([3, null]);
		// Answered: it takes no other.
		terminal.tap(0);
		await terminal.settle();
		expect(terminal.keys()).toHaveLength(3);
		terminal.queue.over();
		terminal.show(boxes(false));
		terminal.tap(0);
		await terminal.settle();
		expect(terminal.keys()).toHaveLength(4);
	});

	test("a tick that shows nothing drops the Submit that waited for it", async () => {
		const terminal = queued(boxes(false));
		terminal.tap(0);
		terminal.tap(2);
		await terminal.settle();
		expect(terminal.keys()).toEqual(["1"]);
		expect(terminal.notes.at(-1)).toBe(TAP_TEXT.unseen);
	});

	test("one choice is not taken twice while it waits, and nothing is after one that answers", async () => {
		const terminal = queued(boxes(false), ticking());
		terminal.tap(0);
		terminal.tap(0);
		terminal.tap(2);
		terminal.tap(1);
		await terminal.settle();
		expect(terminal.keys()).toEqual(["1", "\r"]);
	});

	test("something else typed, or the agent no longer waiting, drops those that wait", async () => {
		for (const drop of ["typed", "stopped"] as const) {
			const terminal = queued(boxes(false), ticking());
			terminal.tap(0);
			terminal.tap(1);
			if (drop === "typed") terminal.queue.typed();
			else terminal.stop();
			await terminal.settle();
			expect(terminal.keys()).toEqual([]);
		}
	});

	test("picks nothing beside the choices, on another row at the lift, or on a question that only just showed", async () => {
		const terminal = queued(boxes(false), ticking());
		expect(terminal.down(9)).toBeNull();
		terminal.tap(0, 1);
		terminal.justShown();
		terminal.tap(0);
		await terminal.settle();
		expect([terminal.keys(), terminal.before()]).toEqual([[], 0]);
	});

	test("picks nothing when a box was ticked elsewhere between the finger down and up", async () => {
		const terminal = queued(boxes(false), ticking());
		const lift = terminal.down(2);
		terminal.show(boxes(true));
		terminal.lift(lift, 2);
		await terminal.settle();
		expect(terminal.keys()).toEqual([]);
	});

	test("takes a tap under whose finger an earlier tap here ticked its box, and one lifted while the screen is drawn", async () => {
		const terminal = queued(boxes(false), ticking());
		terminal.tap(0);
		const lift = terminal.down(2);
		await terminal.settle();
		terminal.lift(lift, 2);
		await terminal.settle();
		expect(terminal.keys()).toEqual(["1", "\r"]);

		const drawing = queued(boxes(false), ticking());
		const late = drawing.down(0);
		drawing.draw();
		drawing.lift(late, 0);
		expect(drawing.before()).toBe(1);
	});

	test("takes a finger put down while output is drawn once the lift sees the same choice there", async () => {
		const terminal = queued(boxes(false), ticking());
		terminal.tap(0);
		terminal.draw();
		const second = terminal.down(1);
		terminal.lift(second, 1);
		terminal.tap(2);
		await terminal.settle();
		expect(terminal.keys()).toEqual(["1", "2", "\r"]);
	});

	test("takes a tap whose finger saw no drawn screen once one is drawn with the same choice there", async () => {
		const terminal = queued(boxes(false), ticking());
		terminal.tap(0);
		terminal.draw();
		const second = terminal.down(1);
		terminal.draw();
		terminal.lift(second, 1);
		terminal.tap(2);
		await terminal.settle();
		expect([terminal.keys(), terminal.notes.at(-1)]).toEqual([["1", "2", "\r"], null]);
	});

	test("picks nothing, and says so, when the first drawn screen has another choice under that finger", async () => {
		const terminal = queued(boxes(false), ticking());
		terminal.draw();
		const early = terminal.down(0);
		terminal.draw();
		terminal.lift(early, 0);
		terminal.show(rows([target("0"), ...boxes(false).targets]));
		await terminal.settle();
		expect([terminal.keys(), terminal.notes.at(-1)]).toEqual([[], ANSWER_TEXT.changed]);
	});

	test("asks the cell again on the first drawn screen, which a scroll while drawing put a row off", async () => {
		const terminal = queued(boxes(false), ticking());
		terminal.draw();
		const early = terminal.down(0);
		terminal.draw();
		// The same dialog in the same place: the point is over the first box by the old count, over the second by the new.
		let asked = 0;
		early?.(() => ({ row: asked++ === 0 ? 0 : 1, col: 1 }), () => {});
		await terminal.settle();
		expect([terminal.keys(), terminal.notes.at(-1)]).toEqual([[], ANSWER_TEXT.changed]);
	});

	test("asks it at the lift, not when the tap's turn comes behind others", async () => {
		const terminal = queued(boxes(false), ticking());
		terminal.tap(0);
		terminal.draw();
		const early = terminal.down(1);
		terminal.draw();
		let asked = 0;
		early?.(() => (asked += 1, { row: 1, col: 1 }), () => {});
		// Once at the lift, and once on the drawn screen that follows it, before the tick ahead is done.
		await Promise.resolve();
		expect(asked).toBe(2);
		await terminal.settle();
		expect(terminal.keys()).toEqual(["1", "2"]);
	});

	test("takes no Submit just after a tap that did not go, and keeps saying why", async () => {
		const terminal = queued(boxes(false), ticking());
		const lift = terminal.down(1);
		terminal.show(boxes(false, true));
		terminal.lift(lift, 1);
		terminal.show(boxes(false));
		terminal.tap(2);
		await terminal.settle();
		expect([terminal.keys(), terminal.notes.at(-1)]).toEqual([[], ANSWER_TEXT.changed]);
		terminal.pass(TAP_MISSED_MILLISECONDS);
		terminal.tap(2);
		await terminal.settle();
		expect([terminal.keys(), terminal.notes.at(-1)]).toEqual([["\r"], null]);
	});

	test("takes no Submit just after a tick that failed, or one in the first half second", async () => {
		const failed = queued(boxes(false));
		failed.tap(0);
		await failed.settle();
		failed.tap(2);
		await failed.settle();
		expect([failed.keys(), failed.notes.at(-1)]).toEqual([["1"], TAP_TEXT.unseen]);
		failed.pass(TAP_MISSED_MILLISECONDS);
		failed.tap(2);
		await failed.settle();
		expect(failed.keys()).toEqual(["1", "\r"]);

		const early = queued(boxes(false), ticking());
		early.justShown();
		early.tap(0);
		early.pass(600);
		early.tap(2);
		await early.settle();
		expect([early.keys(), early.notes.at(-1)]).toEqual([[], TAP_TEXT.early]);
	});

	test("says why when another row, or a box ticked elsewhere, came under the finger", async () => {
		for (const change of [rows([target("0"), ...boxes(false).targets]), boxes(true)]) {
			const terminal = queued(boxes(false), ticking());
			const lift = terminal.down(0);
			terminal.show(change);
			terminal.lift(lift, 0);
			await terminal.settle();
			expect([terminal.keys(), terminal.notes.at(-1)]).toEqual([[], ANSWER_TEXT.changed]);
		}
	});

	test("takes a finger put down on half a redraw behind a tap that waits", async () => {
		const terminal = queued(boxes(false), ticking());
		terminal.tap(0);
		terminal.show(null);
		const second = terminal.down(1);
		terminal.show(boxes(false));
		terminal.lift(second, 1);
		await terminal.settle();
		expect(terminal.keys()).toEqual(["1", "2"]);
	});

	test("takes no Submit just after a box whose finger was down as something was typed", async () => {
		const terminal = queued(boxes(false), ticking());
		const lift = terminal.down(0);
		terminal.queue.typed();
		terminal.lift(lift, 0);
		terminal.tap(2);
		await terminal.settle();
		expect([terminal.keys(), terminal.notes.at(-1)]).toEqual([[], TAP_TEXT.dropped]);
	});

	test("takes a finger put down on half a redraw when no tap waits", async () => {
		const terminal = queued(boxes(false), ticking());
		terminal.tap(0);
		await terminal.settle();
		terminal.show(null);
		const second = terminal.down(1);
		terminal.show(boxes(true));
		terminal.lift(second, 1);
		terminal.tap(2);
		await terminal.settle();
		expect(terminal.keys()).toEqual(["1", "2", "\r"]);
	});

	test("says again why when it refuses a Submit after the missed box was tapped once more", async () => {
		const terminal = queued(boxes(false), ticking());
		const lift = terminal.down(1);
		terminal.show(boxes(false, true));
		terminal.lift(lift, 1);
		terminal.show(boxes(false));
		terminal.tap(1);
		await terminal.settle();
		expect(terminal.notes.at(-1)).toBeNull();
		terminal.tap(2);
		await terminal.settle();
		expect([terminal.keys(), terminal.notes.at(-1)]).toEqual([["2"], ANSWER_TEXT.changed]);
	});

	test("says that what was typed dropped the taps that waited, and takes no Submit just after", async () => {
		const terminal = queued(boxes(false), ticking());
		terminal.tap(0);
		terminal.queue.typed();
		terminal.tap(2);
		await terminal.settle();
		expect([terminal.keys(), terminal.notes.at(-1)]).toEqual([[], TAP_TEXT.dropped]);
	});

	test("picks nothing when the dialog is not where it was last read", async () => {
		// Down while drawing, over the rows as last read; the drawn screen at the lift has it a row lower.
		const lower = queued(boxes(false), ticking());
		lower.draw();
		const early = lower.down(0);
		lower.show(rows([target("0"), ...boxes(false).targets]));
		lower.lift(early, 0);
		await lower.settle();
		expect(lower.keys()).toEqual([]);
		// Drawn at the finger down, and a row higher than the question was first read.
		const moved = queued(boxes(false), ticking());
		moved.show(rows([target("0"), ...boxes(false).targets]));
		const lift = moved.down(2);
		moved.draw();
		moved.lift(lift, 2);
		await moved.settle();
		expect(moved.keys()).toEqual([]);
	});

	test("a tick that fails while the finger is on Submit drops it", async () => {
		const terminal = queued(boxes(false));
		terminal.tap(0);
		const lift = terminal.down(2);
		await terminal.settle();
		expect(terminal.notes.at(-1)).toBe(TAP_TEXT.unseen);
		terminal.lift(lift, 2);
		await terminal.settle();
		expect(terminal.keys()).toEqual(["1"]);
	});

	test("what goes in just before a tap, and gives up those that wait, drops it too", async () => {
		const terminal = queued(boxes(false), ticking());
		terminal.tap(0);
		terminal.flushes();
		terminal.tap(2);
		await terminal.settle();
		expect(terminal.keys()).toEqual([]);
	});

	test("leaves a box as it is when it was ticked elsewhere while a tap on it waited", async () => {
		const terminal = queued(boxes(false), sent => sent.key === "1" ? [boxes(true, true)] : [boxes(true, false)]);
		terminal.tap(0);
		terminal.tap(1);
		await terminal.settle();
		expect(terminal.keys()).toEqual(["1"]);
		expect(terminal.notes.at(-1)).toBe(ANSWER_TEXT.changed);
	});

	test("does not send boxes ticked elsewhere with the Submit that waits", async () => {
		const terminal = queued(boxes(false), () => [boxes(true, true)]);
		terminal.tap(0);
		terminal.tap(2);
		await terminal.settle();
		expect(terminal.keys()).toEqual(["1"]);
	});

	test("does not send a key that stopped being the choice's while it waited to ask again", async () => {
		const terminal = queued(rows([target("type", { answers: false, types: true, key: "\r" })]));
		const send = terminal.parts.send;
		terminal.parts.send = async request => {
			await send(request);
			terminal.show(rows([target("type", { answers: false, types: true, key: "z" })]));
			return { outcome: "typed" };
		};
		terminal.tap(0);
		await terminal.settle();
		expect(terminal.keys()).toEqual(["\r"]);
	});

	test("the tap after one whose key showed nothing does not skip the desktop's wait", async () => {
		const terminal = queued(boxes(false));
		terminal.tap(0);
		await terminal.settle();
		terminal.tap(1);
		await terminal.settle();
		expect(terminal.sent.map(request => request.after)).toEqual([undefined, undefined]);
	});

	test("keeps what is typed for a typed choice until its field opened, and drops it when none does", async () => {
		const closed = rows([target("type", { answers: false, types: true, key: "z" })]);
		for (const opens of [true, false]) {
			const terminal = queued(closed, () => opens ? [question([], { field: true })] : []);
			terminal.tap(0);
			expect([terminal.keyboards(), terminal.held]).toEqual([1, ["held"]]);
			await terminal.settle();
			expect(terminal.held).toEqual([opens]);
		}
	});
});
