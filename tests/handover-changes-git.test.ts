import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHandoverChanges } from "../src/bun/handover-changes";
import type { Worktree } from "../src/shared/model";
import { windows } from "./support/runtime";
import { fingerprint, git, makeRepository } from "./support/timber";

/* What a handover names of the work in a real worktree (issue 1247), reading only. */

const roots: string[] = [];
afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function worktreeWithWork() {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-handover-")));
	roots.push(root);
	const primary = makeRepository(root, "sample", { "a.txt": "one\n" });
	const path = join(root, "work");
	git(primary, "worktree", "add", "-b", "work", path);
	writeFileSync(join(path, "b.txt"), "two\n");
	git(path, "add", "-A");
	git(path, "commit", "-m", "Add b");
	writeFileSync(join(path, "a.txt"), "changed\n");
	writeFileSync(join(path, "new.txt"), "new\n");
	return { primary, path, listed: { path, base: { kind: "assigned", ref: "refs/heads/main" } } as Worktree };
}

describe.skipIf(windows)("the work a handover names", () => {
	test("the commits since the saved base, their files, and what is not committed, with nothing changed", async () => {
		const { primary, path, listed } = worktreeWithWork();
		const before = fingerprint(path);
		const changes = await createHandoverChanges()(primary, listed);
		expect(changes.commits.map(line => line.replace(/^\w+ /, ""))).toEqual(["Add b"]);
		expect(changes.committed).toEqual(["b.txt"]);
		expect([...changes.uncommitted].sort()).toEqual(["a.txt", "new.txt"]);
		expect(fingerprint(path)).toEqual(before);
	});

	test("with no saved base only what is not committed is named, and a base Git cannot find says so", async () => {
		const { primary, listed } = worktreeWithWork();
		expect(await createHandoverChanges()(primary, { ...listed, base: null })).toMatchObject({ commits: [], committed: [] });
		const gone = await createHandoverChanges()(primary, { ...listed, base: { kind: "assigned", ref: "refs/heads/gone" } });
		expect(gone.commits).toEqual(["Git could not say. Look with git."]);
	});
});
