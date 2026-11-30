import { describe, expect, test } from "bun:test";
import { describeWorktreeRow, rowItemClass, rowKeyShortcuts, rowRemoving, rowShowsFlags, withRowDefaults } from "../src/mainview/components/WorktreeRow";
import { MOVE_WORKTREE_SHORTCUTS } from "../src/mainview/repository-drag";
import type { RemovalStatus } from "../src/mainview/store/state";
import { ASKING_SYNC } from "../src/mainview/sync-action-format";
import { WORKTREE_MENU_SHORTCUTS } from "../src/mainview/worktree-menu-format";
import type { Worktree } from "../src/shared/model";
import { DEFAULT_TAGS } from "../src/shared/worktree-tags";

const worktree: Worktree = {
	id: "/work/app/.git\0verified\0/work/app-worktrees/feat-x",
	path: "/work/app-worktrees/feat-x",
	canonicalPath: "/work/app-worktrees/feat-x",
	branch: "feat/x",
	head: "1234567890abcdef1234567890abcdef12345678",
	primary: false,
	detached: false,
	locked: false,
	prunable: false,
	pathExists: true,
	changes: { kind: "known", modified: [], untracked: [] },
	base: null,
	issue: null,
	sync: { kind: "tracking", upstream: "origin/feat/x", ahead: 0, behind: 3, remote: "origin", upstreamRef: "refs/remotes/origin/feat/x" },
	baseCounts: null,
};
const FAILED: RemovalStatus = { kind: "failed", failure: { command: null, diagnostic: "No.", output: null } as never, gone: false };

describe("a worktree row's props", () => {
	test("those left out take their defaults, and those given stay", () => {
		const resolved = withRowDefaults({ worktree, selected: false, onSelect: () => {} });
		expect(resolved).toMatchObject({ pullRequest: null, removal: null, sessions: [], seen: {}, portClash: null, bot: null, movable: false });
		expect(resolved.tag).toBe(DEFAULT_TAGS[0]!);
		expect(resolved.syncOptions).toBe(ASKING_SYNC);
		const given = withRowDefaults({ worktree, selected: true, onSelect: () => {}, movable: true, bot: "pr", portClash: "Port 3000 is shared." });
		expect(given).toMatchObject({ movable: true, bot: "pr", portClash: "Port 3000 is shared." });
	});
});

describe("what a worktree row says", () => {
	test("a removal that runs or waits stops sync actions; one that failed does not", () => {
		expect(rowRemoving({ kind: "running" })).toBe(true);
		expect(rowRemoving({ kind: "waiting" })).toBe(true);
		expect(rowRemoving(FAILED)).toBe(false);
		expect(rowRemoving(null)).toBe(false);
	});

	test("the item's classes follow the row's state", () => {
		expect(rowItemClass(false, false, null, null, false)).toBe("row-item");
		expect(rowItemClass(true, true, FAILED, { kind: "merged" } as never, true)).toBe("row-item selected with-sync removal-failed merged with-actions");
	});

	test("the row's keys are moving and the menu, each only when it has them", () => {
		expect(rowKeyShortcuts(false, false)).toBeUndefined();
		expect(rowKeyShortcuts(true, false)).toBe(MOVE_WORKTREE_SHORTCUTS);
		expect(rowKeyShortcuts(false, true)).toBe(WORKTREE_MENU_SHORTCUTS);
		expect(rowKeyShortcuts(true, true)).toBe(`${MOVE_WORKTREE_SHORTCUTS} ${WORKTREE_MENU_SHORTCUTS}`);
	});

	test("the second line has flags with markers, a port clash, or a bot", () => {
		expect(rowShowsFlags(0, null, null)).toBe(false);
		expect(rowShowsFlags(1, null, null)).toBe(true);
		expect(rowShowsFlags(0, "Port 3000 is shared.", null)).toBe(true);
		expect(rowShowsFlags(0, null, "pr")).toBe(true);
	});

	test("sync controls show only with a sync action and no removal running", () => {
		const base = { worktree, selected: false, onSelect: () => {} };
		expect(describeWorktreeRow(withRowDefaults(base)).syncControls).toEqual([]);
		const pull = describeWorktreeRow(withRowDefaults({ ...base, onSyncAction: () => {} }));
		expect(pull.syncControls.map(control => control.action)).toEqual(["pull"]);
		expect([...pull.replaced]).toEqual(["behind"]);
		expect(describeWorktreeRow(withRowDefaults({ ...base, onSyncAction: () => {}, removal: { kind: "running" } })).syncControls).toEqual([]);
	});

	test("the name is the label when given, and the title says when the row can be moved", () => {
		const base = { worktree, selected: false, onSelect: () => {} };
		const plain = describeWorktreeRow(withRowDefaults(base));
		expect(plain.name).toBe("feat/x");
		expect(describeWorktreeRow(withRowDefaults({ ...base, label: "Attempt 1" })).name).toBe("Attempt 1");
		expect(describeWorktreeRow(withRowDefaults({ ...base, movable: true })).titleText.length).toBeGreaterThan(plain.titleText.length);
		expect(plain.itemClass).toBe("row-item");
	});
});
