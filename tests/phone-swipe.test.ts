import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Terminal } from "@xterm/xterm";
import { type Axis, glideStep, glides, liftSpeed, paneBy, scrolledBy, swipeAxis } from "../src/phone/swipe";
import { createScroller, goToLine, goToNewest } from "../src/phone/terminal-scroll";
import { watchSwipe } from "../src/phone/terminal-swipe";
import { clickAt, clickReport, rowsATurn, takesWheel, watchWheelForm, wheelReport, wheelTurns } from "../src/phone/terminal-wheel";

/* Issue 1160: one finger that scrolls the phone's terminal, with a stand-in page and clock. What a browser does with it is in phone-swipe-browser.test.ts. */

describe("where a swipe goes", () => {
	test("it keeps to the way it began, once it is past the slop of a tap", () => {
		const from = { x: 100, y: 100 };
		expect([swipeAxis(from, { x: 106, y: 108 }), swipeAxis(from, { x: 108, y: 120 }), swipeAxis(from, { x: 80, y: 90 })]).toEqual([null, "y", "x"]);
	});

	test("the history and the pane are one long page, with the part of a row scrolled past in the pane", () => {
		const room = { row: 10, base: 50, max: 40 };
		expect(scrolledBy({ line: 50, top: 40 }, -25, room)).toEqual({ line: 50, top: 15 });
		expect(scrolledBy({ line: 50, top: 15 }, -18, room)).toEqual({ line: 49, top: 7 });
		expect(scrolledBy({ line: 49, top: 7 }, 18, room)).toEqual({ line: 50, top: 15 });
		expect(scrolledBy({ line: 2, top: 0 }, -900, room)).toEqual({ line: 0, top: 0 });
		expect(scrolledBy({ line: 2, top: 0 }, 900, room)).toEqual({ line: 50, top: 40 });
		// Nothing is drawn yet.
		expect(scrolledBy({ line: 2, top: 3 }, 9, { ...room, row: 0 })).toEqual({ line: 2, top: 3 });
		expect([paneBy(30, 25, 40), paneBy(30, -5, 40), paneBy(3, -5, 40)]).toEqual([{ top: 40, left: 15 }, { top: 25, left: 0 }, { top: 0, left: -2 }]);
	});

	test("it glides on from the speed of the last moments, slower and slower, and not after a rest", () => {
		const samples = [{ at: 0, moved: 0 }, { at: 100, moved: 500 }, { at: 150, moved: 600 }];
		expect([liftSpeed(samples, 150), liftSpeed(samples, 230), liftSpeed(samples, 400), liftSpeed([], 0)]).toEqual([2, 0, 0, 0]);
		const first = glideStep(2, 16);
		const next = glideStep(first.speed, 16);
		expect(first.by).toBeGreaterThan(next.by);
		expect(next.by).toBeGreaterThan(0);
		expect([glides(2), glides(-2), glides(0.01)]).toEqual([true, true, false]);
	});
});

describe("a click of a program (issue 1209)", () => {
	const at = { col: 12, row: 3 };

	test("is a press and a release in the form asked for, and only the press for the oldest tracking", () => {
		expect(clickReport("cells", "vt200", at)).toBe("\x1b[<0;12;3M\x1b[<0;12;3m");
		expect(clickReport("characters", "any", at)).toBe("\x1b[M ,#\x1b[M#,#");
		expect(clickReport("cells", "x10", at)).toBe("\x1b[<0;12;3M");
	});

	test("is nothing for no mouse, for pixels, and past what the oldest form can say", () => {
		expect(clickReport("cells", "none", at)).toBeNull();
		expect(clickReport("pixels", "drag", at)).toBeNull();
		expect([clickReport("characters", "vt200", { col: 96, row: 3 }), clickReport("characters", "vt200", { col: 3, row: 96 })]).toEqual([null, null]);
		expect(clickReport("cells", "vt200", { col: 200, row: 96 })).toBe("\x1b[<0;200;96M\x1b[<0;200;96m");
	});
});

