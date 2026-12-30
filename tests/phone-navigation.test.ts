import { describe, expect, test } from "bun:test";
import { type Screen, type Snapshot, type Target, createNavigation, openingScreen } from "../src/phone/navigation";
import type { Repository } from "../src/shared/model";

/** A navigation, and what its host was told, in order. */
function made() {
	const changes: Snapshot[] = [];
	const told: string[] = [];
	const navigation = createNavigation({
		changed: snapshot => {
			changes.push(snapshot);
			told.push(`changed ${snapshot.screen.name}`);
		},
		noticeSeen: () => told.push("noticeSeen"),
		opening: screen => told.push(`opening ${screen.name}`),
	});
	const screen = () => navigation.snapshot().screen;
	const reveal = () => navigation.snapshot().reveal;
	return { navigation, changes, told, screen, reveal };
}

/** Where Back goes from each screen, one step at a time, until there is no Back. */
function backs({ navigation, screen }: ReturnType<typeof made>): Screen[] {
	const seen: Screen[] = [];
	for (let before = screen(); seen.length < 10; before = screen()) {
		navigation.back();
		if (screen() === before) break;
		seen.push(screen());
	}
	return seen;
}

/** On Workspace, then each target opened on the one before it, the first from the Workspace list. */
function at(first: Target, ...rest: Target[]) {
	const nav = made();
	nav.navigation.open({ name: "workspace" });
	nav.navigation.open(first, { fromWorkspace: true });
	for (const target of rest) nav.navigation.open(target);
	return nav;
}

const WORKSPACE = { name: "workspace" } as const;
const arena = { name: "arena", repository: "/r", arena: "a" } as const;
const board = { name: "orchestration", repository: "/r" } as const;
const issues = { name: "issues", repository: "/r" } as const;
const worktree = { name: "worktree", id: "w" } as const;
const offered = { origin: "http://10.0.0.2:7420", offer: { endpoint: "10.0.0.2:7420" } } as unknown as Extract<Target, { name: "confirm" }>;

test("starts on Welcome, with no row to reveal", () => {
	expect(made().navigation.snapshot()).toEqual({ screen: { name: "welcome", reason: null }, reveal: null });
});

describe("where Back goes", () => {
	test("nowhere from Welcome, Confirm, and Workspace", () => {
		const nav = made();
		expect(backs(nav)).toEqual([]);
		nav.navigation.open({ ...offered, name: "confirm", reason: null });
		expect(backs(nav)).toEqual([]);
		nav.navigation.open(WORKSPACE);
		expect(backs(nav)).toEqual([]);
		expect(nav.changes).toHaveLength(2);
	});

	test("to Workspace from Settings, Add repository, an arena, the issues, and the board", () => {
		for (const target of [{ name: "settings" }, { name: "add-repository" }, arena, issues, board] as const) expect(backs(at(target))).toEqual([WORKSPACE]);
	});

	test("to Workspace from a worktree opened from the list, the issues, or another worktree", () => {
		expect(backs(at(worktree))).toEqual([WORKSPACE]);
		expect(backs(at(issues, worktree))).toEqual([WORKSPACE]);
		// A session in another worktree, opened from this one.
		expect(backs(at(arena, worktree, { name: "worktree", id: "other", session: "s" }))).toEqual([WORKSPACE]);
	});

	test("to the board an arena was opened from, also after one of its attempts or the comparison (issue 1324)", () => {
		const opened = { ...arena, from: { repository: "/r" } };
		expect(backs(at(board, arena))).toEqual([board, WORKSPACE]);
		expect(backs(at(board, arena, worktree))).toEqual([opened, board, WORKSPACE]);
		expect(backs(at(board, arena, { ...arena, name: "arena-compare" }))).toEqual([opened, board, WORKSPACE]);
		expect(backs(at(board, arena, worktree, { name: "new-worktree", repository: "/r", workflow: "build" }))).toEqual([{ ...worktree, tab: "workflows", from: { repository: "/r", arena: "a", from: { repository: "/r" } } }, opened, board, WORKSPACE]);
	});

	test("to the arena a worktree was opened from, and from the comparison to its arena", () => {
		expect(backs(at(arena, worktree))).toEqual([arena, WORKSPACE]);
		expect(backs(at(arena, { ...arena, name: "arena-compare" }))).toEqual([arena, WORKSPACE]);
	});

	test("to the board a worker was opened from, and from Dispatch to its board", () => {
		expect(backs(at(board, { ...worktree, tab: "sessions" }))).toEqual([board, WORKSPACE]);
		expect(backs(at(board, { name: "dispatch", repository: "/r" }))).toEqual([board, WORKSPACE]);
		// The orchestrator's plan (issue 1243), and the orchestrator opened from Plan work.
		expect(backs(at(board, { name: "plan-review", repository: "/r" }))).toEqual([board, WORKSPACE]);
		expect(backs(at(board, { name: "plan-start", repository: "/r" }))).toEqual([board, WORKSPACE]);
		expect(backs(at(board, { name: "plan-start", repository: "/r" }, worktree))).toEqual([board, WORKSPACE]);
	});

	test("from New worktree of the list's + to Workspace", () => {
		expect(backs(at({ name: "new-worktree", repository: "/r" }))).toEqual([WORKSPACE]);
	});

	test("from New worktree of Start work to the issues", () => {
		expect(backs(at(issues, { name: "new-worktree", repository: "/r", issue: "12" }))).toEqual([issues, WORKSPACE]);
	});

	test("from New worktree of a workflow to that worktree's Workflows view, and on to what it was opened from", () => {
		const nav = at(arena, worktree, { name: "new-worktree", repository: "/r", workflow: "build" });
		expect(backs(nav)).toEqual([{ ...worktree, tab: "workflows", from: { repository: "/r", arena: "a" } }, arena, WORKSPACE]);
	});

	test("from New worktree of the Branch sheet to that worktree, on the session that was open", () => {
		const nav = at(board, worktree, { name: "new-worktree", repository: "/r", base: "topic", session: "s" });
		expect(backs(nav)).toEqual([{ ...worktree, session: "s", from: { repository: "/r" } }, board, WORKSPACE]);
	});
});

