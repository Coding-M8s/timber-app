import { describe, expect, test } from "bun:test";
import { BEING_REMOVED_REASON, DONE_PRIMARY_NOTE } from "../src/mainview/done-format";
import { REBASE_FOLDER_MISSING } from "../src/mainview/rebase-format";
import { PULLING_REASON, type SyncMenuEntry } from "../src/mainview/sync-action-format";
import { doneReason, pullReason, rebaseReason } from "../src/mainview/workspace-actions-format";
import type { Worktree } from "../src/shared/model";

const worktree = (extra: Partial<Worktree>) => ({ primary: false, pathExists: true, ...extra }) as Worktree;
const pull = (busy: boolean): SyncMenuEntry => ({ action: "pull", label: "Pull", title: "Pull it", opensDialog: true, busyReason: busy ? PULLING_REASON : null, command: null });

describe("why a More menu entry is off", () => {
	test("Done is off for a primary checkout first, then while the worktree is removed", () => {
		expect(doneReason(worktree({ primary: true }), true)).toBe(DONE_PRIMARY_NOTE);
		expect(doneReason(worktree({}), true)).toBe(BEING_REMOVED_REASON);
		expect(doneReason(worktree({}), false)).toBeNull();
	});

	test("Pull is off while the worktree is removed, then while it pulls", () => {
		expect(pullReason(pull(true), true)).toBe(BEING_REMOVED_REASON);
		expect(pullReason(pull(true), false)).toBe(PULLING_REASON);
		expect(pullReason(pull(false), false)).toBeNull();
	});

	test("Rebase is off while the worktree is removed, then while its folder is missing", () => {
		expect(rebaseReason(worktree({ pathExists: false }), true)).toBe(BEING_REMOVED_REASON);
		expect(rebaseReason(worktree({ pathExists: false }), false)).toBe(REBASE_FOLDER_MISSING);
		expect(rebaseReason(worktree({}), false)).toBeNull();
	});
});
