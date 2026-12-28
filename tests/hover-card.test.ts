import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import { CARD_CLOSE_DELAY, CARD_OPEN_DELAY, CHOP_CARD_DELAYS, CHOP_CARD_OFFSET, hoverCardTiming, placeHoverCard } from "../src/mainview/hover-card";

/**
 * When the card of a row in the side panel shows and where it goes: the
 * commit graph's (issue 1214), then what the chops panel's does otherwise
 * (issue 1451). Without a window: ./commit-graph-browser.test.ts and
 * ./chops-card-browser.test.ts go through them.
 */

describe("the commit card's timing", () => {
	let shown: (string | null)[];
	const timing = () => hoverCardTiming(hash => shown.push(hash));

	beforeEach(() => {
		shown = [];
		jest.useFakeTimers();
	});
	afterEach(() => {
		jest.useRealTimers();
	});

	test("a card shows after a rest on a row, and only for the row rested on last", () => {
		const card = timing();
		for (const hash of ["a", "b", "c"]) {
			card.rest(hash, "pointer");
			jest.advanceTimersByTime(CARD_OPEN_DELAY - 1);
		}
		expect(shown).toEqual([]);
		jest.advanceTimersByTime(1);
		expect(shown).toEqual(["c"]);
	});

	test("it closes a while after the pointer left, unless the pointer reached it", () => {
		const card = timing();
		card.rest("a", "pointer");
		jest.advanceTimersByTime(CARD_OPEN_DELAY);
		card.leave();
		jest.advanceTimersByTime(CARD_CLOSE_DELAY - 1);
		card.hold();
		jest.advanceTimersByTime(1000);
		expect(shown).toEqual(["a"]);
		card.leave();
		jest.advanceTimersByTime(CARD_CLOSE_DELAY);
		expect(shown).toEqual(["a", null]);
	});

	test("crossing other rows on the way to the card opens none of them", () => {
		const card = timing();
		card.rest("a", "pointer");
		jest.advanceTimersByTime(CARD_OPEN_DELAY);
		card.leave();
		card.rest("b", "pointer");
		jest.advanceTimersByTime(100);
		card.hold();
		jest.advanceTimersByTime(1000);
		expect(shown).toEqual(["a"]);
	});

	test("back on the shown row it stays, and leaving before the rest ends shows nothing", () => {
		const card = timing();
		card.rest("a", "pointer");
		jest.advanceTimersByTime(CARD_OPEN_DELAY);
		card.leave();
		card.rest("a", "pointer");
		jest.advanceTimersByTime(1000);
		expect(shown).toEqual(["a"]);
		card.dismiss();
		card.rest("b", "keys");
		card.leave();
		jest.advanceTimersByTime(1000);
		expect(shown).toEqual(["a", null]);
	});

	test("while the keyboard is in the card, neither leaving nor another row moves or closes it", () => {
		const card = timing();
		card.rest("a", "keys");
		jest.advanceTimersByTime(CARD_OPEN_DELAY);
		card.focusCard(true);
		card.leave();
		card.rest("b", "pointer");
		jest.advanceTimersByTime(1000);
		expect(shown).toEqual(["a"]);
		card.focusCard(false);
		card.leave();
		jest.advanceTimersByTime(CARD_CLOSE_DELAY);
		expect(shown).toEqual(["a", null]);
	});

	test("the pointer's leave drops only what the pointer asked for, never the keyboard's card or rest", () => {
		const card = timing();
		card.rest("a", "keys");
		card.leave("pointer");
		jest.advanceTimersByTime(CARD_OPEN_DELAY);
		card.leave("pointer");
		jest.advanceTimersByTime(1000);
		expect(shown).toEqual(["a"]);
		card.leave("keys");
		jest.advanceTimersByTime(CARD_CLOSE_DELAY);
		expect(shown).toEqual(["a", null]);
	});

	test("the keyboard's leave keeps the pointer's card, until the keyboard comes to its row and leaves", () => {
		const card = timing();
		card.rest("a", "pointer");
		jest.advanceTimersByTime(CARD_OPEN_DELAY);
		card.leave("keys");
		jest.advanceTimersByTime(1000);
		expect(shown).toEqual(["a"]);
		card.rest("a", "keys");
		card.leave("pointer");
		jest.advanceTimersByTime(1000);
		expect(shown).toEqual(["a"]);
		card.leave("keys");
		jest.advanceTimersByTime(CARD_CLOSE_DELAY);
		expect(shown).toEqual(["a", null]);
	});

	test("a card the keyboard left while it closes is the pointer's to close, after a row or the card catches it", () => {
		for (const caught of ["row", "card"] as const) {
			shown = [];
			const card = timing();
			card.rest("a", "keys");
			jest.advanceTimersByTime(CARD_OPEN_DELAY);
			card.leave("keys");
			if (caught === "row") card.rest("b", "pointer");
			else card.hold();
			card.leave("pointer");
			jest.advanceTimersByTime(1000);
			expect(shown).toEqual(["a", null]);
		}
	});

	test("a scroll closes the card and drops the pointer's rest, but not the keyboard's", () => {
		const card = timing();
		card.rest("a", "pointer");
		card.scrolled();
		jest.advanceTimersByTime(1000);
		expect(shown).toEqual([]);
		card.rest("b", "keys");
		card.scrolled();
		jest.advanceTimersByTime(CARD_OPEN_DELAY);
		expect(shown).toEqual(["b"]);
		card.scrolled();
		expect(shown).toEqual(["b", null]);
	});

	test("closed for good, a pending card does not come back", () => {
		const card = timing();
		card.rest("a", "keys");
		card.dismiss();
		jest.advanceTimersByTime(1000);
		expect(shown).toEqual([]);
	});
});

