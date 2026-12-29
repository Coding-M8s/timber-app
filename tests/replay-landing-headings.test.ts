// The mark "own headings" (issue 1537): a wrong Markdown file whose additions stand where their side wrote them,
// and landed under another heading. Every pair here is wrong; only some get the mark.
import { expect, test } from "bun:test";
import { compareFile } from "../scripts/replay-landing/compare";

const text = (...blocks: string[]) => `${blocks.join("\n\n")}\n`;
/** What came of answer against landed, where ours added a section and theirs a paragraph to the one above it. */
const judge = (answer: string, landed: string, ours = OURS, theirs = THEIRS, base = BASE) => compareFile({ path: "a.md", base, ours, theirs }, answer, landed);

const MINE = "Run for it:\n\n- one\n- two";
const BASE = text("# T", "## A", "Old.");
const OURS = text("# T", "## A", "Old.", "## B", "New.", "### Sub", "Deep.");
const THEIRS = text("# T", "## A", "Old.", MINE);
const LANDED = text("# T", "## A", "Old.", "## B", "New.", "### Sub", "Deep.", MINE);
const OWN = text("# T", "## A", "Old.", MINE, "## B", "New.", "### Sub", "Deep.");

test("marks an addition under its own side's heading that landed under another", () => {
	expect(judge(OWN, LANDED)).toEqual({ outcome: "wrong", reason: "line 7 differs", mark: "own headings" });
	// The same with the sides changed over, and however the paragraph is wrapped.
	expect(judge(OWN.replace("Run for it:", "Run\nfor it:"), LANDED, THEIRS, OURS).mark).toBe("own headings");
});

test("marks it by all levels of its headings, not only the nearest", () => {
	const both = (first: string[], second: string[]) => text("# T", "## A", "### Checks", ...first, "## B", "### Checks", ...second);
	expect(judge(both([MINE, "Ours."], []), both(["Ours."], [MINE]), both(["Ours."], []), both([MINE], []), both([], [])).mark).toBe("own headings");
	// Under B's Checks, where nobody wrote it.
	expect(judge(both(["Ours."], [MINE]), both([MINE, "Ours."], []), both(["Ours."], []), both([MINE], []), both([], [])).mark).toBeUndefined();
});

const near: [string, string, string?, string?][] = [
	["a block under a heading neither side had it under", text("# T", "## A", "Old.", "## B", "New.", MINE, "### Sub", "Deep.")],
	["a block of the base under another heading", text("# T", "Old.", "## A", MINE, "## B", "New.", "### Sub", "Deep.")],
	["a lost block", text("# T", "## A", "Old.", MINE, "## B", "New.", "### Sub")],
	["a lost heading", text("# T", "## A", "Old.", MINE, "## B", "New.", "Deep.")],
	["a doubled block", text("# T", "## A", "Old.", MINE, MINE, "## B", "New.", "### Sub", "Deep.")],
	["a block in both places", text("# T", "## A", "Old.", MINE, "## B", "New.", "### Sub", "Deep.", MINE)],
	["a changed block", OWN.replace("- two", "- three")],
	["a heading of another level", OWN.replace("### Sub", "#### Sub")],
	["a paragraph parted from its list", text("# T", "## A", "Run for it:", "Old.", "- one\n- two", "## B", "New.", "### Sub", "Deep.")],
	["blocks of a side in another order", text("# T", "## A", MINE, "Old.", "## B", "New.", "### Sub", "Deep.")],
	["one side's two paragraphs parted", text("# T", "## A", "Old.", "One.", "Theirs.", "Two.", "## B"), text("# T", "## A", "Old.", "One.", "Two.", "## B", "Theirs."), text("# T", "## A", "Old.", "One.", "Two.", "## B")],
];

test.each(near)("does not mark %s", (_name, answer, landed = LANDED, ours = OURS) => {
	const theirs = ours === OURS ? THEIRS : text("# T", "## A", "Old.", "Theirs.");
	const came = judge(answer, landed, ours, theirs);
	expect(came.outcome).toBe("wrong");
	expect(came.mark).toBeUndefined();
});

test("does not mark what is right, or a file that is no Markdown", () => {
	expect(judge(LANDED, LANDED)).toEqual({ outcome: "exact" });
	expect(compareFile({ path: "a.txt", base: BASE, ours: OURS, theirs: THEIRS }, OWN, LANDED).mark).toBeUndefined();
});
