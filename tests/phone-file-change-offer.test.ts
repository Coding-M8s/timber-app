import { describe, expect, test } from "bun:test";
import type { ChangeKind, FileChange, FileChangesResult } from "../src/shared/file-changes";
import { type ChangeList, NOTHING_READ, afterBase, afterUncommitted, baseAsked, listOf, needsBase, offerFor } from "../src/phone/file-change-offer";
import { firstEntry } from "../src/mainview/changes-format";

const change = (path: string, area: FileChange["area"] = "unstaged", kind: ChangeKind = "modified"): FileChange => ({ area, kind, path, previousPath: null, added: 1, removed: 0, version: "v" });
const list = (compare: "uncommitted" | "base", ...files: FileChange[]): ChangeList => ({ request: { repository: "/r", worktree: "/w", compare }, files });

describe("the Diff button's offer", () => {
	test("a file in the uncommitted list is offered from it, as that list names it", () => {
		const uncommitted = list("uncommitted", change("a.ts"));
		expect(offerFor(uncommitted, null, "a.ts")).toEqual({ list: uncommitted, target: { area: "unstaged", path: "a.ts", previousPath: null } });
	});

	test("a file only since the base is offered from the base list", () => {
		const base = list("base", change("b.ts", "base"));
		expect(offerFor(list("uncommitted"), base, "b.ts")?.list).toBe(base);
		expect(offerFor(list("uncommitted"), null, "b.ts")).toBeNull();
	});

	test("with several entries the first in the list's order, staged before unstaged", () => {
		const uncommitted = list("uncommitted", change("a.ts", "unstaged"), change("a.ts", "staged"));
		expect(offerFor(uncommitted, null, "a.ts")?.target.area).toBe("staged");
		expect(firstEntry(uncommitted.files, "a.ts")?.area).toBe("staged");
	});

	test("a deleted file has no button, and is not looked for in the other list", () => {
		const uncommitted = list("uncommitted", change("gone.ts", "unstaged", "deleted"));
		expect(offerFor(uncommitted, list("base", change("gone.ts", "base")), "gone.ts")).toBeNull();
	});

	test("a file with staged and unstaged changes is offered its staged entry only", () => {
		const uncommitted = list("uncommitted", change("a.ts", "unstaged"), change("a.ts", "staged"));
		expect(offerFor(uncommitted, null, "a.ts")?.target).toEqual({ area: "staged", path: "a.ts", previousPath: null });
	});

	test("an unchanged file has none", () => {
		expect(offerFor(list("uncommitted", change("a.ts")), list("base", change("b.ts", "base")), "c.ts")).toBeNull();
		expect(offerFor(null, null, "a.ts")).toBeNull();
	});

	test("the base is read only once the uncommitted list is read without the file", () => {
		expect(needsBase(null, "a.ts")).toBe(false);
		expect(needsBase(list("uncommitted", change("a.ts")), "a.ts")).toBe(false);
		expect(needsBase(list("uncommitted", change("a.ts")), "b.ts")).toBe(true);
	});
});

describe("a list from an answer", () => {
	const request = { repository: "/r", worktree: "/w", compare: "base" as const };
	test("only a read is a list, named for the comparison it answered", () => {
		expect(listOf(request, null)).toBeNull();
		expect(listOf(request, { outcome: "failed", message: "no" })).toBeNull();
		const answer: FileChangesResult = { outcome: "read", files: [change("a.ts")], more: false, compared: "uncommitted", base: { usable: false, reason: "none" } as never, hasCommit: true, operation: null, detached: false };
		expect(listOf(request, answer)?.request.compare).toBe("uncommitted");
	});
});

describe("the lists while they are read again", () => {
	const earlierBase = list("base", change("b.ts", "base"));
	const settledBefore = afterBase(afterUncommitted(NOTHING_READ, list("uncommitted")), earlierBase);

	test("the first answers fill the lists", () => {
		const first = afterUncommitted(NOTHING_READ, list("uncommitted", change("a.ts")));
		expect(first.answered).toEqual({ uncommitted: true, base: false });
		expect(first.base).toBeNull();
		expect(afterBase(first, earlierBase)).toMatchObject({ base: earlierBase, answered: { uncommitted: true, base: true } });
	});

	test("a new uncommitted list keeps the earlier base, so a file only since the base keeps its offer", () => {
		const again = afterUncommitted(settledBefore, list("uncommitted"));
		expect(again.base).toBe(earlierBase);
		expect(offerFor(again.uncommitted, again.base, "b.ts")?.list).toBe(earlierBase);
	});

	test("asking for the base again makes it unanswered until the new read answers, and the earlier base stays meanwhile", () => {
		const asked = baseAsked(settledBefore);
		expect(asked.answered).toEqual({ uncommitted: true, base: false });
		expect(asked.base).toBe(earlierBase);
		expect(baseAsked(asked)).toBe(asked);
		const newer = list("base", change("c.ts", "base"));
		expect(afterBase(asked, newer)).toMatchObject({ base: newer, answered: { uncommitted: true, base: true } });
	});

	test("the base answering before the uncommitted list of the same ask leaves it answered", () => {
		// A re-read: the base was asked for the new file at once, from the earlier uncommitted list, and answered first.
		const newer = list("base", change("c.ts", "base"));
		const baseFirst = afterBase(baseAsked(settledBefore), newer);
		const both = afterUncommitted(baseFirst, list("uncommitted"));
		expect(both.answered).toEqual({ uncommitted: true, base: true });
		expect(both.base).toBe(newer);
	});

	test("an unusable base answer replaces the earlier base with none", () => {
		expect(afterBase(settledBefore, list("uncommitted")).base).toBeNull();
	});

	test("a read that fails keeps the lists read before and only marks itself answered", () => {
		expect(afterUncommitted(settledBefore, null)).toEqual({ ...settledBefore, answered: { uncommitted: true, base: true } });
		const asked = baseAsked(afterUncommitted(settledBefore, list("uncommitted")));
		expect(afterBase(asked, null)).toEqual({ ...asked, answered: { uncommitted: true, base: true } });
		expect(afterBase(asked, null).base).toBe(earlierBase);
	});
});
