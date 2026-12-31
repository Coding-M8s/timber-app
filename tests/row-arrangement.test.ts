import { describe, expect, test } from "bun:test";
import { nestedRowsOf, shownAgentRows } from "../src/mainview/agent-worktree-rows";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { arrangeChange, arrangeItems, describeArrangeButton } from "../src/mainview/row-sort-format";
import { ATTEMPT_FIXED, type Movable, type ShownList, callFor, canMove, describeHere, drawnRowsOf, stepCall, structureKey, whyFixed } from "../src/phone/moves";
import type { ArenaList } from "../src/shared/arenas";
import type { Repository, Worktree } from "../src/shared/model";
import { DEFAULT_ROW_ARRANGEMENT, type RowArrangement, WORKTREE_SORTS, readRowArrangement } from "../src/shared/row-sort";
import { DEFAULT_TAGS, emptySidebarTags } from "../src/shared/worktree-tags";

/** How rows are grouped and sorted (issue 1635), in the window's sidebar and the phone's list. Pure, without a window. */

const template = sampleRepositories[0]!;
const ROOT = "/r/shop";
const pathOf = (branch: string) => `${ROOT}/${branch}`;
const worktree = (branch: string, issue: string | null): Worktree => ({
	...template.worktrees[0]!, id: branch, path: pathOf(branch), canonicalPath: pathOf(branch), branch, primary: branch === "main",
	issue: issue === null ? { kind: "none" } : { kind: "linked", tracker: "github", key: issue, url: "https://example.com" },
});
// The saved order, with the two Review rows apart.
const worktrees = [worktree("main", null), worktree("fix-10", "31"), worktree("audit", "52"), worktree("fix-2", "40"), worktree("spike", null), worktree("notes", "7")];
const repository: Repository = { ...template, path: ROOT, name: "shop", worktrees };
const sidebarTags = { ...emptySidebarTags(), worktrees: { [ROOT]: { [pathOf("audit")]: "review", [pathOf("notes")]: "review" } } };

/** The top rows of each choice, with grouping on and off. */
const ORDERS: Record<string, string[]> = {
	"true my-order": ["main", "fix-10", "fix-2", "spike", "audit", "notes"],
	"true issue": ["fix-2", "fix-10", "main", "spike", "audit", "notes"],
	"true name": ["fix-2", "fix-10", "main", "spike", "audit", "notes"],
	"false my-order": ["main", "fix-10", "audit", "fix-2", "spike", "notes"],
	"false issue": ["audit", "fix-2", "fix-10", "notes", "main", "spike"],
	"false name": ["audit", "fix-2", "fix-10", "main", "notes", "spike"],
};
const CHOICES: RowArrangement[] = [true, false].flatMap(groupByTag => WORKTREE_SORTS.map(sort => ({ groupByTag, sort })));
const namesOf = (rows: readonly Worktree[] | undefined) => rows?.map(row => row.branch);

const sidebarState = ({ groupByTag, sort }: RowArrangement, over: { pins?: string[]; parents?: Record<string, string>; arenas?: ArenaList } = {}) => ({
	layout: { pinnedWorktrees: (over.pins === undefined ? {} : { [ROOT]: over.pins.map(pathOf) }) as Record<string, string[]> },
	preferences: { tags: [...DEFAULT_TAGS], groupByTag, worktreeSort: sort },
	sidebarTags,
	arenas: (over.arenas === undefined ? {} : { [ROOT]: over.arenas }) as Record<string, ArenaList>,
	agentParents: (over.parents === undefined ? {} : { [ROOT]: over.parents }) as Record<string, Record<string, string>>,
});

const shown = (rowArrangement: RowArrangement, over: Partial<ShownList> = {}): ShownList => ({ repositories: [repository], tags: DEFAULT_TAGS, sidebarTags, rowArrangement, groups: { groups: [], membership: {} }, folded: [], ...over });
const thing = (branch: string): Movable => ({ kind: "worktree", repository: ROOT, path: pathOf(branch) });

describe("the window's sidebar", () => {
	test.each(CHOICES)("group by tag $groupByTag, sort by $sort", choice => {
		expect(namesOf(nestedRowsOf(sidebarState(choice), repository).top)).toEqual(ORDERS[`${choice.groupByTag} ${choice.sort}`]!);
	});

	test("pinned rows stay first and follow the same two choices", () => {
		const pins = ["spike", "notes", "fix-10"];
		expect(namesOf(nestedRowsOf(sidebarState({ groupByTag: true, sort: "name" }, { pins }), repository).top)).toEqual(["fix-10", "spike", "notes", "fix-2", "main", "audit"]);
		expect(namesOf(nestedRowsOf(sidebarState({ groupByTag: false, sort: "issue" }, { pins }), repository).top)).toEqual(["fix-10", "notes", "spike", "audit", "fix-2", "main"]);
	});

	test("agent worktrees stay under their parent, sorted by the same sort", () => {
		const parents = { [pathOf("notes")]: pathOf("main"), [pathOf("audit")]: pathOf("main") };
		const rows = (sort: RowArrangement["sort"]) => nestedRowsOf(sidebarState({ groupByTag: true, sort }, { parents }), repository);
		expect(namesOf(rows("name").top)).toEqual(["fix-2", "fix-10", "main", "spike"]);
		expect(namesOf(rows("name").children.get(pathOf("main")))).toEqual(["audit", "notes"]);
		expect(namesOf(rows("my-order").children.get(pathOf("main")))).toEqual(["audit", "notes"]);
		// By issue the highest number goes first, and audit's is higher; dragged, notes was before it.
		const dragged = { ...repository, worktrees: [...worktrees.filter(each => each.branch !== "audit"), worktrees[2]!] };
		const children = (sort: RowArrangement["sort"]) => namesOf(nestedRowsOf(sidebarState({ groupByTag: true, sort }, { parents }), dragged).children.get(pathOf("main")));
		expect(children("my-order")).toEqual(["notes", "audit"]);
		expect(children("issue")).toEqual(["audit", "notes"]);
	});

	test.each(CHOICES.filter(choice => choice.sort !== "my-order"))("a filter and the order Shift-click picks in follow grouping $groupByTag, sort $sort", choice => {
		const nested = nestedRowsOf(sidebarState(choice), repository);
		const matches = worktrees.filter(each => each.branch !== "fix-10");
		const rows = shownAgentRows(nested, matches, "", []);
		const expected = ORDERS[`${choice.groupByTag} ${choice.sort}`]!.filter(name => name !== "fix-10");
		expect(namesOf(rows.top)).toEqual(expected);
		expect([...rows.drawn]).toEqual(expected.map(pathOf));
	});
});

