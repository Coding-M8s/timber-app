import { describe, expect, test } from "bun:test";
import { COMMIT_ARGUMENTS } from "../src/shared/commit-staged";
import type { FileChangeTarget } from "../src/shared/file-changes";
import type { IndexWriteRequest } from "../src/shared/index-writes";
import { PHONE_METHODS } from "../src/shared/phone/methods";
import { readCommitParams, readIndexWriteParams, readSyncParams } from "../src/shared/phone/write-params";
import { NO_UPSTREAM, type SyncActionRequest } from "../src/shared/sync-actions";

const file: FileChangeTarget = { area: "unstaged", path: "src/a.ts", previousPath: null };
const index = { repository: "/r", worktree: "/r-feat", files: [file], shown: ["add", "--", "src/a.ts"] };
const commit = { repository: "/r", worktree: "/r-feat", message: "Fix a", shown: [...COMMIT_ARGUMENTS] };
const upstream = { remote: "origin", upstreamRef: "refs/remotes/origin/feat" };
const sync: SyncActionRequest = { action: "pull", repository: "/r", worktree: "/r-feat", target: upstream };

/** The reason a reader gives for a request it does not take. */
function reason(read: (params: unknown) => unknown, params: unknown): string {
	try {
		read(params);
	} catch (error) {
		return (error as Error).message;
	}
	throw new Error("The reader took a request it should refuse.");
}

describe("what a phone may send for a write", () => {
	test("stage and unstage take exactly the window's request", () => {
		expect(readIndexWriteParams(index)).toEqual(index);
		const renamed: IndexWriteRequest = { ...index, files: [{ area: "staged", path: "b.ts", previousPath: "a.ts" }, { area: "untracked", path: "c.ts", previousPath: null }] };
		expect(readIndexWriteParams(renamed)).toEqual(renamed);
	});

	test("stage and unstage refuse a bad shape with a reason", () => {
		const { shown: _shown, ...withoutShown } = index;
		expect(reason(readIndexWriteParams, withoutShown)).toContain("shown");
		expect(reason(readIndexWriteParams, { ...index, shown: [] })).toContain("shown");
		expect(reason(readIndexWriteParams, { ...index, shown: ["add", 1] })).toContain("shown");
		expect(reason(readIndexWriteParams, { ...index, files: [] })).toContain("files");
		expect(reason(readIndexWriteParams, { ...index, files: "a.ts" })).toContain("files");
		expect(reason(readIndexWriteParams, { ...index, files: [{ ...file, area: "base" }] })).toContain("area");
		expect(reason(readIndexWriteParams, { ...index, files: [{ ...file, area: "changed" }] })).toContain("area");
		expect(reason(readIndexWriteParams, { ...index, files: [{ ...file, path: 4 }] })).toContain("path");
		expect(reason(readIndexWriteParams, { ...index, files: [{ ...file, previousPath: undefined }] })).toContain("previousPath");
		expect(reason(readIndexWriteParams, { ...index, worktree: undefined })).toContain("worktree");
		expect(reason(readIndexWriteParams, "stage")).toContain("repository");
		expect(reason(readIndexWriteParams, null)).toContain("repository");
	});

	test("stage and unstage keep refusing the base area, which only a diff read takes", () => {
		for (const params of [index, { ...index, shown: ["restore", "--staged", "--", "src/a.ts"] }]) {
			expect(reason(readIndexWriteParams, { ...params, files: [{ ...file, area: "base" }] })).toContain("area");
			expect(reason(readIndexWriteParams, { ...params, files: [file, { ...file, area: "base" }] })).toContain("area");
		}
	});

	test("commit takes the window's request and refuses a missing message or shown", () => {
		expect(readCommitParams(commit)).toEqual(commit);
		const { shown: _shown, ...withoutShown } = commit;
		expect(reason(readCommitParams, withoutShown)).toContain("shown");
		expect(reason(readCommitParams, { ...commit, message: undefined })).toContain("message");
		expect(reason(readCommitParams, { ...commit, repository: 3 })).toContain("repository");
		expect(reason(readCommitParams, [])).toContain("repository");
	});

	test("pull and push take a target of an upstream or no upstream", () => {
		expect(readSyncParams(sync)).toEqual(sync);
		expect(readSyncParams({ ...sync, action: "push" })).toEqual({ ...sync, action: "push" });
		expect(readSyncParams({ ...sync, action: "push", target: { kind: "no-upstream" } })).toEqual({ ...sync, action: "push", target: NO_UPSTREAM });
	});

	test("pull and push refuse an unknown action and a target that is not exactly one of the two", () => {
		expect(reason(readSyncParams, { ...sync, action: "rebase" })).toContain("pull or push");
		expect(reason(readSyncParams, { ...sync, action: undefined })).toContain("pull or push");
		expect(reason(readSyncParams, { ...sync, target: undefined })).toContain("target");
		expect(reason(readSyncParams, { ...sync, target: "origin" })).toContain("target");
		expect(reason(readSyncParams, { ...sync, target: { ...upstream, force: true } })).toContain("target");
		expect(reason(readSyncParams, { ...sync, target: { kind: "no-upstream", remote: "origin" } })).toContain("upstreamRef");
		expect(reason(readSyncParams, { ...sync, target: { remote: "origin" } })).toContain("target");
		expect(reason(readSyncParams, { ...sync, target: { remote: "origin", upstreamRef: 4 } })).toContain("upstreamRef");
		expect(reason(readSyncParams, { ...sync, worktree: undefined })).toContain("worktree");
	});

	test("the allowlist's params answer ok with the value, or not ok with the reason, and its writes are marked", () => {
		expect(PHONE_METHODS.stageFiles.params(index)).toEqual({ ok: true, value: index });
		expect(PHONE_METHODS.unstageFiles.params(index)).toEqual({ ok: true, value: index });
		expect(PHONE_METHODS.commitStaged.params(commit)).toEqual({ ok: true, value: commit });
		expect(PHONE_METHODS.runSyncAction.params(sync)).toEqual({ ok: true, value: sync });
		expect(PHONE_METHODS.commitStaged.params({ ...commit, shown: [] })).toEqual({ ok: false, reason: expect.stringContaining("shown") });
		expect(PHONE_METHODS.readPullSetting.params()).toEqual({ ok: true, value: undefined });
		for (const name of ["stageFiles", "unstageFiles", "commitStaged", "runSyncAction"] as const) expect(PHONE_METHODS[name].writes).toBe(true);
		expect(PHONE_METHODS.readPullSetting.writes).toBe(false);
	});
});
