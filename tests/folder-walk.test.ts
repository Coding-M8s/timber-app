import { describe, expect, test } from "bun:test";
import { type FolderContents, walkFolders } from "../src/bun/folder-walk";

/** Walk a tree given as each folder's subfolders, and say which folders were read. */
async function walk(tree: Record<string, string[] | "nested">, roots: string[], limit: number, notIgnored = async (folders: string[]): Promise<string[] | null> => folders) {
	const found = new Set(roots);
	const read: string[] = [];
	const whole = await walkFolders(roots, found, limit, {
		read: async (folder): Promise<FolderContents | null> => {
			read.push(folder);
			const subfolders = tree[folder];
			if (subfolders === undefined) return null;
			return subfolders === "nested" ? { nested: true, subfolders: ["inside"] } : { nested: false, subfolders };
		},
		notIgnored,
	});
	return { whole, found: [...found], read };
}

describe("walkFolders", () => {
	test("adds every folder below the roots, level by level", async () => {
		const { whole, found } = await walk({ a: ["x", "y"], "a/x": ["deep"], "a/y": [], "a/x/deep": [], b: [] }, ["a", "b"], 100);
		expect(whole).toBe(true);
		expect(found).toEqual(["a", "b", "a/x", "a/y", "a/x/deep"]);
	});

	test("goes no deeper once more than the limit were found, and says so by their number", async () => {
		const { whole, found, read } = await walk({ a: ["x", "y"], "a/x": ["deep"], "a/y": [] }, ["a"], 2);
		expect(whole).toBe(true);
		expect(found).toEqual(["a", "a/x", "a/y"]);
		expect(read).toEqual(["a"]);
	});

	test("does not enter an ignored folder or a nested repository", async () => {
		const { found, read } = await walk({ a: ["ignored", "repo"], "a/ignored": ["deep"], "a/repo": "nested" }, ["a"], 100, async folders => folders.filter(each => each !== "a/ignored"));
		expect(found).toEqual(["a", "a/repo"]);
		expect(read).toEqual(["a", "a/repo"]);
	});

	test("a folder that cannot be read gives nothing and stops nothing", async () => {
		const { whole, found } = await walk({ b: ["x"], "b/x": [] }, ["gone", "b"], 100);
		expect(whole).toBe(true);
		expect(found).toEqual(["gone", "b", "b/x"]);
	});

	test("answers false when Git could not say which folders it ignores", async () => {
		expect((await walk({ a: ["x"] }, ["a"], 100, async () => null)).whole).toBe(false);
	});
});
