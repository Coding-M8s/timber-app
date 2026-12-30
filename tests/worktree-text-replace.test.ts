import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWorktreeFiles } from "../src/bun/worktree-files";
import { createWorktreeTextReplace } from "../src/bun/worktree-text-replace";
import { createWorktreeTextSearch } from "../src/bun/worktree-text-search";
import type { Repository } from "../src/shared/model";
import { CHANGED_SINCE, replaceRequestProblem, replacedText, type WorktreeTextReplaceRequest } from "../src/shared/worktree-text-replace";
import { eachMatch, grepRecords, matchesIn, type WorktreeTextSearchRequest } from "../src/shared/worktree-text-search";
import { git } from "./support/timber";
import { windows } from "./support/runtime";

/** The Search view's replace (issue 1661): the pure rules, then real files. */

const how = { query: "foo", replacement: "quux", matchCase: false, wholeWord: false };

describe("replacing listed matches in a text", () => {
	test("changes only the listed matches, two on a line too, and keeps each line ending", () => {
		expect(replacedText("foo Foo\r\nfoo\n", how, [{ line: 1, column: 5 }])).toEqual({ text: "foo quux\r\nfoo\n", count: 1 });
		expect(replacedText("foo foo", how, [{ line: 1, column: 1 }, { line: 1, column: 5 }])).toEqual({ text: "quux quux", count: 2 });
	});

	test("a replacement that holds the query is put in once", () => {
		expect(replacedText("foo foo", { ...how, replacement: "foofoo" }, [{ line: 1, column: 1 }, { line: 1, column: 5 }])).toEqual({ text: "foofoo foofoo", count: 2 });
	});

	test("gives nothing when a listed match is not there", () => {
		expect(replacedText("foo", how, [{ line: 2, column: 1 }])).toBeNull();
		expect(replacedText("a foo", how, [{ line: 1, column: 1 }])).toBeNull();
		expect(replacedText("foobar", { ...how, wholeWord: true }, [{ line: 1, column: 1 }])).toBeNull();
		expect(replacedText("Foo", { ...how, matchCase: true }, [{ line: 1, column: 1 }])).toBeNull();
	});

	test("matches are found in the text itself, whatever lowercasing would do to its length", () => {
		expect(matchesIn("İ foo FOO", "foo", false, false)).toEqual([2, 6]);
		expect(matchesIn("aaa", "aa", false, true)).toEqual([0]);
		expect(matchesIn("(a.b) axb", "a.b", false, true)).toEqual([1]);
	});

	test("one row for each match, placed in its line's text, and no byte order mark counted", () => {
		const records = grepRecords("a.txt\x001\x00\uFEFFfoo foo\r\n");
		expect(eachMatch(records, "foo", false, false).matches).toMatchObject([{ column: 1, at: 0 }, { column: 5, at: 4 }]);
		const long = grepRecords(`a.txt\x001\x00${"x".repeat(1000)}foo\n`);
		const [match] = eachMatch(long, "foo", false, false).matches;
		expect(match!.text.slice(match!.at, match!.at! + 3)).toBe("foo");
		expect(match!.column).toBe(1001);
		expect(eachMatch(records, "foo", false, false, 1)).toMatchObject({ cut: true });
	});

	test("a request that could not be carried out safely is refused whole", () => {
		const request: WorktreeTextReplaceRequest = { repository: "/r", worktree: "/w", ...how, files: [{ path: "a.txt", version: "v", matches: [{ line: 1, column: 1 }] }] };
		expect(replaceRequestProblem(request)).toBeNull();
		expect(replaceRequestProblem({ ...request, replacement: "a\nb" })).not.toBeNull();
		expect(replaceRequestProblem({ ...request, files: [...request.files, ...request.files] })).not.toBeNull();
		expect(replaceRequestProblem({ ...request, files: [{ ...request.files[0]!, path: "../a" }] })).not.toBeNull();
		expect(replaceRequestProblem({ ...request, files: [{ ...request.files[0]!, matches: [{ line: 0, column: 1 }] }] })).not.toBeNull();
	});
});

let root: string;
let primary: string;
let linked: string;

const listed = (): Repository => ({
	path: primary, name: "sample", available: true, failure: null,
	setup: "repository",
	fallbackBase: null,
	worktrees: [primary, linked].map(path => ({
		id: path, path, canonicalPath: path, branch: "feat/x", head: null, primary: path === primary, detached: false, locked: false, prunable: false,
		pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
	})),
});
const findRepository = async (path: string) => (path === primary ? listed() : null);
const searcher = (git?: string) => createWorktreeTextSearch({ findRepository, ...(git === undefined ? {} : { git }) });
const replacer = () => createWorktreeTextReplace({ files: createWorktreeFiles({ findRepository }) });

async function search(query: string, more: Partial<WorktreeTextSearchRequest> = {}, gitPath?: string) {
	const result = await searcher(gitPath).search({ repository: primary, worktree: linked, query, matchCase: false, each: true, ...more });
	if (result.outcome !== "found") throw new Error(JSON.stringify(result));
	return result;
}

