import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { nestAgentWorktrees } from "../src/shared/agent-worktrees";
import type { ArenaList } from "../src/shared/arenas";
import type { Worktree } from "../src/shared/model";
import { DEFAULT_TAGS, emptySidebarTags } from "../src/shared/worktree-tags";
import { agentListHolding, nestedRowsOf, shownAgentRows } from "../src/mainview/agent-worktree-rows";
import { AgentWorktreeList } from "../src/mainview/components/AgentWorktreeList";
import { describeAgentList } from "../src/mainview/components/agent-worktrees-parts";
import { rowMarks } from "../src/mainview/components/WorktreeRows";
import { sampleAgentWorktreeParents, sampleAgentsRepository } from "../src/mainview/engine/mock";

/** Which rows show under which, the toggle line's look, and its markup (issue 503). Pure, without a window. */

const repository = sampleAgentsRepository;
const worktrees = repository.worktrees;
const byPath = (path: string) => worktrees.find(worktree => worktree.path === path)!;
const MAIN = "/work/docs-site";
const SEARCH = "/work/docs-site-worktrees/feat-search-page";
const LINKS = "/work/docs-site-worktrees/fix-broken-links";
const agent = (id: string) => `/work/docs-site/.claude/worktrees/agent-${id}`;
const A1 = agent("a1b2c3d4e5f60718");
const B7 = agent("b7e09f1233aa4c21");
const C4 = agent("c40d5a8812ef9b30");
const D9 = agent("d91f3e0745bc6a12");
/** The state that groups the rows, with nothing pinned and every row Work. */
const UNGROUPED = { layout: { pinnedWorktrees: {} }, preferences: { tags: [...DEFAULT_TAGS], groupByTag: true, worktreeSort: "my-order" as const }, sidebarTags: emptySidebarTags() };
const pathsOf = (list: readonly Worktree[] | undefined) => list?.map(worktree => worktree.path);
const nested = () => nestAgentWorktrees(worktrees, sampleAgentWorktreeParents);

