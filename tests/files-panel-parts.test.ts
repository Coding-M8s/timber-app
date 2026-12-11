import { describe, expect, test } from "bun:test";
import { cancelsOnLeave, describeTreeEntry, focusAfterRows, hasTreeModifier, newFileBoxKey, newFileBoxLabel, newFileFolder, newFileIconName, newFileSubmit, treeIndent, treeRowPlace } from "../src/mainview/components/files-panel-parts";
import { MAX_FILTERED_FILES, describeNoFilteredFiles, filesBody, filteredFileRows } from "../src/mainview/files-panel-format";
import { type WorktreeTree, treeRows } from "../src/mainview/file-tree";
import type { TreeMarks } from "../src/mainview/file-marks";
import type { FolderEntry } from "../src/shared/worktree-folders";

const entry = (path: string, more: Partial<FolderEntry> = {}): FolderEntry => ({ name: path.split("/").pop()!, path, kind: "file", ignored: false, ...more });
const MARKS: TreeMarks = { files: { "src/a.ts": "modified" }, folders: { src: 1 }, more: false };

describe("what an entry row of the file explorer says", () => {
	test("a plain file has only its path, and no mark", () => {
		expect(describeTreeEntry(entry("README.md"), MARKS, null)).toEqual({
			className: "files-tree-row", title: "README.md", description: undefined, current: undefined, mark: null,
		});
	});

	test("the file open in the File tab is current", () => {
		const look = describeTreeEntry(entry("README.md"), undefined, "README.md");
		expect(look.className).toBe("files-tree-row current");
		expect(look.current).toBe("true");
	});

	test("an ignored link says both, in its class, its title, and its description", () => {
		const look = describeTreeEntry(entry("cache", { kind: "link", ignored: true }), MARKS, null);
		expect(look.className).toBe("files-tree-row ignored");
		expect(look.title).toBe("cache, a link, ignored by Git");
		expect(look.description).toBe("Ignored");
	});

	test("a changed file and a folder above changes carry their marks, said in words too", () => {
		const file = describeTreeEntry(entry("src/a.ts"), MARKS, null);
		expect(file.mark).toEqual({ kind: "file", change: "modified" });
		expect(file.title.startsWith("src/a.ts, ")).toBe(true);
		expect(file.description).not.toBeUndefined();
		const folder = describeTreeEntry(entry("src", { kind: "folder" }), MARKS, null);
		expect(folder.mark).toEqual({ kind: "folder", count: 1 });
		expect(folder.description).not.toBeUndefined();
	});
});

describe("a tree row's place", () => {
	test("only the focused row is a tab stop, and deeper rows are indented more", () => {
		expect(treeRowPlace({ id: "a", level: 1 }, "a")).toEqual({ tabIndex: 0, indent: { paddingInlineStart: "8px" } });
		expect(treeRowPlace({ id: "b", level: 3 }, "a")).toEqual({ tabIndex: -1, indent: { paddingInlineStart: "32px" } });
		// 12 pixels a level for 5 levels, then 5, so a deep file keeps room for its name (issue 757).
		expect([1, 2, 6, 7, 9].map(treeIndent)).toEqual([8, 20, 68, 73, 83]);
	});

	test("Alt, Ctrl, and Cmd keys are left to others", () => {
		const keys = { altKey: false, ctrlKey: false, metaKey: false };
		expect(hasTreeModifier(keys)).toBe(false);
		expect(hasTreeModifier({ ...keys, altKey: true })).toBe(true);
		expect(hasTreeModifier({ ...keys, ctrlKey: true })).toBe(true);
		expect(hasTreeModifier({ ...keys, metaKey: true })).toBe(true);
	});
});

describe("filtering the files (issue 757)", () => {
	const files = [
		{ path: "README.md", ignored: false },
		{ path: "src/app/App.tsx", ignored: false },
		{ path: "src/app/app-parts.ts", ignored: false },
		{ path: "src/main.ts", ignored: false },
		{ path: "docs/apple/notes.md", ignored: false },
		{ path: "node_modules/a/APP.js", ignored: true },
	];

	test("lists the files whose name holds the text, case ignored, under their folders, folders first", () => {
		expect(filteredFileRows(files, " app ").rows.map(row => `${"  ".repeat(row.level - 1)}${row.name}${row.folder ? "/" : ""}${row.ignored ? " (ignored)" : ""}`)).toEqual([
			"node_modules/",
			"  a/",
			"    APP.js (ignored)",
			"src/",
			"  app/",
			"    app-parts.ts",
			"    App.tsx",
		]);
	});

	test("a folder's name alone does not match, and an empty filter lists nothing", () => {
		expect(filteredFileRows(files, "apple").rows).toEqual([]);
		expect(filteredFileRows(files, "  ").rows).toEqual([]);
		expect(describeNoFilteredFiles("feat/x", " apple ")).toBe('Nothing in feat/x is named like "apple".');
	});

	test(`lists at most ${MAX_FILTERED_FILES} files and says there are more`, () => {
		const many = Array.from({ length: MAX_FILTERED_FILES + 1 }, (_, index) => ({ path: `f${index}.ts`, ignored: false }));
		const { rows, more } = filteredFileRows(many, "f");
		expect(rows).toHaveLength(MAX_FILTERED_FILES);
		expect(more).toBe(true);
		expect(filteredFileRows(many.slice(1), "f").more).toBe(false);
	});
});

