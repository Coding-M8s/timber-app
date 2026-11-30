import { describe, expect, test } from "bun:test";
import { folderEntries, folderMissing, foldersOf } from "../src/mainview/engine/mock-worktree-files";

const present = ["README.md", "docs", "src/tax/rules.ts", "node_modules/left-pad/index.js"];
const folders = foldersOf(present, path => path === "docs");

describe("the mock worktree folders' parts", () => {
	test("a folder is one named as a folder, or one something is in", () => {
		expect([...folders].sort()).toEqual(["docs", "node_modules", "node_modules/left-pad", "src", "src/tax"]);
		expect([...foldersOf(["a.txt"], () => false)]).toEqual([]);
	});

	test("the worktree and every folder can be listed, a file or a missing path cannot", () => {
		expect(folderMissing("", folders, present)).toBeNull();
		expect(folderMissing("src/tax", folders, present)).toBeNull();
		expect(folderMissing("README.md", folders, present)).toEqual({ outcome: "missing", folder: "README.md", message: "README.md is a file, not a folder." });
		expect(folderMissing("gone", folders, present)).toEqual({ outcome: "missing", folder: "gone", message: "gone is not in this worktree. It may have been moved or deleted." });
	});

	test("a folder lists what is right in it, once each, folders marked, ignored ones marked", () => {
		expect(folderEntries("", present, folders)).toEqual([
			{ name: "README.md", path: "README.md", kind: "file", ignored: false },
			{ name: "docs", path: "docs", kind: "folder", ignored: false },
			{ name: "src", path: "src", kind: "folder", ignored: false },
			{ name: "node_modules", path: "node_modules", kind: "folder", ignored: true },
		]);
		expect(folderEntries("src", present, folders)).toEqual([{ name: "tax", path: "src/tax", kind: "folder", ignored: false }]);
		expect(folderEntries("src/tax", present, folders)).toEqual([{ name: "rules.ts", path: "src/tax/rules.ts", kind: "file", ignored: false }]);
		expect(folderEntries("docs", present, folders)).toEqual([]);
	});
});
