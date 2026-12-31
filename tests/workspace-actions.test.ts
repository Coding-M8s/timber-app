import { describe, expect, test } from "bun:test";
import { BEING_REMOVED_REASON, DONE_CONTROL_TITLE, DONE_PRIMARY_NOTE } from "../src/mainview/done-format";
import { REBASE_CONTROL_TITLE, REBASE_FOLDER_MISSING } from "../src/mainview/rebase-format";
import {
	describeWorkspaceMenu, describeWorkspaceMore, workspaceKindLabel, workspaceMenuChoice, workspaceMenuItems, workspaceMoreKeyOpens,
} from "../src/mainview/workspace-actions-format";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { PULLING_REASON, pullInsteadOfRebase } from "../src/mainview/sync-action-format";
import type { Worktree } from "../src/shared/model";
import { COPY_PATH_LABEL, FOLDER_MISSING_FOR_FILE_MANAGER, FOLDER_MISSING_FOR_PATH, folderMenuEntries } from "../src/mainview/folder-actions-format";
import { FOLDER_MISSING_FOR_SESSION } from "../src/mainview/folder-actions-format";
import { windowFileManager } from "../src/mainview/platform";

const TIMBER = "/work/timber";
const worktrees = sampleRepositories.flatMap(repository => repository.worktrees);
const primary = worktrees.find(worktree => worktree.primary)!;
const linked = worktrees.find(worktree => !worktree.primary && worktree.pathExists)!;
const missing: Worktree = { ...linked, pathExists: false };
const timber = sampleRepositories[0]!;
const asking = { pullAsks: true, pulling: false, pushAsks: true, pushing: false };
/** The folder's entries, between Rebase or Pull and Start workflow (issue 336). */
const folder = (worktree: Worktree, removing = false) => folderMenuEntries(worktree, removing, windowFileManager());
const done = <T>(items: readonly T[]) => items[items.length - 1];