/** Replace every match a search listed of a file that can be replaced. */
function replaceFound(query: string, replacement: string, found: Awaited<ReturnType<typeof search>>) {
	const files = [...new Set(found.matches.map(match => match.path))].flatMap(path => {
		const file = found.files![path]!;
		return "version" in file ? [{ path, version: file.version, matches: found.matches.filter(match => match.path === path).map(({ line, column }) => ({ line, column })) }] : [];
	});
	return replacer().replace({ repository: primary, worktree: linked, query, replacement, matchCase: false, wholeWord: false, files });
}

const write = (name: string, content: string | Buffer) => writeFileSync(join(linked, name), content);
const bytes = (name: string) => readFileSync(join(linked, name));

// Links and a shell script stand in for Git, which Windows does without.
describe.skipIf(windows)("replacing across a real worktree's files", () => {
	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-text-replace-")));
		primary = join(root, "sample");
		linked = join(root, "sample-worktrees", "feat x");
		git(root, "init", "--initial-branch=main", primary);
		mkdirSync(join(primary, "src"));
		writeFileSync(join(primary, "src", "app.ts"), "const alpha = 1;\n// alpha and Alpha\n");
		git(primary, "add", "--all");
		git(primary, "commit", "-m", "Files");
		git(primary, "worktree", "add", "-b", "feat/x", linked);
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	test("replaces the listed matches, leaving refs and the index as they are", async () => {
		const index = join(primary, ".git", "worktrees", "feat-x", "index");
		const before = { index: readFileSync(index), refs: git(linked, "for-each-ref"), head: git(linked, "rev-parse", "HEAD") };
		const found = await search("alpha");
		expect(found.matches).toHaveLength(3);
		expect(await replaceFound("alpha", "beta", found)).toEqual({ outcome: "replaced", files: [{ path: "src/app.ts", count: 3 }], skipped: [] });
		expect(bytes("src/app.ts").toString()).toBe("const beta = 1;\n// beta and beta\n");
		expect(readFileSync(index)).toEqual(before.index);
		expect(git(linked, "for-each-ref")).toBe(before.refs);
		expect(git(linked, "rev-parse", "HEAD")).toBe(before.head);
	});

	test("keeps a byte order mark and Windows line endings", async () => {
		write("windows.txt", Buffer.from("\uFEFFgamma one\r\ntwo gamma\r\n"));
		const found = await search("gamma");
		expect(found.matches.map(match => match.column)).toEqual([1, 5]);
		await replaceFound("gamma", "delta", found);
		expect(bytes("windows.txt")).toEqual(Buffer.from("\uFEFFdelta one\r\ntwo delta\r\n"));
	});

	test("a search that did not ask for each match, as the phone's, answers as before", async () => {
		const found = await search("const", { each: false });
		expect(found.files).toBeUndefined();
	});

	test("skips and names a file changed since the search, though the listed line is the same", async () => {
		write("changed.txt", "epsilon\n");
		const found = await search("epsilon");
		write("changed.txt", "epsilon\nmore\n");
		expect(await replaceFound("epsilon", "zeta", found)).toEqual({ outcome: "replaced", files: [], skipped: [{ path: "changed.txt", reason: CHANGED_SINCE }] });
		expect(bytes("changed.txt").toString()).toBe("epsilon\nmore\n");
	});

	test("a file that changed between Git's read and the app's has no version", async () => {
		write("racing.txt", "eta\n");
		const racing = join(root, "racing-git");
		writeFileSync(racing, "#!/bin/sh\ngit \"$@\"\nprintf 'other\\n' > racing.txt\n");
		chmodSync(racing, 0o755);
		const found = await search("eta", {}, racing);
		expect(found.files!["racing.txt"]).toEqual({ problem: "changed while it was searched" });
	});

	test("a link is not replaced through, in the worktree or out of it", async () => {
		write("target.txt", "theta\n");
		const found = await search("theta");
		rmSync(join(linked, "target.txt"));
		writeFileSync(join(root, "outside.txt"), "theta\n");
		symlinkSync(join(root, "outside.txt"), join(linked, "target.txt"));
		const answer = await replaceFound("theta", "iota", found);
		expect(answer).toMatchObject({ outcome: "replaced", files: [] });
		expect(readFileSync(join(root, "outside.txt"), "utf8")).toBe("theta\n");
		rmSync(join(linked, "target.txt"));
		// To a file inside, holding the same: its version would match.
		write("inside.txt", "theta\n");
		symlinkSync("inside.txt", join(linked, "target.txt"));
		expect(await replaceFound("theta", "iota", found)).toMatchObject({ outcome: "replaced", files: [] });
		expect(bytes("inside.txt").toString()).toBe("theta\n");
		rmSync(join(linked, "target.txt"));
		rmSync(join(linked, "inside.txt"));
	});

	test("only the lines a cut search listed change", async () => {
		write("many.txt", "kappa\nkappa\nkappa\n");
		const found = await createWorktreeTextSearch({ findRepository, maxMatches: 2 }).search({ repository: primary, worktree: linked, query: "kappa", matchCase: false, each: true });
		if (found.outcome !== "found") throw new Error(JSON.stringify(found));
		expect(found.cut).toBe("matches");
		await replaceFound("kappa", "mu", found);
		expect(bytes("many.txt").toString()).toBe("mu\nmu\nkappa\n");
	});
});