describe("the rows that show", () => {
	test("with no filter, the top-level rows show, each list collapsed until opened, in the repository's order", () => {
		const shown = shownAgentRows(nested(), worktrees, "", []);
		expect(pathsOf(shown.top)).toEqual([MAIN, SEARCH, LINKS]);
		expect(pathsOf(shown.lists.get(SEARCH)?.all)).toEqual([B7, C4, D9]);
		expect(shown.lists.get(SEARCH)?.open).toBe(false);
		expect(pathsOf(shown.lists.get(MAIN)?.all)).toEqual([A1]);
		expect(shown.lists.has(LINKS)).toBe(false);
		expect([...shown.drawn]).toEqual([MAIN, SEARCH, LINKS]);
	});

	test("an opened list draws its rows; the others stay collapsed", () => {
		const shown = shownAgentRows(nested(), worktrees, "", [SEARCH]);
		expect(shown.lists.get(SEARCH)?.open).toBe(true);
		expect(pathsOf(shown.lists.get(SEARCH)?.shown)).toEqual([B7, C4, D9]);
		expect(shown.lists.get(MAIN)?.open).toBe(false);
		expect([...shown.drawn].sort()).toEqual([MAIN, SEARCH, LINKS, B7, C4, D9].sort());
	});

	test("while a filter is typed, a list opens only for its matching rows, and their parent shows with them", () => {
		const matches = [byPath(C4)];
		const shown = shownAgentRows(nested(), matches, "c40d", []);
		expect(pathsOf(shown.top)).toEqual([SEARCH]);
		expect(shown.lists.get(SEARCH)).toMatchObject({ open: true });
		expect(pathsOf(shown.lists.get(SEARCH)?.shown)).toEqual([C4]);
		expect(pathsOf(shown.lists.get(SEARCH)?.all)).toEqual([B7, C4, D9]);
	});

	test("under a filter of the Filters menu (issue 848), a parent hidden by it shows its list open on its rows that pass, and a parent that passes keeps its list as left", () => {
		// The primary checkout hidden, as Hide the primary checkout does: its agent worktree still passes.
		const passing = worktrees.filter(worktree => worktree.path !== MAIN);
		const shown = shownAgentRows(nested(), passing, "", []);
		expect(pathsOf(shown.top)).toEqual([MAIN, SEARCH, LINKS]);
		expect(shown.lists.get(MAIN)).toMatchObject({ open: true });
		expect(pathsOf(shown.lists.get(MAIN)?.shown)).toEqual([A1]);
		expect(shown.lists.get(SEARCH)?.open).toBe(false);
	});

	test("while a filter is typed, a parent that matches with none of its rows keeps its list collapsed, even one opened before", () => {
		const shown = shownAgentRows(nested(), [byPath(SEARCH)], "search", [SEARCH]);
		expect(pathsOf(shown.top)).toEqual([SEARCH]);
		expect(shown.lists.get(SEARCH)).toMatchObject({ open: false, shown: [] });
		expect([...shown.drawn]).toEqual([SEARCH]);
	});

	test("a row in a collapsed list is not drawn, so a removal of it is said in its group", () => {
		expect(shownAgentRows(nested(), worktrees, "", []).drawn.has(B7)).toBe(false);
		expect(shownAgentRows(nested(), worktrees, "", [SEARCH]).drawn.has(B7)).toBe(true);
	});

	test("an arena's attempts are not nested, and a parent that is one leaves its rows at the top", () => {
		// Only what grouping reads: an arena that was read, with one attempt Git still has, at the search worktree.
		const arenas = { state: "listed", arenas: [{ outcome: "read", name: "search", attempts: [{ git: "ok", path: SEARCH }] }] } as unknown as ArenaList;
		const state = { ...UNGROUPED, arenas: { [repository.path]: arenas }, agentParents: { [repository.path]: sampleAgentWorktreeParents } };
		const rows = nestedRowsOf(state, repository);
		expect(pathsOf(rows.top)).toEqual([MAIN, B7, C4, D9, LINKS]);
		expect(pathsOf(rows.children.get(MAIN))).toEqual([A1]);
	});

	test("rows are grouped by tag at the top level only: an agent worktree stays under its parent, whatever its own tag (issue 1526)", () => {
		const tagged = { [MAIN]: "review", [B7]: "review", [LINKS]: "work" };
		const state = { ...UNGROUPED, sidebarTags: { ...emptySidebarTags(), worktrees: { [repository.path]: tagged } }, arenas: {}, agentParents: { [repository.path]: sampleAgentWorktreeParents } };
		const rows = nestedRowsOf(state, repository);
		expect(pathsOf(rows.top)).toEqual([SEARCH, LINKS, MAIN]);
		expect(pathsOf(rows.children.get(SEARCH))).toEqual([B7, C4, D9]);
		// Shift-click picks over the rows in the order drawn, and a filter keeps it.
		expect([...shownAgentRows(rows, worktrees, "", [SEARCH]).drawn]).toEqual([SEARCH, B7, C4, D9, LINKS, MAIN]);
		expect(pathsOf(shownAgentRows(rows, [byPath(MAIN), byPath(LINKS)], "i", []).top)).toEqual([LINKS, MAIN]);
	});

	test("the list that holds a worktree is found by its identity", () => {
		const state = { arenas: {}, agentParents: { [repository.path]: sampleAgentWorktreeParents }, repositories: [repository] };
		expect(agentListHolding(state, repository.path, byPath(C4).id)).toBe(SEARCH);
		expect(agentListHolding(state, repository.path, byPath(SEARCH).id)).toBeNull();
		expect(agentListHolding({ ...state, agentParents: {} }, repository.path, byPath(C4).id)).toBeNull();
		expect(agentListHolding(state, "/work/elsewhere", byPath(C4).id)).toBeNull();
	});
});

