import type { TerminalOutput, TerminalSnapshot } from "../shared/terminal";

/** Text to draw, the number of the last part it holds, and whether it starts the screen afresh. */
export interface Draw {
	data: string;
	seq: number;
	reset: boolean;
}

/**
 * What to draw of one session, from its snapshot and the numbered parts that
 * arrive while and after it is read. Pure, so it is tested without a window.
 *
 * A pane asks for the snapshot and listens for parts at the same time. Parts
 * that arrive before the snapshot are held. When it comes, the parts it
 * already holds (`seq` up to the snapshot's) are dropped, and the rest follow
 * it. After that, every part is drawn once, in order. A part marked `reset`
 * replaces the screen with what it holds.
 */
export interface TerminalFeed {
	/** A part arrived. Answers what to draw now, or null while it is held or when it was drawn already. */
	receive(part: Pick<TerminalOutput, "seq" | "data" | "reset">): Draw | null;
	/** The snapshot arrived, or null for a session that is gone. Answers what to draw. */
	begin(snapshot: TerminalSnapshot | null): Draw;
}

export function createTerminalFeed(): TerminalFeed {
	let held: Pick<TerminalOutput, "seq" | "data" | "reset">[] | null = [];
	let drawn = 0;
	const take = (part: Pick<TerminalOutput, "seq" | "data" | "reset">): Draw | null => {
		if (part.seq <= drawn) return null;
		drawn = part.seq;
		return { data: part.data, seq: part.seq, reset: part.reset === true };
	};
	return {
		receive(part) {
			if (held !== null) {
				held.push(part);
				return null;
			}
			return take(part);
		},
		begin(snapshot) {
			const waiting = (held ?? []).sort((a, b) => a.seq - b.seq);
			held = null;
			drawn = snapshot?.seq ?? 0;
			let draw: Draw = { data: snapshot?.data ?? "", seq: drawn, reset: true };
			for (const part of waiting) {
				const next = take(part);
				if (next) draw = mergeDraw(draw, next);
			}
			return draw;
		},
	};
}

/** A later draw added to what was kept before it: one that starts the screen afresh replaces it. */
export function mergeDraw(kept: Draw | null, next: Draw): Draw {
	if (kept === null || next.reset) return next;
	return { data: kept.data + next.data, seq: next.seq, reset: kept.reset };
}

/** How a drawn terminal hears its session and draws on its screen. */
export interface ShownDrawsOptions {
	/** Starts hearing what the session printed, as the store's `watchTerminal` does. Returns the function that stops. */
	watch(draw: (draw: Draw, done: () => void) => void): () => void;
	/**
	 * Draws on the terminal, and calls `done` once it has. `replay` marks text
	 * printed a while ago that is drawn only now, because the terminal was off
	 * screen: what was kept meanwhile, and the session read afresh once more
	 * was kept than `limit`. The terminal does not answer the questions in
	 * it (see ./terminal-replies.ts). The first read of a session is not
	 * marked: a program that just started waits for those answers.
	 */
	write(draw: Draw, replay: boolean, done: () => void): void;
	/** The most text kept while the terminal is not on screen. Beyond it, the session is read afresh when it shows. */
	limit: number;
}

/**
 * What a drawn terminal draws, on screen or not. Pure, so it is tested
 * without a window.
 *
 * It hears its session only once it first shows. While it is on screen,
 * each part is drawn as it comes. While it is not, parts are kept, not
 * drawn, and acknowledged at once, so a hidden session costs the window no
 * drawing and the engine never waits on it. Showing it again draws what was
 * kept as one part, and then tells `show`'s caller. When more than `limit`
 * was kept, it stops hearing the session and drops what it kept: showing it
 * again reads what the engine kept, which starts the screen afresh, as the
 * first show does.
 */
export interface ShownDraws {
	/** The terminal is on screen. `drawn` is called once what was kept is drawn, at once when there is none. */
	show(drawn: () => void): void;
	/** The terminal is off screen. */
	hide(): void;
	/** Stop hearing the session for good. */
	stop(): void;
}

export function createShownDraws({ watch, write, limit }: ShownDrawsOptions): ShownDraws {
	let shown = false;
	let kept: Draw | null = null;
	// Whether what was kept is drawn with its questions unanswered: not when it starts with the first read of the session.
	let keptReplay = true;
	let stopWatching: (() => void) | null = null;
	let watches = 0;
	const unwatch = () => {
		stopWatching?.();
		stopWatching = null;
		kept = null;
	};
	const receive = (draw: Draw, done: () => void) => {
		if (shown) return write(draw, draw.reset && watches > 1, done);
		done();
		if (draw.reset) keptReplay = watches > 1;
		else if (kept === null) keptReplay = true;
		kept = mergeDraw(kept, draw);
		if (kept.data.length > limit) unwatch();
	};
	return {
		show(drawn) {
			if (shown) return drawn();
			shown = true;
			if (stopWatching === null) {
				watches += 1;
				stopWatching = watch(receive);
				return drawn();
			}
			const waiting = kept;
			kept = null;
			if (waiting === null) return drawn();
			write(waiting, keptReplay, drawn);
		},
		hide() {
			shown = false;
		},
		stop() {
			shown = false;
			unwatch();
		},
	};
}
