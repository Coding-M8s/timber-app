import { describe, expect, test } from "bun:test";
import { createPaneReports } from "../src/shared/pane-reports";
import { DOC_PATH_LIMIT, DOC_TABS_PER_WORKTREE, type DocRef, type PaneRef, type SavedPanes, type SavedTab, indexRefs, readRef } from "../src/shared/saved-panes";
import { type LiveSession, SAVED_SESSIONS_FILE_LIMIT, buildSavedSessions, parseSavedSessions, savedSessionsText, serializeSavedSessions } from "../src/shared/saved-sessions";

// Kept file and diff tabs saved in the pane layout (issue 909).

const A: DocRef = { file: "src/a.ts" };
const B: DocRef = { file: "docs/b.md" };
const OUT: DocRef = { file: "/etc/hosts", outside: true };
const DIFF: DocRef = { diff: { area: "unstaged", path: "src/c.ts", previousPath: null } };

const live = (id: string, worktree: string): LiveSession => ({ id, worktree, kind: "terminal", agent: null, conversation: null, name: null });

/** The text of a file with one worktree entry as given. */
const fileWith = (entry: unknown) => JSON.stringify({ version: 1, worktrees: { w: entry } });

describe("a kept file or diff tab as a report or a file carries it", () => {
	test("a file in the worktree, a file outside it, and a diff are read as they were written", () => {
		for (const doc of [A, OUT, DIFF, { diff: { area: "staged", path: "new.ts", previousPath: "old.ts" } }]) expect(readRef(JSON.parse(JSON.stringify(doc)), 50)).toEqual(doc as PaneRef);
	});

	test("one that cannot be trusted is none", () => {
		const bad = [
			{ file: "" }, { file: 3 }, { file: "a\nb" }, { file: "a\0b" }, { file: "x".repeat(DOC_PATH_LIMIT + 1) },
			{ diff: null }, { diff: { area: "everywhere", path: "a", previousPath: null } }, { diff: { area: "unstaged", path: "", previousPath: null } },
			{ diff: { area: "unstaged", path: "a", previousPath: 4 } }, { diff: { area: "unstaged", path: "a" } },
		];
		for (const value of bad) expect(readRef(value, 50)).toBeNull();
	});
});

describe("a layout with kept file and diff tabs, in the file", () => {
	const panes: SavedPanes<SavedTab> = { tree: { axis: "row", sizes: [0.5, 0.5], children: [{ tabs: [0, A, B], active: B }, { tabs: [DIFF, OUT], active: DIFF }] }, pinned: [A], shownDoc: B };

	test("reads back whole: two file tabs in one pane are two tabs, with the pins and the tab that showed", () => {
		const read = parseSavedSessions(fileWith({ shown: 0, sessions: [{ kind: "terminal" }], panes }));
		expect(read.ok && read.saved.worktrees.w!.panes).toEqual(panes);
	});

	test("a worktree with file or diff tabs and no session is kept; one with neither is not", () => {
		const docsOnly = parseSavedSessions(fileWith({ shown: 0, sessions: [], panes: { tree: { tabs: [A], active: A } } }));
		expect(docsOnly.ok && docsOnly.saved.worktrees.w).toEqual({ shown: 0, sessions: [], panes: { tree: { tabs: [A], active: A } } });
		const nothing = parseSavedSessions(fileWith({ shown: 0, sessions: [], panes: { tree: { tabs: [7], active: 7 } } }));
		expect(nothing.ok && nothing.saved.worktrees.w).toBeUndefined();
	});

	test("a tab that cannot be trusted leaves its pane, and a shown tab that is gone is not shown", () => {
		const read = parseSavedSessions(fileWith({ shown: 0, sessions: [{ kind: "terminal" }], panes: { tree: { tabs: [0, { file: "a\0" }, { diff: {} }], active: 0 }, shownDoc: { file: "a\0" } } }));
		expect(read.ok && read.saved.worktrees.w!.panes).toEqual({ tree: { tabs: [0], active: 0 } });
	});

	test("a pane of every session a worktree may save and as many file tabs keeps its layout, and file tabs past the limit are left out", () => {
		const sessions = Array.from({ length: 50 }, () => ({ kind: "terminal" }));
		const docs = Array.from({ length: DOC_TABS_PER_WORKTREE + 1 }, (_, at) => ({ file: `f${at}.ts` }));
		const read = parseSavedSessions(fileWith({ shown: 0, sessions, panes: { tree: { axis: "row", sizes: [1, 1], children: [{ tabs: sessions.map((_, at) => at), active: 0 }, { tabs: docs.slice(0, 50), active: docs[0] }] } } }));
		const tree = read.ok ? read.saved.worktrees.w!.panes?.tree : undefined;
		expect(tree && "children" in tree ? tree.children.map(pane => ("tabs" in pane ? pane.tabs.length : 0)) : null).toEqual([50, 50]);
		const over = parseSavedSessions(fileWith({ shown: 0, sessions: [], panes: { tree: { tabs: docs, active: docs[0] } } }));
		const kept = over.ok ? over.saved.worktrees.w!.panes?.tree : undefined;
		expect(kept && "tabs" in kept ? kept.tabs.length : null).toBe(DOC_TABS_PER_WORKTREE);
	});
});

