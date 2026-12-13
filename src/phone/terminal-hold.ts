/**
 * Output that waits while the person selects text (issue 810). Agents redraw
 * rows in place, so output drawn during a selection would move the text under
 * the person's finger, or change what Copy takes. While held, what the screen
 * would draw is kept, in order, and drawn when the hold ends. It is kept pure
 * so it is tested without xterm.
 */

/** Where the terminal is drawn. */
export interface HoldSink {
	clear(): void;
	write(data: string): void;
	resize(cols: number, rows: number): void;
}

/** More than this many characters waiting are not kept: the screen draws a fresh snapshot instead. */
export const HOLD_LIMIT = 4 * 1024 * 1024;

export interface Hold extends HoldSink {
	/** From now on, draw nothing: keep it. */
	hold(): void;
	/** Draw what waited, in order, and draw as before. Answers true when output was dropped, so a fresh snapshot is needed. */
	release(): boolean;
	holding(): boolean;
}

type Waiting = { kind: "clear" } | { kind: "write"; data: string } | { kind: "resize"; cols: number; rows: number };

export function createHold(sink: HoldSink, limit = HOLD_LIMIT): Hold {
	let held = false;
	let waiting: Waiting[] = [];
	let size = 0;
	let missed = false;
	let lastResize: Waiting | null = null;

	function wait(item: Waiting): void {
		if (missed) return;
		waiting.push(item);
		if (item.kind === "write") size += item.data.length;
		if (size > limit) {
			waiting = [];
			size = 0;
			missed = true;
		}
	}

	return {
		hold() {
			held = true;
		},
		holding: () => held,
		clear() {
			if (!held) return sink.clear();
			// What came before is wiped anyway. The size is not, so the last one is kept, ahead of the clear.
			waiting = lastResize === null ? [] : [lastResize];
			size = 0;
			missed = false;
			wait({ kind: "clear" });
		},
		write(data) {
			if (held) wait({ kind: "write", data });
			else sink.write(data);
		},
		resize(cols, rows) {
			if (!held) return sink.resize(cols, rows);
			lastResize = { kind: "resize", cols, rows };
			wait(lastResize);
		},
		release() {
			held = false;
			const dropped = missed;
			const play = waiting;
			waiting = [];
			size = 0;
			missed = false;
			lastResize = null;
			if (dropped) return true;
			for (const item of play) {
				if (item.kind === "clear") sink.clear();
				else if (item.kind === "write") sink.write(item.data);
				else sink.resize(item.cols, item.rows);
			}
			return false;
		},
	};
}
