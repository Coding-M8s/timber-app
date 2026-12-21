import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSessionLayout, sessionsFilePath } from "../src/bun/session-layout";
import type { RunningSession } from "../src/bun/terminals";
import { parseSavedSessions } from "../src/shared/saved-sessions";

let root: string;
let file: string;
let live: RunningSession[];
let warnings: string[];

beforeEach(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-panes-")));
	file = sessionsFilePath(join(root, "settings.json"));
	live = [];
	warnings = [];
});
afterEach(() => {
	rmSync(root, { recursive: true, force: true });
});

const layout = () => createSessionLayout({ file, running: () => live, find: () => null, warn: message => warnings.push(message), heldBack: { timers: { set: () => 0, clear: () => undefined } } });

const session = (id: string, worktree: string, more: Partial<RunningSession> = {}): RunningSession => ({
	id, worktree, path: `/r/${worktree}`, kind: "terminal", agent: null, resumable: null, conversation: null, startedAt: 10_000, name: null, restored: null, program: null, conversationFolder: null, pid: 0, typed: null, attempt: false, label: null, workflow: null, ...more,
});

const saved = () => {
	const read = parseSavedSessions(readFileSync(file, "utf8"));
	if (!read.ok) throw new Error("the file did not read");
	return read.saved;
};

/** "1" and "3" on the left, "1" showing and pinned; "2" on the right, expanded. */
const SPLIT = { tree: { axis: "row", sizes: [0.7, 0.3], children: [{ tabs: [{ session: "1" }, { session: "3" }], active: { session: "1" } }, { tabs: [{ session: "2" }], active: { session: "2" } }] }, pinned: [{ session: "1" }], expanded: true };