describe("the phone's list", () => {
	test.each(CHOICES)("group by tag $groupByTag, sort by $sort", choice => {
		expect(namesOf(drawnRowsOf(shown(choice), repository).plain)).toEqual(ORDERS[`${choice.groupByTag} ${choice.sort}`]!);
	});

	test("in My order a move changes only the block's places in the saved order", () => {
		const call = callFor(shown(DEFAULT_ROW_ARRANGEMENT), thing("notes"), { kind: "worktree", before: pathOf("audit") });
		expect(call).toEqual({ method: "reorderWorktrees", repository: ROOT, order: ["main", "fix-10", "notes", "fix-2", "spike", "audit"].map(pathOf) });
	});

	test("a move leaves an arena's attempt where it is in the saved order", () => {
		const arenas = { state: "listed", arenas: [{ outcome: "read", name: "search", attempts: [{ git: "ok", path: pathOf("fix-10") }] }] } as unknown as ArenaList;
		const list = shown(DEFAULT_ROW_ARRANGEMENT, { arenas: { [ROOT]: arenas } });
		expect(callFor(list, thing("spike"), { kind: "worktree", before: pathOf("main") })).toEqual({ method: "reorderWorktrees", repository: ROOT, order: ["spike", "fix-10", "audit", "main", "fix-2", "notes"].map(pathOf) });
	});

	test("with grouping off, a row moves among all the rows", () => {
		const list = shown({ groupByTag: false, sort: "my-order" });
		expect(stepCall(list, thing("audit"), 1)).toEqual({ method: "reorderWorktrees", repository: ROOT, order: ["main", "fix-10", "fix-2", "audit", "spike", "notes"].map(pathOf) });
		expect(describeHere(list, thing("audit"))).toBe("3 of 6");
	});

	test.each(["issue", "name"] as const)("sorted by %s, no row moves, and the sheet says why", sort => {
		const list = shown({ groupByTag: true, sort });
		expect(canMove(list, thing("main"))).toBe(false);
		expect(stepCall(list, thing("main"), 1)).toBeNull();
		expect(callFor(list, thing("main"), { kind: "worktree", before: null })).toBeNull();
		expect(whyFixed(list, thing("main"))).toBe(`Sorted by ${sort === "issue" ? "Issue" : "Name"} on the desktop, so rows do not move. Choose My order there to move them.`);
		// A repository still moves.
		expect(whyFixed(list, { kind: "repository", path: ROOT })).toBeNull();
		expect(structureKey(list)).not.toBe(structureKey(shown(DEFAULT_ROW_ARRANGEMENT)));
	});

	test("an arena's attempt keeps its own reason while sorted", () => {
		const arenas = { state: "listed", arenas: [{ outcome: "read", name: "search", attempts: [{ git: "ok", path: pathOf("spike") }] }] } as unknown as ArenaList;
		expect(whyFixed(shown({ groupByTag: true, sort: "name" }, { arenas: { [ROOT]: arenas } }), thing("spike"))).toBe(ATTEMPT_FIXED);
	});
});

describe("the choices", () => {
	test("both are saved, and a second reader of the same app finds them", async () => {
		const engine = createMockEngine();
		await engine.savePreferences({ groupByTag: false, worktreeSort: "name" });
		expect(await engine.loadPreferences()).toMatchObject({ groupByTag: false, worktreeSort: "name" });
		expect(await engine.readRowArrangement()).toEqual({ groupByTag: false, sort: "name" });
	});

	test("an arrangement a phone got is checked", () => {
		expect(readRowArrangement({ groupByTag: false, sort: "issue" })).toEqual({ groupByTag: false, sort: "issue" });
		for (const bad of [null, "name", {}, { groupByTag: "yes", sort: "name" }, { groupByTag: true, sort: "recent" }]) expect(readRowArrangement(bad)).toBeUndefined();
	});

	test("the menu ticks Group by tag, marks the sort, and each choice changes one of the two", () => {
		const arrangement: RowArrangement = { groupByTag: true, sort: "issue" };
		expect(arrangeItems(arrangement).map(item => [item.label, item.checked, item.checkbox ?? false])).toEqual([["Group by tag", true, true], ["Sort by My order", false, false], ["Sort by Issue", true, false], ["Sort by Name", false, false]]);
		expect(arrangeChange(arrangement, "group")).toEqual({ groupByTag: false });
		expect(arrangeChange(arrangement, "name")).toEqual({ sort: "name" });
		expect(describeArrangeButton("my-order")).toBe("Group and sort");
		expect(describeArrangeButton("name")).toBe("Group and sort: by Name");
	});
});
