import { describe, expect, test } from "bun:test";
import { describeOpened } from "../src/mainview/components/DiffTab";
import type { AppStore } from "../src/mainview/store/store";
import type { FileChange } from "../src/shared/file-changes";

const change = (path: string): FileChange => ({ area: "unstaged", kind: "modified", path, previousPath: null, lines: null } as unknown as FileChange);
const A = change("src/a.ts");
const B = change("src/b.ts");

/** A store with only what describeOpened reads: the changes view and the filter typed over its list. */
const storeWith = (files: readonly FileChange[] | null, filter?: string) => ({
	getState: () => ({ changes: { worktree: "w", files }, changeFilters: filter === undefined ? {} : { w: filter } }),
}) as unknown as AppStore;

describe("what a screen reader hears once a step opened a file", () => {
	test("the file and where it is among the files the list shows", () => {
		expect(describeOpened(storeWith([A, B]), B)).toBe("src/b.ts, file 2 of 2");
		expect(describeOpened(storeWith([A, B], "b.ts"), B)).toBe("src/b.ts, file 1 of 1");
	});

	test("nothing when no file opened, or no list was read", () => {
		expect(describeOpened(storeWith([A, B]), null)).toBe("");
		expect(describeOpened(storeWith(null), A)).toBe("");
		expect(describeOpened({ getState: () => ({ changes: null, changeFilters: {} }) } as unknown as AppStore, A)).toBe("");
	});
});
