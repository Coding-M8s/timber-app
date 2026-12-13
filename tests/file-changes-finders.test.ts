import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileChanges } from "../src/bun/file-changes";
import type { Repository } from "../src/shared/model";
import { makeRepository } from "./support/timber";

let root: string;
let primary: string;

beforeAll(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-changes-finders-")));
	primary = makeRepository(root, "sample");
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const listed = (): Repository => ({
	path: primary, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null,
	worktrees: [{
		id: primary, path: primary, canonicalPath: primary, branch: "main", head: null, primary: true, detached: false, locked: false, prunable: false,
		pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
	}],
});

describe("the Changes reads with the last listing (issue 867)", () => {
	test("read and diff never run the listing again when the last one has the worktree", async () => {
		let fresh = 0;
		const changes = createFileChanges({ findRepository: { known: async () => listed(), fresh: async () => { fresh++; return listed(); } } });
		writeFileSync(join(primary, "tracked.txt"), "two\n");
		const read = await changes.read({ repository: primary, worktree: primary, compare: "uncommitted" });
		expect(read.outcome).toBe("read");
		const file = read.outcome === "read" ? read.files[0]! : null;
		expect(file?.path).toBe("tracked.txt");
		const diff = await changes.diff({ repository: primary, worktree: primary, compare: "uncommitted", file: { area: file!.area, path: file!.path, previousPath: file!.previousPath } });
		expect(diff.outcome).toBe("read");
		expect(fresh).toBe(0);
	});

	test("a worktree the last listing does not have is decided by reading the repository again", async () => {
		let fresh = 0;
		const changes = createFileChanges({ findRepository: { known: async () => null, fresh: async () => { fresh++; return listed(); } } });
		const read = await changes.read({ repository: primary, worktree: primary, compare: "uncommitted" });
		expect(read.outcome).toBe("read");
		expect(fresh).toBe(1);
	});
});