describe("a screen opened from the Workspace list", () => {
	test("marks the setup notice seen, and names the screen to the host before the change", () => {
		for (const target of [worktree, arena, issues, board, { name: "new-worktree", repository: "/r" }] as const) {
			const { told } = at(target);
			expect(told.slice(1)).toEqual(["noticeSeen", `opening ${target.name}`, `changed ${target.name}`]);
		}
	});

	test("leaves the setup notice unseen for Add repository and Settings", () => {
		for (const target of [{ name: "add-repository" }, { name: "settings" }] as const) {
			const { told } = at(target);
			expect(told).not.toContain("noticeSeen");
			expect(told).toContain(`opening ${target.name}`);
		}
	});

	test("tells the host nothing on Back, or when a screen opens another", () => {
		for (const nav of [at(issues, { name: "new-worktree", repository: "/r", issue: "12" }), at(board, worktree), at(board, { name: "dispatch", repository: "/r" })]) {
			nav.told.length = 0;
			nav.navigation.back();
			// Dispatch, once done, opens its board.
			nav.navigation.open(board);
			expect(nav.told.filter(each => !each.startsWith("changed"))).toEqual([]);
		}
	});

	test("was not opened from a screen the list was drawn over, as an arena no longer listed", () => {
		const nav = at(arena);
		nav.navigation.open(worktree, { fromWorkspace: true });
		expect(backs(nav)).toEqual([WORKSPACE]);
		const fromWorktree = at(worktree);
		fromWorktree.navigation.open({ name: "new-worktree", repository: "/r" }, { fromWorkspace: true });
		expect(fromWorktree.screen()).toEqual({ name: "new-worktree", repository: "/r" });
		expect(backs(fromWorktree)).toEqual([WORKSPACE]);
	});
});

describe("the row to reveal", () => {
	test("is set with the screen, stays until it is in view, and leaves the screen as it is", () => {
		const nav = made();
		nav.navigation.open(WORKSPACE, { reveal: "/r" });
		nav.navigation.open(WORKSPACE);
		expect(nav.reveal()).toBe("/r");
		const shown = nav.screen();
		nav.navigation.revealed();
		expect(nav.reveal()).toBeNull();
		expect(nav.screen()).toBe(shown);
		nav.navigation.revealed();
		expect(nav.changes).toHaveLength(3);
	});

	test("is cleared by leaving Workspace, and by a run that made nothing", () => {
		const nav = made();
		nav.navigation.open(WORKSPACE, { reveal: "/r" });
		nav.navigation.open({ name: "settings" }, { fromWorkspace: true });
		expect(nav.reveal()).toBeNull();
		nav.navigation.open(WORKSPACE, { reveal: "/r" });
		nav.navigation.open(WORKSPACE, { reveal: null });
		expect(nav.reveal()).toBeNull();
	});
});

test("every open is a change of screen, the same one too", () => {
	const nav = made();
	nav.navigation.open(WORKSPACE);
	const first = nav.screen();
	nav.navigation.open(WORKSPACE);
	expect(nav.screen()).not.toBe(first);
	expect(nav.changes).toHaveLength(2);
});

