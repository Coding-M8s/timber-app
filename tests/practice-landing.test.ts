// The practice set (issue 1550): which merge commits of a real repository become a case, what is left out and
// why, that a third is kept aside, and that only Git objects are read.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { inPart, main, readFolder, totalLine } from "../scripts/practice-landing";
import { isAside, isGenerated, parseMerges, practiceSet } from "../scripts/replay-landing/practice-set";
import { caseWriter } from "../scripts/replay-landing/store";
import type { KeptScore } from "../scripts/replay-landing/types";

const AUTHOR = ["-c", "user.name=Ada Lovelace", "-c", "user.email=7+adal@users.noreply.github.com", "-c", "commit.gpgsign=false"];

let root = "";
let repository = "";

function git(...args: string[]): string {
	const result = Bun.spawnSync(["git", ...AUTHOR, ...args], { cwd: repository, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr.toString()}`);
	return result.stdout.toString().trim();
}

function commit(subject: string, files: Record<string, string>): void {
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(repository, path)), { recursive: true });
		writeFileSync(join(repository, path), text);
	}
	git("add", "-A");
	git("commit", "--quiet", "-m", subject);
}

/** A branch and main change `path` two ways; the merge commit holds `landed`, and `more` beside it. */
function conflictingMerge(name: string, path: string, [base, ours, theirs, landed]: [string, string, string, string], more: Record<string, string> = {}): void {
	commit(`${name}: base`, { [path]: base });
	git("switch", "--quiet", "-c", name);
	commit(`${name}: theirs`, { [path]: theirs });
	git("switch", "--quiet", "main");
	commit(`${name}: ours`, { [path]: ours });
	Bun.spawnSync(["git", ...AUTHOR, "merge", "--no-ff", "--no-commit", name], { cwd: repository, stdin: "ignore", stdout: "ignore", stderr: "ignore" });
	commit(`Merge ${name}`, { [path]: landed, ...more });
}

const file = (value: string, extra = "") => `export const first = 1;\nexport const limit = ${value};\n${extra}export const last = 9;\n`;

beforeAll(() => {
	root = mkdtempSync(join(tmpdir(), "practice-landing-"));
	repository = join(root, "project");
	mkdirSync(repository);
	git("init", "--quiet", "--initial-branch=main");
	conflictingMerge("one", "src/a.ts", [file("1"), file("2"), file("3"), file("3")]);
	conflictingMerge("new-words", "src/b.ts", [file("1"), file("2"), file("3"), file("4", "export const written = \"while merging\";\n")]);
	conflictingMerge("lock", "yarn.lock", ["a@1:\n", "a@2:\n", "a@3:\n", "a@3:\n"]);
	conflictingMerge("other-file", "src/c.ts", [file("1"), file("2"), file("3"), file("2")], { "src/d.ts": "export const d = 1;\n" });
	git("switch", "--quiet", "-c", "clean");
	commit("clean: theirs", { "src/e.ts": "export const e = 1;\n" });
	git("switch", "--quiet", "main");
	commit("clean: ours", { "src/f.ts": "export const f = 1;\n" });
	git("merge", "--quiet", "--no-ff", "-m", "Merge clean", "clean");
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("the practice set of a real repository", () => {
	test("makes a case of a conflicted merge a person only chose in, and says why the others are none", async () => {
		const before = [git("for-each-ref"), git("status", "--porcelain"), git("rev-parse", "HEAD")];
		const writer = caseWriter(join(root, "cases.tmp"));
		const left = await practiceSet(repository, "HEAD", 10, writer);
		writer.finish(join(root, "cases"), { main: before[2]!, cleanPairs: [], left, people: [] }, () => "unknown");
		expect(Object.fromEntries(left.map(each => [each.reason, each.count]))).toEqual({
			"merges without a conflict": 1,
			"the landed text has words neither side has": 1,
			"a generated file is in conflict": 1,
			"the push also changed other files": 1,
		});
		const cases = readFolder(join(root, "cases"));
		expect(cases.ids).toHaveLength(1);
		expect(cases.input(cases.ids[0]!).files).toEqual([{ path: "src/a.ts", base: file("1"), ours: file("2"), theirs: file("3") }]);
		expect(cases.answer(cases.ids[0]!).files).toEqual([{ path: "src/a.ts", text: file("3") }]);
		// Nothing of the repository but its objects changed.
		expect([git("for-each-ref"), git("status", "--porcelain"), git("rev-parse", "HEAD")]).toEqual(before);
	});

	test("stops at the most cases asked for", async () => {
		const writer = caseWriter(join(root, "none.tmp"));
		await practiceSet(repository, "HEAD", 0, writer);
		expect(writer.count("pull")).toBe(0);
		writer.discard();
	});
});

describe("the practice script", () => {
	async function says(...args: string[]): Promise<[number, string[]]> {
		const lines: string[] = [];
		return [await main(args, line => lines.push(line)), lines];
	}

	test("mines a clone into its cache, then scores it and writes what a person may read", async () => {
		const cache = join(root, "cache");
		const [mined, lines] = await says("mine", "project", repository, "--cache", cache);
		expect(mined).toBe(0);
		expect(lines[0]).toBe("project: 1 cases");
		expect(lines).toContain("  left out, the landed text has words neither side has: 1");
		const set = join(cache, "sets", "project");
		const id = readFolder(set).ids[0]!;

		// Both sides changed one line: refused, so nothing merged is written.
		const out = join(root, "out");
		expect(await says("score", set, "--part", "all", "--out", out)).toEqual([0, ["1 cases: 0 exactly as landed (0.0%), 0 the same but for order or formatting (0.0%), 0 different, 1 refused"]]);
		const scores = JSON.parse(readFileSync(join(out, "scores.json"), "utf8")) as { folder: string; id: string; outcome: string }[];
		expect(scores.map(each => [each.folder, each.id, each.outcome])).toEqual([[set, id, "refused"]]);
		expect(existsSync(join(out, "merged"))).toBe(false);

		// The parts split the one case, and the part kept aside is never written out.
		const aside = join(root, "aside");
		const [, kept] = await says("score", set, "--part", "aside", "--out", aside);
		const [, learned] = await says("score", set, "--part", "learn");
		expect([kept[0]!.startsWith("1 cases"), learned[0]!.startsWith("1 cases")]).toEqual([inPart(id, "aside"), inPart(id, "learn")]);
		expect(existsSync(aside)).toBe(false);
	}, 60_000);

	test("writes a merged text that is not what landed", async () => {
		const folder = join(root, "differs");
		const texts = { base: "const a = 1;\n", ours: "const a = 1;\nconst b = 2;\n", theirs: "const a = 1;\nconst c = 3;\n" };
		for (const [side, text] of Object.entries(texts)) {
			mkdirSync(join(folder, "inputs/main-1", side), { recursive: true });
			writeFileSync(join(folder, "inputs/main-1", side, "a.ts"), text);
		}
		mkdirSync(join(folder, "answers/main-1"), { recursive: true });
		writeFileSync(join(folder, "answers/main-1/a.ts"), "const a = 1;\nconst d = 4;\n");
		const out = join(root, "differs-out");
		expect(await says("score", folder, "--part", "all", "--out", out)).toEqual([0, ["1 cases: 0 exactly as landed (0.0%), 0 the same but for order or formatting (0.0%), 1 different, 0 refused"]]);
		expect(readFileSync(join(out, "merged/main-1/a.ts"), "utf8")).toBe("const a = 1;\nconst b = 2;\nconst c = 3;\n");
	}, 60_000);

	test("says how it is used when asked for anything else", async () => {
		for (const args of [[], ["score"], ["score", root, "--part", "some"], ["mine", "a/b", repository], ["mine", "one"]]) {
			const [code, lines] = await says(...args);
			expect([code, lines.length, lines[0]!.startsWith("Usage: ")]).toEqual([2, 1, true]);
		}
	});
});

describe("the parts of the practice set", () => {
	test("reads the merges with two parents", () => {
		expect(parseMerges("m a b\nn c d e\no f\n")).toEqual([["m", "a", "b"]]);
	});

	test("knows files a program writes", () => {
		expect(["yarn.lock", "a/package-lock.json", "pnpm-lock.yaml", "x/__snapshots__/a.ts", "a/b.test.ts.snap", "dist/a.js", "a.min.js"].map(isGenerated)).toEqual(Array(7).fill(true));
		expect(["package.json", "src/lock.ts", "src/distance.ts", "docs/build.md"].map(isGenerated)).toEqual(Array(4).fill(false));
	});

	test("keeps about a third aside, the same each time, and splits every case one way", () => {
		const ids = Array.from({ length: 3000 }, (_, at) => `pull-0-${at}`);
		const aside = ids.filter(isAside);
		expect(aside.length).toBeGreaterThan(900);
		expect(aside.length).toBeLessThan(1100);
		expect(ids.filter(isAside)).toEqual(aside);
		expect(ids.every(id => inPart(id, "all") && inPart(id, "aside") !== inPart(id, "learn"))).toBe(true);
	});

	test("reads a folder of cases without an index, a missing file as none on that side", () => {
		const folder = join(root, "plain");
		for (const [path, text] of [["inputs/main-1/base/a.ts", "a"], ["inputs/main-1/ours/a.ts", "b"], ["inputs/main-1/theirs/b/c.md", "c"], ["answers/main-1/a.ts", "d"]] as const) {
			mkdirSync(dirname(join(folder, path)), { recursive: true });
			writeFileSync(join(folder, path), text);
		}
		const cases = readFolder(folder);
		expect(cases.ids).toEqual(["main-1"]);
		expect(cases.input("main-1")).toEqual({ id: "main-1", kind: "main", files: [{ path: "a.ts", base: "a", ours: "b", theirs: null }, { path: "b/c.md", base: null, ours: null, theirs: "c" }] });
		expect(cases.answer("main-1").files).toEqual([{ path: "a.ts", text: "d" }, { path: "b/c.md", text: null }]);
	});

	test("says the totals in one line", () => {
		const score = (outcome: KeptScore["outcome"], exact = false): KeptScore => ({ id: outcome, kind: "pull", outcome, exact, evidence: "", files: [] });
		expect(totalLine([score("right", true), score("unchecked"), score("wrong"), score("refused")])).toBe("4 cases: 1 exactly as landed (25.0%), 1 the same but for order or formatting (25.0%), 1 different, 1 refused");
		expect(totalLine([])).toBe("0 cases: 0 exactly as landed (0.0%), 0 the same but for order or formatting (0.0%), 0 different, 0 refused");
	});
});