describe("the workspace header's More menu", () => {
	test("a linked worktree offers Rebase, the folder's entries, Start workflow, and Done, Rebase and Done with today's tooltip as their description", () => {
		expect(workspaceMenuItems(linked)).toEqual([
			{ id: "rebase", label: "Rebase…", disabled: false, note: null, description: REBASE_CONTROL_TITLE },
			...folder(linked),
			{ id: "start-workflow", label: "Start workflow…", disabled: false, note: null, description: `Opens Start workflow for ${linked.branch}, which shows the commands before they run.` },
			{ id: "done", label: "Done…", disabled: false, note: null, description: DONE_CONTROL_TITLE },
		]);
	});

	test("a primary checkout's Done is off and says it is never removed", () => {
		const items = workspaceMenuItems(primary);
		expect(items[0]!.disabled).toBe(false);
		expect(done(items)).toEqual({ id: "done", label: "Done…", disabled: true, note: DONE_PRIMARY_NOTE, description: null });
	});

	test("a missing folder turns Rebase and the folder's entries off with their reasons, and leaves Done on", () => {
		const items = workspaceMenuItems(missing);
		expect(items[0]).toEqual({ id: "rebase", label: "Rebase…", disabled: true, note: REBASE_FOLDER_MISSING, description: null });
		expect(items.slice(1, 4).map(item => [item.id, item.disabled, item.note, item.description])).toEqual([
			["copy-path", true, FOLDER_MISSING_FOR_PATH, null],
			["show-in-file-manager", true, FOLDER_MISSING_FOR_FILE_MANAGER, null],
			["open-terminal", true, FOLDER_MISSING_FOR_SESSION, null],
		]);
		expect(done(items)!.disabled).toBe(false);
	});

	test("while Timber removes the worktree, all but Copy path are off and say so", () => {
		const items = workspaceMenuItems(linked, true);
		expect(items.find(item => item.id === "copy-path")).toMatchObject({ label: COPY_PATH_LABEL, disabled: false, note: null });
		for (const item of items.filter(item => item.id !== "copy-path")) {
			expect(item.disabled).toBe(true);
			expect(item.note).toBe(BEING_REMOVED_REASON);
		}
	});

	test("choosing opens the dialog that shows the command, and a disabled entry opens nothing", () => {
		expect(workspaceMenuChoice(TIMBER, linked, "rebase")).toEqual({ kind: "rebase-worktree", repository: TIMBER, worktree: linked.id });
		expect(workspaceMenuChoice(TIMBER, linked, "done")).toEqual({ kind: "done-worktree", repository: TIMBER, worktree: linked.id });
		expect(workspaceMenuChoice(TIMBER, primary, "done")).toBeNull();
		expect(workspaceMenuChoice(TIMBER, linked, "start-workflow")).toEqual({ kind: "start-workflow", repository: TIMBER, worktree: linked.id });
		expect(workspaceMenuChoice(TIMBER, missing, "start-workflow")).toBeNull();
		expect(workspaceMenuChoice(TIMBER, missing, "rebase")).toBeNull();
		expect(workspaceMenuChoice(TIMBER, linked, "rebase", true)).toBeNull();
	});

	test("the folder's entries open no dialog: they act at once", () => {
		for (const id of ["copy-path", "show-in-file-manager", "open-terminal"] as const) expect(workspaceMenuChoice(TIMBER, linked, id)).toBeNull();
	});

	test("the primary checkout whose base is its upstream offers Pull in place of Rebase, which opens the row's Pull", () => {
		const pull = pullInsteadOfRebase(timber, primary, asking);
		expect(pull).not.toBeNull();
		const items = workspaceMenuItems(primary, false, pull);
		expect(items[0]).toEqual({ id: "pull", label: "Pull…", disabled: false, note: null, description: pull!.title });
		expect(done(items)!.id).toBe("done");
		expect(workspaceMenuItems(primary, false, pull).some(item => item.id === "rebase")).toBe(false);
		expect(workspaceMenuChoice(TIMBER, primary, "pull", false, pull)).toEqual({ kind: "sync-action", action: "pull", repository: TIMBER, worktree: primary.id });
		// Without the Pull it was drawn with, the entry is not there to choose.
		expect(workspaceMenuChoice(TIMBER, primary, "pull")).toBeNull();
	});

	test("Pull is plain \"Pull\" when the Pull setting skips the dialog, and is off while it runs or Timber removes the worktree", () => {
		const skipping = pullInsteadOfRebase(timber, primary, { pullAsks: false, pulling: false, pushAsks: true, pushing: false })!;
		expect(workspaceMenuItems(primary, false, skipping)[0]!.label).toBe("Pull");
		const running = pullInsteadOfRebase(timber, primary, { pullAsks: false, pulling: true, pushAsks: true, pushing: false })!;
		expect(workspaceMenuItems(primary, false, running)[0]).toMatchObject({ id: "pull", disabled: true, note: PULLING_REASON, description: null });
		expect(workspaceMenuChoice(TIMBER, primary, "pull", false, running)).toBeNull();
		expect(workspaceMenuItems(primary, true, skipping)[0]).toMatchObject({ disabled: true, note: BEING_REMOVED_REASON });
	});

	test("a primary checkout whose saved base is its upstream offers Pull; one on a feature branch with another base keeps Rebase", () => {
		const saved: Worktree = { ...primary, base: { kind: "assigned", ref: "refs/remotes/origin/main" } };
		expect(workspaceMenuItems(saved, false, pullInsteadOfRebase({ ...timber, fallbackBase: null }, saved, asking))[0]!.id).toBe("pull");
		const feature: Worktree = {
			...primary,
			branch: "feat/login",
			base: { kind: "assigned", ref: "refs/remotes/origin/main" },
			sync: { kind: "tracking", upstream: "origin/feat/login", ahead: 0, behind: 2, remote: "origin", upstreamRef: "refs/remotes/origin/feat/login" },
		};
		const pull = pullInsteadOfRebase(timber, feature, asking);
		expect(pull).toBeNull();
		expect(workspaceMenuItems(feature, false, pull).map(item => item.id)).toEqual(["rebase", "copy-path", "show-in-file-manager", "open-terminal", "start-workflow", "done"]);
	});

	test("linked worktrees, and a primary checkout whose fallback base is unknown, keep Rebase", () => {
		expect(pullInsteadOfRebase(timber, linked, asking)).toBeNull();
		expect(pullInsteadOfRebase({ ...timber, fallbackBase: null }, primary, asking)).toBeNull();
		expect(workspaceMenuItems(linked, false, pullInsteadOfRebase(timber, linked, asking))[0]!.id).toBe("rebase");
	});

	test("the button and the menu are named after the worktree", () => {
		expect(describeWorkspaceMore(primary)).toBe("More for main");
		expect(describeWorkspaceMenu(primary)).toBe("Actions for main");
	});

	test("Down opens the menu on its first entry and Up on its last; other keys are the button's own", () => {
		expect(workspaceMoreKeyOpens("ArrowDown")).toBe("first");
		expect(workspaceMoreKeyOpens("ArrowUp")).toBe("last");
		expect(workspaceMoreKeyOpens("Enter")).toBeNull();
		expect(workspaceMoreKeyOpens(" ")).toBeNull();
		expect(workspaceMoreKeyOpens("Tab")).toBeNull();
	});
});

describe("the quiet label after the worktree's name", () => {
	test("a primary checkout says so, a linked worktree has none", () => {
		expect(workspaceKindLabel(primary)).toBe("Primary checkout");
		expect(workspaceKindLabel(linked)).toBeNull();
	});
});
