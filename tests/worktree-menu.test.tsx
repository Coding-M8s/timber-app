import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { WorktreeMenu, WorktreeMenuView } from "../src/mainview/components/WorktreeMenu";
import { WorktreeRow } from "../src/mainview/components/WorktreeRow";
import { BEING_REMOVED_REASON, DONE_CONTROL_TITLE, DONE_PRIMARY_NOTE } from "../src/mainview/done-format";
import {
	WORKTREE_MENU_SHORTCUTS, type WorktreeMenuItem, describeWorktreeMenu, opensWorktreeMenu, placeMenu, worktreeMenuChoice, worktreeMenuItems, worktreeMenuKeyAction,
} from "../src/mainview/worktree-menu-format";
import type { Worktree } from "../src/shared/model";
import { folderMenuEntries } from "../src/mainview/folder-actions-format";
import { windowFileManager } from "../src/mainview/platform";
import { REBASE_CONTROL_TITLE, REBASE_FOLDER_MISSING } from "../src/mainview/rebase-format";
import { PULLING_REASON, pullInsteadOfRebase } from "../src/mainview/sync-action-format";

const linked: Worktree = {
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
	sync: { kind: "tracking", upstream: "origin/feat/x", ahead: 0, behind: 0 },
	baseCounts: null,
};
const primary: Worktree = { ...linked, id: "/work/app/.git\0verified\0/work/app", path: "/work/app", canonicalPath: "/work/app", branch: "main", primary: true };

/** The folder's entries, which come before Tag, Run setup, and Done (issue 336). */
const folder = (worktree: Worktree, removing = false) => folderMenuEntries(worktree, removing, windowFileManager());

const key = (name: string, change: Partial<{ shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean }> = {}) =>
	({ key: name, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...change });

/** The Rebase entry of a row's menu (issue 758), described as More's is. */
const rebase: WorktreeMenuItem = { id: "rebase", label: "Rebase…", disabled: false, note: null, description: REBASE_CONTROL_TITLE };
/** A primary checkout whose saved base is its own upstream, so Pull stands in for Rebase. */
const ownUpstream: Worktree = {
	...primary,
	base: { kind: "assigned", ref: "refs/remotes/origin/main" },
	sync: { kind: "tracking", upstream: "origin/main", ahead: 0, behind: 0, remote: "origin", upstreamRef: "refs/remotes/origin/main" },
};
const asking = { pullAsks: true, pulling: false, pushAsks: true, pushing: false };
const ids = (items: readonly { id: string }[]) => items.map(item => item.id);

