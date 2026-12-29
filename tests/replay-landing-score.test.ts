// The replay's score and command (issue 1537) on made-up cases: what counts as right, what a held-out run
// may say, and a merge under test that misbehaves or looks for its answer.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Deps, main } from "../scripts/replay-landing";
import { mergeFile as gitMerge } from "../scripts/replay-landing/git-merge";
import { startMerge } from "../scripts/replay-landing/merge";
import { scoreCase, totalsOf } from "../scripts/replay-landing/score";
import type { CaseAnswer, CaseInput, Cases } from "../scripts/replay-landing/types";

let root = "";
beforeAll(() => { root = mkdtempSync(join(tmpdir(), "replay-score-")); });
afterAll(() => rmSync(root, { recursive: true, force: true }));

const moduleOf = (name: string, body: string) => {
	const path = join(root, `${name}.ts`);
	writeFileSync(path, body);
	return path;
};

const file = (path: string, ours: string) => ({ path, base: "base\n", ours, theirs: "theirs\n" });
const caseOf = (id: string, ...ours: string[]): CaseInput => ({ id, kind: id.startsWith("pull") ? "pull" : "main", files: ours.map((text, index) => file(`secret-${id}-${index}.sh`, text)) });
/** Landed is `landed` in every file. */
const answerOf = (input: CaseInput, landed = "landed\n"): CaseAnswer => ({ id: input.id, commit: `${input.id}abcdef0123456789`, files: input.files.map(each => ({ path: each.path, text: landed })), ci: "success" });

const casesOf = (inputs: CaseInput[]): Cases => ({
	main: "0".repeat(40), clone: "/nowhere", inputs: inputs.map(({ id, kind }) => ({ id, kind })),
	input: id => inputs.find(input => input.id === id)!, answer: id => answerOf(inputs.find(input => input.id === id)!),
	cleanPairs: [], left: [{ kind: "main", reason: "no blame for secret-reason", count: 2 }], people: ["Ada Lovelace"],
});

/** A merge that answers each file with what `ours` says to. */
const ECHO = `export function mergeFile({ ours }) {
	if (ours === "refuse\\n") return { ok: false, reason: "cannot decide" };
	if (ours === "throw\\n") throw new Error("boom");
	if (ours === "shape\\n") return { ok: true };
	if (ours === "exit\\n") process.exit(3);
	if (ours === "hang\\n") for (;;) {}
	console.log('{"n":1,"answer":"printed"}');
	return { ok: true, text: ours, rules: ["echo"] };
}
`;

const input = (ours: string) => file("a.sh", ours);

describe("a merge under test", () => {
	test("that throws, answers badly, exits or hangs refuses that file and goes on", async () => {
		const merger = startMerge(moduleOf("echo", ECHO), 3000);
		try {
			for (const ours of ["throw\n", "shape\n", "exit\n", "hang\n"]) {
				const answer = await merger.merge(input(ours));
				expect(answer).toEqual({ ok: false, reason: expect.stringMatching(/^The merge broke the interface: /) });
				expect(await merger.merge(input("fine\n"))).toEqual({ ok: true, text: "fine\n", rules: ["echo"] });
			}
		} finally {
			merger.close();
		}
	});

	test("that does not load refuses every file", async () => {
		const merger = startMerge(moduleOf("none", "export const other = 1;\n"));
		try {
			expect(await merger.merge(input("a"))).toEqual({ ok: false, reason: expect.stringContaining("exports no mergeFile") });
		} finally {
			merger.close();
		}
	});

	test("is told the file alone, in an empty folder, with next to no environment", async () => {
		const spy = `import { readdirSync } from "node:fs";
export const mergeFile = input => ({ ok: true, text: JSON.stringify({ keys: Object.keys(input), folder: readdirSync("."), env: Object.keys(process.env) }), rules: [] });
`;
		const merger = startMerge(moduleOf("spy", spy));
		try {
			const answer = await merger.merge({ ...input("a"), id: "secret" } as ReturnType<typeof input>);
			const seen = JSON.parse(answer.ok ? answer.text! : "{}") as { keys: string[]; folder: string[]; env: string[] };
			expect(seen.keys).toEqual(["path", "base", "ours", "theirs"]);
			expect(seen.folder).toEqual([]);
			expect(seen.env).not.toContain("HOME");
		} finally {
			merger.close();
		}
	});
});

test("plain git merge refuses a conflict, merges what does not meet, and takes a removal of an untouched file", () => {
	expect(gitMerge({ path: "a", base: "a\n", ours: "b\n", theirs: "c\n" })).toEqual({ ok: false, reason: "git merge leaves 1 conflict" });
	expect(gitMerge({ path: "a", base: "a\n1\n2\n3\nz\n", ours: "b\n1\n2\n3\nz\n", theirs: "a\n1\n2\n3\ny\n" })).toEqual({ ok: true, text: "b\n1\n2\n3\ny\n", rules: ["git"] });
	expect(gitMerge({ path: "a", base: "a\n", ours: null, theirs: "a\n" })).toEqual({ ok: true, text: null, rules: ["git"] });
	expect(gitMerge({ path: "a", base: "a\n", ours: null, theirs: "c\n" }).ok).toBe(false);
});

