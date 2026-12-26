import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createGitRunner } from "../src/bun/fetch-git";
import { createMergeBaseWriter } from "../src/bun/merge-base";

/** `gh-merge-base` in a real repository's config (issue 1241). */

const folders: string[] = [];
afterAll(async () => {
	for (const folder of folders) await rm(folder, { recursive: true, force: true });
});

describe("gh's merge base of a branch", () => {
	test("is set where unset, replaced only where it is the value named, and unset", async () => {
		const repository = await mkdtemp(join(tmpdir(), "merge-base-"));
		folders.push(repository);
		const run = createGitRunner();
		const git = async (...args: string[]) => (await run(args, { network: false, cwd: repository })).stdout.trim();
		await git("init", "-q");
		const write = createMergeBaseWriter(run);
		const read = () => git("config", "--get", "branch.feat/a.b.gh-merge-base");
		expect(await write(repository, "feat/a.b", "GH-12", null)).toBe(true);
		expect(await read()).toBe("GH-12");
		// Asked again, as two listings may.
		expect(await write(repository, "feat/a.b", "GH-12", null)).toBe(true);
		expect(await write(repository, "feat/a.b", "main", "other")).toBe(false);
		expect(await read()).toBe("GH-12");
		expect(await write(repository, "feat/a.b", "main", "GH-12")).toBe(true);
		expect(await read()).toBe("main");
		expect(await write(repository, "feat/a.b", null, "main")).toBe(true);
		expect(await read()).toBe("");
		expect(await git("for-each-ref")).toBe("");
	});

	test("a folder that is no repository throws Git's words", async () => {
		const folder = await mkdtemp(join(tmpdir(), "merge-base-none-"));
		folders.push(folder);
		await expect(createMergeBaseWriter(createGitRunner("git", { ...process.env, GIT_CEILING_DIRECTORIES: tmpdir() }))(folder, "a", "b", null)).rejects.toThrow();
	});
});
