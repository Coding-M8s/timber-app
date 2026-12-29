// The pure parts of the replay's cases (issue 1537): "B without A", the conflict markers, the commit subjects,
// the held-out third, and the names to keep out.
import { describe, expect, test } from "bun:test";
import { beyondConflict, parseMarked } from "../scripts/replay-landing/conflict";
import { issueOf } from "../scripts/replay-landing/groups";
import { isHeldOut } from "../scripts/replay-landing/held-out";
import { peopleOf } from "../scripts/replay-landing/people";
import { unreadable } from "../scripts/replay-landing/readable";
import { linesOf, textOf } from "../scripts/replay-landing/text";
import { parseHunks, withoutA } from "../scripts/replay-landing/without";

const without = (x: string, y: string, z: string, a: string, b: string) => withoutA(linesOf(x), linesOf(y), linesOf(z), parseHunks(a), parseHunks(b));

describe("B without A", () => {
	test("reads hunks, also those with no lines on one side", () => {
		expect(parseHunks("@@ -2 +2,2 @@ x\n@@ -5,0 +7 @@\n@@ -9,2 +10,0 @@\n")).toEqual([
			{ a: 1, b: 2, c: 1, d: 3 },
			{ a: 5, b: 5, c: 6, d: 7 },
			{ a: 8, b: 10, c: 10, d: 10 },
		]);
	});

	test("gives a restored line its end when it lands before others", () => {
		// X has no newline at its end; A appended "c", B appended "d".
		expect(without("a\nb", "a\nb\nc\n", "a\nb\nc\nd\n", "@@ -2 +2,2 @@\n", "@@ -3,0 +4 @@\n")).toEqual({ ok: true, text: "a\nb\nd\n" });
	});

	test("keeps a file without a newline at its end as it was", () => {
		expect(without("a\nb", "A\nb", "A\nB", "@@ -1 +1 @@\n", "@@ -2 +2 @@\n")).toEqual({ ok: true, text: "a\nB" });
	});

	test("makes no file when B wrote inside what A added, and does when B wrote at its edge", () => {
		const at = (z: string, b: string) => without("a\nb\n", "a\nA1\nA2\nb\n", z, "@@ -1,0 +2,2 @@\n", b);
		expect(at("a\nA1\nB\nA2\nb\n", "@@ -2,0 +3 @@\n")).toEqual({ ok: false, reason: "B wrote inside A's addition" });
		expect(at("a\nB\nA1\nA2\nb\n", "@@ -1,0 +2 @@\n")).toEqual({ ok: true, text: "a\nB\nb\n" });
		expect(at("a\nA1\nA2\nB\nb\n", "@@ -3,0 +4 @@\n")).toEqual({ ok: true, text: "a\nB\nb\n" });
	});

	test("puts back lines A removed where B left their place alone", () => {
		expect(without("a\nb\nc\nd\n", "a\nc\nd\n", "a\nc\nD\n", "@@ -2 +1,0 @@\n", "@@ -3 +3 @@\n")).toEqual({ ok: true, text: "a\nb\nc\nD\n" });
	});
});

test("theirs that does not parse counts only where every other version there is does", () => {
	const [good, bad] = ["f();\n", "f(;\n"];
	const why = (base: string | null, ours: string | null, theirs: string | null, landed: string | null, path = "a.ts") => unreadable([{ path, base, ours, theirs, landed }]);
	const reason = "theirs does not parse, though the other versions do";
	expect([why(good, good, bad, good), why(null, good, bad, good), why(good, good, bad, good, "a.jsx")]).toEqual([reason, reason, reason]);
	const kept = [why(good, good, good, good), why(bad, good, bad, good), why(good, bad, bad, good), why(good, good, bad, bad), why(good, good, null, good), why(good, good, bad, good, "a.md")];
	expect(kept).toEqual([null, null, null, null, null, null]);
});