describe("the pane layout saved with the sessions", () => {
	test("the layout the window reported is written with the worktree's sessions, as indexes", () => {
		live = [session("1", "w1"), session("2", "w1"), session("3", "w1")];
		const first = layout();
		first.panes("w1", SPLIT);
		first.save();
		expect(saved().worktrees.w1!.panes).toEqual({ tree: { axis: "row", sizes: [0.7, 0.3], children: [{ tabs: [0, 2], active: 0 }, { tabs: [1], active: 1 }] }, pinned: [0], expanded: true });
		expect(warnings).toEqual([]);
	});

	test("a multiplexer keeps its pane (issue 1115)", () => {
		live = [session("1", "w1"), session("2", "w1", { kind: "multiplexer", multiplexer: "Zellij" }), session("3", "w1")];
		const first = layout();
		first.panes("w1", SPLIT);
		first.save();
		expect(saved().worktrees.w1!.sessions[1]).toEqual({ kind: "multiplexer", multiplexer: "Zellij" });
		expect(saved().worktrees.w1!.panes).toEqual({ tree: { axis: "row", sizes: [0.7, 0.3], children: [{ tabs: [0, 2], active: 0 }, { tabs: [1], active: 1 }] }, pinned: [0], expanded: true });
	});

	test("a session that ended leaves its pane, and the empty pane closes", () => {
		live = [session("1", "w1"), session("3", "w1")];
		const first = layout();
		first.panes("w1", SPLIT);
		first.save();
		expect(saved().worktrees.w1!.panes).toEqual({ tree: { tabs: [0, 1], active: 0 }, pinned: [0] });
	});

	test("the next launch keeps a layout the window has not reported, and a report replaces it", async () => {
		live = [session("1", "w1"), session("2", "w1"), session("3", "w1")];
		const first = layout();
		first.panes("w1", SPLIT);
		first.save();
		// The next run: nothing reopened yet, so the sessions are carried and the layout with them.
		live = [];
		const second = layout();
		await second.load();
		expect(second.take()!.worktrees.w1!.panes).toEqual(saved().worktrees.w1!.panes!);
		second.save();
		expect(saved().worktrees.w1!.panes).toEqual({ tree: { axis: "row", sizes: [0.7, 0.3], children: [{ tabs: [0, 2], active: 0 }, { tabs: [1], active: 1 }] }, pinned: [0], expanded: true });
		const third = layout();
		await third.load();
		third.panes("w1", { tree: { tabs: [{ index: 2 }, { index: 1 }, { index: 0 }], active: { index: 1 } } });
		third.save();
		expect(saved().worktrees.w1!.panes).toEqual({ tree: { tabs: [2, 1, 0], active: 1 } });
	});

	test("a forgotten worktree's layout is not saved again, and a closed sleeping chip leaves its pane", async () => {
		live = [session("1", "w1"), session("2", "w1"), session("3", "w1"), session("4", "w2")];
		const first = layout();
		first.panes("w1", SPLIT);
		first.panes("w2", { tree: { tabs: [{ session: "4" }], active: { session: "4" } } });
		first.save();
		live = [];
		const second = layout();
		await second.load();
		second.forget(["w2"]);
		second.drop({ worktree: "w1", index: 1 });
		second.save();
		expect(Object.keys(saved().worktrees)).toEqual(["w1"]);
		expect(saved().worktrees.w1!.panes).toEqual({ tree: { tabs: [0, 1], active: 0 }, pinned: [0] });
	});

	test("a layout that cannot be trusted is not kept, and nothing is said of it", () => {
		live = [session("1", "w1"), session("2", "w1")];
		const first = layout();
		first.panes("w1", SPLIT);
		first.panes("w1", { tree: { axis: "row", sizes: "half", children: [] } });
		first.save();
		expect(saved().worktrees.w1!.panes).toBeUndefined();
		expect(warnings).toEqual([]);
	});

	test("kept file and diff tabs are written with the layout, a worktree with only them is kept, and a forgotten one loses them (issue 909)", async () => {
		live = [session("1", "w1")];
		const diff = { diff: { area: "unstaged", path: "src/c.ts", previousPath: null } };
		const first = layout();
		first.panes("w1", { tree: { tabs: [{ session: "1" }, { file: "a.md" }, diff], active: diff }, shownDoc: diff });
		first.panes("docs", { tree: { tabs: [{ file: "/etc/hosts", outside: true }], active: { file: "/etc/hosts", outside: true } } });
		first.save();
		expect(saved().worktrees.w1!.panes).toEqual({ tree: { tabs: [0, { file: "a.md" }, diff], active: diff }, shownDoc: diff } as never);
		expect(saved().worktrees.docs).toEqual({ shown: 0, sessions: [], panes: { tree: { tabs: [{ file: "/etc/hosts", outside: true }], active: { file: "/etc/hosts", outside: true } } } });
		// The next run keeps them until the window reports, and forgets a worktree that is gone.
		live = [];
		const second = layout();
		await second.load();
		expect(second.take()!.worktrees.docs!.panes?.tree).toEqual({ tabs: [{ file: "/etc/hosts", outside: true }], active: { file: "/etc/hosts", outside: true } });
		second.forget(["docs"]);
		second.save();
		expect(saved().worktrees.docs).toBeUndefined();
		expect(warnings).toEqual([]);
	});

	test("a moved worktree's layout goes along without its file and diff tabs, which the window does not move", async () => {
		live = [session("1", "w1")];
		const first = layout();
		first.panes("w1", { tree: { tabs: [{ session: "1" }, { file: "a.md" }], active: { file: "a.md" } }, shownDoc: { file: "a.md" } });
		first.save();
		live = [];
		const second = layout();
		await second.load();
		expect(second.move("w1", "w9")).toBe(true);
		second.save();
		expect(saved().worktrees.w9!.panes).toEqual({ tree: { tabs: [0], active: 0 } });
	});

	test("a moved worktree's layout goes along", async () => {
		live = [session("1", "w1"), session("2", "w1"), session("3", "w1")];
		const first = layout();
		first.panes("w1", SPLIT);
		first.save();
		live = [];
		const second = layout();
		await second.load();
		expect(second.move("w1", "w9")).toBe(true);
		second.save();
		expect(saved().worktrees.w9!.panes?.tree).toEqual({ axis: "row", sizes: [0.7, 0.3], children: [{ tabs: [0, 2], active: 0 }, { tabs: [1], active: 1 }] });
	});
});
