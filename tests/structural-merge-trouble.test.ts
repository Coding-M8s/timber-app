import { describe, expect, test } from "bun:test";
import { mergeFile } from "../src/shared/structural-merge";
import { troubleIn } from "../src/shared/structural-merge/merge-trouble";
import { outlineOf } from "../src/shared/structural-merge/parse";

/** The innermost place a refusal names, and sentences in JSX with expressions in them (issue 1538). */
const WHOLE = { label: "the whole", line: 0 };

function unitOf(text: string) {
	const outline = outlineOf("a.ts", text);
	if (!outline?.ok) throw new Error("It does not parse");
	return outline.unit;
}
const trouble = (base: string, ours: string, theirs: string) => troubleIn(unitOf(base), unitOf(ours), unitOf(theirs), WHOLE);

describe("where two changes collide", () => {
	const lines = (first: number, second: number) => `const first = ${first};\n\nconst middle = 0;\n\nconst second = ${second};\n`;

	test("names the one entry both sides changed", () => {
		expect(trouble(lines(1, 1), lines(1, 2), lines(1, 3))).toEqual({ label: "second", line: 5 });
	});

	test("goes into the entry, to the innermost one", () => {
		const nested = (value: number) => `const o = {\n\ta: 1,\n\tb: ${value},\n};\n`;
		expect(trouble(nested(1), nested(2), nested(3))).toEqual({ label: "b", line: 3 });
	});

	test("names the whole when two entries collide, or none does", () => {
		expect(trouble(lines(1, 1), lines(2, 2), lines(3, 3))).toEqual(WHOLE);
		expect(trouble(lines(1, 1), lines(2, 1), lines(1, 2))).toEqual(WHOLE);
	});
});

describe("a sentence with expressions in it", () => {
	const page = (text: string) => `const note = <p>${text}</p>;\n`;
	const merged = (base: string, ours: string, theirs: string) => mergeFile({ path: "a.tsx", base: page(base), ours: page(ours), theirs: page(theirs) });

	test("keeps an expression one side added and the words the other changed", () => {
		expect(merged("Shows {name} here. The key is kept in a file.", "Shows {name} here, by {who}. The key is kept in a file.", "Shows {name} here. The key is kept in the keyring."))
			.toMatchObject({ ok: true, text: page("Shows {name} here, by {who}. The key is kept in the keyring.") });
	});

	test("takes an expression with braces in it as one", () => {
		expect(merged("Shows {name} here. The key is kept in a file.", "Shows {show({ name })} here. The key is kept in a file.", "Shows {name} here. The key is kept in {place}."))
			.toMatchObject({ ok: true, text: page("Shows {show({ name })} here. The key is kept in {place}.") });
	});

	test("refuses two replacements of one expression", () => {
		expect(merged("Shows {name} here now.", "Shows {title} here now.", "Shows {label} here now.").ok).toBe(false);
	});
});
