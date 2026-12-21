import { describe, expect, test } from "bun:test";
import { createTerminalFeed, drawSubscribed } from "../src/phone/terminal-feed";

/** A screen that keeps what it shows as text, cleared like xterm's reset. */
function screen() {
	let shown = "";
	let clears = 0;
	return {
		clear() {
			shown = "";
			clears += 1;
		},
		write(data: string) {
			shown += data;
		},
		shown: () => shown,
		clears: () => clears,
	};
}

describe("the terminal feed", () => {
	test("draws the snapshot, then the parts after it", () => {
		const drawn = screen();
		const feed = createTerminalFeed(drawn);
		feed.begin();
		feed.snapshot({ data: "one two ", seq: 2 });
		feed.part({ seq: 3, data: "three " });
		feed.part({ seq: 4, data: "four" });
		expect(drawn.shown()).toBe("one two three four");
		expect(feed.seq()).toBe(4);
	});

	test("drops a part at or below the seq it has, so nothing shows twice", () => {
		const drawn = screen();
		const feed = createTerminalFeed(drawn);
		feed.begin();
		feed.snapshot({ data: "ab", seq: 2 });
		feed.part({ seq: 2, data: "b" });
		feed.part({ seq: 1, data: "a" });
		feed.part({ seq: 3, data: "c" });
		feed.part({ seq: 3, data: "c" });
		expect(drawn.shown()).toBe("abc");
	});

	test("parts that come before the snapshot's answer wait for it, and only the newer ones show", () => {
		const drawn = screen();
		const feed = createTerminalFeed(drawn);
		feed.begin();
		feed.part({ seq: 2, data: "b" });
		feed.part({ seq: 3, data: "c" });
		expect(drawn.shown()).toBe("");
		feed.snapshot({ data: "ab", seq: 2 });
		expect(drawn.shown()).toBe("abc");
	});

	test("a reset clears the screen and shows one clean copy", () => {
		const drawn = screen();
		const feed = createTerminalFeed(drawn);
		feed.begin();
		feed.snapshot({ data: "ab", seq: 2 });
		feed.part({ seq: 9, data: "kept up to nine", reset: true });
		feed.part({ seq: 10, data: "!" });
		expect(drawn.shown()).toBe("kept up to nine!");
		// An old reset, from before what shows, changes nothing.
		feed.part({ seq: 5, data: "older", reset: true });
		expect(drawn.shown()).toBe("kept up to nine!");
	});

	test("a reset at the seq the screen has redraws it once, cleanly", () => {
		const drawn = screen();
		const feed = createTerminalFeed(drawn);
		feed.begin();
		feed.snapshot({ data: "ab", seq: 2 });
		feed.part({ seq: 3, data: "c" });
		feed.part({ seq: 3, data: "abc", reset: true });
		expect(drawn.shown()).toBe("abc");
		expect(drawn.clears()).toBe(2);
	});

	test("a reconnect shows one clean snapshot and no repeated output", () => {
		const drawn = screen();
		const feed = createTerminalFeed(drawn);
		feed.begin();
		feed.snapshot({ data: "ab", seq: 2 });
		feed.part({ seq: 3, data: "c" });
		// The screen was locked: the socket closed, and the page subscribes again.
		feed.begin();
		expect(feed.seq()).toBeNull();
		// A part the old socket still had comes in late, before the new snapshot.
		feed.part({ seq: 3, data: "c" });
		feed.snapshot({ data: "abcde", seq: 5 });
		feed.part({ seq: 6, data: "f" });
		expect(drawn.shown()).toBe("abcdef");
		expect(drawn.clears()).toBe(2);
	});
});

/** Draws a subscribe's snapshot (issue 1124), and lists what was done, in order. */
function subscribed(options: { graphemes?: true; loading?: Promise<void>; gone?: () => boolean }) {
	const steps: string[] = [];
	const done = drawSubscribed({
		drawing: {
			resize: (cols, rows) => void steps.push(`size ${cols}x${rows}`),
			countGraphemes: on => {
				steps.push(`graphemes ${on}`);
				return options.loading;
			},
		},
		feed: { snapshot: ({ data }) => void steps.push(`snapshot ${data}`) },
		answer: { data: "text", seq: 1, cols: 80, rows: 24, ...options.graphemes ? { graphemes: true } : {} },
		gone: options.gone ?? (() => false),
		drawn: () => void steps.push("drawn"),
	});
	return { steps, done };
}

test("a subscribe's snapshot is drawn at once after its size and its way of counting emoji", () => {
	expect(subscribed({}).steps).toEqual(["size 80x24", "graphemes false", "snapshot text", "drawn"]);
});

test("the snapshot waits for the table of emoji to load, and is not drawn on a screen that stopped following meanwhile", async () => {
	const loaded = Promise.withResolvers<void>();
	const { steps, done } = subscribed({ graphemes: true, loading: loaded.promise });
	expect(steps).toEqual(["size 80x24", "graphemes true"]);
	loaded.resolve();
	await done;
	expect(steps.slice(2)).toEqual(["snapshot text", "drawn"]);

	const left = subscribed({ graphemes: true, loading: Promise.resolve(), gone: () => true });
	await left.done;
	expect(left.steps).toEqual(["size 80x24", "graphemes true"]);
});
