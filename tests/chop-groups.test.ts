import { describe, expect, test } from "bun:test";
import { chopGroupOpen, chopSectionOf, chopSections, firstChopWord, otherChopsHeading } from "../src/shared/chop-groups";

/** Chops by name, a star before a favorite's. */
const arranged = (...names: string[]) => names.map(name => ({ chop: { name: name.replace("*", "") }, favorite: name.startsWith("*") }));
const names = (chops: readonly { chop: { name: string } }[]) => chops.map(({ chop }) => chop.name);
/** The sections as names, for reading. */
const shown = (sections: ReturnType<typeof chopSections>) => ({
	favorites: names(sections.favorites), recent: names(sections.recent), groups: sections.groups.map(group => `${group.word}: ${names(group.chops).join(", ")}`), other: names(sections.other),
});

describe("the chops in their sections", () => {
	const chops = arranged("*Test unit", "Test browser", "Deploy docs", "Lint", "Test smoke", "deploy preview", "Test watch", "Deploy web");

	test("up to 12 chops there are favorites and the rest, whatever was run", () => {
		expect(shown(chopSections(chops, 12, ["Lint"]))).toEqual({ favorites: ["Test unit"], recent: [], groups: [], other: names(chops).slice(1) });
	});

	test("from 13 chops, 3 or more that share a first word make a group, by that word, in the person's order", () => {
		expect(shown(chopSections(chops, 13, []))).toEqual({
			favorites: ["Test unit"], recent: [], groups: ["Deploy: Deploy docs, deploy preview, Deploy web", "Test: Test browser, Test smoke, Test watch"], other: ["Lint"],
		});
	});

	test("a favorite is in no group and does not count for one", () => {
		expect(chopSections(arranged("*Test unit", "Test browser", "Test smoke"), 13, []).groups).toEqual([]);
	});

	test("the last three run that are not favorites are recent, the latest first, and keep their place too", () => {
		const sections = chopSections(chops, 13, ["Test unit", "lint", "Gone", "Test watch", "Deploy web", "Test smoke"]);
		expect(names(sections.recent)).toEqual(["Lint", "Test watch", "Deploy web"]);
		expect(names(sections.other)).toEqual(["Lint"]);
		expect(names(sections.groups[1]!.chops)).toContain("Test watch");
	});

	test("a word ends at a space, a colon, or a slash, and a name that starts with one has none", () => {
		expect(["db:seed", "db/dump", "db reset", ":odd"].map(firstChopWord)).toEqual(["db", "db", "db", ""]);
		expect(chopSections(arranged(":a", ":b", ":c"), 13, []).groups).toEqual([]);
	});

	test("the rest is Other under groups, and Other chops without", () => {
		expect(otherChopsHeading(chopSections(chops, 13, []))).toBe("Other");
		expect(otherChopsHeading(chopSections(chops, 12, []))).toBe("Other chops");
	});

	test("a chop's section is where its place is, never Recent", () => {
		const sections = chopSections(chops, 13, ["Lint"]);
		expect(["test unit", "Deploy web", "Lint", "Gone"].map(name => chopSectionOf(sections, name)?.label ?? null)).toEqual(["Favorites", "Deploy", "Other", null]);
	});
});

test("groups start open up to 20 chops and closed from 21, until the person opens or closes one", () => {
	expect(chopGroupOpen({}, "test", 20)).toBe(true);
	expect(chopGroupOpen({}, "test", 21)).toBe(false);
	expect(chopGroupOpen({ test: true }, "test", 100)).toBe(true);
	expect(chopGroupOpen({ test: false }, "test", 13)).toBe(false);
	expect(chopGroupOpen({}, "constructor", 21)).toBe(false);
});
