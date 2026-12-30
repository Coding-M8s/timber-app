// The replay's second step (issue 1537): a result that is not the landed code must typecheck and pass the
// covering tests, and nothing is blamed on it that the landed commit does itself.
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkCase, type Checker, failTogether, MOST_TESTS, toCheck, type Written } from "../scripts/replay-landing/check";
import { checkoutChecker, lastLine } from "../scripts/replay-landing/checkout";
import { git } from "../scripts/test-choice/checkout";
import type { CaseAnswer, CaseScore } from "../scripts/replay-landing/types";

const answer: CaseAnswer = { id: "m", commit: "landed", files: [], ci: "success" };
const scored = (outcome: CaseScore["outcome"], exact = false, id: string = outcome): CaseScore => ({
	id, kind: "main", outcome, exact, evidence: "",
	files: [{ path: "a.ts", outcome: "equivalent", rules: [], answer: { ok: true, text: "merged", rules: [] } }],
});

/** `merged` and `landed` say what fails in each state; a test's answers are used in turn. */
function fake(options: { typed?: (commit: string, merged: boolean) => boolean; merged?: string[][]; landed?: string[]; choose?: { files: string[] } | { why: string } } = {}) {
	const loads: [string, number][] = [];
	const runs = [...(options.merged ?? [])];
	let now: Written[] = [];
	let at = "";
	const checker: Checker = {
		load: async (commit, files) => {
			[at, now] = [commit, files];
			loads.push([commit, files.length]);
		},
		typecheck: async () => options.typed?.(at, now.length > 0) ?? true,
		choose: async () => options.choose ?? { files: ["tests/a.test.ts"] },
		run: async () => now.length > 0 ? runs.shift() ?? [] : options.landed ?? [],
	};
	return { checker, loads };
}

const verdict = async (options: Parameters<typeof fake>[0], outcome: CaseScore["outcome"] = "unchecked") => {
	const { outcome: found, evidence } = await checkCase(fake(options).checker, scored(outcome), answer);
	return [found, evidence];
};

describe("checkCase", () => {
	test("right when it typechecks and the covering tests pass, naming them", async () => {
		expect(await verdict({})).toEqual(["right", "typecheck and 1 test files passed: tests/a.test.ts"]);
		expect(await verdict({ choose: { files: [] } })).toEqual(["right", "typecheck passed; no test covers the change"]);
	});

	test("wrong when it fails typecheck, or a test twice and again after the landed commit passed it", async () => {
		expect(await verdict({ typed: (_, merged) => !merged })).toEqual(["wrong", "typecheck failed"]);
		expect(await verdict({ merged: [["a"], ["a"], ["a"]] })).toEqual(["wrong", "typecheck passed; tests/a.test.ts failed"]);
		expect(await verdict({ merged: [["a", "b"], ["b", "a"], ["b"]], landed: ["a"] })).toEqual(["wrong", "typecheck passed; tests/a.test.ts failed"]);
	});

	test("does not blame a test that passes with the merged files once the landed commit has passed it (issue 1550)", async () => {
		expect((await verdict({ merged: [["a"], ["a"], []] }))[0]).toBe("right");
		expect((await verdict({ merged: [["a"], ["a"], ["b"]] }))[0]).toBe("right");
	});

	test("blames a failure neither once nor when the landed commit has it too", async () => {
		expect((await verdict({ merged: [["a"], []] }))[0]).toBe("right");
		expect((await verdict({ merged: [["a"], ["a"]], landed: ["a"] }))[0]).toBe("right");
		expect((await verdict({ typed: () => false }))[0]).toBe("unchecked");
	});

	test("stays unchecked when the tests cannot be narrowed or the checks cannot run", async () => {
		expect(await verdict({ choose: { why: "there is no map" } })).toEqual(["unchecked", "typecheck passed; the covering tests could not be chosen: there is no map"]);
		expect(await verdict({ typed: () => { throw new Error("install"); } })).toEqual(["unchecked", "the checks could not run: install"]);
		expect(await verdict({ typed: () => { throw new Error(`\n bun install failed: ${"x".repeat(400)}\nmore`); } })).toEqual(["unchecked", `the checks could not run: bun install failed: ${"x".repeat(280)}...`]);
		expect(await verdict({ typed: () => { throw ""; } })).toEqual(["unchecked", "the checks could not run: no reason was given"]);
	});

	test("leaves unchecked what too many test files cover", async () => {
		const files = Array.from({ length: MOST_TESTS + 1 }, (_, index) => `tests/${index}.test.ts`);
		expect(await verdict({ choose: { files } })).toEqual(["unchecked", "typecheck passed; 51 test files cover the change, too many to run here"]);
	});

	test("keeps a wrong result wrong, with what the checks said", async () => {
		expect(await verdict({}, "wrong")).toEqual(["wrong", "typecheck and 1 test files passed: tests/a.test.ts"]);
	});

	test("writes the merge's files over the landed commit", async () => {
		const { checker, loads } = fake();
		await checkCase(checker, scored("unchecked"), answer);
		expect(loads).toEqual([["landed", 1]]);
	});
});

test("only results that are neither exact nor refused are checked, equivalent ones first", () => {
	const all = [scored("wrong"), scored("right", true), scored("refused"), scored("unchecked")];
	expect(toCheck(all).map(each => each.id)).toEqual(["unchecked", "wrong"]);
});

test("a clean pair fails together when the merge does not typecheck and each side does", async () => {
	const pair = (id: string) => ({ id, kind: "main" as const, merged: `${id}-merged`, ours: `${id}-ours`, theirs: `${id}-theirs` });
	const bad = new Set(["together-merged", "alone-merged", "alone-ours"]);
	const { checker } = fake({ typed: commit => !bad.has(commit) });
	expect(await failTogether(checker, [pair("together"), pair("alone"), pair("fine")])).toEqual([{ id: "together", kind: "main" }]);
});

describe("the real checkout", () => {
	const root = mkdtempSync(join(tmpdir(), "replay-check-"));
	afterAll(() => rmSync(root, { recursive: true, force: true }));

	test("puts the commit and the merge's files in a clone, and typechecks with the commit's own script", async () => {
		const source = join(root, "source");
		git(root, "init", "--quiet", source);
		writeFileSync(join(source, "package.json"), JSON.stringify({ name: "x", version: "1.0.0", scripts: { typecheck: "test ! -e broken" } }));
		git(source, "add", "-A");
		git(source, "-c", "user.name=t", "-c", "user.email=t@localhost", "-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "start");
		const commit = git(source, "rev-parse", "HEAD");
		const checker = checkoutChecker(source, join(root, "checkout"));
		await checker.load(commit, [{ path: "broken", text: "" }]);
		expect(await checker.typecheck()).toBe(false);
		await checker.load(commit, [{ path: "package.json", text: null }]);
		await checker.load(commit, []);
		expect(await checker.typecheck()).toBe(true);
	});
});

test("a command that failed is told by the last line it said", () => {
	expect(lastLine("Reading the map\n  error: the map is of another commit \n\n")).toBe("error: the map is of another commit");
	expect(lastLine(" \n")).toBe("it said nothing");
});
