// The replay's page and what it may say (issue 1537): escaped, naming no one, loading nothing, and showing
// the places of a file rather than all of it.
import { describe, expect, test } from "bun:test";
import { excerpt } from "../scripts/replay-landing/excerpt";
import { page } from "../scripts/replay-landing/page";
import { redactAll, redactor } from "../scripts/replay-landing/redact";
import { type Report, reportCase, summary } from "../scripts/replay-landing/report";
import { totalsOf } from "../scripts/replay-landing/score";
import type { CaseScore } from "../scripts/replay-landing/types";

const score: CaseScore = {
	id: "main-7", kind: "main", outcome: "wrong", exact: false, evidence: "asked ada@example.com",
	files: [{ path: "src/<a>.ts", outcome: "wrong", reason: "line 2 differs", rules: ["x&y"], answer: { ok: true, text: "", rules: [] } }],
};

const report: Report = {
	scored: "all", totals: totalsOf([score]), heldOut: null, goal: "Goal", note: "Note", failingTogether: 1,
	named: { left: [{ kind: "pull", reason: "<other changes>", count: 3 }], failTogether: [{ id: "main-9", kind: "main" }], cases: [reportCase(score)] },
};

describe("redactor", () => {
	const redact = redactor(["Ada Lovelace", "Ada", "Coding-M8s", "Timber", "ada-l"]);

	test("replaces names, logins and addresses as whole words in any case", () => {
		expect(redact("ADA LOVELACE and ada, @ada-l <x.y+z@host.co.uk>")).toBe("someone and someone, @someone <someone>");
	});

	test("leaves the project's names, other words, packages and versions", () => {
		const text = "Coding-M8s/timber, Adapter, adage, @lezer/css, bun@1.4.5";
		expect(redact(text)).toBe(text);
	});

	test("goes through every string of a value", () => {
		expect(redactAll({ a: ["Ada", 1, null], b: { c: "by Ada" } }, redact)).toEqual({ a: ["someone", 1, null], b: { c: "by someone" } });
	});
});

describe("excerpt", () => {
	const numbered = Array.from({ length: 400 }, (_, index) => `line ${index}`);
	const changed = (at: number, ...lines: string[]) => `${[...numbered.slice(0, at), ...lines, ...numbered.slice(at + 1)].join("\n")}\n`;
	const base = `${numbered.join("\n")}\n`;

	test("shows the place where the sides meet in every version, with three lines around", () => {
		const shown = excerpt({ path: "a", base, ours: changed(200, "ours"), theirs: changed(200, "theirs"), answer: undefined, landed: changed(200, "ours", "theirs") });
		expect(shown.places).toHaveLength(1);
		const [first, ...rest] = shown.places[0]!;
		expect(first!.lines).toEqual(numbered.slice(197, 204));
		expect(rest.map(block => [block.title, block.lines!.length])).toEqual([["ours", 7], ["theirs", 7], ["landed", 8]]);
	});

	test("follows a place that moved, and shows where a wrong answer first differs", () => {
		const above = (text: string) => `new\nnew\n${text}`;
		const landed = changed(300, "both");
		const shown = excerpt({ path: "a", base, ours: above(changed(300, "ours")), theirs: changed(300, "theirs"), answer: changed(10, "slip"), landed });
		expect(shown.places[0]!.find(block => block.title === "ours")!.lines).toContain("ours");
		expect(shown.places.at(-1)!.map(block => block.title)).toEqual(["landed, where the answer first differs", "the merge's answer there"]);
		expect(shown.places.at(-1)![1]!.lines).toContain("slip");
	});

	test("cuts a long block, and says how much it left out", () => {
		const shown = excerpt({ path: "a", base: null, ours: base, theirs: "other\n", answer: undefined, landed: null });
		const ours = shown.places[0]!.find(block => block.title === "ours")!;
		expect([ours.lines!.length, ours.more]).toEqual([120, 280]);
		expect(shown.places[0]!.find(block => block.title === "landed")!.lines).toBeNull();
	});
});

describe("page", () => {
	const redact = redactor(["Ada"]);
	const excerpts = new Map([["main-7", [{ places: [[{ title: "ours", lines: ["<script>alert(1)</script>"], more: 2 }]], more: 1 }]]]);
	const html = page(redactAll(report, redact), excerpts);

	test("escapes everything it shows", () => {
		expect(html).toContain("src/&lt;a&gt;.ts");
		expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
		expect(html).toContain("rules: x&amp;y");
		expect(html).toContain("&lt;other changes&gt;");
		expect(html).not.toContain("<script");
	});

	test("loads nothing and forbids all but its own style", () => {
		expect(html).toContain("default-src 'none'; style-src 'unsafe-inline'");
		expect(html).not.toMatch(/https?:\/\/|src=|<link|url\(|@import/);
	});

	test("names no one and lists what was left out and what fails together", () => {
		expect(html).not.toContain("ada@example.com");
		expect(html).toContain("asked someone");
		expect(html).toContain("main-9 (main)");
		expect(html).toContain("2 more lines");
		expect(html).toContain("1 more places");
	});

	test("shows the files marked own headings, and how many cases have only those", () => {
		const marked: CaseScore = { ...score, files: [{ ...score.files[0]!, mark: "own headings" }] };
		const html = page({ ...report, totals: totalsOf([marked]), named: { ...report.named!, cases: [reportCase(marked)] } }, new Map());
		expect(html).toContain("<td>of which only own headings</td><td>1</td><td>1</td><td>0</td>");
		expect(html).toContain("wrong; line 2 differs; own headings; rules: x&amp;y");
	});

	test("says which code it left out", () => {
		expect(page(report, new Map())).toContain("Code left out to keep the page small.");
	});

	test("the terminal gets the totals in a few lines", () => {
		expect(summary(report)).toEqual([
			"1 cases (all): 0 right (0 exact, 0 equivalent), 0 unchecked, 1 wrong, 0 refused.",
			"1 files: 0 exact, 0 equivalent, 1 wrong, 0 refused.",
			'0 wrong cases (0 files) differ only in "own headings": text stands under the heading its own side gave it, and landed under another.',
			"Goal",
			"1 pairs merge cleanly but fail typecheck together.",
			"Note",
		]);
	});
});
