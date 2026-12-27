import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listedIn } from "../src/bun/listed-worktree";
import type { Repository, Worktree } from "../src/shared/model";

const root = mkdtempSync(join(tmpdir(), "listed-worktree-split-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const there = { path: root } as Worktree;
const gone = { path: join(root, "gone") } as Worktree;
const repository = (overrides: Partial<Repository> = {}) => ({ available: true, failure: null, worktrees: [there, gone], ...overrides }) as Repository;

describe("listedIn", () => {
	test("the listed worktree whose folder is there", () => {
		expect(listedIn(repository(), "/repo", root, "Nothing ran.", false)).toEqual({ ok: true, worktree: there });
	});

	test("a missing folder is enough with listedOnly", () => {
		expect(listedIn(repository(), "/repo", gone.path, "Nothing ran.", true)).toEqual({ ok: true, worktree: gone });
		expect(listedIn(repository(), "/repo", gone.path, "Nothing ran.", false)).toEqual({ ok: false, message: `The folder ${gone.path} is missing. Nothing ran.`, unread: true });
	});

	test("refusals, with the consequence", () => {
		expect(listedIn(null, "/repo", root, "Nothing ran.", false)).toEqual({ ok: false, message: "/repo is not a repository in this app's list. Nothing ran." });
		expect(listedIn(repository({ available: false }), "/repo", root, "Nothing ran.", false)).toEqual({ ok: false, message: "Git cannot read the repository at /repo. Nothing ran.", unread: true });
		expect(listedIn(repository({ failure: "boom" }), "/repo", root, "Nothing ran.", false)).toEqual({ ok: false, message: "Timber could not list the worktrees of /repo, so nothing ran: boom", unread: true });
		expect(listedIn(repository(), "/repo", "/elsewhere", "Nothing ran.", false)).toEqual({ ok: false, message: "Timber lists no worktree at /elsewhere in /repo. Nothing ran. Refresh the list." });
	});
});
