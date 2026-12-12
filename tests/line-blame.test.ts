import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLineBlame } from "../src/bun/line-blame";
import { type LineBlameResult, lineBlameArguments, lineBlameProblem, parseLineBlame } from "../src/shared/line-blame";
import type { Repository } from "../src/shared/model";
import { windows } from "./support/runtime";
import { fingerprint, git, gitWith } from "./support/timber";

/**
 * Who last changed a line (issue 856): the pure rules, and the main
 * process's side over a real repository, which must leave files, refs,
 * worktrees, status, and the index as they were.
 */

const HASH = "1cfe712a9b3c4d5e6f708192a3b4c5d6e7f80912";
const porcelain = (hash: string, change: { author?: string; time?: string; summary?: string } = {}) => [
	`${hash} 2 3 1`, `author ${change.author ?? "Ada Example"}`, "author-mail <ada@example.invalid>", `author-time ${change.time ?? "1700000000"}`, "author-tz +0100",
	"committer Someone Else", "committer-mail <else@example.invalid>", "committer-time 1800000000", "committer-tz +0000",
	`summary ${change.summary ?? "Fix: the thing"}`, "boundary", "filename a b.txt", "\tauthor Not A Header", "",
].join("\n");

describe("the rules for a line", () => {
	test("asks for one line of the text on standard input, with the path after --", () => {
		const args = lineBlameArguments("-x.txt", 12);
		expect(args.slice(-2)).toEqual(["--", "-x.txt"]);
		expect(args.join(" ")).toContain("blame --porcelain");
		expect(args.join(" ")).toContain("-L 12,12 --contents -");
	});

	test("reads the author, the author's date, and the subject, never the committer's or the line's own text", () => {
		expect(parseLineBlame(porcelain(HASH))).toEqual({ outcome: "committed", commit: { hash: HASH, author: "Ada Example", at: 1_700_000_000_000, subject: "Fix: the thing" } });
		// A SHA-256 repository's hash, an empty subject, and an answer cut inside the line's text.
		const long = "ab".repeat(32);
		expect(parseLineBlame(porcelain(long, { summary: "" }).slice(0, -8))).toMatchObject({ outcome: "committed", commit: { hash: long, subject: "" } });
	});

	test("all zeros is a line no commit holds, and anything else is not read", () => {
		expect(parseLineBlame(porcelain("0".repeat(40)))).toEqual({ outcome: "uncommitted" });
		expect(parseLineBlame(porcelain("0".repeat(64)))).toEqual({ outcome: "uncommitted" });
		for (const output of ["", "fatal: no such path", `${HASH} 1 1 1\n`, porcelain(HASH, { time: "soon" })]) expect(parseLineBlame(output)).toBeNull();
	});

	test("takes only a whole line number from 1, and no text that Git and the editor count differently", () => {
		expect(lineBlameProblem("a\r\nb\n", 2)).toBeNull();
		for (const line of [0, -1, 1.5, Number.NaN, "/a/", ":main", undefined]) expect(lineBlameProblem("a", line)).not.toBeNull();
		expect(lineBlameProblem("a\rb\n", 1)).not.toBeNull();
		expect(lineBlameProblem(undefined, 1)).not.toBeNull();
	});
});

let root: string;
let primary: string;
let linked: string;
const hashes = { first: "", second: "" };

const listedRepository = (): Repository => ({
	path: primary, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null,
	worktrees: [primary, linked].map(path => ({
		id: path, path, canonicalPath: path, branch: "feat/x", head: null, primary: path === primary, detached: false, locked: false, prunable: false,
		pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
	})),
});

type Options = Omit<Parameters<typeof createLineBlame>[0], "findRepository">;
const blamer = (options: Options = {}) => createLineBlame({ findRepository: async path => path === primary ? listedRepository() : null, ...options });
const blame = (path: string, text: string, line: number, options: Options = {}) => blamer(options).read({ repository: primary, worktree: linked, path, text, line });
/** Which commit answered, by name. */
const who = (result: LineBlameResult) => result.outcome !== "committed" ? result.outcome : Object.entries(hashes).find(([, hash]) => hash === result.commit.hash)?.[0] ?? result.commit.hash;

const commit = (author: string, date: string, message: string) => {
	git(primary, "add", "--all");
	gitWith({ GIT_AUTHOR_DATE: date }, primary, "commit", `--author=${author} <a@example.invalid>`, "-m", message);
	return git(primary, "rev-parse", "HEAD").trim();
};

