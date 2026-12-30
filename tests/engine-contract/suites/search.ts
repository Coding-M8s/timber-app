import { describe, expect, test } from "bun:test";
import { CHANGED_SINCE } from "../../../src/shared/worktree-text-replace";
import { type EngineFactory, onScene } from "../engines";

/** The side panel's Search view: `searchWorktreeText` with `each`, then `replaceWorktreeText` of what it listed. */
export function searchSuite(engineName: string, factory: EngineFactory): void {
	describe(`${engineName}: search and replace`, () => {
		const { scene, engine, readOnly, edit } = onScene(factory);

		const search = async (query: string) => {
			const { primary, linked } = scene();
			const result = await readOnly(() => engine().searchWorktreeText({ repository: primary, worktree: linked, query, matchCase: false, each: true }));
			if (result.outcome !== "found") throw new Error(JSON.stringify(result));
			return result;
		};
		const replace = (query: string, replacement: string, found: Awaited<ReturnType<typeof search>>) => {
			const { primary, linked } = scene();
			const files = [...new Set(found.matches.map(match => match.path))].map(path => ({
				path,
				version: (found.files![path] as { version: string }).version,
				matches: found.matches.filter(match => match.path === path).map(({ line, column }) => ({ line, column })),
			}));
			return engine().replaceWorktreeText({ repository: primary, worktree: linked, query, replacement, matchCase: false, wholeWord: false, files });
		};

		test("replaceWorktreeText replaces the matches a search listed", async () => {
			await edit(scene().linked, "new.txt", "one two one\n");
			const found = await search("ONE");
			expect(found.matches.map(match => `${match.path}:${match.line}:${match.column}`)).toEqual(["new.txt:1:1", "new.txt:1:9"]);
			expect(await replace("ONE", "1", found)).toEqual({ outcome: "replaced", files: [{ path: "new.txt", count: 2 }], skipped: [] });
			expect((await search("1 two 1")).matches).toHaveLength(1);
		});

		test("a file changed since the search is skipped and named", async () => {
			await edit(scene().linked, "new.txt", "three\n");
			const found = await search("three");
			await edit(scene().linked, "new.txt", "three\nfour\n");
			expect(await replace("three", "3", found)).toEqual({ outcome: "replaced", files: [], skipped: [{ path: "new.txt", reason: CHANGED_SINCE }] });
			expect((await search("three")).matches).toHaveLength(1);
		});
	});
}
