import { describe, expect, test } from "bun:test";
import { HISTORY_LIMIT } from "../src/shared/commit-history";
import { MAX_PATH_LENGTH } from "../src/shared/phone/action-params";
import { readCommitFileDiffParams, readCommitFilesParams, readCommitHistoryParams } from "../src/shared/phone/history-params";

const place = { repository: "/r", worktree: "/r-worktrees/w" };
const hash = "0123456789abcdef0123456789abcdef01234567";
const wide = "0123456789abcdef".repeat(4);
/** What is never a commit's full hash. */
const NOT_HASHES = [hash.slice(0, 7), "HEAD", "main", "origin/main", "--all", hash.toUpperCase(), `${hash}^`, `${hash}~1`, `${hash}..HEAD`, "", 5, true, null, undefined, {}, []];
const NOT_RECORDS = [null, undefined, "x", 5, []];

describe("what a phone may send for the commit history (issue 818)", () => {
	const page = { ...place, scope: "branch", ref: null, tips: null, skip: 0 };

	test("a page is the first one, or a later one from the commit the first started from", () => {
		for (const request of [page, { ...page, tips: [hash], skip: 50 }, { ...page, tips: [wide], skip: HISTORY_LIMIT - 1 }]) expect(readCommitHistoryParams(request)).toEqual(request as never);
	});

	test("a page is of the worktree's own branch only, never all of them or one by name", () => {
		for (const bad of [{ scope: "all" }, { scope: "ref", ref: "main" }, { scope: "branch", ref: "main" }, { scope: undefined }, { scope: "--all" }]) {
			expect(() => readCommitHistoryParams({ ...page, ...bad })).toThrow("own branch");
		}
	});

	test("a page refuses tips that are not one full hash, and a place that is not a page's", () => {
		for (const tip of NOT_HASHES) expect(() => readCommitHistoryParams({ ...page, tips: [tip], skip: 50 })).toThrow("not the commits");
		for (const tips of [[], "HEAD", hash, undefined, {}]) expect(() => readCommitHistoryParams({ ...page, tips, skip: 50 })).toThrow("not the commits");
		expect(() => readCommitHistoryParams({ ...page, tips: [hash, "a".repeat(40)], skip: 50 })).toThrow("one commit");
		for (const skip of [-1, 1.5, Number.NaN, HISTORY_LIMIT, "50", null, undefined]) expect(() => readCommitHistoryParams({ ...page, tips: [hash], skip })).toThrow("not a page");
		expect(() => readCommitHistoryParams({ ...page, skip: 50 })).toThrow("started from");
	});

	test("a page refuses another field, an empty or too long place, and anything that is not a record", () => {
		expect(() => readCommitHistoryParams({ ...page, extra: 1 })).toThrow("extra");
		expect(() => readCommitHistoryParams({ ...page, repository: "" })).toThrow("repository");
		expect(() => readCommitHistoryParams({ ...page, worktree: 1 })).toThrow("worktree");
		expect(() => readCommitHistoryParams({ ...page, worktree: "x".repeat(MAX_PATH_LENGTH + 1) })).toThrow(String(MAX_PATH_LENGTH));
		for (const bad of NOT_RECORDS) expect(() => readCommitHistoryParams(bad)).toThrow();
	});

	test("the files of a commit take its full hash and nothing else", () => {
		for (const commit of [hash, wide]) expect(readCommitFilesParams({ ...place, commit })).toEqual({ ...place, commit });
		for (const commit of NOT_HASHES) expect(() => readCommitFilesParams({ ...place, commit })).toThrow("commit");
		expect(() => readCommitFilesParams({ ...place, commit: "HEAD" })).toThrow("full commit hash");
		expect(() => readCommitFilesParams({ ...place, commit: hash, extra: 1 })).toThrow("extra");
		expect(() => readCommitFilesParams({ ...place, worktree: "", commit: hash })).toThrow("worktree");
		for (const bad of NOT_RECORDS) expect(() => readCommitFilesParams(bad)).toThrow();
	});

	test("the diff of a file takes its kind and both paths, relative and inside the worktree", () => {
		const diff = { ...place, commit: hash, file: { kind: "modified", path: "src/a.txt", previousPath: null } };
		expect(readCommitFileDiffParams(diff)).toEqual(diff as never);
		const renamed = { kind: "renamed", path: "b.txt", previousPath: "dir/a b.txt" };
		expect(readCommitFileDiffParams({ ...diff, file: renamed }).file).toEqual(renamed as never);
		for (const change of [
			{ path: "" }, { path: "/etc/passwd" }, { path: "../a.txt" }, { path: "a/../../b" }, { path: "C:\\x" }, { path: "a\0b" }, { path: 5 }, { path: undefined }, { path: "x".repeat(MAX_PATH_LENGTH + 1) },
			{ previousPath: "" }, { previousPath: "/abs" }, { previousPath: "../b" }, { previousPath: 5 }, { previousPath: undefined },
			{ kind: "untracked" }, { kind: "conflicted" }, { kind: "--stat" }, { kind: undefined }, { extra: 1 },
		]) {
			expect(() => readCommitFileDiffParams({ ...diff, file: { ...diff.file, ...change } })).toThrow();
		}
		for (const file of NOT_RECORDS) expect(() => readCommitFileDiffParams({ ...diff, file })).toThrow();
		expect(() => readCommitFileDiffParams({ ...diff, commit: "HEAD" })).toThrow("full commit hash");
		expect(() => readCommitFileDiffParams({ ...diff, extra: 1 })).toThrow("extra");
		for (const bad of NOT_RECORDS) expect(() => readCommitFileDiffParams(bad)).toThrow();
	});
});