// The slow Git is a shell script, and the links need rights Windows does not give by itself.
describe.skipIf(windows)("who last changed a line, in a real repository", () => {
	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-line-blame-")));
		primary = join(root, "sample");
		linked = join(root, "sample-worktrees", "feat x");
		git(root, "init", "--initial-branch=main", primary);
		git(primary, "config", "core.autocrlf", "false");
		mkdirSync(join(primary, "src"));
		writeFileSync(join(primary, "src", "a b.ts"), "one\ntwo\nthree\n");
		writeFileSync(join(primary, "crlf.txt"), "one\r\ntwo\r\n");
		writeFileSync(join(primary, "bom.txt"), "﻿one\ntwo\n");
		symlinkSync(join("src", "a b.ts"), join(primary, "link.ts"));
		symlinkSync(join(root, "elsewhere.txt"), join(primary, "out.txt"));
		writeFileSync(join(root, "elsewhere.txt"), "one\n");
		hashes.first = commit("Ada Example", "2026-01-02T03:04:05Z", "Start ✓ here\n\nA body.");
		writeFileSync(join(primary, "src", "a b.ts"), "one\nTWO\nthree\n");
		hashes.second = commit("Grace Example", "2026-02-03T04:05:06Z", "Shout two");
		git(primary, "worktree", "add", "-b", "feat/x", linked);
		// A setting a person may have, which must not change how the answer reads.
		git(linked, "config", "i18n.logOutputEncoding", "ISO-8859-1");
		writeFileSync(join(linked, "untracked.txt"), "one\n");
		writeFileSync(join(linked, "staged.txt"), "one\n");
		git(linked, "add", "staged.txt");
	});

	afterAll(() => rmSync(root, { recursive: true, force: true }));

	test("names the commit that last changed each line", async () => {
		const text = "one\nTWO\nthree\n";
		expect(await blame("src/a b.ts", text, 1)).toEqual({ outcome: "committed", commit: { hash: hashes.first, author: "Ada Example", at: Date.parse("2026-01-02T03:04:05Z"), subject: "Start ✓ here" } });
		expect(await blame("src/a b.ts", text, 2)).toEqual({ outcome: "committed", commit: { hash: hashes.second, author: "Grace Example", at: Date.parse("2026-02-03T04:05:06Z"), subject: "Shout two" } });
	});

	test("with unsaved lines added above, the line still has its commit, and new and edited lines have none", async () => {
		const text = "new\nnewer\none\nTWO\nthree, edited\n";
		expect(await Promise.all([1, 2, 3, 4, 5].map(async line => who(await blame("src/a b.ts", text, line))))).toEqual(["uncommitted", "uncommitted", "first", "second", "uncommitted"]);
		expect(who(await blame("staged.txt", "one\n", 1))).toBe("uncommitted");
	});

	test("CR LF line endings, a byte order mark, and a link inside the worktree do not make a line look changed", async () => {
		expect(who(await blame("crlf.txt", "one\r\ntwo\r\n", 2))).toBe("first");
		// Read without its byte order mark, as the window has it.
		expect(who(await blame("bom.txt", "one\ntwo\n", 1))).toBe("first");
		expect(who(await blame("link.ts", "one\nTWO\nthree\n", 2))).toBe("second");
	});

	test("is unknown for an untracked file, one outside the worktree, a line that is not there, and a worktree Timber does not list", async () => {
		const outcomes = await Promise.all([
			blame("untracked.txt", "one\n", 1), blame("out.txt", "one\n", 1), blame("../../elsewhere.txt", "one\n", 1), blame("gone.txt", "one\n", 1), blame("src", "one\n", 1),
			blame("src/a b.ts", "one\n", 2), blame("src/a b.ts", "", 1),
			blamer().read({ repository: primary, worktree: root, path: "elsewhere.txt", text: "one\n", line: 1 }),
			blamer().read({ repository: root, worktree: linked, path: "src/a b.ts", text: "one\n", line: 1 }),
		]);
		expect(outcomes.map(result => result.outcome)).toEqual(outcomes.map(() => "unknown"));
	});

	test("is unknown when Git is missing, fails, or takes too long, and never throws", async () => {
		const slow = join(root, "slow-git");
		writeFileSync(slow, "#!/bin/sh\nexec sleep 5\n");
		chmodSync(slow, 0o755);
		const started = Date.now();
		expect(await blame("src/a b.ts", "one\n", 1, { git: slow, timeoutMs: 200 })).toEqual({ outcome: "unknown", message: "Git took too long." });
		expect(Date.now() - started).toBeLessThan(4000);
		expect((await blame("src/a b.ts", "one\n", 1, { git: join(root, "no-git") })).outcome).toBe("unknown");
		expect((await blame("src/a b.ts", "one\n", 1, { git: "false" })).outcome).toBe("unknown");
	});

	test("a new request stops the one before for the same file, and not another file's", async () => {
		const slow = join(root, "slower-git");
		writeFileSync(slow, "#!/bin/sh\nsleep 0.5\nexec git \"$@\"\n");
		chmodSync(slow, 0o755);
		const one = blamer({ git: slow });
		const ask = (path: string, text: string, line: number) => one.read({ repository: primary, worktree: linked, path, text, line });
		const answers = await Promise.all([ask("src/a b.ts", "one\nTWO\n", 1), ask("crlf.txt", "one\r\n", 1), ask("src/a b.ts", "one\nTWO\n", 2)]);
		expect(answers.map(who)).toEqual(["stopped", "first", "second"]);
	});

	test("leaves files, refs, worktrees, status, and the index as they were", async () => {
		// Touched since the index was written, so a Git that refreshed the index would write it.
		writeFileSync(join(linked, "crlf.txt"), "one\r\ntwo\r\n");
		const before = [fingerprint(primary), fingerprint(linked)];
		await blame("crlf.txt", "new\r\none\r\ntwo\r\n", 2);
		await blame("untracked.txt", "one\n", 1);
		await blame("staged.txt", "changed\n", 1);
		expect([fingerprint(primary), fingerprint(linked)]).toEqual(before);
	});
});
