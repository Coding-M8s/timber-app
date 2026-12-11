import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWorktreeTextSearch } from "../src/bun/worktree-text-search";
import type { Repository } from "../src/shared/model";
import {
	MATCH_TEXT_CHARACTERS, MAX_TEXT_MATCHES, type WorktreeTextSearchResult, grepArguments, ignoresCase, matchOf, matchesIn, parseGrepOutput, recordsIn, searchTexts, textQueryProblem,
} from "../src/shared/worktree-text-search";
import { windows } from "./support/runtime";
import { fingerprint, git } from "./support/timber";

/**
 * Searching the text of a worktree's files for the search in files box: the
 * pure rules, and the main process's side over a real repository, which
 * must leave files, refs, worktrees, status, and the index as they were.
 */

describe("the rules for a search", () => {
	test("ignores case only when the query has no capital letter", () => {
		expect(ignoresCase("hello")).toBe(true);
		expect(ignoresCase("hello_2")).toBe(true);
		expect(ignoresCase("Hello")).toBe(false);
		expect(grepArguments("hello")).toContain("-i");
		expect(grepArguments("Hello")).not.toContain("-i");
	});

	test("searches literal text after -e, so a query like an option or a pattern is only text", () => {
		const args = grepArguments("-n.*");
		expect(args.slice(-2)).toEqual(["-e", "-n.*"]);
		expect(args).toContain("-F");
		expect(args).toContain("-I");
		expect(args).toContain("--untracked");
	});

	test("refuses an empty or blank query, a line break, and a very long one", () => {
		expect(textQueryProblem("")).not.toBeNull();
		expect(textQueryProblem("   ")).not.toBeNull();
		expect(textQueryProblem("a\nb")).not.toBeNull();
		expect(textQueryProblem("x".repeat(1001))).not.toBeNull();
		expect(textQueryProblem(" a ")).toBeNull();
	});

	test("reads path, line, and text from git grep -n -z output, leaving out a record cut short and a path that steps out", () => {
		const output = "a.txt\x001\x00hello World\nsp ace/b:1.txt\x0012\x00say hello\r\nline\nfeed.txt\x003\x00hello\n../out.txt\x001\x00hello\ncut.txt\x004\x00hel";
		expect(parseGrepOutput(output, "hello")).toEqual([
			{ path: "a.txt", line: 1, column: 1, text: "hello World", cutBefore: false, cutAfter: false },
			{ path: "sp ace/b:1.txt", line: 12, column: 5, text: "say hello", cutBefore: false, cutAfter: false },
			{ path: "line\nfeed.txt", line: 3, column: 1, text: "hello", cutBefore: false, cutAfter: false },
		]);
		expect(parseGrepOutput(output, "hello", 1)).toHaveLength(1);
		expect(recordsIn(output)).toBe(5);
	});

	test("cuts a long line down around its first match", () => {
		const text = `${"a".repeat(1000)}needle${"b".repeat(1000)}`;
		const match = matchOf("min.js", 1, text, "needle");
		expect(match.text).toHaveLength(MATCH_TEXT_CHARACTERS);
		expect(match.text).toContain("needle");
		expect(match.column).toBe(1001);
		expect([match.cutBefore, match.cutAfter]).toEqual([true, true]);
		expect(matchOf("min.js", 1, `needle${"b".repeat(1000)}`, "needle")).toMatchObject({ cutBefore: false, cutAfter: true });
		expect(matchOf("min.js", 1, `${"a".repeat(1000)}needle`, "needle")).toMatchObject({ cutBefore: true, cutAfter: false });
	});

	test("searches texts as the main process would, up to the limit", () => {
		const files = [{ path: "a.txt", text: "Hello\nworld\nhello\n" }, { path: "b.txt", text: "HELLO" }];
		expect(searchTexts(files, "hello").matches.map(match => `${match.path}:${match.line}`)).toEqual(["a.txt:1", "a.txt:3", "b.txt:1"]);
		expect(searchTexts(files, "Hello").matches.map(match => `${match.path}:${match.line}`)).toEqual(["a.txt:1"]);
		expect(searchTexts(files, "hello", 2)).toMatchObject({ cut: "matches" });
		expect(searchTexts(files, "hello", 3).cut).toBeNull();
	});

	test("with whole words, passes over a match inside a longer word and finds a later one on the line", () => {
		expect(grepArguments("foo", true)).toContain("-w");
		expect(grepArguments("foo")).not.toContain("-w");
		expect(matchesIn("foobar foo", "foo", true)).toEqual([7]);
		expect(matchesIn("foobar foo", "foo")).toEqual([0, 7]);
		expect(matchesIn("_foo foo_ foo2 (foo)", "foo", true)).toEqual([16]);
		expect(matchesIn("a$foo $foo", "$foo", true)).toEqual([6]);
		expect(matchOf("a.ts", 1, "getUser(get)", "get", true).column).toBe(9);
		const files = [{ path: "a.ts", text: "foobar\nfoo.bar\nFoo()\n" }];
		expect(searchTexts(files, "foo", undefined, true).matches.map(match => `${match.line}:${match.column}`)).toEqual(["2:1", "3:1"]);
		expect(searchTexts(files, "Foo", undefined, true).matches.map(match => match.line)).toEqual([3]);
	});
});

