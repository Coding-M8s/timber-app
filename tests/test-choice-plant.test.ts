// The planted bugs of the test choice measurement and how the seed splits
// them (issue 1505).
import { describe, expect, test } from "bun:test";
import { type Mutant, PLANTABLE, groupsOf, keepsSyntax, mutantsOf, planted, sample } from "../scripts/test-choice/plant";
import { DEVELOPMENT_SEED, inPart, seal, seedFor, seededOrder, unseal } from "../scripts/test-choice/seed";

const SEALED = "0123456789abcdef0123456789abcdef";

/** Each mutant as the text it replaces and what replaces it. */
const edits = (path: string, source: string) => mutantsOf(path, source).map(bug => [bug.kind, bug.original, bug.replacement]);

describe("planting", () => {
	test("flips comparisons, logic, and negations", () => {
		expect(edits("src/a.ts", "const x = a === b && c < d || !e;")).toEqual(expect.arrayContaining([
			["flipped-condition", "===", "!=="],
			["flipped-condition", "&&", "||"],
			["flipped-condition", "<", ">="],
			["flipped-condition", "||", "&&"],
			["flipped-condition", "!", ""],
		]));
	});

	test("negates an if condition that has no operator to flip, and only such a one", () => {
		expect(edits("src/a.ts", "if (ready) go();")).toContainEqual(["flipped-condition", "(ready)", "(!(ready))"]);
		expect(edits("src/a.ts", "if (a === b) go();").filter(([, original]) => original!.startsWith("("))).toEqual([]);
		expect(edits("src/a.ts", "if (!ready) go();").filter(([, original]) => original!.startsWith("("))).toEqual([]);
	});

	test("removes a statement that only calls, also an awaited one, and no other", () => {
		const source = "go(); await stop(1); const kept = make(); value = 2;";
		expect(edits("src/a.ts", source).filter(([kind]) => kind === "removed-call")).toEqual([
			["removed-call", "go();", ";"],
			["removed-call", "await stop(1);", ";"],
		]);
	});

	test("changes numbers and booleans, but none in a type, a string, or a comment", () => {
		const source = 'type T = 5 | true; const a: 2 = 2; const b = false; const c = "7 < 8"; // 9 === 9\nconst d = 1_000; const e = 3n;';
		expect(edits("src/a.ts", source)).toEqual([
			["changed-constant", "2", "3"],
			["changed-constant", "false", "true"],
			["changed-constant", "1_000", "1001"],
		]);
	});

	test("reads a component's TypeScript and markup", () => {
		expect(edits("src/a.tsx", "const A = () => <p hidden={count > 1}>2 < 3</p>;")).toEqual(expect.arrayContaining([
			["flipped-condition", ">", "<="],
			["changed-constant", "1", "2"],
		]));
	});

	test("drops a style rule, also one in a media query", () => {
		const source = ".a { color: red; }\n@media (width < 9px) { .b { width: 1px; } }\n";
		expect(edits("src/a.css", source).map(([, original]) => original)).toEqual([".a { color: red; }", ".b { width: 1px; }"]);
	});

	test("says where each bug is and names it by that", () => {
		const [bug] = mutantsOf("src/a.ts", "const one = 1;\n  stop();").filter(bug => bug.kind === "removed-call");
		expect(bug).toMatchObject({ line: 2, column: 3, id: "src/a.ts:2:3:removed-call" });
	});

	test("plants several bugs of one file, and refuses two that overlap", () => {
		const source = "if (a < 1) go();";
		const bugs = mutantsOf("src/a.ts", source);
		const flip = bugs.find(bug => bug.original === "<")!;
		const constant = bugs.find(bug => bug.original === "1")!;
		expect(planted(source, [flip, constant])).toBe("if (a >= 2) go();");
		const call = bugs.find(bug => bug.kind === "removed-call")!;
		expect(() => planted(source, [call, { ...call, from: call.from + 1 }])).toThrow("overlap");
	});

	test("says whether a bug keeps the file's syntax, and samples only those it is told to keep", () => {
		const source = "if (a < 1) go();";
		const [bug] = mutantsOf("src/a.ts", source);
		expect(mutantsOf("src/a.ts", source).every(bug => keepsSyntax(source, bug))).toBe(true);
		expect(keepsSyntax(source, { ...bug!, replacement: ")(" })).toBe(false);
		const all = mutantsOf("src/a.ts", "go(); stop(); if (x === 1) wait();");
		const calls = sample(all, "development", DEVELOPMENT_SEED, 100, bug => bug.kind === "removed-call");
		expect(calls.map(bug => bug.kind)).toEqual(calls.map(() => "removed-call"));
	});

	test("plants only in the app's source", () => {
		expect(["src/a.ts", "src/b/c.tsx", "src/d.css"].every(path => PLANTABLE.test(path))).toBe(true);
		expect(["src/a.d.ts", "tests/a.test.ts", "scripts/a.ts", "src/a.json"].some(path => PLANTABLE.test(path))).toBe(false);
	});
});

