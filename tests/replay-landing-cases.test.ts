// The replay's cases built from small real repositories (issue 1537): which pairs and force pushes become a case,
// what is left out and why, and that the merge under test can never read what landed.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { loadCases } from "../scripts/replay-landing/build";
import { readObjects } from "../scripts/replay-landing/git";
import type { PushEvent } from "../scripts/replay-landing/github";
import type { Cases } from "../scripts/replay-landing/types";

const AUTHOR = ["-c", "user.name=Ada Lovelace", "-c", "user.email=7+adal@users.noreply.github.com", "-c", "commit.gpgsign=false"];

let root = "";

function git(cwd: string, ...args: string[]): string {
	const result = Bun.spawnSync(["git", ...AUTHOR, ...args], { cwd, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr.toString()}`);
	return result.stdout.toString().trim();
}

/** Writes the files, null removing one, and commits them. */
function commit(cwd: string, subject: string, files: Record<string, string | Buffer | null>): string {
	for (const [path, text] of Object.entries(files)) {
		if (text === null) rmSync(join(cwd, path));
		else {
			mkdirSync(dirname(join(cwd, path)), { recursive: true });
			writeFileSync(join(cwd, path), text);
		}
	}
	git(cwd, "add", "-A");
	git(cwd, "commit", "--quiet", "--allow-empty", "-m", subject);
	return git(cwd, "rev-parse", "HEAD");
}

function newRepository(name: string): string {
	const path = join(root, name);
	mkdirSync(path);
	git(path, "init", "--quiet", "--initial-branch=main");
	return path;
}

const lines = (...all: string[]) => all.map(line => `${line}\n`).join("");
const load = (repository: string, cache: string, events?: PushEvent[] | null, log: string[] = []) =>
	loadCases({ repository, main: "main", cache: join(root, cache), rebuild: false, log: line => log.push(line), ...(events === undefined ? {} : { events }) });
const reasons = (cases: Cases, kind: "main" | "pull") => Object.fromEntries(cases.left.filter(row => row.kind === kind).map(row => [row.reason, row.count]));
const inputsOf = (cases: Cases) => cases.inputs.map(({ id }) => cases.input(id));
/** Everything the cases hold, to compare two of them. */
const everything = (cases: Cases) => {
	const { main, clone, cleanPairs, left, people } = cases;
	return { main, clone, cleanPairs, left, people, inputs: inputsOf(cases), answers: cases.inputs.map(({ id }) => cases.answer(id)) };
};
const snapshot = (repository: string) => [git(repository, "for-each-ref"), git(repository, "status", "--porcelain"), git(repository, "count-objects", "-v"), git(repository, "rev-parse", "HEAD")];

/** Every file under a folder, by path from it. */
const filesUnder = (folder: string) =>
	(readdirSync(folder, { recursive: true, withFileTypes: true }))
		.filter(entry => entry.isFile())
		.map(entry => join(entry.parentPath, entry.name));

beforeAll(() => {
	root = mkdtempSync(join(tmpdir(), "replay-cases-"));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

test("the reader of objects takes one at a time, whatever they hold, and says which are not there", async () => {
	const repository = newRepository("objects");
	// Larger than a pipe's buffer.
	const large = "0123456789\n".repeat(100_000);
	const head = commit(repository, "start", { empty: "", nuls: "a\0b\0\0", large });
	const objects = readObjects(repository);
	try {
		const data = async (name: string) => (await objects.read(`${head}:${name}`))?.data.toString();
		// Asked all at once, they are still answered each with its own.
		expect(await Promise.all(["large", "empty", "nowhere", "nuls"].map(data))).toEqual([large, "", undefined, "a\0b\0\0"]);
		expect(await objects.info("f".repeat(40))).toBeNull();
		expect(await objects.info(`${head}:no\nsuch`)).toBeNull();
		expect(await objects.info(head)).toEqual({ oid: head, type: "commit" });
	} finally {
		await objects.close();
	}
});

describe("the main set", () => {
	const three = lines("1", "2", "3");
	/** Per scenario: the file, then what A and what B make of it. */
	const scenarios: [string, string | Buffer, string | Buffer, string | Buffer | null][] = [
		["adjacent", lines("a", "b"), lines("a", "A", "b"), lines("a", "A", "B", "b")],
		["replaced", three, lines("1", "two", "3"), lines("1", "two", "new", "3")],
		["noeol", "a\nb", "A\nb", "A\nB"],
		["removed", lines("1", "2"), lines("1", "two"), null],
		["changed", three, lines("1", "two", "3"), lines("1", "TWO", "3")],
		["inside", three, lines("1", "x", "y", "3"), lines("1", "x", "new", "y", "3")],
		["within", three, lines("1", "x", "y", "2", "3"), lines("1", "x", "new", "y", "2", "3")],
		["below", three, lines("1", "x", "y", "2", "3"), lines("1", "x", "y", "new", "2", "3")],
		["above", three, lines("1", "x", "y", "2", "3"), lines("1", "new", "x", "y", "2", "3")],
		["broken.ts", lines("f();"), lines("if (a) {", "f();", "}"), lines("if (a) {", "f();", "}", "else { g(); }")],
		["whole.ts", lines("f();"), lines("if (a) {", "f();", "}"), lines("if (a) {", "f();", "}", "g();")],
		["always-broken.ts", lines("f(;"), lines("if (a) {", "f(;", "}"), lines("if (a) {", "f(;", "}", "else { g(); }")],
		["broken.txt", lines("f();"), lines("if (a) {", "f();", "}"), lines("if (a) {", "f();", "}", "else { g(); }")],
		["only", three, lines("1", "3"), lines("1", "new", "3")],
		["apart", lines("1", "2", "3", "4", "5"), lines("one", "2", "3", "4", "5"), lines("one", "2", "3", "4", "five")],
		["binary", "a\0", "b\0", "c\0"],
	];
	let repository = "";
	let cases: Cases;
	let before: string[] = [];
	const landed = new Map<string, string>();

	beforeAll(async () => {
		repository = newRepository("main-set");
		commit(repository, "start", Object.fromEntries(scenarios.map(([name, x]) => [name, x])));
		for (const [at, [name, , a, b]] of scenarios.entries()) {
			// The first A is two commits of one issue, which make one group.
			if (at === 0) commit(repository, `GH-${10 + at}: first half`, { [name]: lines("a", "b", "tmp") });
			commit(repository, `GH-${10 + at}: A`, { [name]: a });
			// An unrelated commit between: A and B are not next to each other.
			commit(repository, "tidy", { between: `${at}` });
			landed.set(name, commit(repository, `Change (issue ${50 + at})`, { [name]: b }));
		}
		commit(repository, "GH-90: add", { made: "1\n" });
		commit(repository, "GH-91: edit", { made: "2\n" });
		before = snapshot(repository);
		cases = await load(repository, "main-cache", []);
	});

	const inputOf = (name: string) => inputsOf(cases).find(input => input.files.some(file => file.path === name));

	test("keeps the pairs Git cannot merge, with B without A as theirs", () => {
		expect(inputsOf(cases).map(input => input.files[0]!.path).sort()).toEqual(["above", "adjacent", "always-broken.ts", "below", "broken.txt", "noeol", "removed", "replaced", "whole.ts"]);
		expect(inputOf("adjacent")!.files[0]).toEqual({ path: "adjacent", base: lines("a", "b"), ours: lines("a", "A", "b"), theirs: lines("a", "B", "b") });
		expect(inputOf("replaced")!.files[0]!.theirs).toBe(lines("1", "2", "new", "3"));
		expect(inputOf("noeol")!.files[0]!.theirs).toBe("a\nB");
		// Right at the edge of what A added is a place the base has too.
		expect(["below", "above"].map(name => inputOf(name)!.files[0]!.theirs)).toEqual([lines("1", "new", "2", "3"), lines("1", "new", "2", "3")]);
		expect(inputOf("removed")!.files[0]!.theirs).toBeNull();
	});

	test("keeps what landed as the answer, and names the case by A and B", () => {
		const input = inputOf("noeol")!;
		const answer = cases.answer(input.id);
		expect(answer).toEqual({ id: input.id, commit: landed.get("noeol")!, files: [{ path: "noeol", text: "A\nB" }], ci: "unknown" });
		expect(input.id).toMatch(new RegExp(`^main-[0-9a-f]{9}-${answer.commit.slice(0, 9)}$`));
		expect(cases.answer(inputOf("removed")!.id).files).toEqual([{ path: "removed", text: null }]);
	});

	test("counts why the other pairs are no case", () => {
		expect(reasons(cases, "main")).toEqual({
			// The commit that added every file names no issue.
			"the earlier change names no issue": scenarios.length,
			"B changed a line A added": 1,
			"B wrote inside A's replacement": 1,
			"B wrote inside A's addition": 1,
			"theirs does not parse, though the other versions do": 1,
			"B wrote where A only removed": 1,
			"merges without a conflict": 1,
			"a file is not text": 1,
			"A made or removed the file": 1,
		});
	});

	test("keeps out the author's name, and leaves the repository as it was", () => {
		expect(cases.people).toContain("Lovelace");
		expect(cases.people).toContain("adal");
		expect(snapshot(repository)).toEqual(before);
	});

	test("lays the cases down with nothing of the answers among the inputs", () => {
		const folder = join(root, "main-cache", "cases", `${cases.main}-v3`);
		const seen = filesUnder(join(folder, "inputs")).map(path => readFileSync(path, "utf8"));
		for (const answer of cases.inputs.map(({ id }) => cases.answer(id))) {
			for (const file of answer.files) if (file.text !== null) expect(seen).not.toContain(file.text);
			for (const text of seen) expect(text).not.toContain(answer.commit);
		}
		expect(readFileSync(join(folder, "answers", inputOf("noeol")!.id, "noeol"), "utf8")).toBe("A\nB");
	});

	test("reads the same cases again from the cache alone", async () => {
		const log: string[] = [];
		expect(everything(await load(repository, "main-cache", undefined, log))).toEqual(everything(cases));
		expect(log).toEqual([]);
	});

	test("keeps no cache when the force pushes cannot be read", async () => {
		const log: string[] = [];
		// Its origin is a folder, not GitHub, so nothing is asked of the network.
		const without = await load(repository, "no-gh-cache", undefined, log);
		expect(without.inputs.length).toBe(cases.inputs.length);
		expect(log.join("\n")).toContain("FAILED to read force pushes");
		expect(existsSync(join(root, "no-gh-cache", "cases", `${cases.main}-v3`))).toBe(false);
		// The run can still read them, from a folder that is no cache.
		expect(inputsOf(without)).toEqual(inputsOf(cases));
		expect(everything(without).answers).toEqual(everything(cases).answers);
		expect(readdirSync(join(root, "no-gh-cache", "cases"))).toEqual([]);
		expect(existsSync(join(root, "no-gh-cache", "unfinished", "inputs", "inputs.json"))).toBe(true);
	});
});

test("a file that quotes a patch does not shift the hunks of the files after it", async () => {
	const repository = newRepository("quoting");
	const quote = "diff --git a/x b/x";
	commit(repository, "start", { quoting: lines("a", "b"), second: lines("a", "b") });
	commit(repository, "GH-1: A", { quoting: lines("a", quote, "b") });
	commit(repository, "GH-2: B", { quoting: lines("a", quote, "B", "b") });
	commit(repository, "GH-3: A", { second: lines("a", "A", "b") });
	commit(repository, "GH-4: B", { second: lines("a", "A", "B", "b") });
	const cases = await load(repository, "quoting-cache", []);
	expect(inputsOf(cases).map(input => input.files[0]!.theirs)).toEqual([lines("a", "B", "b"), lines("a", "B", "b")]);
});

describe("the pull set", () => {
	const start = lines("a", "b", "c");
	let cases: Cases;
	let repository = "";
	let before: string[] = [];
	const events: PushEvent[] = [];
	const heads: Record<string, [string, string]> = {};

	beforeAll(async () => {
		const author = newRepository("author");
		const base = commit(author, "start", { file: start, other: start, bytes: "a\0", kept: "k\n" });
		symlinkSync("other", join(author, "link"));
		const main = commit(author, "move main", { file: lines("a", "main", "c"), bytes: "main\0", kept: null });
		/** A branch off `from` with one commit, kept in the origin by a ref of its own. */
		const branch = (name: string, from: string, files: Record<string, string | Buffer | null>) => {
			git(author, "checkout", "--quiet", "--detach", from);
			const sha = commit(author, name, files);
			git(author, "update-ref", `refs/keep/${name}`, sha);
			return sha;
		};
		const push = (name: string, old: Record<string, string | Buffer | null>, now: Record<string, string | Buffer | null>, from = base, onto = main) => {
			heads[name] = [branch(`${name}-old`, from, old), branch(`${name}-new`, onto, now)];
			events.push({ pr: events.length + 1, before: heads[name][0], after: heads[name][1] });
		};
		const mine = { file: lines("a", "mine", "c") };
		const both = { file: lines("a", "main", "mine", "c") };
		push("case", mine, both);
		events.push({ pr: 100, before: heads.case![0], after: heads.case![1] });
		push("elsewhere", mine, { ...both, other: lines("z") });
		push("outside", mine, { file: lines("A", "main", "mine", "c") });
		push("words", mine, { file: lines("a", "brandnew", "c") });
		push("deleted", { kept: "k2\n" }, { kept: "k2\n" });
		push("binary", { bytes: "mine\0" }, { bytes: "both\0" });
		// main added a symlink, and the branch another one of that name.
		git(author, "checkout", "--quiet", "--detach", base);
		symlinkSync("kept", join(author, "link"));
		const linked = commit(author, "link", {});
		git(author, "update-ref", "refs/keep/link-old", linked);
		heads.link = [linked, branch("link-new", main, {})];
		events.push({ pr: 99, before: heads.link[0], after: heads.link[1] });
		push("clean", { other: lines("a", "b", "C") }, { other: lines("a", "b", "C") });
		push("more", { other: lines("a", "b", "C") }, { other: lines("A", "b", "C") });
		events.push({ pr: 101, before: heads.case![0], after: heads.case![0] });
		events.push({ pr: 102, before: null, after: heads.case![1] });
		events.push({ pr: 103, before: "f".repeat(40), after: heads.case![1] });

		const origin = join(root, "origin.git");
		git(root, "clone", "--quiet", "--bare", author, origin);
		git(origin, "config", "uploadpack.allowAnySHA1InWant", "true");
		git(origin, "fetch", "--quiet", author, "+refs/keep/*:refs/keep/*");
		git(origin, "update-ref", "refs/heads/main", main);
		repository = join(root, "user");
		// Only main: the pushed heads are fetched by their ids.
		git(root, "clone", "--quiet", "--no-local", "--single-branch", "--branch=main", origin, repository);
		before = snapshot(repository);
		cases = await load(repository, "pull-cache", events);
	});

	test("makes a case of a rebase that conflicted: before and the new base in, after the answer", () => {
		const [old, now] = heads.case!;
		const input = inputsOf(cases).find(one => one.id === `pull-1-${old.slice(0, 9)}-${now.slice(0, 9)}`)!;
		expect(input.files).toEqual([{ path: "file", base: start, ours: lines("a", "main", "c"), theirs: lines("a", "mine", "c") }]);
		expect(cases.answer(input.id)).toEqual({ id: input.id, commit: now, files: [{ path: "file", text: lines("a", "main", "mine", "c") }], ci: "unknown" });
	});

	test("makes a case of a file main removed", () => {
		const input = inputsOf(cases).find(one => one.files[0]!.path === "kept")!;
		expect(input.files[0]).toEqual({ path: "kept", base: "k\n", ours: null, theirs: "k2\n" });
		expect(cases.answer(input.id)!.files).toEqual([{ path: "kept", text: "k2\n" }]);
		expect(cases.inputs.length).toBe(2);
	});

	test("counts why the other pushes are no case", () => {
		expect(reasons(cases, "pull")).toEqual({
			"same as another push": 1,
			"the push also changed other files": 1,
			"the push also changed lines outside the conflict": 1,
			"the landed text has words neither side has": 1,
			"a file is not text": 1,
			"a symlink or submodule": 1,
			"merges without a conflict": 1,
			"merges without a conflict, and the push changed more": 1,
			"not a rebase onto newer main": 1,
			"GitHub no longer names the commit": 1,
			"GitHub no longer has the commit": 1,
		});
	});

	test("keeps a clean merge that differs from what was pushed, as commits in the clone", () => {
		expect(cases.cleanPairs.map(pair => [pair.kind, pair.theirs])).toEqual([["pull", heads.more![0]]]);
		expect(git(cases.clone, "show", `${cases.cleanPairs[0]!.merged}:other`)).toBe(lines("a", "b", "C").trim());
		expect(snapshot(repository)).toEqual(before);
	});
});
