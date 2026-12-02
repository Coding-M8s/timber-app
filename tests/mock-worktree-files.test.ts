import { describe, expect, test } from "bun:test";
import { createMockWorktreeFiles, folderEntries, folderMissing, foldersOf } from "../src/mainview/engine/mock-worktree-files";
import { MAX_FOLDER_ENTRIES } from "../src/shared/worktree-folders";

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

describe("the mock worktree's files for quick open", () => {
	const shown = (ignored: boolean, set?: (files: ReturnType<typeof createMockWorktreeFiles>) => void) => {
		const files = createMockWorktreeFiles();
		set?.(files);
		const result = files.files("/w", [], ignored);
		return result.outcome === "listed" ? result.files.map(file => `${file.path}${file.ignored ? " (ignored)" : ""}`) : result;
	};

	test("lists every sample file, folders left out, the ignored ones only when asked and after the others", () => {
		expect(shown(false)).toEqual([".gitignore", "README.md", "badge.svg", "docs/plan.md", "docs/shot.txt", "logo.png", "report.txt", "src/long.ts", "tests/feature/login.test.ts", "tests/feature/signup.test.ts", "tests/unit/login.test.ts"]);
		expect(shown(true)).toEqual([".gitignore", "README.md", "badge.svg", "docs/plan.md", "docs/shot.txt", "logo.png", "report.txt", "src/long.ts", "tests/feature/login.test.ts", "tests/feature/signup.test.ts", "tests/unit/login.test.ts", "debug.log (ignored)", "node_modules/left-pad/index.js (ignored)"]);
	});

	test("lists a file set and leaves out one removed", () => {
		expect(shown(false, files => {
			files.set("/w", "src/new.ts", "export {};\n");
			files.set("/w", "README.md", null);
		})).toEqual([".gitignore", "badge.svg", "docs/plan.md", "docs/shot.txt", "logo.png", "report.txt", "src/long.ts", "src/new.ts", "tests/feature/login.test.ts", "tests/feature/signup.test.ts", "tests/unit/login.test.ts"]);
	});
});

describe("the mock worktree's folders past the cap", () => {
	test("list the entries Git does not ignore before the ignored ones, as the main process does", () => {
		const files = createMockWorktreeFiles();
		for (let index = 0; index < MAX_FOLDER_ENTRIES; index++) files.set("/w", `crowded/a-${index}.log`, "noise\n");
		files.set("/w", "crowded/z-kept.ts", "export {};\n");
		const result = files.list("/w", "crowded", [], true);
		expect(result.outcome).toBe("listed");
		if (result.outcome !== "listed") return;
		expect(result.entries).toHaveLength(MAX_FOLDER_ENTRIES);
		expect(result.more).toBe(1);
		expect(result.entries[0]).toMatchObject({ name: "z-kept.ts", ignored: false });
		expect(result.entries.slice(1).every(entry => entry.ignored)).toBe(true);
	});
});