const WORDS = "foobar = 1\nfoo = foobar\nmy_foo foo2\nx.foo()\nfoofoo foo\n";

let root: string;
let primary: string;
let linked: string;

const listedRepository = (): Repository => ({
	path: primary, name: "sample", available: true, failure: null,
	setup: "repository",
	fallbackBase: null,
	worktrees: [primary, linked].map(path => ({
		id: path, path, canonicalPath: path, branch: "feat/x", head: null, primary: path === primary, detached: false, locked: false, prunable: false,
		pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
	})),
});

type Options = Omit<Parameters<typeof createWorktreeTextSearch>[0], "findRepository">;
const searcher = (options: Options = {}) => createWorktreeTextSearch({ findRepository: async path => path === primary ? listedRepository() : null, ...options });
const search = (query: string, worktree = linked, options: Options = {}): Promise<WorktreeTextSearchResult> => searcher(options).search({ repository: primary, worktree, query });
const places = (result: WorktreeTextSearchResult) => result.outcome === "found" ? result.matches.map(match => `${match.path}:${match.line}:${match.text}`) : result;

/** A Git that prints one match, then waits, as a search of a huge repository would. */
function slowGit(): string {
	const path = join(root, "slow-git");
	writeFileSync(path, "#!/bin/sh\nprintf 'a.txt\\0001\\000hello\\n'\nexec sleep 5\n");
	chmodSync(path, 0o755);
	return path;
}

