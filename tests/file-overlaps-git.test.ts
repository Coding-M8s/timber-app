import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileOverlaps } from "../src/bun/file-overlaps";
import type { Repository, SavedBase, Worktree } from "../src/shared/model";
import { windows } from "./support/runtime";
import { fingerprint, git, makeRepository } from "./support/timber";

/*
 * Which files the worktrees of a real repository both change (issue 1234):
 * committed or not, against each one's saved base, reading only.
 */

const roots: string[] = [];
afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const MAIN: SavedBase = { kind: "assigned", ref: "refs/heads/main" };

/** A repository with `a.txt` and `b.txt` on `main`, and a linked worktree with `main` as its saved base for each of `branches`. */
function repositoryWith(...branches: string[]) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-overlaps-")));
	roots.push(root);
	const primary = makeRepository(root, "sample", { "a.txt": "one\ntwo\nthree\n", "b.txt": "one\n" });
	const paths = branches.map(branch => {
		const path = join(root, branch);
		git(primary, "worktree", "add", "-b", branch, path);
		return path;
	});
	const listed = (path: string, base: SavedBase | null) => ({ path, base }) as Worktree;
	const repository = {
		path: primary, available: true, failure: null,
		worktrees: [listed(primary, { kind: "unassigned" }), ...paths.map(path => listed(path, MAIN))],
	} as Repository;
	return { root, primary, paths, repository };
}

const write = (worktree: string, file: string, text: string) => writeFileSync(join(worktree, file), text);
const commit = (worktree: string, message: string) => {
	git(worktree, "add", "-A");
	git(worktree, "commit", "-m", message);
};

function reader(repository: Repository, options: { timeoutMilliseconds?: number; git?: string } = {}) {
	const overlaps = createFileOverlaps({ findRepository: { known: async () => repository, fresh: async () => repository }, ...options });
	return (...worktrees: string[]) => overlaps.read({ repository: repository.path, worktrees });
}

const shared = (one: string, other: string, ...files: string[]) => ({ ok: true as const, overlaps: [{ worktrees: [one, other] as [string, string], files, total: files.length }], unread: [] });
const none = { ok: true as const, overlaps: [], unread: [] };

describe.skipIf(windows)("the files two worktrees of a repository both change", () => {
	test("committed in each, or committed in one and only edited in the other", async () => {
		const { paths: [one, two], repository } = repositoryWith("one", "two");
		const read = reader(repository);
		write(one!, "a.txt", "one committed\n");
		commit(one!, "Change a");
		expect(await read(one!, two!)).toEqual(none);

		write(two!, "a.txt", "two, not committed\n");
		expect(await read(one!, two!)).toEqual(shared(one!, two!, "a.txt"));

		commit(two!, "Change a too");
		expect(await read(one!, two!)).toEqual(shared(one!, two!, "a.txt"));
	});

	test("a new file Git does not track in each, staged or not", async () => {
		const { paths: [one, two], repository } = repositoryWith("one", "two");
		write(one!, "new.txt", "one\n");
		write(two!, "new.txt", "two\n");
		git(two!, "add", "new.txt");
		expect(await reader(repository)(one!, two!)).toEqual(shared(one!, two!, "new.txt"));
	});

	test("a file renamed in one and edited in the other", async () => {
		const { paths: [one, two], repository } = repositoryWith("one", "two");
		git(one!, "mv", "a.txt", "moved.txt");
		commit(one!, "Move a");
		write(two!, "a.txt", "edited\n");
		expect(await reader(repository)(one!, two!)).toEqual(shared(one!, two!, "a.txt"));
	});

	test("goes once one no longer changes the file, committed or only undone on disk", async () => {
		const { paths: [one, two], repository } = repositoryWith("one", "two");
		const read = reader(repository);
		for (const path of [one!, two!]) {
			write(path, "a.txt", "changed\n");
			commit(path, "Change a");
		}
		expect(await read(one!, two!)).toEqual(shared(one!, two!, "a.txt"));

		// Put back on disk and not committed yet: the status and the commits both still name it.
		write(two!, "a.txt", "one\ntwo\nthree\n");
		expect(await read(one!, two!)).toEqual(none);

		commit(two!, "Put a back");
		expect(await read(one!, two!)).toEqual(none);
	});

	test("a worktree with no saved base, as the primary checkout, counts what is uncommitted", async () => {
		const { primary, paths: [one], repository } = repositoryWith("one");
		const read = reader(repository);
		write(one!, "a.txt", "changed\n");
		commit(one!, "Change a");
		write(primary, "b.txt", "changed\n");
		expect(await read(primary, one!)).toEqual(none);
		write(primary, "a.txt", "changed here too\n");
		expect(await read(primary, one!)).toEqual(shared(primary, one!, "a.txt"));
	});

	test("a path Timber does not list is left out, and a repository Timber could not list is refused", async () => {
		const { root, paths: [one], repository } = repositoryWith("one");
		write(one!, "a.txt", "changed\n");
		expect(await reader(repository)(one!, one!, join(root, "elsewhere"))).toEqual(none);
		expect(await reader({ ...repository, failure: "Timber failed" })(one!)).toMatchObject({ ok: false });
	});

	test("a worktree Git cannot say about is named, and the others are compared", async () => {
		const { paths: [one, two, three], repository } = repositoryWith("one", "two", "three");
		write(one!, "a.txt", "changed\n");
		write(two!, "a.txt", "changed\n");
		rmSync(join(three!, ".git"));
		writeFileSync(join(three!, ".git"), "gitdir: /nowhere\n");
		expect(await reader(repository)(one!, two!, three!)).toEqual({ ...shared(one!, two!, "a.txt"), unread: [three!] });
	});

	test("asks the last listing, and reads again only for a worktree it does not name", async () => {
		const { paths: [one, two], repository } = repositoryWith("one", "two");
		let reads = 0;
		const before = { ...repository, worktrees: repository.worktrees.filter(worktree => worktree.path !== two) };
		const overlaps = createFileOverlaps({ findRepository: { known: async () => before, fresh: async () => (reads++, repository) } });
		await overlaps.read({ repository: repository.path, worktrees: [one!] });
		expect(reads).toBe(0);
		await overlaps.read({ repository: repository.path, worktrees: [one!, two!] });
		expect(reads).toBe(1);
	});

	test("leaves files, refs, and every index as they were, a file with new times too", async () => {
		const { primary, paths: [one, two], repository } = repositoryWith("one", "two");
		for (const path of [one!, two!]) {
			write(path, "a.txt", "changed\n");
			commit(path, "Change a");
			// Undone on disk, so every read is asked, with stale times in the index for another file.
			write(path, "a.txt", "one\ntwo\nthree\n");
			utimesSync(join(path, "b.txt"), new Date(2000, 0, 1), new Date(2000, 0, 1));
		}
		const everything = () => [primary, one!, two!].map(fingerprint).join("\n");
		const before = everything();
		expect(await reader(repository)(primary, one!, two!)).toEqual(none);
		expect(everything()).toBe(before);
	});
});
