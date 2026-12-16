import { describe, expect, test } from "bun:test";
import { type CommitList, HISTORY_INTERRUPTED, historyProblem, historyReader, listIn, mergeFirstPage, nextPageAnswered, wantsMore } from "../src/phone/commit-list";
import { COMMIT_PLACES, MAX_COMMIT_TEXT, NO_COMMITS, NO_MESSAGE, UNKNOWN_AUTHOR, commitFileAsked, commitFilesView, commitLook, historyView } from "../src/phone/commit-format";
import { memorySpot } from "../src/phone/places";
import { readFailed } from "../src/phone/use-read";
import { type CommitHistoryResult, type CommitSummary, HISTORY_LIMIT } from "../src/shared/commit-history";

/** The commit list's rules (issue 818): pages put into what was loaded, and the words of the two screens. */

const hash = (at: number) => at.toString(16).padStart(40, "0");
/** Commit `at` of a straight history: its parent is the one before it. */
const commit = (at: number, subject = `Commit ${at}`): CommitSummary => ({ hash: hash(at), parents: [hash(at - 1)], author: "Ada", at: at * 1000, subject, refs: [] });
/** Commits newest first, from `from` down to `to`. */
const run = (from: number, to: number): CommitSummary[] => Array.from({ length: from - to + 1 }, (_, index) => commit(from - index));
const list = (from: number, to: number, more = true): CommitList => ({ commits: run(from, to), tips: [hash(from)], more });

describe("the commits loaded", () => {
	test("a next page goes after the last commit and takes its own more", () => {
		const before = list(100, 51);
		const answered = nextPageAnswered(before, before, { outcome: "read", commits: run(50, 1), tips: [hash(100)], more: false });
		expect(answered).toEqual({ list: { commits: run(100, 1), tips: [hash(100)], more: false }, problem: null });
	});

	test("a next page that failed says why, and one of a list that was replaced is not used either way", () => {
		const before = list(100, 51);
		const failed = { outcome: "failed", message: "Slow" } as const;
		expect(nextPageAnswered(before, before, failed)).toEqual({ list: null, problem: "Slow" });
		for (const answer of [failed, { outcome: "read" as const, commits: run(50, 1), tips: [hash(100)], more: false }]) {
			for (const now of [list(120, 71), null]) expect(nextPageAnswered(now, before, answer)).toEqual({ list: null, problem: null });
		}
	});

	test("a next page is wanted while older commits follow, up to the desktop's limit", () => {
		expect(wantsMore(list(100, 51))).toBe(true);
		expect(wantsMore(list(100, 51, false))).toBe(false);
		expect(wantsMore(list(HISTORY_LIMIT, 2))).toBe(true);
		expect(wantsMore(list(HISTORY_LIMIT, 1))).toBe(false);
	});

	test("commits made on top never take the list past the limit, and what is cut off still follows", () => {
		const shifted = mergeFirstPage(list(1050, 101), list(1051, 1002));
		expect(shifted.commits).toHaveLength(951);
		const full = nextPageAnswered(shifted, shifted, { outcome: "read", commits: run(100, 51), tips: [hash(1051)], more: false }).list!;
		expect(full).toEqual(list(1051, 52));
		expect(wantsMore(full)).toBe(false);
		expect(mergeFirstPage(full, list(1052, 1003))).toEqual(list(1052, 53));
	});

	test("an answer holds a list, no commits yet, or why there is none", () => {
		const page = list(3, 1);
		expect(listIn({ outcome: "read", commits: page.commits, more: true, tips: page.tips! })).toEqual(page);
		expect(listIn({ outcome: "empty" })).toEqual({ commits: [], tips: null, more: false });
		expect(listIn({ outcome: "failed", message: "Slow" })).toBeNull();
		expect(historyProblem({ outcome: "not-listed", message: "Not listed" })).toBe("Not listed");
		expect(historyProblem({ outcome: "empty" })).toBeNull();
	});
});