describe("score", () => {
	const scored = (...ours: string[]) => {
		const one = caseOf("m", ...ours);
		return scoreCase(one, answerOf(one), ours.map(text => text === "no" ? { ok: false as const, reason: "no" } : { ok: true as const, text, rules: [] }));
	};

	test("refused before wrong before right, and exact is right on the landed commit's CI", () => {
		expect(scored("landed\n", "no", "other").outcome).toBe("refused");
		expect(scored("landed\n", "other").outcome).toBe("wrong");
		expect(scored("landed\n")).toMatchObject({ outcome: "right", exact: true, evidence: "CI of the landed commit mabcdef01: success" });
	});

	test("an equivalent result is unchecked until it is checked", () => {
		const one = caseOf("m", "x");
		const answer = { ...answerOf(one), files: [{ path: one.files[0]!.path.replace(".sh", ".sh"), text: "x" }] };
		const json: CaseInput = { ...one, files: [{ ...one.files[0]!, path: "a.json" }] };
		const score = scoreCase(json, { ...answer, files: [{ path: "a.json", text: '{"a":1}' }] }, [{ ok: true, text: '{ "a": 1 }', rules: [] }]);
		expect(score).toMatchObject({ outcome: "unchecked", exact: false, evidence: "not checked: run with --check" });
	});

	test("a case whose wrong files only stand under their own headings is wrong, and counted apart", () => {
		const [base, ours, theirs] = ["# T\n\n## A\n", "# T\n\n## A\n\n## B\n", "# T\n\n## A\n\nMine.\n"];
		const one: CaseInput = { id: "m", kind: "main", files: ["a.md", "b.md"].map(path => ({ path, base, ours, theirs })) };
		const landed = "# T\n\n## A\n\n## B\n\nMine.\n";
		const own = "# T\n\n## A\n\nMine.\n\n## B\n";
		const score = (...texts: string[]) => scoreCase(one, answerOf(one, landed), texts.map(text => ({ ok: true as const, text, rules: [] })));
		expect(score(own, landed)).toMatchObject({ outcome: "wrong", files: [{ outcome: "wrong", mark: "own headings" }, { outcome: "exact" }] });
		const totals = totalsOf([score(own, landed), score(own, "other\n")]);
		expect(totals.cases.all).toMatchObject({ wrong: 2, ownHeadings: 1 });
		expect(totals.files.all).toMatchObject({ wrong: 3, ownHeadings: 2 });
	});

	test("totals count cases and files apart, and the goal needs nothing wrong", () => {
		const totals = totalsOf([scored("landed\n"), scored("other", "no")]);
		expect(totals.cases.all).toMatchObject({ all: 2, right: 1, exact: 1, refused: 1, wrong: 0 });
		expect(totals.files.all).toMatchObject({ all: 3, exact: 1, wrong: 1, refused: 1 });
		expect(totals).toMatchObject({ percentRight: 50, goalMet: false });
		expect(totalsOf([scored("landed\n")]).goalMet).toBe(true);
	});
});