describe("the save of the sessions, with kept file and diff tabs", () => {
	test("a report's file and diff tabs are written as they are, beside the sessions' indexes", () => {
		const reports = createPaneReports();
		reports.report("w", { tree: { tabs: [{ session: "s2" }, A, DIFF], active: A }, shownDoc: A });
		const saved = buildSavedSessions([live("s1", "w"), live("s2", "w")], {}, null, undefined, reports.all());
		expect(saved.worktrees.w!.panes).toEqual({ tree: { tabs: [1, A, DIFF], active: A }, shownDoc: A });
	});

	test("a worktree with only file and diff tabs is written with no sessions, after those with sessions", () => {
		const reports = createPaneReports();
		reports.report("docs", { tree: { tabs: [B], active: B } });
		reports.report("w", { tree: { tabs: [{ session: "gone" }, A], active: A } });
		const saved = buildSavedSessions([live("s1", "busy")], {}, null, undefined, reports.all());
		expect(Object.keys(saved.worktrees)).toEqual(["busy", "docs", "w"]);
		expect(saved.worktrees.docs).toEqual({ shown: 0, sessions: [], panes: { tree: { tabs: [B], active: B } } });
		// Its session ended: the file tab keeps the worktree.
		expect(saved.worktrees.w).toEqual({ shown: 0, sessions: [], panes: { tree: { tabs: [A], active: A } } });
		const read = parseSavedSessions(serializeSavedSessions(saved));
		expect(read.ok && read.saved).toEqual(saved);
	});

	test("a layout read from the file keeps its file tabs until the window reports it, and a forgotten worktree loses them", () => {
		const reports = createPaneReports();
		reports.seed({ worktrees: { w: { shown: 0, sessions: [{ kind: "terminal" }], panes: { tree: { tabs: [0, A], active: A } } } } });
		expect(reports.all().get("w")).toEqual({ tree: { tabs: [{ index: 0 }, A], active: A } });
		expect(indexRefs({ tree: { tabs: [OUT], active: OUT } })).toEqual({ tree: { tabs: [OUT], active: OUT } });
		reports.forget(["w"]);
		expect(buildSavedSessions([], {}, null, undefined, reports.all()).worktrees.w).toBeUndefined();
	});

	test("a window that reports no tab for a worktree removes it from the save", () => {
		const reports = createPaneReports();
		reports.report("docs", { tree: { tabs: [B], active: B } });
		reports.report("docs", null);
		expect(buildSavedSessions([], {}, null, undefined, reports.all()).worktrees.docs).toBeUndefined();
	});

	test("a save that would be larger than a file is read with is written without its file and diff tabs, and keeps every session", () => {
		const reports = createPaneReports();
		const long = (at: number): DocRef => ({ file: `${String(at).padStart(4, "0")}/${"x".repeat(DOC_PATH_LIMIT - 10)}` });
		const sessions: LiveSession[] = [];
		for (let worktree = 0; worktree < 200; worktree += 1) {
			sessions.push(live(`s${worktree}`, `w${worktree}`));
			const docs = Array.from({ length: DOC_TABS_PER_WORKTREE }, (_, at) => long(at));
			reports.report(`w${worktree}`, { tree: { tabs: [{ session: `s${worktree}` }, ...docs], active: docs[0] } });
		}
		reports.report("docs-only", { tree: { tabs: [A], active: A } });
		const built = buildSavedSessions(sessions, {}, null, undefined, reports.all());
		expect(serializeSavedSessions(built).length).toBeGreaterThan(SAVED_SESSIONS_FILE_LIMIT);
		const text = savedSessionsText(built);
		expect(text.length).toBeLessThanOrEqual(SAVED_SESSIONS_FILE_LIMIT);
		const read = parseSavedSessions(text);
		expect(read.ok && Object.keys(read.saved.worktrees).length).toBe(200);
		expect(read.ok && read.saved.worktrees.w0).toEqual({ shown: 0, sessions: [{ kind: "terminal" }], panes: { tree: { tabs: [0], active: 0 } } });
	});
});
