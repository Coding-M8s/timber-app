import { describe, expect, test } from "bun:test";
import { matchByStart } from "../src/bun/conversation-matching";

const window = (key: string, start: number) => ({ key, since: start - 2, until: start + 30 });

describe("matchByStart", () => {
	test("each session gets the one conversation that began in its window", () => {
		expect(matchByStart([window("A", 0), window("B", 60)], [{ id: "b", startedAt: 65 }, { id: "a", startedAt: 5 }])).toEqual(new Map([["A", "a"], ["B", "b"]]));
		expect(matchByStart([window("A", 0)], [{ id: "a", startedAt: -2 }])).toEqual(new Map([["A", "a"]]));
	});

	test("a conversation in two windows is told apart from none, even when an order would pair them", () => {
		// Started 10 apart: B's conversation could be A's, and pairing by order would give A the wrong one.
		expect(matchByStart([window("A", 0), window("B", 10)], [{ id: "b", startedAt: 13 }, { id: "a", startedAt: 15 }])).toEqual(new Map());
	});

	test("more or fewer conversations than sessions gives none", () => {
		expect(matchByStart([window("A", 0), window("B", 60)], [{ id: "a", startedAt: 5 }])).toEqual(new Map());
		expect(matchByStart([window("A", 0), window("B", 60)], [{ id: "a", startedAt: 5 }, { id: "b", startedAt: 65 }, { id: "c", startedAt: 200 }])).toEqual(new Map());
		expect(matchByStart([], [])).toEqual(new Map());
	});

	test("a window with two, or a conversation in no window, gives none", () => {
		expect(matchByStart([window("A", 0), window("B", 60)], [{ id: "a", startedAt: 5 }, { id: "b", startedAt: 6 }])).toEqual(new Map());
		// A slow start: A's conversation began after its window, in none.
		expect(matchByStart([window("A", 0), window("B", 60)], [{ id: "a", startedAt: 40 }, { id: "b", startedAt: 65 }])).toEqual(new Map());
	});

	test("the known gap: one with no conversation yet, and a /new of another inside its window, is matched wrongly", () => {
		// A has "a" from 5; B, started at 60, never got a message; A's /new at 65 lands in B's window. Starts alone cannot show it (docs/architecture.md).
		expect(matchByStart([window("A", 0), window("B", 60)], [{ id: "a", startedAt: 5 }, { id: "a2", startedAt: 65 }])).toEqual(new Map([["A", "a"], ["B", "a2"]]));
	});

	test("a slow start that lands in a later window, with that session's own outside it, gives none", () => {
		// A's conversation at 40 is in B's window only; B's at 100 is in none: the count fits, the windows do not.
		expect(matchByStart([window("A", 0), window("B", 35)], [{ id: "a", startedAt: 40 }, { id: "b", startedAt: 100 }])).toEqual(new Map());
	});
});