test("a tap clicks the cell the finger went down and up on, where the program takes it (issue 1209)", () => {
	const written: string[] = [];
	const program = { modes: () => ({ mouseTrackingMode: "vt200" }) as ReturnType<Parameters<typeof clickAt>[2]["modes"]>, form: () => "cells" as const, write: (bytes: string) => void written.push(bytes) };
	const cell = { row: 2, col: 4 };
	clickAt(cell, { ...cell }, program);
	for (const lifted of [null, { row: 3, col: 4 }, { row: 2, col: 5 }]) clickAt(cell, lifted, program);
	clickAt(null, cell, program);
	clickAt(cell, cell, { ...program, write: undefined });
	clickAt(cell, cell, { ...program, form: () => "pixels" as const });
	expect(written).toEqual(["\x1b[<0;5;3M\x1b[<0;5;3m"]);
});

describe("the wheel of a program", () => {
	const at = { col: 100, row: 3, x: 700, y: 41 };

	test("is told in the form the program asked for", () => {
		expect([wheelReport("cells", "up", at), wheelReport("cells", "down", at), wheelReport("pixels", "up", at)]).toEqual(["\x1b[<64;100;3M", "\x1b[<65;100;3M", "\x1b[<64;700;41M"]);
		// A column past what one byte of text says is the last one that can be said.
		expect(wheelReport("characters", "up", at)).toBe("\x1b[M`\x7f#");
		expect(wheelReport("characters", "down", { ...at, col: 1 })).toBe("\x1b[Ma!#");
	});

	test("turns once for its rows of travel, and only for a program that asked for it", () => {
		expect([wheelTurns(29, 10, 3), wheelTurns(-65, 10, 3), wheelTurns(5, 0, 3)]).toEqual([{ turns: 0, left: 29 }, { turns: -2, left: -5 }, { turns: 0, left: 0 }]);
		expect([wheelTurns(29, 10, 1), wheelTurns(-65, 10, 2.5)]).toEqual([{ turns: 2, left: 9 }, { turns: -2, left: -15 }]);
		expect((["none", "x10", "vt200", "drag", "any"] as const).map(takesWheel)).toEqual([false, false, true, true, true]);
	});

	test("is a row of the program's own for Claude Code and Codex, as many of the phone's as that row is wrapped to (issue 1492)", () => {
		const screen = { full: true, shown: 80, program: 40 };
		expect([rowsATurn("claude", screen), rowsATurn("codex", screen)]).toEqual([2, 2]);
		// Never less than a row of the phone's, and off the full screen the rows shown say nothing of the wrapping.
		expect([rowsATurn("claude", { ...screen, shown: 12 }), rowsATurn("codex", { ...screen, full: false }), rowsATurn("claude", { ...screen, program: 0 })]).toEqual([1, 1, 1]);
		expect([rowsATurn("opencode", screen), rowsATurn(undefined, screen)]).toEqual([3, 3]);
	});

	test("its form is read from the output as xterm reads it", async () => {
		const terminal = new Terminal({ allowProposedApi: true });
		const form = watchWheelForm(terminal.parser);
		const after = async (output: string) => {
			await new Promise<void>(done => terminal.write(output, done));
			return form.form();
		};
		expect(form.form()).toBe("characters");
		expect(await after("\x1b[?1049;1000;1006h")).toBe("cells");
		// xterm still hears what this only listens to.
		expect(terminal.modes.mouseTrackingMode).toBe("vt200");
		expect(await after("\x1b[?1016h")).toBe("pixels");
		expect(await after("\x1b[?2004l")).toBe("pixels");
		expect(await after("\x1b[?1016l")).toBe("characters");
		expect(await after("\x1b[?1006h")).toBe("cells");
		expect(await after("\x1bc")).toBe("characters");
		form.dispose();
		expect(await after("\x1b[?1006h")).toBe("characters");
		terminal.dispose();
	});
});