describe("the commit card's place", () => {
	const size = { width: 360, height: 200 };
	const window = { width: 1400, height: 900 };

	test("beside the side panel on the roomier side, level with its row", () => {
		expect(placeHoverCard({ top: 500, bottom: 524 }, { left: 1000, right: 1360 }, size, window)).toEqual({ left: 636, top: 500 });
		expect(placeHoverCard({ top: 500, bottom: 524 }, { left: 40, right: 400 }, size, window)).toEqual({ left: 404, top: 500 });
	});

	test("near the window's foot it moves up to stay inside", () => {
		const at = placeHoverCard({ top: 870, bottom: 894 }, { left: 1000, right: 1360 }, size, window);
		expect(at.top + size.height).toBeLessThanOrEqual(window.height);
	});

	test("with no room beside, under the row, or over it at the foot", () => {
		const narrow = { width: 500, height: 900 };
		const under = placeHoverCard({ top: 100, bottom: 124 }, { left: 100, right: 460 }, size, narrow);
		expect(under.top).toBe(128);
		expect(under.left + size.width).toBeLessThanOrEqual(narrow.width);
		expect(placeHoverCard({ top: 800, bottom: 824 }, { left: 100, right: 460 }, size, narrow).top).toBe(596);
	});
});

describe("the chop card's timing and place", () => {
	let shown: string[];
	const timing = () => hoverCardTiming((row, by) => shown.push(row === null ? "closed" : `${row} by ${by}`), CHOP_CARD_DELAYS);

	beforeEach(() => {
		shown = [];
		jest.useFakeTimers();
	});
	afterEach(() => {
		jest.useRealTimers();
	});

	test("the first card takes the pointer's rest, and while it shows the next follows quickly", () => {
		const card = timing();
		card.rest("a", "pointer");
		jest.advanceTimersByTime(CHOP_CARD_DELAYS.pointer - 1);
		expect(shown).toEqual([]);
		jest.advanceTimersByTime(1);
		card.leave("pointer");
		card.rest("b", "pointer");
		jest.advanceTimersByTime(CHOP_CARD_DELAYS.next);
		expect(shown).toEqual(["a by pointer", "b by pointer"]);
	});

	test("the next also follows quickly just after a card closed, and not later", () => {
		const card = timing();
		card.open("a", "pointer");
		card.dismiss();
		card.rest("b", "pointer");
		jest.advanceTimersByTime(CHOP_CARD_DELAYS.next);
		expect(shown).toEqual(["a by pointer", "closed", "b by pointer"]);
		card.dismiss();
		jest.advanceTimersByTime(1000);
		card.rest("c", "pointer");
		jest.advanceTimersByTime(CHOP_CARD_DELAYS.pointer - 1);
		expect(shown.at(-1)).toBe("closed");
	});

	test("the keyboard's card comes sooner than the pointer's, and Space or a click opens it at once", () => {
		const card = timing();
		card.rest("a", "keys");
		jest.advanceTimersByTime(CHOP_CARD_DELAYS.keys);
		expect(shown).toEqual(["a by keys"]);
		card.dismiss();
		card.open("b", "keys");
		expect(shown).toEqual(["a by keys", "closed", "b by keys"]);
		// The keyboard's card is not the pointer's to close.
		card.leave("pointer");
		jest.advanceTimersByTime(1000);
		expect(shown.at(-1)).toBe("b by keys");
	});

	test("it sits a little above its row and off the panel, and still inside the window", () => {
		const window = { width: 1400, height: 800 };
		const card = { width: 400, height: 300 };
		expect(placeHoverCard({ top: 200, bottom: 232 }, { left: 1000, right: 1356 }, card, window, CHOP_CARD_OFFSET)).toEqual({ left: 594, top: 192 });
		expect(placeHoverCard({ top: 200, bottom: 232 }, { left: 44, right: 400 }, card, window, CHOP_CARD_OFFSET)).toEqual({ left: 406, top: 192 });
		const low = placeHoverCard({ top: 760, bottom: 792 }, { left: 1000, right: 1356 }, card, window, CHOP_CARD_OFFSET);
		expect(low.top + card.height).toBeLessThanOrEqual(window.height);
	});
});
