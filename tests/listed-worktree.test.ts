import { describe, expect, test } from "bun:test";
import { listedIn } from "../src/shared/listed-worktree";
import type { Repository, Worktree } from "../src/shared/model";

const there = { path: "/repo" } as Worktree;
const gone = { path: "/repo-gone" } as Worktree;
const repository = (overrides: Partial<Repository> = {}) => ({ available: true, failure: null, worktrees: [there, gone], ...overrides }) as Repository;
const folderThere = (worktree: Worktree) => worktree !== gone;
const ask = (listed: Repository | null, path = there.path) => listedIn(listed, "/repo", path, "Nothing ran.", folderThere);

describe("listedIn", () => {
	test("the listed worktree whose folder is there", () => {
		expect(ask(repository())).toEqual({ ok: true, worktree: there });
	});

	test("a missing folder", () => {
		expect(ask(repository(), gone.path)).toEqual({ ok: false, message: "The folder /repo-gone is missing. Nothing ran.", unread: true });
	});

	test("refusals, with the consequence", () => {
		expect(ask(null)).toEqual({ ok: false, message: "/repo is not a repository in this app's list. Nothing ran." });
		expect(ask(repository({ available: false }))).toEqual({ ok: false, message: "Git cannot read the repository at /repo. Nothing ran.", unread: true });
		expect(ask(repository({ failure: "boom" }))).toEqual({ ok: false, message: "Timber could not list the worktrees of /repo, so nothing ran: boom", unread: true });
		expect(ask(repository(), "/elsewhere")).toEqual({ ok: false, message: "Timber lists no worktree at /elsewhere in /repo. Nothing ran. Refresh the list." });
	});
});