/** `count` bugs of each kind, in files of their own. */
function bugs(count: number): Mutant[] {
	const kinds = ["changed-constant", "dropped-style-rule", "flipped-condition", "removed-call"] as const;
	return Array.from({ length: count * kinds.length }, (_, at) => {
		const kind = kinds[at % kinds.length]!;
		return { id: `src/f${at}.ts:1:1:${kind}`, path: `src/f${at}.ts`, line: 1, column: 1, kind, from: 0, to: 1, original: "1", replacement: "2" };
	});
}

describe("the seed", () => {
	const ids = Array.from({ length: 3000 }, (_, at) => `case-${at}`);
	const sealedIds = (seed: string) => ids.filter(id => inPart(id, "sealed", seed));

	test("holds a third back, in no case one a development run can show", () => {
		const development = ids.filter(id => inPart(id, "development", "anything"));
		const sealed = sealedIds(SEALED);
		expect(development.length / ids.length).toBeCloseTo(1 / 2, 1);
		expect(sealed.length / ids.length).toBeCloseTo(1 / 3, 1);
		expect(sealed.filter(id => inPart(id, "development", SEALED))).toEqual([]);
	});

	test("decides which third, the same way every time", () => {
		expect(sealedIds(SEALED)).toEqual(sealedIds(SEALED));
		expect(sealedIds("f".repeat(32))).not.toEqual(sealedIds(SEALED));
		// The development part is the same whatever seed a run samples with.
		expect(ids.filter(id => inPart(id, "development", "a"))).toEqual(ids.filter(id => inPart(id, "development", "b")));
	});

	test("samples a part's bugs, the kinds in turn, the same for the same seed", () => {
		const all = bugs(50);
		const taken = sample(all, "development", DEVELOPMENT_SEED, 8);
		expect(taken).toEqual(sample([...all].reverse(), "development", DEVELOPMENT_SEED, 8));
		expect(taken.map(bug => bug.kind).sort()).toEqual(["changed-constant", "changed-constant", "dropped-style-rule", "dropped-style-rule", "flipped-condition", "flipped-condition", "removed-call", "removed-call"]);
		expect(taken.every(bug => inPart(bug.id, "development", DEVELOPMENT_SEED))).toBe(true);
		expect(sample(all, "sealed", SEALED, 1000).map(bug => bug.id).every(id => inPart(id, "sealed", SEALED))).toBe(true);
		expect(seededOrder("a", "case")).not.toBe(seededOrder("b", "case"));
	});

	test("must be long and random for a sealed run", () => {
		expect(seedFor("development", undefined)).toBe(DEVELOPMENT_SEED);
		expect(seedFor("development", " mine ")).toBe("mine");
		expect(seedFor("sealed", ` ${SEALED} `)).toBe(SEALED);
		for (const seed of [undefined, "", DEVELOPMENT_SEED, "abc123"]) expect(() => seedFor("sealed", seed)).toThrow("32 random hex");
	});

	test("encrypts a sealed run's results, which only the same seed opens", () => {
		const text = JSON.stringify({ id: "src/secret.ts:1:1:removed-call" });
		const stored = seal(text, SEALED);
		expect(stored).not.toContain("secret");
		expect(Buffer.from(stored.slice(7), "base64").toString("latin1")).not.toContain("secret");
		expect(unseal(stored, SEALED)).toBe(text);
		expect(unseal(text, SEALED)).toBe(text);
		expect(() => unseal(stored, "f".repeat(32))).toThrow("another seed");
	});
});

test("groups bugs, no two of a file together", () => {
	const [a, b, c, d] = bugs(1);
	const again = { ...a!, id: "again" };
	expect(groupsOf([a!, again, b!, c!, d!], 3).map(group => group.map(bug => bug.id))).toEqual([[a!.id, b!.id, c!.id], [again.id, d!.id]]);
});
