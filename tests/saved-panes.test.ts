import { describe, expect, test } from "bun:test";
import { createPaneReports } from "../src/shared/pane-reports";
import { type PaneRef, type SavedPanes, indexRefs, readPanes, readRef, refKey } from "../src/shared/saved-panes";
import { type LiveSession, type SavedSessions, buildSavedSessions, createSavedCarry, parseSavedSessions, serializeSavedSessions } from "../src/shared/saved-sessions";

const asIndex = (raw: unknown) => (typeof raw === "number" && raw >= 0 && raw < 10 ? raw : null);
const read = (value: unknown) => readPanes(value, asIndex, String);

/** Two panes side by side: sessions 0 and 2 on the left showing 2, session 1 on the right. */
const SIDE_BY_SIDE: SavedPanes<number> = { tree: { axis: "row", sizes: [0.6, 0.4], children: [{ tabs: [0, 2], active: 2 }, { tabs: [1], active: 1 }] }, pinned: [2], expanded: true };

describe("reading a saved layout", () => {
	test("a layout written by the app reads back as it was", () => {
		expect(read(JSON.parse(JSON.stringify(SIDE_BY_SIDE)))).toEqual(SIDE_BY_SIDE);
	});

	test("a missing or malformed layout reads as none, so the sessions show in one pane", () => {
		for (const value of [undefined, null, 3, "panes", [], {}, { tree: null }, { tree: { tabs: "0" } }, { tree: { axis: "diagonal", sizes: [1, 1], children: [{ tabs: [0] }, { tabs: [1] }] } }, { tree: { axis: "row", sizes: [1], children: [{ tabs: [0] }, { tabs: [1] }] } }, { tree: { axis: "row", sizes: [1, -1], children: [{ tabs: [0] }, { tabs: [1] }] } }, { tree: { axis: "row", sizes: [1, Number.NaN], children: [{ tabs: [0] }, { tabs: [1] }] } }, { tree: { axis: "row", sizes: [1], children: [{ tabs: [0] }] } }]) {
			expect(read(value)).toBeNull();
		}
	});

	test("a layout nested deeper than a desk is refused whole", () => {
		let tree: unknown = { tabs: [0], active: 0 };
		for (let depth = 0; depth < 12; depth += 1) tree = { axis: depth % 2 === 0 ? "row" : "column", sizes: [1, 1], children: [tree, { tabs: [depth % 9], active: depth % 9 }] };
		expect(read({ tree })).toBeNull();
	});

	test("a tab of a session that is not there leaves its pane, an empty pane closes, and the sizes still fill the area", () => {
		const panes = read({ tree: { axis: "row", sizes: [1, 2, 1], children: [{ tabs: [0, 42], active: 42 }, { tabs: ["x", 99], active: 99 }, { tabs: [1], active: 1 }] }, pinned: [42, 1] });
		expect(panes).toEqual({ tree: { axis: "row", sizes: [0.5, 0.5], children: [{ tabs: [0], active: 0 }, { tabs: [1], active: 1 }] }, pinned: [1] });
	});

	test("a split left with one pane is that pane, and a layout of one pane is not expanded", () => {
		expect(read({ tree: { axis: "column", sizes: [1, 1], children: [{ tabs: [3, 4], active: 4 }, { tabs: [77], active: 77 }] }, expanded: true })).toEqual({ tree: { tabs: [3, 4], active: 4 } });
	});

	test("a tab in two panes is kept in the first, and a layout with no tab left is none", () => {
		expect(read({ tree: { axis: "row", sizes: [1, 1], children: [{ tabs: [0], active: 0 }, { tabs: [0, 1], active: 0 }] } })).toEqual({ tree: { axis: "row", sizes: [0.5, 0.5], children: [{ tabs: [0], active: 0 }, { tabs: [1], active: 1 }] } });
		expect(read({ tree: { tabs: [50, 60], active: 50 } })).toBeNull();
	});

	test("a ref is a running session's id or a saved index in range, and nothing else", () => {
		expect(readRef({ session: "abc" }, 50)).toEqual({ session: "abc" });
		expect(readRef({ index: 3 }, 50)).toEqual({ index: 3 });
		for (const value of [null, "abc", { session: "" }, { session: "x".repeat(201) }, { index: 50 }, { index: -1 }, { index: 1.5 }, {}]) expect(readRef(value, 50)).toBeNull();
		expect(refKey({ session: "3" })).not.toBe(refKey({ index: 3 }));
	});
});