describe("the toggle line", () => {
	const needsYou = { kind: "needs-you" as const, reason: null };
	const working = { kind: "working" as const, progress: null };

	test("collapsed, it names the count and sums up the hidden agents, Needs you first", () => {
		const look = describeAgentList({ count: 8, open: false, statuses: [working, needsYou, working], parent: "feat/search-page" });
		expect(look.label).toBe("8 agent worktrees");
		expect(look.summary).toBe("1 needs you, 2 working");
		expect(look.urgent).toEqual(needsYou);
		expect(look.description).toBe("8 agent worktrees, collapsed. Agents: 1 needs you, 2 working.");
		expect(look.title).toBe("Show the 8 agent worktrees made from feat/search-page");
	});

	test("open, or with nothing to report, it shows only the count", () => {
		const open = describeAgentList({ count: 1, open: true, statuses: [needsYou], parent: "main" });
		expect(open).toMatchObject({ label: "1 agent worktree", summary: "", urgent: null, description: "1 agent worktree, open.", title: "Hide the 1 agent worktree made from main" });
		expect(describeAgentList({ count: 3, open: false, statuses: [], parent: "main" })).toMatchObject({ summary: "", urgent: null, description: "3 agent worktrees, collapsed." });
	});

	test("is a button that says whether it is open, with the summary in the most urgent state's color and mark, hidden from screen readers", () => {
		const list = { all: [byPath(B7), byPath(C4)], shown: [byPath(B7), byPath(C4)], open: false };
		const look = describeAgentList({ count: 2, open: false, statuses: [needsYou, working], parent: "feat/search-page" });
		const markup = renderToStaticMarkup(<AgentWorktreeList list={list} look={look} onToggle={() => {}} render={worktree => <span className="probe">{worktree.path}</span>} />);
		expect(markup).toContain('<button type="button" class="agent-list-toggle" aria-expanded="false"');
		expect(markup).toContain(">2 agent worktrees</span>");
		expect(markup).toContain('class="agent-list-status status-needs-you" aria-hidden="true"');
		expect(markup).toContain("status-glyph status-needs-you");
		expect(markup).toContain(">2 agent worktrees, collapsed. Agents: 1 needs you, 1 working.</span>");
		expect(markup).not.toContain("probe");
		const described = /aria-describedby="([^"]+)"/.exec(markup)![1];
		expect(markup).toContain(`id="${described}" hidden=""`);
	});

	test("open, the rows follow it in a list of their own", () => {
		const list = { all: [byPath(B7), byPath(C4)], shown: [byPath(C4)], open: true };
		const look = describeAgentList({ count: 2, open: true, statuses: [], parent: "feat/search-page" });
		const markup = renderToStaticMarkup(<AgentWorktreeList list={list} look={look} onToggle={() => {}} render={worktree => <span className="probe">{worktree.path}</span>} />);
		expect(markup).toContain('aria-expanded="true"');
		expect(markup).toContain('class="chevron open"');
		expect(markup).toContain(`<ul class="rows agent-rows"><li><span class="probe">${C4}</span></li></ul>`);
		expect(markup).not.toContain(B7);
	});
});

describe("the marks of a row and what follows it while one is dragged", () => {
	test("nothing following: as before", () => {
		expect(rowMarks("/a", null, null, "/b", null)).toEqual({ row: undefined, follower: null });
		expect(rowMarks("/a", "/a", { before: "/b" }, "/b", false)).toEqual({ row: "dragging", follower: null });
		expect(rowMarks("/b", "/a", { before: null }, "/b", undefined)).toEqual({ row: "drop-after", follower: null });
	});

	test("a list follows: it fades with its row, and the line for the end goes below it", () => {
		expect(rowMarks("/a", "/a", { before: "/c" }, "/b", "list")).toEqual({ row: "dragging", follower: "row-follower dragging" });
		expect(rowMarks("/b", "/a", { before: null }, "/b", "list")).toEqual({ row: undefined, follower: "row-follower drop-after" });
		expect(rowMarks("/b", "/a", { before: "/b" }, "/b", "list")).toEqual({ row: "drop-before", follower: "row-follower" });
	});
});