describe("the newest page read again", () => {
	test("the first read is the page", () => {
		const page = list(50, 1);
		expect(mergeFirstPage(null, page)).toBe(page);
	});

	test("while HEAD is where it was, the list stays the same object", () => {
		const loaded = list(100, 1, false);
		expect(mergeFirstPage(loaded, list(100, 51))).toBe(loaded);
	});

	test("commits made on top go to the front, the rest stays with its more, and the next page goes on from the new tip", () => {
		const merged = mergeFirstPage(list(100, 41), list(102, 53));
		expect(merged).toEqual({ commits: run(102, 41), tips: [hash(102)], more: true });
		expect(mergeFirstPage(list(30, 1, false), list(31, 1, false))).toEqual(list(31, 1, false));
	});

	test("a rebase, an amend, or more than a page of commits takes the list's place", () => {
		for (const page of [list(500, 451), { ...list(100, 51), commits: [{ ...commit(100), hash: hash(1000) }, ...run(99, 51)], tips: [hash(1000)] }]) {
			expect(mergeFirstPage(list(100, 1), page)).toBe(page);
		}
	});

	test("a merge takes the list's place, since the commits it brought may belong between those loaded", () => {
		const merge = { ...commit(101), parents: [hash(100), hash(900)] };
		const page = { commits: [merge, ...run(100, 52)], tips: [hash(101)], more: true };
		expect(mergeFirstPage(list(100, 1), page)).toBe(page);
		const beside = { commits: [commit(101), { ...commit(900), parents: [hash(60)] }, ...run(100, 53)], tips: [hash(101)], more: true };
		expect(mergeFirstPage(list(100, 1), beside)).toBe(beside);
	});

	test("an empty history takes the list's place, and the first commits that of an empty one", () => {
		const empty: CommitList = { commits: [], tips: null, more: false };
		expect(mergeFirstPage(list(10, 1), empty)).toBe(empty);
		const first = list(1, 1, false);
		expect(mergeFirstPage(empty, first)).toBe(first);
	});
});

describe("reading the pages", () => {
	const empty: CommitHistoryResult = { outcome: "empty" };

	test("one page is read at a time, in the order asked, also after one that failed to answer", async () => {
		const asked: number[] = [];
		const waiting: { done: (answer: CommitHistoryResult) => void; fail: (error: Error) => void }[] = [];
		const read = historyReader((_tips, skip) => {
			asked.push(skip);
			return new Promise((done, fail) => waiting.push({ done, fail }));
		});
		const first = read(null, 0);
		const second = read([hash(1)], 50);
		await Bun.sleep(0);
		expect(asked).toEqual([0]);
		waiting[0]!.fail(new Error("Not connected"));
		await expect(first).rejects.toThrow("Not connected");
		while (asked.length < 2) await Bun.sleep(0);
		expect(asked).toEqual([0, 50]);
		waiting[1]!.done(empty);
		expect(await second).toEqual(empty);
	});

	test("a page another phone stopped is asked once more, and then says so", async () => {
		const answers: CommitHistoryResult[] = [{ outcome: "stopped" }, empty, { outcome: "stopped" }, { outcome: "stopped" }];
		const read = historyReader(async () => answers.shift()!);
		expect(await read(null, 0)).toEqual(empty);
		expect(await read(null, 0)).toEqual({ outcome: "failed", message: HISTORY_INTERRUPTED });
		expect(answers).toEqual([]);
	});
});