describe("Rebase in a worktree row's menu (issue 758)", () => {
	test("comes first among a linked worktree's actions, before Pull or Push and the folder's entries, and opens the row's own Rebase dialog", () => {
		expect(worktreeMenuItems(linked)[0]).toEqual(rebase);
		const behind: Worktree = { ...linked, sync: { kind: "tracking", upstream: "origin/feat/x", ahead: 0, behind: 2, remote: "origin", upstreamRef: "refs/remotes/origin/feat/x" } };
		expect(ids(worktreeMenuItems(behind)).slice(0, 3)).toEqual(["rebase", "sync:pull", "copy-path"]);
		const ahead: Worktree = { ...linked, sync: { kind: "tracking", upstream: "origin/feat/x", ahead: 2, behind: 0, remote: "origin", upstreamRef: "refs/remotes/origin/feat/x" } };
		expect(ids(worktreeMenuItems(ahead)).slice(0, 3)).toEqual(["rebase", "sync:push", "copy-path"]);
		expect(worktreeMenuChoice("/work/app", linked, "rebase")).toEqual({ kind: "rebase-worktree", repository: "/work/app", worktree: linked.id });
	});

	test("comes after Set up with Timber on a worktree not made with Timber", () => {
		const handMade: Worktree = { ...linked, base: { kind: "unassigned" } };
		expect(ids(worktreeMenuItems(handMade)).slice(0, 3)).toEqual(["adopt", "rebase", "copy-path"]);
	});

	test("is off with More's reasons while Timber removes the worktree or its folder is missing, and then opens nothing", () => {
		expect(worktreeMenuItems(linked, true)[0]).toEqual({ ...rebase, disabled: true, note: BEING_REMOVED_REASON, description: null });
		expect(worktreeMenuChoice("/work/app", linked, "rebase", true)).toBeNull();
		const missing: Worktree = { ...linked, pathExists: false };
		expect(worktreeMenuItems(missing)[0]).toEqual({ ...rebase, disabled: true, note: REBASE_FOLDER_MISSING, description: null });
		expect(worktreeMenuChoice("/work/app", missing, "rebase")).toBeNull();
	});

	test("a primary checkout whose base is its own upstream has Pull in Rebase's place, once, opening its Pull", () => {
		const pull = pullInsteadOfRebase({ fallbackBase: null }, ownUpstream, asking);
		expect(pull).not.toBeNull();
		const items = worktreeMenuItems(ownUpstream, false, asking, undefined, undefined, pull);
		expect(ids(items)).not.toContain("rebase");
		expect(items[0]).toEqual({ id: "sync:pull", label: "Pull", disabled: false, note: null, description: pull!.title });
		expect(worktreeMenuChoice("/work/app", ownUpstream, "sync:pull", false, asking, pull)).toEqual({ kind: "sync-action", action: "pull", repository: "/work/app", worktree: ownUpstream.id });
		expect(worktreeMenuChoice("/work/app", ownUpstream, "rebase", false, asking, pull)).toBeNull();
		// Behind, the row lists Pull of its own: it is still there once.
		const behind: Worktree = { ...ownUpstream, sync: { ...ownUpstream.sync!, behind: 3 } as Worktree["sync"] };
		const behindItems = worktreeMenuItems(behind, false, asking, undefined, undefined, pullInsteadOfRebase({ fallbackBase: null }, behind, asking));
		expect(ids(behindItems).filter(id => id === "sync:pull")).toHaveLength(1);
		expect(behindItems[0]!.id).toBe("sync:pull");
	});

	test("Pull in Rebase's place is off while a pull runs or Timber removes the worktree", () => {
		const running = pullInsteadOfRebase({ fallbackBase: null }, ownUpstream, { pullAsks: false, pulling: true, pushAsks: true, pushing: false });
		expect(worktreeMenuItems(ownUpstream, false, { pullAsks: false, pulling: true, pushAsks: true, pushing: false }, undefined, undefined, running)[0]).toMatchObject({ id: "sync:pull", disabled: true, note: PULLING_REASON });
		const pull = pullInsteadOfRebase({ fallbackBase: null }, ownUpstream, asking);
		expect(worktreeMenuItems(ownUpstream, true, asking, undefined, undefined, pull)[0]).toMatchObject({ id: "sync:pull", disabled: true, note: BEING_REMOVED_REASON });
	});

	test("any other primary checkout offers Rebase", () => {
		expect(pullInsteadOfRebase({ fallbackBase: null }, primary, asking)).toBeNull();
		expect(worktreeMenuItems(primary)[0]).toEqual(rebase);
		expect(worktreeMenuChoice("/work/app", primary, "rebase")).toEqual({ kind: "rebase-worktree", repository: "/work/app", worktree: primary.id });
	});
});