describe("the Files view's states (issue 757)", () => {
	const listing = (entries: FolderEntry[] | null, failure: string | null = null) => ({ listings: { "": { entries, failure, reading: false } } }) as unknown as WorktreeTree;
	const here = { name: "feat/x", pathExists: true };

	test("no worktree, a missing folder, reading, a failed read, an empty worktree, or the tree", () => {
		expect(filesBody(null, undefined)).toEqual({ kind: "no-worktree" });
		expect(filesBody({ name: "feat/x", pathExists: false }, undefined)).toEqual({ kind: "missing", text: "The folder of feat/x is missing." });
		expect(filesBody(here, undefined)).toEqual({ kind: "loading" });
		expect(filesBody(here, listing(null))).toEqual({ kind: "loading" });
		expect(filesBody(here, listing(null, "EACCES: permission denied"))).toEqual({ kind: "error", reason: "EACCES: permission denied" });
		expect(filesBody(here, listing([]))).toEqual({ kind: "empty" });
		expect(filesBody(here, listing([{ name: "a", path: "a", kind: "file", ignored: false } as FolderEntry]))).toEqual({ kind: "tree" });
	});
});

describe("where the New file box opens", () => {
	const tree: WorktreeTree = {
		repository: "/r", worktree: "/w", expanded: ["src"],
		listings: {
			"": { entries: [entry("src", { kind: "folder" }), entry("README.md"), entry("cache", { kind: "link" })], more: 0, reading: false, failure: null },
			src: { entries: [entry("src/util", { kind: "folder" }), entry("src/a.ts")], more: 0, reading: false, failure: null },
		},
	};
	const rows = treeRows(tree);

	test("in the selected folder, open or closed", () => {
		expect(newFileFolder(rows, "src", null)).toBe("src");
		expect(newFileFolder(rows, "src/util", null)).toBe("src/util");
	});

	test("in the selected file's or link's folder", () => {
		expect(newFileFolder(rows, "src/a.ts", null)).toBe("src");
		expect(newFileFolder(rows, "README.md", "src/a.ts")).toBe("");
		expect(newFileFolder(rows, "cache", null)).toBe("");
	});

	test("with nothing chosen that shows, in the folder of the file open in the File tab, even one that is closed", () => {
		expect(newFileFolder(rows, null, "src/a.ts")).toBe("src");
		expect(newFileFolder(rows, "gone/file.ts", "docs/deep/plan.md")).toBe("docs/deep");
		expect(newFileFolder(rows, null, "README.md")).toBe("");
	});

	test("in the worktree's own folder when nothing is chosen or open", () => {
		expect(newFileFolder(rows, null, null)).toBe("");
		expect(newFileFolder(rows, "gone/file.ts", null)).toBe("");
	});
});

describe("the tree's focus after its rows were drawn", () => {
	const rows = treeRows({
		repository: "/r", worktree: "/w", expanded: [],
		listings: { "": { entries: [entry("README.md"), entry("new.md")], more: 0, reading: false, failure: null } },
	});

	test("a row asked for ahead is focused once it shows, and the keyboard stays where it is", () => {
		expect(focusAfterRows(true, rows, "README.md", "new.md")).toEqual({ focus: "new.md", reached: true, follow: false });
	});

	test("until then, the kept row stays, and the keyboard follows it only when the rows changed", () => {
		expect(focusAfterRows(true, rows, "README.md", "later.md")).toEqual({ focus: "README.md", reached: false, follow: true });
		expect(focusAfterRows(false, rows, "README.md", null)).toEqual({ focus: "README.md", reached: false, follow: false });
		expect(focusAfterRows(true, [], null, null)).toEqual({ focus: null, reached: false, follow: false });
	});
});

describe("the New file box's parts", () => {
	test("Escape cancels, Enter makes the file unless one is being made, other keys type", () => {
		expect(newFileBoxKey("Escape", false)).toBe("cancel");
		expect(newFileBoxKey("Escape", true)).toBe("cancel");
		expect(newFileBoxKey("Enter", false)).toBe("submit");
		expect(newFileBoxKey("Enter", true)).toBeNull();
		expect(newFileBoxKey("ArrowDown", false)).toBeNull();
	});

	test("leaving it cancels only when it is empty and nothing is being made", () => {
		expect(cancelsOnLeave("  ", false)).toBe(true);
		expect(cancelsOnLeave("", true)).toBe(false);
		expect(cancelsOnLeave("a.md", false)).toBe(false);
	});

	test("its name says the folder, and its icon goes by the last part typed", () => {
		expect(newFileBoxLabel("")).toBe("Name of the new file");
		expect(newFileBoxLabel("docs")).toBe("Name of the new file in docs");
		expect(newFileIconName("")).toBe("");
		expect(newFileIconName(" src/util/new.ts ")).toBe("new.ts");
	});

	test("Enter makes the path in its folder, or says why not; an empty name is said as one", () => {
		expect(newFileSubmit("docs", " a/b.md ")).toEqual({ path: "docs/a/b.md" });
		expect(newFileSubmit("docs", "")).toEqual({ problem: "Type a name for the new file." });
		expect(newFileSubmit("", "a|b")).toEqual({ problem: "a|b has |, which Windows does not allow in a name." });
	});
});
