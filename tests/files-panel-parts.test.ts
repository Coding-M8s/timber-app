import { describe, expect, test } from "bun:test";
import { describeTreeEntry, hasTreeModifier, treeRowPlace } from "../src/mainview/components/files-panel-parts";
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
		expect(treeRowPlace({ id: "b", level: 3 }, "a")).toEqual({ tabIndex: -1, indent: { paddingInlineStart: "36px" } });
	});

	test("Alt, Ctrl, and Cmd keys are left to others", () => {
		const keys = { altKey: false, ctrlKey: false, metaKey: false };
		expect(hasTreeModifier(keys)).toBe(false);
		expect(hasTreeModifier({ ...keys, altKey: true })).toBe(true);
		expect(hasTreeModifier({ ...keys, ctrlKey: true })).toBe(true);
		expect(hasTreeModifier({ ...keys, metaKey: true })).toBe(true);
	});
});
