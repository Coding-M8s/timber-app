import { describe, expect, test } from "bun:test";
import { type WorktreeTree, treeRows } from "../src/mainview/file-tree";
import { folderInSight } from "../src/phone/files-place";
import type { FolderEntry } from "../src/shared/worktree-folders";

const folder = (path: string): FolderEntry => ({ name: path.slice(path.lastIndexOf("/") + 1), path, kind: "folder", ignored: false });
const file = (path: string): FolderEntry => ({ ...folder(path), kind: "file" });
const listing = (...entries: FolderEntry[]) => ({ entries, more: 0, reading: false, failure: null });

/**
 * rows, at 10 high, with their indexes:
 * 0 .github/  1 docs/  2 docs/api/  3 docs/api/a.md  4 docs/api/b.md  5 docs/guide.md  6 src/  7 src/main.ts  8 README.md
 */
const tree: WorktreeTree = {
	repository: "/r", worktree: "/w", expanded: ["docs", "docs/api", "src"],
	listings: {
		"": listing(folder(".github"), folder("docs"), folder("src"), file("README.md")),
		docs: listing(folder("docs/api"), file("docs/guide.md")),
		"docs/api": listing(file("docs/api/a.md"), file("docs/api/b.md")),
		src: listing(file("src/main.ts")),
	},
};
const rows = treeRows(tree);
const H = 10;

describe("the folder in sight", () => {
	test("the rows are the ones the test counts", () => {
		expect(rows.map(row => row.id)).toEqual([".github", "docs", "docs/api", "docs/api/a.md", "docs/api/b.md", "docs/guide.md", "src", "src/main.ts", "README.md"]);
	});

	test("a file at the top names the folder it is in, and a first-level file names the worktree's own", () => {
		expect(folderInSight(rows, 3 * H, 30, H, null)).toBe("docs/api");
		expect(folderInSight(rows, 5 * H, 30, H, null)).toBe("docs");
		expect(folderInSight(rows, 8 * H, 30, H, null)).toBe("");
	});

	test("an open folder's own row counts as that folder, a closed one's as the folder it is in", () => {
		expect(folderInSight(rows, 1 * H, 30, H, null)).toBe("docs");
		expect(folderInSight(rows, 2 * H, 30, H, null)).toBe("docs/api");
		expect(folderInSight(rows, 0, 30, H, null)).toBe("");
	});

	test("a row partly scrolled off still counts as the top", () => {
		expect(folderInSight(rows, 3 * H + 9, 30, H, null)).toBe("docs/api");
		expect(folderInSight(rows, 5 * H - 1, 30, H, null)).toBe("docs/api");
	});

	test("the folder opened last is named while its own row or a row under it is in the view", () => {
		// The view is rows 6 and 7 only: docs and what is under it end just above, so the top row names its own folder.
		expect(folderInSight(rows, 6 * H, 20, H, "docs")).toBe("src");
		expect(folderInSight(rows, 6 * H, 20, H, "src")).toBe("src");
		// Rows 4 to 6: row 4 and 5 are under docs, so docs is named although the top row is in docs/api.
		expect(folderInSight(rows, 4 * H, 30, H, "docs")).toBe("docs");
		// Only its last row is in view, but still inside it.
		expect(folderInSight(rows, 5 * H, 10, H, "docs")).toBe("docs");
	});

	test("the folder opened last is not named once it is out of the view, closed, or not a folder of the rows", () => {
		expect(folderInSight(rows, 7 * H, 20, H, "docs")).toBe("src");
		expect(folderInSight(rows, 0, 10, H, "docs/api")).toBe("");
		expect(folderInSight(rows, 3 * H, 20, H, ".github")).toBe("docs/api");
		expect(folderInSight(rows, 3 * H, 20, H, "gone")).toBe("docs/api");
		const closed = treeRows({ ...tree, expanded: [] });
		expect(folderInSight(closed, 0, 40, H, "docs")).toBe("");
	});

	test("a view past the end, a negative top, and no rows are safe", () => {
		expect(folderInSight(rows, 1000, 50, H, null)).toBe("");
		expect(folderInSight(rows, -30, 30, H, null)).toBe("");
		expect(folderInSight([], 0, 50, H, "docs")).toBe("");
		expect(folderInSight(rows, 0, 50, 0, null)).toBe("");
	});

	test("a note row is in the folder it is under", () => {
		const reading = treeRows({ ...tree, expanded: ["docs"], listings: { ...tree.listings, docs: { entries: null, more: 0, reading: true, failure: null } } });
		expect(reading.map(row => row.id)).toContain("reading:docs");
		const at = reading.findIndex(row => row.id === "reading:docs");
		expect(folderInSight(reading, at * H, 20, H, null)).toBe("docs");
	});
});