describe("conflict markers", () => {
	const labels = { base: "bbb", ours: "ooo", theirs: "ttt" };
	const merged = "top\n<<<<<<< ooo\nmine\n||||||| bbb\nold\n=======\nyours\n>>>>>>> ttt\n<<<<<<< not-ours\nend\n";

	test("counts only the markers with these labels", () => {
		expect(parseMarked(merged, labels)).toEqual({ segments: ["top\n", "<<<<<<< not-ours\nend\n"], blocks: "mine\nold\nyours\n", ours: "mine\n", theirs: "yours\n" });
	});

	test("says why a landed file is more than a way out of the conflict", () => {
		const beyond = (landed: string) => beyondConflict(landed, merged, labels, ["", "", ""]);
		expect(beyond("top\nmine yours\n<<<<<<< not-ours\nend\n")).toBeNull();
		expect(beyond("changed\nmine\n<<<<<<< not-ours\nend\n")).toBe("the push also changed lines outside the conflict");
		expect(beyond("top\nsurprise\n<<<<<<< not-ours\nend\n")).toBe("the landed text has words neither side has");
	});

	test("leaves out a landed file with a word more often than a merge could give it", () => {
		const reason = "the landed text has words neither side has";
		const beyond = (resolution: string) => beyondConflict(`top\n${resolution}<<<<<<< not-ours\nend\n`, merged, labels, ["", "", ""]);
		expect(beyond("yours\nmine\n")).toBeNull();
		expect(beyond("mine\nyours\nyours\n")).toBe(reason);
		// The base's words do not count: once taken back, or twice.
		expect(beyond("mine\nold\n")).toBe(reason);
		const twice = "top\n<<<<<<< ooo\nmine\n||||||| bbb\nold old\n=======\nyours\n>>>>>>> ttt\n";
		expect(beyondConflict("top\nold old\n", twice, labels, ["", "", ""])).toBe(reason);
	});

	test("keeps a landed file with a line both sides added twice, though the conflict holds it once", () => {
		const shared = "top\n<<<<<<< ooo\nmine\n||||||| bbb\n=======\nyours\n>>>>>>> ttt\nend\n";
		const beyond = (landed: string) => beyondConflict(landed, shared, labels, ["top\n", "top\nmine\nend\n", "top\nyours\nend\n"]);
		expect(beyond("top\nmine\nend\nyours\nend\n")).toBeNull();
		expect(beyond("top\nmine\nend\nend\nyours\nend\n")).toBe("the landed text has words neither side has");
	});

	test("counts ours and theirs together when there are no markers, and not the base", () => {
		const beyond = (landed: string) => beyondConflict(landed, "", labels, ["old old\n", "mine\n", "yours mine\n"]);
		expect(beyond("mine yours mine\n")).toBeNull();
		expect(beyond("mine mine mine\n")).toBe("the landed text has words neither side has");
		expect(beyond("old\n")).toBe("the landed text has words neither side has");
	});
});

test("a subject names one issue or none", () => {
	expect(issueOf("Fix it (issue 12)")).toBe("12");
	expect(issueOf("GH-3: fix (issue 12)")).toBe("12");
	expect(issueOf("GH-3: fix")).toBe("3");
	expect(issueOf("Merge #3 and #4")).toBeNull();
	expect(issueOf("issues 5 and issue 6")).toBeNull();
});

test("a file with a NUL or bytes that are not UTF-8 is not text", () => {
	expect(textOf(Buffer.from([97, 0]))).toBeNull();
	expect(textOf(Buffer.from([0xff, 0xfe]))).toBeNull();
	expect(textOf(Buffer.from("\ufeffa"))).toBe("\ufeffa");
});

test("a third is held out, by salt and id", () => {
	// Worked out with Python's hashlib.
	const held = Array.from({ length: 8 }, (_, at) => isHeldOut(`main-${at}`, "salt"));
	expect(held).toEqual([true, false, false, false, true, false, true, false]);
});

test("keeps out names, their parts, addresses and logins, the longest first", () => {
	expect(peopleOf(["Ada Lovelace", "7+adal@users.noreply.github.com", "GitHub", "noreply@github.com"])).toEqual([
		"7+adal@users.noreply.github.com",
		"Ada Lovelace",
		"Lovelace",
		"adal",
		"Ada",
	]);
});