describe("what the screens say", () => {
	test("a commit's subject, author, age, short hash, and full date", () => {
		const look = commitLook({ hash: hash(255), author: "Ada\u0007", at: 0, subject: "Fix the thing" }, 3 * 24 * 60 * 60 * 1000);
		expect(look).toMatchObject({ subject: "Fix the thing", author: "Ada\uFFFD", age: "3 days ago", hash: hash(255).slice(0, 7) });
		expect(look.date).not.toBe("");
	});

	test("a commit with no message or author says so, a date past what a Date holds is unknown, and an enormous subject is cut", () => {
		const look = commitLook({ hash: hash(1), author: "", at: 9e15, subject: "" }, 0);
		expect(look).toMatchObject({ subject: NO_MESSAGE, author: UNKNOWN_AUTHOR, date: "Unknown date" });
		expect(commitLook(commit(1, "x".repeat(100_000)), 0).subject).toHaveLength(MAX_COMMIT_TEXT + 1);
	});

	test("the list loads, is empty, or has a problem, and keeps the commits it has", () => {
		const idle = { list: null, problem: null, reading: false, message: null };
		expect(historyView({ ...idle, reading: true })).toMatchObject({ loading: true, refreshing: false, empty: false });
		expect(historyView({ ...idle, list: { commits: [], tips: null, more: false } })).toMatchObject({ empty: true, loading: false });
		expect(historyView({ ...idle, list: list(3, 1), reading: true })).toMatchObject({ refreshing: true, loading: false, empty: false });
		expect(historyView({ ...idle, message: "Not listed" }).problem).toBe("Not listed");
		expect(historyView({ ...idle, problem: "Offline", message: "Not listed" }).problem).toBe("Offline");
		expect(NO_COMMITS).toBe("No commits yet");
	});

	test("a commit's files show as changes between two commits, or why they were not read", () => {
		expect(commitFilesView({ result: null, problem: null, reading: true })).toEqual({ loading: true, files: null, problem: null, more: false });
		const read = { outcome: "read" as const, message: "One", files: [{ kind: "added" as const, path: "a.ts", previousPath: null, added: 2, removed: 0 }], more: true };
		expect(commitFilesView({ result: read, problem: null, reading: false })).toEqual({ loading: false, problem: null, more: true, files: [{ area: "base", kind: "added", path: "a.ts", previousPath: null, added: 2, removed: 0, version: "" }] });
		expect(commitFilesView({ result: { outcome: "failed", message: "fatal: bad object" }, problem: null, reading: false })).toMatchObject({ problem: "fatal: bad object", files: null });
	});

	test("a file's diff is asked for with the kind the commit's list gives it, and not for a file that is not there", () => {
		const files = commitFilesView({ result: { outcome: "read", message: "", more: false, files: [{ kind: "renamed", path: "b.ts", previousPath: "a.ts", added: 0, removed: 0 }] }, problem: null, reading: false }).files;
		expect(commitFileAsked(files, { area: "base", path: "b.ts", previousPath: "a.ts" })).toEqual({ kind: "renamed", path: "b.ts", previousPath: "a.ts" });
		expect(commitFileAsked(files, { area: "base", path: "b.ts", previousPath: null })).toBeNull();
		expect(commitFileAsked(null, { area: "base", path: "b.ts", previousPath: "a.ts" })).toBeNull();
	});

	test("a read failed when it gave no answer, or an answer that is not a read", () => {
		expect(readFailed({ result: null, problem: null, reading: true })).toBe(false);
		expect(readFailed({ result: null, problem: "Offline", reading: false })).toBe(true);
		expect(readFailed({ result: { outcome: "failed" }, problem: null, reading: false })).toBe(true);
		expect(readFailed({ result: { outcome: "read" }, problem: null, reading: false })).toBe(false);
	});

	test("the list holds its place by the commit's hash, and keeps it only in memory", () => {
		expect(COMMIT_PLACES.keyOf({ getAttribute: (name: string) => name === "data-commit" ? hash(7) : null } as unknown as Element)).toBe(hash(7));
		const spot = memorySpot();
		expect(spot.get()).toBeNull();
		spot.set({ top: 40, row: hash(7), offset: -3 });
		expect(spot.get()).toEqual({ top: 40, row: hash(7), offset: -3 });
		expect(memorySpot().get()).toBeNull();
	});
});