/** An xterm whose own pixels are `off` rows wrong until it scrolls, as after a new text size. */
function standInTerminal({ line = 50, base = 50, off = 0, tracking = "none" as Terminal["modes"]["mouseTrackingMode"], type = "normal" as "normal" | "alternate" } = {}) {
	let wrong = off;
	const drawn: (() => void)[] = [];
	const active = { viewportY: line, baseY: base, type };
	const go = (to: number) => {
		const next = Math.min(base, Math.max(0, to));
		if (next === active.viewportY && wrong === 0) return;
		active.viewportY = next;
	};
	return {
		cols: 80, rows: 30, buffer: { active }, modes: { mouseTrackingMode: tracking },
		scrollLines(by: number) {
			go(active.viewportY + by + wrong);
			wrong = 0;
		},
		scrollToLine(to: number) {
			if (to === active.viewportY) return;
			go(to + wrong);
			wrong = 0;
		},
		onRender(listener: () => void) {
			drawn.push(listener);
			return { dispose: () => void drawn.splice(drawn.indexOf(listener), 1) };
		},
		draw: () => drawn.forEach(listener => listener()),
		listeners: drawn,
	};
}

test("a line of the history is found though xterm's own pixels are off", () => {
	const terminal = standInTerminal({ line: 20, off: 7 });
	goToLine(terminal, 10);
	expect(terminal.buffer.active.viewportY).toBe(10);
	const up = standInTerminal({ line: 20, off: -9 });
	goToNewest(up);
	expect(up.buffer.active.viewportY).toBe(50);
});

describe("what a swipe moves", () => {
	function setUp(options: Parameters<typeof standInTerminal>[0] & { screenHeight?: number; takesInput?: boolean; agent?: "claude"; programRows?: number } = {}) {
		const { screenHeight = 300, takesInput = true, agent, programRows = 30, ...rest } = options;
		const terminal = standInTerminal(rest);
		let top = screenHeight - 260;
		// As a browser holds a scroll place: within what there is to scroll, in whole pixels.
		const pane = { clientHeight: 260, scrollHeight: screenHeight, clientWidth: 390, scrollWidth: 800, scrollLeft: 0, get scrollTop() { return top; }, set scrollTop(to: number) { top = Math.round(Math.min(screenHeight - 260, Math.max(0, to))); } };
		const said: string[] = [];
		const moved: string[] = [];
		const scroller = createScroller({
			terminal: terminal as never, pane: pane as unknown as HTMLElement, screen: () => ({ left: 0, top: 0, width: 800, height: 300 }) as DOMRect,
			program: { modes: () => terminal.modes, rows: () => programRows, cell: (col, row) => ({ col, row }) },
			agent: () => agent,
			form: () => "cells", tell: () => takesInput ? bytes => void said.push(bytes) : undefined, hush: () => {}, moved: what => void moved.push(what),
		});
		const by = (pixels: number, axis: Axis = "y") => scroller.by(axis, pixels, { x: 15, y: 25 });
		const place = () => [terminal.buffer.active.viewportY, pane.scrollTop];
		return { terminal, pane, said, moved, scroller, by, place };
	}

	test("the pane and then the history, the pane only once xterm has drawn the line", () => {
		const { terminal, moved, scroller, by, place } = setUp();
		by(-30);
		expect(place()).toEqual([50, 10]);
		by(-24);
		expect([place(), moved.length]).toEqual([[48, 10], 1]);
		// One more before the frame counts from where it goes, not from what shows.
		by(-2);
		terminal.draw();
		expect(place()).toEqual([48, 4]);
		expect(by(9000)).toBe(true);
		terminal.draw();
		expect([place(), by(5)]).toEqual([[50, 40], false]);
		by(-100);
		scroller.forget();
		terminal.draw();
		expect(place()[1]).toBe(40);
		scroller.dispose();
		expect(terminal.listeners).toEqual([]);
	});

	test("a row at a time where the whole screen fits, and no part of one is lost", () => {
		const { terminal, by, place } = setUp({ screenHeight: 260 });
		for (let step = 0; step < 10; step += 1) {
			by(-3);
			terminal.draw();
		}
		expect(place()).toEqual([47, 0]);
	});

	test("sideways only the pane", () => {
		const { pane, by, place } = setUp();
		expect([by(50, "x"), pane.scrollLeft, by(9000, "x"), pane.scrollLeft, by(5, "x"), place()]).toEqual([true, 50, true, 410, false, [50, 40]]);
	});

	test("a program that takes the wheel, after the rows the pane hides", () => {
		const { said, by, place } = setUp({ tracking: "any" });
		by(-60);
		expect([place(), said]).toEqual([[50, 0], []]);
		by(-15);
		expect(said).toEqual(["\x1b[<64;2;3M"]);
		by(-60);
		expect(said[1]).toBe("\x1b[<64;2;3M".repeat(2));
		by(75);
		expect([place(), said[2]]).toEqual([[50, 40], "\x1b[<65;2;3M"]);
	});

	test("an agent's wheel turns once for each of its own rows as the phone shows it, with what is left kept (issue 1492)", () => {
		// 30 rows of 10 pixels shown for the program's 15: one of its rows is two of the phone's.
		const { said, by, place } = setUp({ agent: "claude", tracking: "any", base: 0, line: 0, type: "alternate", programRows: 15 });
		const turned = () => said.splice(0).join("").split("\x1b[<").slice(1).map(report => report.slice(0, 2));
		by(-40);
		expect([place(), turned()]).toEqual([[0, 0], []]);
		by(-30);
		expect(turned()).toEqual(["64"]);
		by(-10);
		expect(turned()).toEqual(["64"]);
		by(50);
		expect([place(), turned()]).toEqual([[0, 40], []]);
		by(10);
		expect(turned()).toEqual(["65"]);
		// Off the full screen a turn is one row of the phone's.
		const inline = setUp({ agent: "claude", tracking: "any", base: 0, line: 0, programRows: 15 });
		inline.by(-60);
		expect(inline.said.join("").split("\x1b[<64;").length - 1).toBe(2);
	});

	test("nothing is told to a program that does not take it, one that takes no input, or from up in the history", () => {
		for (const options of [{ base: 0, line: 0 }, { tracking: "x10" as const }, { tracking: "any" as const, takesInput: false }, { tracking: "any" as const, line: 30 }]) {
			const { said, by } = setUp(options);
			by(-200);
			expect(said).toEqual([]);
		}
	});
});