/** What a call that should do nothing leaves. */
function unchanged(nav: ReturnType<typeof made>, call: () => void): void {
	const before = nav.screen();
	const count = nav.changes.length;
	call();
	expect(nav.screen()).toBe(before);
	expect(nav.changes).toHaveLength(count);
}

describe("a connection that worked", () => {
	test("moves Welcome on to Workspace, and Confirm only when the connection came from it", () => {
		const nav = made();
		nav.navigation.connected(false);
		expect(nav.screen()).toEqual(WORKSPACE);
		nav.navigation.open({ ...offered, name: "confirm", reason: null });
		unchanged(nav, () => nav.navigation.connected(false));
		nav.navigation.connected(true);
		expect(nav.screen()).toEqual(WORKSPACE);
	});

	test("leaves another screen", () => {
		const nav = at(worktree);
		unchanged(nav, () => nav.navigation.connected(true));
	});
});

describe("after Done removed a worktree (issue 458)", () => {
	test("its own screen becomes Workspace, also when an arena opened it", () => {
		const nav = at(arena, worktree);
		nav.navigation.worktreeRemoved("w");
		expect(nav.screen()).toEqual(WORKSPACE);
	});

	test("any other screen stays", () => {
		for (const nav of [at({ name: "worktree", id: "other" }), at({ name: "settings" })]) unchanged(nav, () => nav.navigation.worktreeRemoved("w"));
	});
});

/** A paired phone that opened on the worktree `w` it was on. */
function restored() {
	const nav = made();
	nav.navigation.open(openingScreen("w"));
	return nav;
}

describe("the screen the app came back to (issue 911)", () => {
	const repositories = [{ path: "/r", worktrees: [{ id: "w" }] }] as unknown as Repository[];

	test("is the worktree it was on, else Workspace", () => {
		expect(openingScreen(null)).toEqual(WORKSPACE);
		expect(restored().screen()).toEqual({ name: "worktree", id: "w", restored: true });
	});

	test("waits for the list and the look for a tap, then is a screen like any other", () => {
		const nav = restored();
		unchanged(nav, () => nav.navigation.settleRestored(null, false, true));
		unchanged(nav, () => nav.navigation.settleRestored(repositories, false, false));
		nav.navigation.settleRestored(repositories, false, true);
		expect(nav.screen()).toEqual(worktree);
		// A list that lacks it for a moment does not end it.
		unchanged(nav, () => nav.navigation.settleRestored([], false, true));
	});

	test("is Workspace when the list has no such worktree, or a tap waits while the list is not read", () => {
		const gone = restored();
		gone.navigation.settleRestored([], false, false);
		expect(gone.screen()).toEqual(WORKSPACE);
		const tapped = restored();
		tapped.navigation.settleRestored(null, true, true);
		expect(tapped.screen()).toEqual(WORKSPACE);
		const listed = restored();
		unchanged(listed, () => listed.navigation.settleRestored(repositories, true, false));
	});

	test("leaves a screen the person opened alone", () => {
		for (const nav of [at({ name: "worktree", id: "gone" }), at({ name: "settings" })]) unchanged(nav, () => nav.navigation.settleRestored([], true, true));
	});
});

describe("a tapped notification", () => {
	test("that was just taken gives up only a screen the app came back to", () => {
		const nav = restored();
		nav.navigation.tapWaiting();
		expect(nav.screen()).toEqual(WORKSPACE);
		const opened = at(worktree);
		unchanged(opened, () => opened.navigation.tapWaiting());
	});

	test("goes to its session, with Back to Workspace from wherever it came, and tells the host nothing", () => {
		for (const from of [arena, board]) {
			const nav = at(from);
			nav.told.length = 0;
			nav.navigation.tapped({ name: "worktree", id: "w", session: "s" });
			expect(nav.screen()).toEqual({ name: "worktree", id: "w", session: "s" });
			expect(nav.told).toEqual(["changed worktree"]);
			expect(backs(nav)).toEqual([WORKSPACE]);
		}
	});
});

describe("Landing on the phone (issue 1549)", () => {
	const REPOSITORY = "/work/timber";

	test("a conflict goes back to Landing, and Landing to Workspace", () => {
		const nav = at({ name: "landing", repository: REPOSITORY }, { name: "landing-conflict", repository: REPOSITORY, id: "1", branch: "a", path: "x.ts" });
		expect(backs(nav)).toEqual([{ name: "landing", repository: REPOSITORY }, { name: "workspace" }]);
	});

	test("a worktree opened from Landing goes back to it", () => {
		const nav = at({ name: "landing", repository: REPOSITORY }, { name: "worktree", id: "w" });
		expect(backs(nav)).toEqual([{ name: "landing", repository: REPOSITORY }, { name: "workspace" }]);
	});
});