describe("a worktree row's menu", () => {
	test("offers Done for a linked worktree, described as the workspace header's Done is", () => {
		expect(worktreeMenuItems(linked)).toEqual([rebase, ...folder(linked), { id: "run-setup", label: "Run setup", disabled: false, note: null, description: "Opens Run setup for feat/x, which shows the Timber command before it runs." }, { id: "start-workflow", label: "Start workflow…", disabled: false, note: null, description: "Opens Start workflow for feat/x, which shows the commands before they run." }, { id: "done", label: "Done", disabled: false, note: null, description: DONE_CONTROL_TITLE }]);
	});

	test("offers Done disabled for a primary checkout, with the reason the header gives", () => {
		expect(worktreeMenuItems(primary)).toEqual([rebase, ...folder(primary), { id: "start-workflow", label: "Start workflow…", disabled: false, note: null, description: "Opens Start workflow for main, which shows the commands before they run." }, { id: "done", label: "Done", disabled: true, note: DONE_PRIMARY_NOTE, description: null }]);
	});

	test("offers Run setup for a linked worktree only, opening its dialog, and off while its folder is missing (issue 527)", () => {
		expect(worktreeMenuChoice("/work/app", linked, "run-setup")).toEqual({ kind: "run-setup", repository: "/work/app", worktree: linked.id });
		expect(worktreeMenuItems(primary).map(item => item.id)).not.toContain("run-setup");
		const missing = worktreeMenuItems({ ...linked, pathExists: false }).find(item => item.id === "run-setup");
		expect(missing).toMatchObject({ disabled: true, note: "The worktree's folder is missing." });
		expect(worktreeMenuChoice("/work/app", { ...linked, pathExists: false }, "run-setup")).toBeNull();
	});

	test("offers Start workflow on every worktree, the primary checkout too, opening its dialog and not Done's (issue 1415)", () => {
		for (const worktree of [linked, primary]) expect(worktreeMenuChoice("/work/app", worktree, "start-workflow")).toEqual({ kind: "start-workflow", repository: "/work/app", worktree: worktree.id });
		const missing = worktreeMenuItems({ ...linked, pathExists: false }).find(item => item.id === "start-workflow");
		expect(missing).toMatchObject({ disabled: true, note: "The worktree's folder is missing." });
		expect(worktreeMenuChoice("/work/app", { ...linked, pathExists: false }, "start-workflow")).toBeNull();
		expect(worktreeMenuChoice("/work/app", linked, "start-workflow", true)).toBeNull();
	});

	test("offers Done disabled while Timber removes the worktree, saying so", () => {
		expect(worktreeMenuItems(linked, true)).toEqual([{ ...rebase, disabled: true, note: BEING_REMOVED_REASON, description: null }, ...folder(linked, true), { id: "run-setup", label: "Run setup", disabled: true, note: BEING_REMOVED_REASON, description: null }, { id: "start-workflow", label: "Start workflow…", disabled: true, note: BEING_REMOVED_REASON, description: null }, { id: "done", label: "Done", disabled: true, note: BEING_REMOVED_REASON, description: null }]);
		expect(worktreeMenuChoice("/work/app", linked, "done", true)).toBeNull();
	});

	test("choosing Done asks for the Done dialog of the row's own worktree", () => {
		expect(worktreeMenuChoice("/work/app", linked, "done")).toEqual({ kind: "done-worktree", repository: "/work/app", worktree: linked.id });
	});

	test("choosing the disabled Done of a primary checkout asks for nothing", () => {
		expect(worktreeMenuChoice("/work/app", primary, "done")).toBeNull();
	});

	test("is named after the worktree", () => {
		expect(describeWorktreeMenu(linked)).toBe("Actions for feat/x");
	});

	test("opens with Shift+F10 or the context menu key, and no other key", () => {
		expect(opensWorktreeMenu(key("F10", { shiftKey: true }))).toBe(true);
		expect(opensWorktreeMenu(key("ContextMenu"))).toBe(true);
		expect(opensWorktreeMenu(key("ContextMenu", { shiftKey: true }))).toBe(true);
		expect(opensWorktreeMenu(key("F10"))).toBe(false);
		expect(opensWorktreeMenu(key("F10", { shiftKey: true, ctrlKey: true }))).toBe(false);
		expect(opensWorktreeMenu(key("ContextMenu", { altKey: true }))).toBe(false);
		expect(opensWorktreeMenu(key("Enter"))).toBe(false);
	});

	test("moves with the arrows, Home, and End, and closes with Escape or Tab, keeping Tab's own move", () => {
		expect(worktreeMenuKeyAction(3, 0, "ArrowDown")).toEqual({ kind: "move", index: 1 });
		expect(worktreeMenuKeyAction(3, 0, "ArrowUp")).toEqual({ kind: "move", index: 2 });
		expect(worktreeMenuKeyAction(3, 1, "End")).toEqual({ kind: "move", index: 2 });
		expect(worktreeMenuKeyAction(1, 0, "ArrowDown")).toEqual({ kind: "move", index: 0 });
		expect(worktreeMenuKeyAction(1, 0, "Escape")).toEqual({ kind: "close", preventDefault: true });
		expect(worktreeMenuKeyAction(1, 0, "Tab")).toEqual({ kind: "close", preventDefault: false });
		expect(worktreeMenuKeyAction(1, 0, "Enter")).toBeNull();
		expect(worktreeMenuKeyAction(1, 0, "a")).toBeNull();
	});

	test("stays where it was asked for when it fits, and moves inside the window when it does not", () => {
		const menu = { width: 180, height: 40 };
		const window = { width: 800, height: 600 };
		expect(placeMenu({ left: 100, top: 200 }, menu, window)).toEqual({ left: 100, top: 200 });
		expect(placeMenu({ left: 790, top: 590 }, menu, window)).toEqual({ left: 616, top: 556 });
		expect(placeMenu({ left: -20, top: -5 }, menu, window)).toEqual({ left: 4, top: 4 });
		// A window smaller than the menu keeps its top left corner in view.
		expect(placeMenu({ left: 50, top: 50 }, menu, { width: 100, height: 20 })).toEqual({ left: 4, top: 4 });
	});
});

