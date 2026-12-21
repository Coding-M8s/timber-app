/**
 * What the phone's Terminal screen draws of one session's output (issue 450,
 * see docs/phone.md), kept pure so it is tested without xterm. Subscribing
 * answers a snapshot of the scrollback and the `seq` of its last part; the
 * parts after it follow as events. A part at or below the `seq` the screen
 * has is dropped, so nothing shows twice. A part that comes before the
 * snapshot's answer waits for it. A reset, which the desktop sends when this
 * phone fell too far behind, and every new snapshot, after a reconnect,
 * clears the screen first, so the screen shows one clean copy.
 */

/** Where the feed draws: xterm on the page, a list in a test. */
export interface FeedScreen {
	clear(): void;
	write(data: string): void;
}

export interface FeedPart {
	seq: number;
	data: string;
	reset?: boolean;
}

export interface TerminalFeed {
	/** A subscribe is on its way, after opening or a reconnect: parts wait for its snapshot. */
	begin(): void;
	/** The subscribe's snapshot: the screen is cleared and drawn from it, then the parts that waited and are newer. */
	snapshot(snapshot: { data: string; seq: number }): void;
	/** A part of output as the desktop sent it. */
	part(part: FeedPart): void;
	/** The last part drawn, or null while waiting for a snapshot. */
	seq(): number | null;
}

export function createTerminalFeed(screen: FeedScreen): TerminalFeed {
	let seq: number | null = null;
	let waiting: FeedPart[] = [];

	function draw(part: FeedPart): void {
		// A part the screen already holds is dropped. A reset is dropped only when strictly older: one at the same seq
		// may follow a part sent just before the phone fell behind, and redraws what shows in one clean copy.
		if (seq !== null && (part.reset ? part.seq < seq : part.seq <= seq)) return;
		if (part.reset) screen.clear();
		screen.write(part.data);
		seq = part.seq;
	}

	return {
		begin() {
			seq = null;
			waiting = [];
		},
		snapshot(snapshot) {
			screen.clear();
			screen.write(snapshot.data);
			seq = snapshot.seq;
			const held = waiting;
			waiting = [];
			for (const part of held) draw(part);
		},
		part(part) {
			if (seq === null) waiting.push(part);
			else draw(part);
		},
		seq: () => seq,
	};
}

/** What a subscribe's snapshot is drawn on and from. */
export interface SubscribedDraw {
	drawing: { resize(cols: number, rows: number): void; countGraphemes(on: boolean): Promise<void> | undefined };
	feed: Pick<TerminalFeed, "snapshot">;
	answer: { data: string; seq: number; cols: number; rows: number; graphemes?: true };
	/** Whether the screen stopped following meanwhile: then nothing is drawn. */
	gone(): boolean;
	/** Told once the snapshot is drawn. */
	drawn(): void;
}

/**
 * Draws a subscribe's snapshot: at the pseudo terminal's own size, and with
 * the desktop's way of counting emoji (issue 1124), both set first. Only a
 * table that has to load is waited for; parts that come meanwhile wait for
 * the snapshot in the feed.
 */
export async function drawSubscribed({ drawing, feed, answer, gone, drawn }: SubscribedDraw): Promise<void> {
	drawing.resize(answer.cols, answer.rows);
	const loading = drawing.countGraphemes(answer.graphemes === true);
	if (loading !== undefined) await loading;
	if (gone()) return;
	feed.snapshot(answer);
	drawn();
}
