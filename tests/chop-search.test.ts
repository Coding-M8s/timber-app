import { describe, expect, test } from "bun:test";
import { chopExcerpt, chopMatch, searchChops } from "../src/mainview/chop-search";
import type { ListedChop } from "../src/shared/chops";

const chop = (name: string, more: Partial<ListedChop> = {}): ListedChop => ({ name, kind: "command", text: "true", description: "", agent: null, source: "personal-every", sound: null, ...more });
const arranged = (...chops: ListedChop[]) => chops.map(chop => ({ chop, favorite: false }));
const names = (found: ReturnType<typeof searchChops>) => found.map(({ chop }) => chop.name);
const tier = (name: string, query: string) => chopMatch(chop(name), query)?.tier ?? null;
/** The letters of `text` at `positions`. */
const at = (text: string, positions: readonly number[]) => positions.map(position => text[position]).join("");

describe("which chops the search finds, and in which order (issue 1452)", () => {
	test("the start of the name, the start of a word, anywhere in it, the first letters of words, the text, then the description", () => {
		const found = searchChops(arranged(
			chop("Ship it", { description: "Sends the dep build" }),
			chop("Logs", { text: "ssh deploy@staging" }),
			chop("Docs every page"),
			chop("Independent"),
			chop("Upgrade dependencies"),
			chop("Deploy staging"),
			chop("Lint"),
		), "DEP ");
		expect(names(found)).toEqual(["Deploy staging", "Upgrade dependencies", "Independent", "Docs every page", "Logs", "Ship it"]);
		expect(found.map(({ match }) => match?.tier)).toEqual(["name-start", "word-start", "name", "word-letters", "text", "description"]);
	});

	test("equal matches keep the order given, favorites first, and a favorite does not pass a better match", () => {
		const list = [{ chop: chop("Test unit"), favorite: true }, { chop: chop("My test"), favorite: true }, { chop: chop("Test all"), favorite: false }];
		expect(names(searchChops(list, "test"))).toEqual(["Test unit", "Test all", "My test"]);
	});

	test("recent chops win ties after the favorites, the last run first, and never a better match", () => {
		const list = [{ chop: chop("Test all"), favorite: false }, { chop: chop("Test unit"), favorite: true }, { chop: chop("My test"), favorite: false }, { chop: chop("Test e2e"), favorite: false }, { chop: chop("Test fast"), favorite: false }];
		expect(names(searchChops(list, "test", ["My test", "test fast", "Test e2e", "Gone"]))).toEqual(["Test unit", "Test fast", "Test e2e", "Test all", "My test"]);
	});

	test("with nothing typed every chop is listed as arranged, with no match", () => {
		expect(searchChops(arranged(chop("B"), chop("A")), "  ")).toEqual([{ chop: chop("B"), favorite: false, match: null }, { chop: chop("A"), favorite: false, match: null }]);
	});

	test("a word begins after anything that is no letter or digit, in any alphabet, also past an earlier match inside a word", () => {
		expect(chopMatch(chop("contest test"), "test")).toMatchObject({ tier: "word-start", namePositions: [8, 9, 10, 11] });
		expect(tier("db:migrate", "mig")).toBe("word-start");
		expect(tier("prześlij", "lij")).toBe("name");
	});

	test("first letters of words: some of each, words left out, typed spaces ignored, and a start given up when it leads nowhere", () => {
		const letters = (name: string, query: string) => at(name, chopMatch(chop(name), query)?.namePositions ?? []);
		expect(letters("Deploy staging", "ds")).toBe("Ds");
		expect(letters("Deploy staging", "de st")).toBe("Dest");
		expect(letters("Review the diff", "rd")).toBe("Rd");
		expect(letters("Deploy dev staging", "devs")).toBe("devs");
		expect(tier("Deploy staging", "dg")).toBeNull();
		expect(tier(`${"a ".repeat(40)}b`, `${"a".repeat(30)}c`)).toBeNull();
	});

	test("letters whose lower case is longer keep the marks where they belong", () => {
		expect(at("İstanbul deploy", chopMatch(chop("İstanbul deploy"), "deploy")?.namePositions ?? [])).toBe("deploy");
	});
});

describe("the part of the text a match shows", () => {
	test("is short text whole, with what was typed marked, whatever its case", () => {
		expect(chopMatch(chop("Dev", { text: "vite --port 5173" }), "PORT")).toEqual({ tier: "text", namePositions: [], excerpt: { text: "vite --port 5173", positions: [7, 8, 9, 10] } });
	});

	test("is cut a little before the match and further after it, with an ellipsis at each cut", () => {
		const { text, positions } = chopExcerpt(`${"a".repeat(30)}hit${"b".repeat(90)}`, 30, 3);
		expect(text).toBe(`…${"a".repeat(14)}hit${"b".repeat(70)}…`);
		expect(at(text, positions)).toBe("hit");
	});

	test("is never cut through an emoji", () => {
		const { text, positions } = chopExcerpt(`🚀${"a".repeat(13)}hit${"b".repeat(69)}🚀 more`, 15, 3);
		expect(text).toBe(`…${"a".repeat(13)}hit${"b".repeat(69)}🚀…`);
		expect(at(text, positions)).toBe("hit");
	});
});