describe("the finger", () => {
	const real = { ask: globalThis.requestAnimationFrame, cancel: globalThis.cancelAnimationFrame, now: performance.now };
	let frames = new Map<number, () => void>();
	let clock = 0;
	beforeEach(() => {
		frames = new Map();
		clock = 1000;
		let count = 0;
		globalThis.requestAnimationFrame = draw => {
			frames.set(++count, () => draw(0));
			return count;
		};
		globalThis.cancelAnimationFrame = id => void frames.delete(id);
		performance.now = () => clock;
	});
	afterEach(() => {
		globalThis.requestAnimationFrame = real.ask;
		globalThis.cancelAnimationFrame = real.cancel;
		performance.now = real.now;
	});

	function setUp({ zoomed = false, room = Number.POSITIVE_INFINITY } = {}) {
		const pane = new EventTarget();
		// Not in the pane, as a row xterm took out of the page is not.
		const row = new EventTarget();
		const went: [Axis, number][] = [];
		const state = { ended: 0, dragging: false };
		const swipe = watchSwipe({
			pane: pane as HTMLElement, zoomed: () => zoomed, dragging: () => state.dragging, ended: () => void (state.ended += 1),
			scroller: {
				begin: () => {},
				by(axis, pixels) {
					went.push([axis, pixels]);
					return went.length < room;
				},
			},
		});
		const send = (type: string, points: [number, number][], cancelable = true) => {
			const event = Object.assign(new Event(type, { cancelable }), { touches: points.map(([x, y], identifier) => ({ identifier, clientX: x, clientY: y })) });
			// A touch goes down on a row, which passes it up to the pane.
			if (type === "touchstart") Object.defineProperty(event, "target", { value: row });
			(type === "touchstart" ? pane : row).dispatchEvent(event);
			return event.defaultPrevented;
		};
		const frame = (ms = 16) => {
			clock += ms;
			const due = [...frames.values()];
			frames.clear();
			due.forEach(run => run());
		};
		return { swipe, went, state, send, frame };
	}

	test("a still one is a tap and moves nothing; past the slop the text follows it one move a frame, and one that rested leaves no glide", () => {
		const { swipe, went, state, send, frame } = setUp();
		send("touchstart", [[100, 100]]);
		expect([send("touchmove", [[103, 104]]), swipe.active()]).toEqual([false, false]);
		send("touchend", []);
		expect([went, state.ended]).toEqual([[], 0]);

		send("touchstart", [[100, 100]]);
		expect(send("touchmove", [[102, 120]])).toBe(true);
		send("touchmove", [[104, 130]]);
		send("touchmove", [[150, 145]]);
		expect(swipe.active()).toBe(true);
		frame();
		expect(went).toEqual([["y", -25]]);
		clock += 300;
		send("touchend", []);
		expect([frames.size, state.ended, swipe.active()]).toEqual([0, 1, false]);
	});

	test("a quick one glides on, and the next touch stops it", () => {
		const { swipe, went, state, send, frame } = setUp();
		send("touchstart", [[100, 300]]);
		for (const y of [280, 260, 240]) {
			clock += 16;
			send("touchmove", [[100, y]]);
		}
		send("touchend", []);
		const lifted = went.length;
		frame();
		frame();
		expect(went.length).toBe(lifted + 2);
		expect(went.at(-1)![1]).toBeGreaterThan(0);
		expect([swipe.active(), state.ended]).toEqual([true, 0]);
		send("touchstart", [[100, 300]]);
		expect([swipe.active(), state.ended, frames.size]).toEqual([false, 1, 0]);
	});

	test("a glide ends by itself, and at the end of the way", () => {
		const fling = ({ send }: ReturnType<typeof setUp>) => {
			send("touchstart", [[100, 300]]);
			for (const y of [280, 260]) {
				clock += 16;
				send("touchmove", [[100, y]]);
			}
			send("touchend", []);
		};
		const free = setUp();
		fling(free);
		for (let count = 0; count < 400 && frames.size > 0; count += 1) free.frame();
		expect([frames.size, free.state.ended]).toEqual([0, 1]);
		const short = setUp({ room: 3 });
		fling(short);
		for (let count = 0; count < 10; count += 1) short.frame();
		expect([short.went.length, short.state.ended]).toEqual([3, 1]);
	});

	test("a second finger, a dragged selection, a touch the browser took, and a zoomed page leave it", () => {
		const start = (parts: ReturnType<typeof setUp>) => {
			parts.send("touchstart", [[100, 300]]);
			clock += 16;
			parts.send("touchmove", [[100, 280]]);
			clock += 16;
			parts.send("touchmove", [[100, 260]]);
		};
		const two = setUp();
		start(two);
		two.send("touchstart", [[100, 260], [200, 260]]);
		expect([two.send("touchmove", [[100, 200], [200, 260]]), two.swipe.active(), frames.size]).toEqual([false, false, 0]);
		const drag = setUp();
		drag.state.dragging = true;
		start(drag);
		expect([drag.swipe.active(), drag.state.ended, drag.went]).toEqual([false, 0, []]);
		const taken = setUp();
		start(taken);
		taken.send("touchcancel", []);
		expect([taken.swipe.active(), frames.size]).toEqual([false, 0]);
		const scrolled = setUp();
		scrolled.send("touchstart", [[100, 300]]);
		scrolled.send("touchmove", [[100, 200]], false);
		expect(scrolled.swipe.active()).toBe(false);
		const zoomed = setUp({ zoomed: true });
		start(zoomed);
		expect(zoomed.swipe.active()).toBe(false);
		two.swipe.dispose();
		start(two);
		expect(two.swipe.active()).toBe(false);
	});
});