describe("WorktreeMenuView", () => {
	const render = (worktree: Worktree) => renderToStaticMarkup(
		<WorktreeMenuView label={describeWorktreeMenu(worktree)} items={worktreeMenuItems(worktree)} at={{ left: 10, top: 20 }} idBase="m" />,
	);

	test("is a menu named after the worktree with Done as an entry", () => {
		const markup = render(linked);
		expect(markup).toContain('role="menu" aria-label="Actions for feat/x"');
		expect(markup).toContain('style="left:10px;top:20px"');
		expect(markup).toContain('<button type="button" role="menuitem" id="m-item-6" class="session-menu-item worktree-menu-item" tabindex="-1" aria-describedby="m-description-6"><span class="session-menu-label">Done</span></button>');
		expect(markup).not.toContain("aria-disabled");
		expect(markup).not.toContain("worktree-menu-note");
	});

	test("has no tooltip over the menu: what an entry does is its description, for assistive technology", () => {
		const markup = render(linked);
		expect(markup).not.toContain("title=");
		expect(markup).toContain(`<span id="m-description-6" hidden="">${DONE_CONTROL_TITLE}</span>`);
	});

	test("shows Done disabled for a primary checkout, with the reason under it and no tooltip", () => {
		const markup = render(primary);
		expect(markup).toContain('aria-disabled="true" aria-describedby="m-note-5"');
		expect(markup).toContain(`<p id="m-note-5" class="worktree-menu-note" role="none">${DONE_PRIMARY_NOTE}</p>`);
		expect(markup).not.toContain("title=");
		expect(markup).not.toContain("m-description-5");
	});
});

describe("a worktree row with a menu", () => {
	test("says which keys open its menu, and the menu stays closed until asked", () => {
		const markup = renderToStaticMarkup(<WorktreeRow worktree={linked} selected={false} onSelect={() => {}} onMenuChoice={() => {}} />);
		expect(markup).toContain(`aria-keyshortcuts="${WORKTREE_MENU_SHORTCUTS}"`);
		expect(markup).toContain('<div class="row-item" data-worktree-path="/work/app-worktrees/feat-x" data-tag="work" style="--tag:var(--tag-1)">');
		expect(markup).not.toContain('role="menu"');
	});

	test("without a menu, it has no menu keys", () => {
		const markup = renderToStaticMarkup(<WorktreeRow worktree={linked} selected={false} onSelect={() => {}} />);
		expect(markup).not.toContain("aria-keyshortcuts");
		expect(markup).not.toContain('role="menu"');
	});
});

describe("WorktreeMenu", () => {
	test("draws the worktree's menu where it was asked for, with no menu open beside an entry", () => {
		const markup = renderToStaticMarkup(
			<WorktreeMenu label={describeWorktreeMenu(linked)} items={worktreeMenuItems(linked)} at={{ left: 10, top: 20 }} onClose={() => {}} onChoose={() => {}} start="last" />,
		);
		expect(markup).toContain('role="menu" aria-label="Actions for feat/x"');
		expect(markup).toContain('style="left:10px;top:20px"');
		expect(markup).toContain('<span class="session-menu-label">Done</span>');
		expect(markup).not.toContain("worktree-submenu");
	});
});

describe("Pin in a worktree row's menu (issue 848)", () => {
	test("is offered before Tag only where the row can be pinned, as Pin or Unpin, and opens no dialog", () => {
		expect(ids(worktreeMenuItems(linked))).not.toContain("pin");
		const unpinned = worktreeMenuItems(linked, false, asking, undefined, undefined, null, false);
		const pinned = worktreeMenuItems(linked, false, asking, undefined, undefined, null, true);
		expect(unpinned.find(item => item.id === "pin")).toMatchObject({ label: "Pin", disabled: false });
		expect(pinned.find(item => item.id === "unpin")).toMatchObject({ label: "Unpin", disabled: false });
		expect(ids(pinned)).not.toContain("pin");
		// Offered while Timber removes the worktree too: it is only the row's place.
		expect(worktreeMenuItems(linked, true, asking, undefined, undefined, null, false).find(item => item.id === "pin")?.disabled).toBe(false);
		expect(worktreeMenuChoice("/work/app", linked, "pin")).toBeNull();
	});
});