describe("the layout in sessions.json", () => {
	const file = (panes: unknown) => JSON.stringify({ version: 1, worktrees: { w: { shown: 0, sessions: [{ kind: "terminal" }, { kind: "bogus" }, { kind: "terminal", name: "two" }, { kind: "terminal", name: "three" }], panes } } });

	test("indexes follow the sessions that are kept when one cannot be read", () => {
		const parsed = parseSavedSessions(file({ tree: { axis: "row", sizes: [1, 1], children: [{ tabs: [0, 3], active: 3 }, { tabs: [1, 2], active: 2 }] }, pinned: [3] }));
		expect(parsed.ok && parsed.saved.worktrees.w!.panes).toEqual({ tree: { axis: "row", sizes: [0.5, 0.5], children: [{ tabs: [0, 2], active: 2 }, { tabs: [1], active: 1 }] }, pinned: [2] });
	});

	test("an unreadable layout is left out and the sessions are still read, and a file from before has none", () => {
		const parsed = parseSavedSessions(file({ tree: "garbage" }));
		expect(parsed.ok && parsed.saved.worktrees.w).toEqual({ shown: 0, sessions: [{ kind: "terminal" }, { kind: "terminal", name: "two" }, { kind: "terminal", name: "three" }] });
		const old = parseSavedSessions(JSON.stringify({ version: 1, worktrees: { w: { shown: 0, sessions: [{ kind: "terminal" }] } } }));
		expect(old.ok && old.saved.worktrees.w!.panes).toBeUndefined();
	});

	test("it is written on a line of its own and reads back", () => {
		const saved: SavedSessions = { worktrees: { w: { shown: 1, sessions: [{ kind: "terminal" }, { kind: "terminal" }, { kind: "terminal" }], panes: SIDE_BY_SIDE } } };
		const text = serializeSavedSessions(saved);
		expect(text).toContain(`\n\t\t\t"panes": ${JSON.stringify(SIDE_BY_SIDE)}\n`);
		const parsed = parseSavedSessions(text);
		expect(parsed.ok && parsed.saved).toEqual(saved);
	});
});

describe("the layout the save writes", () => {
	const live = (id: string, worktree: string, restored: number | null = null): LiveSession => ({ id, worktree, kind: "terminal", agent: null, conversation: null, name: null, restored: restored === null ? null : { worktree, index: restored } });

	test("running sessions by id and sleeping chips by saved index become places in the saved list", () => {
		const previous: SavedSessions = { worktrees: { w: { shown: 0, sessions: [{ kind: "terminal", name: "a" }, { kind: "terminal", name: "b" }] } } };
		const carry = createSavedCarry(previous);
		// Saved session 0 runs again as "s0"; saved session 1 still sleeps; "new" started in this run.
		const reported: SavedPanes<PaneRef> = { tree: { axis: "row", sizes: [0.5, 0.5], children: [{ tabs: [{ session: "new" }, { index: 1 }], active: { index: 1 } }, { tabs: [{ session: "s0" }], active: { session: "s0" } }] }, pinned: [{ session: "new" }] };
		const built = buildSavedSessions([live("s0", "w", 0), live("new", "w")], {}, "w", carry, new Map([["w", reported]]));
		expect(built.worktrees.w!.sessions.map(session => session.kind === "terminal" ? session.name ?? null : null)).toEqual([null, "b", null]);
		expect(built.worktrees.w!.panes).toEqual({ tree: { axis: "row", sizes: [0.5, 0.5], children: [{ tabs: [2, 1], active: 1 }, { tabs: [0], active: 0 }] }, pinned: [2] });
	});

	test("a session that is not saved leaves its pane, and the empty pane closes", () => {
		const reported: SavedPanes<PaneRef> = { tree: { axis: "column", sizes: [0.5, 0.5], children: [{ tabs: [{ session: "gone" }], active: { session: "gone" } }, { tabs: [{ session: "a" }], active: { session: "a" } }] } };
		const built = buildSavedSessions([live("a", "w")], {}, null, undefined, new Map([["w", reported]]));
		expect(built.worktrees.w!.panes).toEqual({ tree: { tabs: [0], active: 0 } });
		// A worktree with no saved session has no entry, so its layout goes with it.
		expect(buildSavedSessions([], {}, null, undefined, new Map([["w", reported]])).worktrees).toEqual({});
	});
});

describe("the layouts the save keeps", () => {
	const reported = { tree: { axis: "row", sizes: [1, 1], children: [{ tabs: [{ session: "a" }, { index: 4 }], active: { session: "a" } }, { tabs: [{ index: 2 }], active: { index: 2 } }] } };

	test("a file's layouts are kept until the window reports, and a report wins over them", () => {
		const reports = createPaneReports();
		reports.report("w", reported);
		reports.seed({ worktrees: { w: { shown: 0, sessions: [{ kind: "terminal" }], panes: { tree: { tabs: [0], active: 0 } } }, v: { shown: 0, sessions: [{ kind: "terminal" }], panes: { tree: { tabs: [0], active: 0 } } } } });
		expect(reports.all().get("w")).toEqual(readPanes(reported, raw => readRef(raw, 50), refKey)!);
		expect(reports.all().get("v")).toEqual(indexRefs({ tree: { tabs: [0], active: 0 } }));
	});

	test("a report that cannot be trusted, or null, forgets the worktree's layout; one with no worktree is ignored", () => {
		const reports = createPaneReports();
		reports.report("w", reported);
		reports.report("w", { tree: "nonsense" });
		expect(reports.all().has("w")).toBe(false);
		reports.report("w", reported);
		reports.report("w", null);
		expect(reports.all().has("w")).toBe(false);
		reports.report("", reported);
		reports.report(7, reported);
		expect(reports.all().size).toBe(0);
	});

	test("a session put to sleep keeps its tab by its saved index, and a closed sleeping chip's tab goes", () => {
		const reports = createPaneReports();
		reports.report("w", reported);
		reports.slept("a", { worktree: "w", index: 7 });
		reports.dropped({ worktree: "w", index: 2 });
		expect(reports.all().get("w")).toEqual({ tree: { tabs: [{ index: 7 }, { index: 4 }], active: { index: 7 } } });
	});

	test("a worktree forgotten takes its layout along, and one moved carries it", () => {
		const reports = createPaneReports();
		reports.report("w", reported);
		reports.move("w", "x");
		expect([...reports.all().keys()]).toEqual(["x"]);
		reports.forget(["x"]);
		expect(reports.all().size).toBe(0);
	});
});