// The slow Git is a shell script, which Windows does not run.
describe.skipIf(windows)("searching a worktree's files in a real repository", () => {
	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-text-search-")));
		primary = join(root, "sample");
		linked = join(root, "sample-worktrees", "feat x");
		git(root, "init", "--initial-branch=main", primary);
		mkdirSync(join(primary, "src"));
		writeFileSync(join(primary, ".gitignore"), "node_modules/\n*.log\n");
		writeFileSync(join(primary, "src", "app.ts"), "const greeting = \"Hello\";\n// say hello\nexport {};\n");
		writeFileSync(join(primary, "README.md"), "hello from the readme\n");
		writeFileSync(join(primary, "image.bin"), Buffer.from([0x00, 0x68, 0x65, 0x6c, 0x6c, 0x6f, 0x0a]));
		writeFileSync(join(primary, "many.txt"), Array.from({ length: 30 }, (_, index) => `hit ${index}`).join("\n") + "\n");
		git(primary, "add", "--all");
		git(primary, "commit", "-m", "Files");
		git(primary, "worktree", "add", "-b", "feat/x", linked);
		// Settings a person may have, which must not change what is read.
		git(linked, "config", "color.ui", "always");
		git(linked, "config", "grep.column", "true");
		git(linked, "config", "grep.patternType", "perl");

		// What an agent leaves behind: an untracked file, and ignored output.
		writeFileSync(join(linked, "notes.txt"), "hello untracked\n");
		mkdirSync(join(linked, "node_modules", "left-pad"), { recursive: true });
		writeFileSync(join(linked, "node_modules", "left-pad", "index.js"), "// hello\n");
		writeFileSync(join(linked, "debug.log"), "hello log\n");
		// Whole words: only lines 2, 4, and 5 hold foo standing alone.
		writeFileSync(join(linked, "words.txt"), WORDS);
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	test("finds each matching line with its path, line, and text, untracked files included, case ignored", async () => {
		expect(places(await search("hello"))).toEqual([
			"README.md:1:hello from the readme",
			"notes.txt:1:hello untracked",
			"src/app.ts:1:const greeting = \"Hello\";",
			"src/app.ts:2:// say hello",
		]);
	});

	test("skips ignored and binary files", async () => {
		const found = places(await search("hello"));
		expect(JSON.stringify(found)).not.toContain("node_modules");
		expect(JSON.stringify(found)).not.toContain("debug.log");
		expect(JSON.stringify(found)).not.toContain("image.bin");
	});

	test("minds case when the query has a capital letter, and reads the query as text, not a pattern", async () => {
		expect(places(await search("Hello"))).toEqual(["src/app.ts:1:const greeting = \"Hello\";"]);
		expect(places(await search("h.llo"))).toEqual([]);
		expect(places(await search("-n"))).toEqual([]);
	});

	test("with whole words, foo does not match foobar, as the pure search reads it too", async () => {
		const result = await searcher().search({ repository: primary, worktree: linked, query: "foo", wholeWord: true });
		expect(places(result)).toEqual(["words.txt:2:foo = foobar", "words.txt:4:x.foo()", "words.txt:5:foofoo foo"]);
		expect(result.outcome === "found" && result.matches.map(match => match.column)).toEqual([1, 3, 8]);
		expect(result).toEqual({ outcome: "found", ...searchTexts([{ path: "words.txt", text: WORDS }], "foo", undefined, true) });
		expect(places(await search("foo"))).toHaveLength(5);
	});

	test("answers no match as found with nothing, not as a failure", async () => {
		expect(await search("nothing like this")).toEqual({ outcome: "found", matches: [], cut: null });
	});

	test("stops at the match limit and says so", async () => {
		const result = await search("hit ", linked, { maxMatches: 10 });
		expect(result.outcome === "found" && [result.matches.length, result.cut]).toEqual([10, "matches"]);
		const all = await search("hit ", linked, { maxMatches: 30 });
		expect(all.outcome === "found" && [all.matches.length, all.cut]).toEqual([30, null]);
		expect(MAX_TEXT_MATCHES).toBe(500);
	});

	test("stops at the time limit and answers what it found by then", async () => {
		const started = performance.now();
		const result = await search("hello", linked, { git: slowGit(), timeoutMs: 300 });
		expect(performance.now() - started).toBeLessThan(3000);
		expect(result).toEqual({ outcome: "found", matches: [{ path: "a.txt", line: 1, column: 1, text: "hello", cutBefore: false, cutAfter: false }], cut: "time" });
	});

	test("a new search, and stop, stop the one still running, which answers stopped", async () => {
		const one = searcher({ git: slowGit() });
		const started = performance.now();
		const first = one.search({ repository: primary, worktree: linked, query: "hello" });
		await Bun.sleep(100);
		const second = one.search({ repository: primary, worktree: linked, query: "hello again" });
		expect(await first).toEqual({ outcome: "stopped" });
		await Bun.sleep(100);
		one.stop();
		expect(await second).toEqual({ outcome: "stopped" });
		expect(performance.now() - started).toBeLessThan(3000);
	});

	test("the last listing is enough when it lists the worktree, and the repository is read again only when it does not", async () => {
		let fresh = 0;
		const read = async () => {
			fresh++;
			return listedRepository();
		};
		const known = createWorktreeTextSearch({ findRepository: { known: async () => listedRepository(), fresh: read } });
		expect((await known.search({ repository: primary, worktree: linked, query: "hello" })).outcome).toBe("found");
		expect(fresh).toBe(0);
		const unknown = createWorktreeTextSearch({ findRepository: { known: async () => null, fresh: read } });
		expect((await unknown.search({ repository: primary, worktree: linked, query: "hello" })).outcome).toBe("found");
		expect(fresh).toBe(1);
	});

	test("refuses a worktree Timber does not list, a blank query, and says why when Git cannot run", async () => {
		expect((await search("hello", join(root, "elsewhere"))).outcome).toBe("not-listed");
		expect((await search("  ")).outcome).toBe("failed");
		const result = await search("hello", linked, { git: join(root, "no-git-here") });
		expect(result.outcome === "failed" && result.message).toEndWith("The files were not searched.");
	});

	test("leaves files, refs, worktrees, status, and the index as they were", async () => {
		const before = [fingerprint(linked), fingerprint(primary)];
		await search("hello");
		await search("Hello", primary);
		await search("hit ", linked, { maxMatches: 3 });
		await searcher().search({ repository: primary, worktree: linked, query: "foo", wholeWord: true });
		expect([fingerprint(linked), fingerprint(primary)]).toEqual(before);
	});
});