describe("the command", () => {
	const inputs = ["main-1", "main-2", "pull-3", "main-4"].map((id, index) => caseOf(id, index === 0 ? "landed\n" : "refuse\n"));
	/** Held out: the cases whose number is even. */
	const isHeldOut = (id: string) => Number(id.at(-1)) % 2 === 0;
	const SALT = "pepper-123";

	async function run(name: string, args: string[], more: Partial<Deps> = {}) {
		const printed: string[] = [];
		const folder = join(root, name);
		const deps: Deps = {
			repository: join(root, "repository"),
			loadCases: async options => {
				options.log("built main-2");
				return casesOf(inputs);
			},
			isHeldOut,
			print: line => printed.push(line),
			...more,
		};
		mkdirSync(deps.repository, { recursive: true });
		const code = await main(["--cache", join(folder, "cache"), "--merge", moduleOf("echo", ECHO), ...args], deps);
		const out = join(folder, "cache/out");
		const read = (file: string) => existsSync(join(out, file)) ? readFileSync(join(out, file), "utf8") : "";
		const written = existsSync(out) ? readdirSync(out).sort() : [];
		return { code, printed: printed.join("\n"), written, json: read("report.json"), html: read("index.html"), open: read("open-cases.json") };
	}

	test("without a salt scores every case and writes the JSON and the page", async () => {
		const ran = await run("all", []);
		expect(ran.code).toBe(0);
		expect(ran.printed).toContain("4 cases (all): 1 right (1 exact, 0 equivalent), 0 unchecked, 0 wrong, 3 refused.");
		expect(ran.printed).toContain("not met");
		expect(ran.written).toEqual(["index.html", "report.json"]);
		expect(JSON.parse(ran.json).named.cases.map((each: { id: string }) => each.id)).toEqual(["main-1", "main-2", "pull-3", "main-4"]);
		expect(ran.html).toContain("secret-main-2-0.sh");
	});

	/** A file with the salt, as an editor leaves it. */
	const saltFile = (text = `${SALT}\n`) => {
		const path = join(root, "salt");
		writeFileSync(path, text);
		return path;
	};

	test("reads the salt from the file without the end of its line, and takes none from the command", async () => {
		const seen = new Set<string>();
		await run("salted", ["--salt-file", saltFile()], { isHeldOut: (id, salt) => (seen.add(salt), isHeldOut(id)) });
		expect([...seen]).toEqual([SALT]);
		const ran = await run("typed", ["--salt", SALT]);
		expect(ran.code).toBe(2);
		expect(ran.printed).not.toContain(SALT);
		expect((await run("empty", ["--salt-file", saltFile("\n")])).code).toBe(2);
	});

	test("with a salt names and scores the open cases only, and lists them", async () => {
		const ran = await run("open", ["--salt-file", saltFile()]);
		expect(ran.code).toBe(0);
		expect(JSON.parse(ran.open)).toEqual(["main-1", "pull-3"]);
		expect(ran.printed).toContain("2 cases are held out and were not scored.");
		for (const text of [ran.printed, ran.json, ran.html]) {
			expect(text).not.toContain(SALT);
			expect(text).not.toContain("main-2");
			expect(text).not.toContain("main-4");
		}
	});

	test("on the held-out cases says totals and nothing else", async () => {
		const ran = await run("held", ["--salt-file", saltFile(), "--held-out"]);
		expect(ran.code).toBe(0);
		expect(ran.printed).toContain("2 cases (held out): 0 right");
		expect(ran.written).toEqual(["index.html", "report.json"]);
		for (const text of [ran.printed, ran.json, ran.html]) {
			for (const secret of [SALT, "main-", "pull-3", "secret", "cannot decide"]) expect(text).not.toContain(secret);
		}
	});

	test.each([
		["a held-out run without a salt", ["--held-out"]],
		["a salt file that is not there", ["--salt-file", "/nowhere/salt"]],
		["an unknown option", ["--nope"]],
		["a cache inside the repository", ["--cache", "REPOSITORY/cache"]],
		["an output inside the repository", ["--out", "REPOSITORY/out"]],
	])("answers 2 for %s", async (name, args) => {
		const ran = await run(name, args.map(arg => arg.replace("REPOSITORY", join(root, "repository"))));
		expect(ran.code).toBe(2);
		expect(ran.written).toEqual([]);
	});

	test("may write into the repository's artifacts", async () => {
		const out = join(root, "repository/artifacts/replay");
		expect((await run("artifacts", ["--out", out])).code).toBe(0);
		expect(existsSync(join(out, "report.json"))).toBe(true);
	});

	test("with --check writes the merge's own answer over the landed commit", async () => {
		const one: CaseInput = { id: "main-1", kind: "main", files: [{ path: "a.json", base: "{}\n", ours: '{ "a": 1 }\n', theirs: "{}\n" }] };
		const cases: Cases = { ...casesOf([one]), answer: () => answerOf(one, '{"a":1}\n') };
		const loaded: unknown[] = [];
		const checker: Deps["checker"] = () => ({
			load: async (_, files) => void loaded.push(...files),
			typecheck: async () => true,
			choose: async () => ({ files: [] }),
			run: async () => [],
		});
		const ran = await run("checked", ["--check"], { loadCases: async () => cases, checker });
		expect(loaded).toEqual([{ path: "a.json", text: '{ "a": 1 }\n' }]);
		expect(ran.printed).toContain("1 cases (all): 1 right (0 exact, 1 equivalent)");
		expect(ran.html).toContain("{ &quot;a&quot;: 1 }");
	});

	test("keeps the merge's answers in the cache folder only until it ends", async () => {
		const out = await run("answers", []);
		expect(out.code).toBe(0);
		expect(readdirSync(join(root, "answers/cache")).sort()).toEqual(["out"]);
	});

	test("removes the answers when it fails", async () => {
		const failing: Cases = { ...casesOf(inputs), answer: id => {
			if (id === "pull-3") throw new Error("no answer");
			return answerOf(inputs.find(input => input.id === id)!);
		} };
		await expect(run("failed", [], { loadCases: async () => failing })).rejects.toThrow("no answer");
		expect(readdirSync(join(root, "failed/cache"))).toEqual([]);
	});
});
