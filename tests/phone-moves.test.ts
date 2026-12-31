import { describe, expect, test } from "bun:test";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { dropPlace, groupDropPlace, worktreeDropPlace, worktreeStaysPut } from "../src/mainview/repository-drag";
import { dropSlotsOf, groupDropSlotsOf, groupDropTarget } from "../src/mainview/sidebar-groups";
import {
	LIST_CHANGED,
	MOVE_OFFLINE,
	ORDER_TOO_LONG,
	type MoveCall,
	type MovingEngine,
	type Movable,
	type Place,
	type ShownList,
	arrangedOf,
	callFor,
	canMove,
	describeHere,
	describePlace,
	drawnRowsOf,
	foldedGroupIds,
	groupFoldKey,
	isListed,
	nameOf,
	runMove,
	stepCall,
	stepPlace,
	structureKey,
} from "../src/phone/moves";
import { DEFAULT_ROW_ARRANGEMENT } from "../src/shared/row-sort";
import type { Repository } from "../src/shared/model";
import { type RepositoryGroup, type RepositoryGroups, moveGroupAmong, placeInOrder, preorder, shownOrder } from "../src/shared/repository-groups";
import { applyOrder, moveBefore } from "../src/shared/repository-order";
import { DEFAULT_TAGS, type SidebarTags, type Tag, emptySidebarTags } from "../src/shared/worktree-tags";
import { type Boxes, landingAt } from "../src/phone/move-drag";

/*
 * Moving in the phone's Workspace list (issue 913). The central test sweeps the pointer over the boxes the desktop
 * draws, collects every result a drag can produce with the desktop's own functions, and shows that stepping reaches
 * exactly that set, so a move from the phone can land anywhere a drag can, and nowhere else.
 */

const template = sampleRepositories[0]!;

function repo(name: string, branches: string[] = ["main"]): Repository {
	return { ...template, path: `/r/${name}`, name, worktrees: branches.map(branch => ({ ...template.worktrees[0]!, id: `${name}:${branch}`, path: `/r/${name}/${branch}`, branch })) };
}

const group = (id: string, name: string, parent?: string): RepositoryGroup => (parent === undefined ? { id, name } : { id, name, parent });

/**
 * Work holds billing and api, then Client A (web, and Deep with deep1) and Client B (ben). Personal is empty. Archive is
 * folded, with arch1, and Old inside it (old1). Three repositories are loose.
 */
function fixture(folded: readonly string[] = [groupFoldKey("z")]): ShownList {
	const repositories = [repo("loose1"), repo("billing", ["main", "fix", "docs", "old"]), repo("api", ["main", "wip"]), repo("web"), repo("deep1"), repo("ben"), repo("old1"), repo("arch1"), repo("loose2"), repo("loose3")];
	const groups: RepositoryGroups = {
		groups: [group("w", "Work"), group("a", "Client A", "w"), group("d", "Deep", "a"), group("b", "Client B", "w"), group("p", "Personal"), group("z", "Archive"), group("o", "Old", "z")],
		membership: { "/r/billing": "w", "/r/api": "w", "/r/web": "a", "/r/deep1": "d", "/r/ben": "b", "/r/old1": "o", "/r/arch1": "z" },
	};
	return { repositories, tags: DEFAULT_TAGS, sidebarTags: emptySidebarTags(), rowArrangement: DEFAULT_ROW_ARRANGEMENT, groups, folded };
}

const repositoryMovables = (list: ShownList): Movable[] => list.repositories.map(repository => ({ kind: "repository", path: repository.path }));
const groupMovables = (list: ShownList): Movable[] => list.groups.groups.map(each => ({ kind: "group", id: each.id }));
const worktreeMovables = (list: ShownList): Movable[] => list.repositories.flatMap(repository => repository.worktrees.map((worktree): Movable => ({ kind: "worktree", repository: repository.path, path: worktree.path })));

const pathsOf = (list: ShownList) => list.repositories.map(repository => repository.path);
const homeOf = (list: ShownList, path: string): string | null => list.groups.membership[path] ?? null;
const worktreePaths = (list: ShownList, repository: string) => list.repositories.find(each => each.path === repository)!.worktrees.map(worktree => worktree.path);

/** What a saved call does to a list, as the engine does it. */
function applied(list: ShownList, call: MoveCall): ShownList {
	switch (call.method) {
		case "reorderRepositories":
			return { ...list, repositories: applyOrder(list.repositories, call.order) };
		case "placeRepository": {
			const membership = { ...list.groups.membership };
			if (call.group === null) delete membership[call.path];
			else membership[call.path] = call.group;
			return { ...list, groups: { ...list.groups, membership }, repositories: applyOrder(list.repositories, call.order) };
		}
		case "moveRepositoryGroup": {
			const moved = moveGroupAmong(list.groups.groups, call.id, call.parent, call.before);
			if (moved.outcome !== "changed") throw new Error("the move was not a change");
			return { ...list, groups: { ...list.groups, groups: moved.groups } };
		}
		case "reorderWorktrees":
			return { ...list, repositories: list.repositories.map(each => (each.path === call.repository ? { ...each, worktrees: applyOrder(each.worktrees, call.order) } : each)) };
	}
}

/** The groups as they are shown, since where a group sits in the saved array does not matter, only its place among its siblings. */
const groupsKey = (groups: readonly RepositoryGroup[]): string => JSON.stringify(preorder(groups));

/** What a list looks like for a move: the thing's place, whatever else was saved. */
function keyOf(list: ShownList, movable: Movable): string {
	if (movable.kind === "repository") return JSON.stringify([shownOrder(pathsOf(list), list.groups), homeOf(list, movable.path)]);
	if (movable.kind === "group") return groupsKey(list.groups.groups);
	return JSON.stringify(worktreePaths(list, movable.repository));
}

/** The list after the thing moved to the place, or null when nothing moves there. */
function movedTo(list: ShownList, movable: Movable, place: Place): ShownList | null {
	const call = callFor(list, movable, place);
	return call === null ? null : applied(list, call);
}

/** Every state stepping up to the top and then down to the bottom passes, the starting one included. */
function stepped(list: ShownList, movable: Movable): Set<string> {
	const seen = new Set([keyOf(list, movable)]);
	let state = list;
	for (const step of [-1, 1] as const) {
		for (let count = 0; count < 200; count++) {
			const place = stepPlace(state, movable, step);
			if (place === null) break;
			state = movedTo(state, movable, place)!;
			seen.add(keyOf(state, movable));
		}
	}
	return seen;
}

/** The boxes the desktop draws: a header of 40 for each group, a section of 100 for each repository, folded groups show only the header. */
function layout(list: ShownList) {
	const arranged = arrangedOf(list);
	const boxes = new Map<string, { top: number; height: number }>();
	let bottom = 0;
	const add = (name: string, height: number) => {
		boxes.set(name, { top: bottom, height });
		bottom += height;
	};
	const walk = (shown: typeof arranged.grouped) => {
		for (const each of shown) {
			add(`group:${each.group.id}`, 40);
			if (!each.open) continue;
			for (const row of each.items) add(row.repository.path, 100);
			walk(each.children);
		}
	};
	walk(arranged.grouped);
	for (const row of arranged.loose) add(row.repository.path, 100);
	return { arranged, boxes, bottom };
}

const sweep = (bottom: number): number[] => Array.from({ length: bottom + 11 }, (_, index) => index - 5);

/** Every state a drag of the repository can end in. */
function repositoryDrags(list: ShownList, path: string): Set<string> {
	const { arranged, boxes, bottom } = layout(list);
	const slots = dropSlotsOf(arranged, path, name => boxes.get(name));
	const found = new Set<string>();
	for (const y of sweep(bottom)) {
		const place = dropPlace(slots, y);
		found.add(JSON.stringify([placeInOrder(pathsOf(list), list.groups, path, place.group, place.before), place.group]));
	}
	return found;
}

/** Every state a drag of the group can end in: the drops that change the groups. */
function groupDrags(list: ShownList, id: string): Set<string> {
	const { arranged, boxes, bottom } = layout(list);
	const slots = groupDropSlotsOf(arranged.grouped, name => boxes.get(name));
	const found = new Set<string>();
	for (const y of sweep(bottom)) {
		const target = groupDropTarget(list.groups.groups, id, groupDropPlace(slots, y));
		if (target === null) continue;
		const moved = moveGroupAmong(list.groups.groups, id, target.parent, target.before);
		if (moved.outcome === "changed") found.add(groupsKey(moved.groups));
	}
	return found;
}

/** Every state a drag of the worktree can end in. */
function worktreeDrags(list: ShownList, repository: string, path: string): Set<string> {
	const paths = worktreePaths(list, repository);
	const slots = paths.filter(each => each !== path).map(each => ({ path: each, middle: paths.indexOf(each) * 30 + 15 }));
	const found = new Set<string>();
	for (let y = -5; y < paths.length * 30 + 5; y++) {
		const before = worktreeDropPlace(slots, y);
		if (!worktreeStaysPut(paths, path, before)) found.add(JSON.stringify(moveBefore(paths, path, before)));
	}
	return found;
}

/** The place at the end of a group, where something hidden in it counts as being. */
const endOfGroup = (movable: Movable, owner: string): Place => (movable.kind === "repository" ? { kind: "repository", group: owner, before: null } : { kind: "group", parent: owner, before: null });

function dragsOf(list: ShownList, movable: Movable): Set<string> {
	if (movable.kind === "repository") return repositoryDrags(list, movable.path);
	if (movable.kind === "group") return groupDrags(list, movable.id);
	return worktreeDrags(list, movable.repository, movable.path);
}

/** What stepping reaches and what a drag reaches, without the state they start in and, for what is hidden in a folded group, that group's place. */
function reaches(list: ShownList, movable: Movable, hiddenIn?: string) {
	const start = keyOf(list, movable);
	const drags = dragsOf(list, movable);
	const steps = stepped(list, movable);
	const skip = new Set([start]);
	if (hiddenIn !== undefined) {
		const there = movedTo(list, movable, endOfGroup(movable, hiddenIn));
		if (there !== null) skip.add(keyOf(there, movable));
	}
	return { drags: [...drags].filter(key => !skip.has(key)).sort(), steps: [...steps].filter(key => !skip.has(key)).sort() };
}

const HIDDEN: Record<string, string> = { "/r/old1": "z", "/r/arch1": "z", o: "z" };

describe("what stepping reaches is what a drag can reach", () => {
	const list = fixture();

	test("for every repository, with nested groups, an empty group, a folded group, and loose ones", () => {
		for (const movable of repositoryMovables(list)) {
			const { drags, steps } = reaches(list, movable, HIDDEN[(movable as { path: string }).path]);
			expect(steps).toEqual(drags);
			expect(drags.length).toBeGreaterThan(5);
		}
	});

	test("for every group", () => {
		for (const movable of groupMovables(list)) {
			const { drags, steps } = reaches(list, movable, HIDDEN[(movable as { id: string }).id]);
			expect(steps).toEqual(drags);
			expect(drags.length).toBeGreaterThan(0);
		}
	});

	test("for every worktree", () => {
		for (const movable of worktreeMovables(list)) {
			const { drags, steps } = reaches(list, movable);
			expect(steps).toEqual(drags);
		}
	});

	test("with nothing folded, every group's contents are places too", () => {
		const open = fixture([]);
		for (const movable of [...repositoryMovables(open), ...groupMovables(open)]) {
			const { drags, steps } = reaches(open, movable);
			expect(steps).toEqual(drags);
		}
	});

	test("with everything folded, only each group's end is a place", () => {
		const shut = fixture(list.groups.groups.map(each => groupFoldKey(each.id)));
		for (const movable of repositoryMovables(shut)) {
			const hidden = movable.kind === "repository" ? shut.groups.membership[movable.path] : undefined;
			const owner = hidden === undefined ? undefined : ["w", "a", "d", "b"].includes(hidden) ? "w" : "z";
			const { drags, steps } = reaches(shut, movable, owner);
			expect(steps).toEqual(drags);
		}
	});

	test("a repository moved down and then up is where it began, and the other way round", () => {
		const open = fixture([]);
		for (const movable of [...repositoryMovables(open), ...groupMovables(open), ...worktreeMovables(open)]) {
			for (const [first, back] of [[1, -1], [-1, 1]] as const) {
				const place = stepPlace(open, movable, first);
				if (place === null) continue;
				const moved = movedTo(open, movable, place)!;
				const returned = stepPlace(moved, movable, back);
				expect(returned).not.toBeNull();
				expect(keyOf(movedTo(moved, movable, returned!)!, movable)).toBe(keyOf(open, movable));
			}
		}
	});
});

describe("stepCall", () => {
	test("is the call for the next place, and null at an end", () => {
		const list: ShownList = { repositories: sampleRepositories, tags: DEFAULT_TAGS, sidebarTags: emptySidebarTags(), rowArrangement: DEFAULT_ROW_ARRANGEMENT, groups: { groups: [], membership: {} }, folded: [] };
		const [first, second] = sampleRepositories.map(each => each.path);
		expect(stepCall(list, { kind: "repository", path: second! }, -1)).toEqual(callFor(list, { kind: "repository", path: second! }, { kind: "repository", group: null, before: first! }));
		expect(stepCall(list, { kind: "repository", path: second! }, -1)).not.toBeNull();
		expect(stepCall(list, { kind: "repository", path: first! }, -1)).toBeNull();
	});
});

describe("stepPlace", () => {
	const list = fixture();
	const repository = (name: string): Movable => ({ kind: "repository", path: `/r/${name}` });

	test("walks the repository places in the order shown", () => {
		expect(stepPlace(list, repository("billing"), 1)).toEqual({ kind: "repository", group: "w", before: null });
		expect(stepPlace(list, repository("billing"), -1)).toBeNull();
		expect(stepPlace(list, repository("web"), -1)).toEqual({ kind: "repository", group: "w", before: null });
		expect(stepPlace(list, repository("loose1"), -1)).toEqual({ kind: "repository", group: "z", before: null });
		expect(stepPlace(list, repository("loose2"), 1)).toEqual({ kind: "repository", group: null, before: null });
		expect(stepPlace(list, repository("loose3"), 1)).toBeNull();
	});

	test("a folded group is one place, and what is in it, at any depth, is at that place", () => {
		for (const name of ["old1", "arch1"]) {
			expect(stepPlace(list, repository(name), -1)).toEqual({ kind: "repository", group: "p", before: null });
			expect(stepPlace(list, repository(name), 1)).toEqual({ kind: "repository", group: null, before: "/r/loose1" });
		}
		const open = fixture([]);
		expect(stepPlace(open, repository("arch1"), 1)).toEqual({ kind: "repository", group: "o", before: "/r/old1" });
		expect(stepPlace(list, { kind: "group", id: "o" }, -1)).toEqual({ kind: "group", parent: null, before: "z" });
		expect(stepPlace(list, { kind: "group", id: "o" }, 1)).toEqual({ kind: "group", parent: null, before: null });
	});

	test("a folded repository changes no place", () => {
		const folded = fixture([groupFoldKey("z"), "/r/billing", "/r/loose1"]);
		for (const movable of repositoryMovables(list)) {
			for (const step of [-1, 1] as const) expect(stepPlace(folded, movable, step)).toEqual(stepPlace(list, movable, step));
		}
	});

	test("never lands a group inside itself, nor where the desktop refuses it", () => {
		const open = fixture([]);
		const seen: Place[] = [];
		let state = open;
		for (let count = 0; count < 100; count++) {
			const place = stepPlace(state, { kind: "group", id: "w" }, 1);
			if (place === null) break;
			seen.push(place);
			state = movedTo(state, { kind: "group", id: "w" }, place)!;
		}
		expect(seen.length).toBeGreaterThan(0);
		// Work and its two levels fill the depth, so it fits nowhere inside another group, and never inside itself.
		for (const place of seen) expect(place).toMatchObject({ parent: null });
		expect(callFor(open, { kind: "group", id: "w" }, { kind: "group", parent: "p", before: null })).toBeNull();
		expect(callFor(open, { kind: "group", id: "w" }, { kind: "group", parent: "a", before: null })).toBeNull();
	});

	test("skips a place where a group of the same name is", () => {
		const groups: RepositoryGroups = { groups: [group("x", "Taxes"), group("y", "Other"), group("t", "taxes", "y")], membership: {} };
		const names: ShownList = { repositories: [repo("one")], tags: DEFAULT_TAGS, sidebarTags: emptySidebarTags(), rowArrangement: DEFAULT_ROW_ARRANGEMENT, groups, folded: [] };
		const taxes: Movable = { kind: "group", id: "x" };
		expect(callFor(names, taxes, { kind: "group", parent: "y", before: null })).toBeNull();
		expect(callFor(names, taxes, { kind: "group", parent: "y", before: "t" })).toBeNull();
		let state = names;
		const landed: Place[] = [];
		for (let count = 0; count < 20; count++) {
			const place = stepPlace(state, taxes, 1);
			if (place === null) break;
			landed.push(place);
			state = movedTo(state, taxes, place)!;
		}
		// Inside Other itself is refused by name, inside the group of the same name there is not.
		expect(landed).toEqual([{ kind: "group", parent: "t", before: null }, { kind: "group", parent: null, before: null }]);
		expect(stepPlace(names, taxes, -1)).toBeNull();
	});

	test("answers null for what is not listed, and at an end", () => {
		expect(stepPlace(list, repository("nothing"), 1)).toBeNull();
		expect(stepPlace(list, { kind: "group", id: "none" }, -1)).toBeNull();
		expect(stepPlace(list, { kind: "worktree", repository: "/r/billing", path: "/r/billing/none" }, 1)).toBeNull();
		expect(stepPlace(list, { kind: "worktree", repository: "/r/none", path: "/r/billing/main" }, 1)).toBeNull();
		expect(stepPlace(list, { kind: "worktree", repository: "/r/billing", path: "/r/billing/main" }, -1)).toBeNull();
		expect(stepPlace(list, { kind: "worktree", repository: "/r/billing", path: "/r/billing/old" }, 1)).toBeNull();
	});

	test("never returns a place that changes nothing", () => {
		for (const state of [list, fixture([])]) {
			for (const movable of [...repositoryMovables(state), ...groupMovables(state), ...worktreeMovables(state)]) {
				for (const step of [-1, 1] as const) {
					const place = stepPlace(state, movable, step);
					if (place !== null) expect(callFor(state, movable, place)).not.toBeNull();
				}
			}
		}
	});

	test("a lone thing cannot move", () => {
		const alone: ShownList = { repositories: [repo("only")], tags: DEFAULT_TAGS, sidebarTags: emptySidebarTags(), rowArrangement: DEFAULT_ROW_ARRANGEMENT, groups: { groups: [], membership: {} }, folded: [] };
		expect(canMove(alone, { kind: "repository", path: "/r/only" })).toBe(false);
		expect(canMove(alone, { kind: "worktree", repository: "/r/only", path: "/r/only/main" })).toBe(false);
		expect(canMove(list, repository("billing"))).toBe(true);
		expect(canMove(list, { kind: "worktree", repository: "/r/billing", path: "/r/billing/fix" })).toBe(true);
	});
});

describe("callFor", () => {
	const list = fixture();

	test("a repository staying in its group reorders, and one changing group places", () => {
		const billing: Movable = { kind: "repository", path: "/r/billing" };
		const stays = callFor(list, billing, { kind: "repository", group: "w", before: null });
		expect(stays).toEqual({ method: "reorderRepositories", order: placeInOrder(pathsOf(list), list.groups, "/r/billing", "w", null)! });
		const leaves = callFor(list, billing, { kind: "repository", group: null, before: "/r/loose2" });
		expect(leaves).toEqual({ method: "placeRepository", path: "/r/billing", group: null, order: placeInOrder(pathsOf(list), list.groups, "/r/billing", null, "/r/loose2")! });
		const enters = callFor(list, { kind: "repository", path: "/r/loose1" }, { kind: "repository", group: "p", before: null });
		expect(enters).toMatchObject({ method: "placeRepository", path: "/r/loose1", group: "p" });
		for (const call of [stays, leaves, enters]) expect([...(call as { order: string[] }).order].sort()).toEqual([...pathsOf(list)].sort());
	});

	test("a worktree moves among all of its repository's worktrees", () => {
		const call = callFor(list, { kind: "worktree", repository: "/r/billing", path: "/r/billing/main" }, { kind: "worktree", before: "/r/billing/docs" });
		expect(call).toEqual({ method: "reorderWorktrees", repository: "/r/billing", order: ["/r/billing/fix", "/r/billing/main", "/r/billing/docs", "/r/billing/old"] });
	});

	test("a group moves by the desktop's rules", () => {
		expect(callFor(list, { kind: "group", id: "p" }, { kind: "group", parent: null, before: "w" })).toEqual({ method: "moveRepositoryGroup", id: "p", parent: null, before: "w" });
		expect(callFor(list, { kind: "group", id: "p" }, { kind: "group", parent: "b", before: null })).toEqual({ method: "moveRepositoryGroup", id: "p", parent: "b", before: null });
	});

	test("is null when nothing would change", () => {
		expect(callFor(list, { kind: "repository", path: "/r/loose3" }, { kind: "repository", group: null, before: null })).toBeNull();
		expect(callFor(list, { kind: "repository", path: "/r/loose1" }, { kind: "repository", group: null, before: "/r/loose2" })).toBeNull();
		expect(callFor(list, { kind: "group", id: "p" }, { kind: "group", parent: null, before: "z" })).toBeNull();
		expect(callFor(list, { kind: "worktree", repository: "/r/billing", path: "/r/billing/main" }, { kind: "worktree", before: "/r/billing/fix" })).toBeNull();
		expect(callFor(list, { kind: "worktree", repository: "/r/billing", path: "/r/billing/old" }, { kind: "worktree", before: null })).toBeNull();
	});

	test("is null when the thing or the place is gone, or of another kind", () => {
		expect(callFor(list, { kind: "repository", path: "/r/gone" }, { kind: "repository", group: null, before: null })).toBeNull();
		expect(callFor(list, { kind: "repository", path: "/r/loose1" }, { kind: "repository", group: "gone", before: null })).toBeNull();
		expect(callFor(list, { kind: "repository", path: "/r/loose1" }, { kind: "repository", group: "w", before: "/r/loose2" })).toBeNull();
		expect(callFor(list, { kind: "repository", path: "/r/loose1" }, { kind: "repository", group: null, before: "/r/gone" })).toBeNull();
		expect(callFor(list, { kind: "group", id: "gone" }, { kind: "group", parent: null, before: null })).toBeNull();
		expect(callFor(list, { kind: "group", id: "p" }, { kind: "group", parent: "gone", before: null })).toBeNull();
		expect(callFor(list, { kind: "group", id: "p" }, { kind: "group", parent: null, before: "o" })).toBeNull();
		expect(callFor(list, { kind: "worktree", repository: "/r/billing", path: "/r/billing/gone" }, { kind: "worktree", before: null })).toBeNull();
		expect(callFor(list, { kind: "worktree", repository: "/r/billing", path: "/r/billing/main" }, { kind: "worktree", before: "/r/billing/gone" })).toBeNull();
		expect(callFor(list, { kind: "worktree", repository: "/r/gone", path: "/r/billing/main" }, { kind: "worktree", before: null })).toBeNull();
		expect(callFor(list, { kind: "repository", path: "/r/loose1" }, { kind: "worktree", before: null })).toBeNull();
	});

	test("an order never loses a repository", () => {
		for (const movable of repositoryMovables(list)) {
			for (const step of [-1, 1] as const) {
				const place = stepPlace(list, movable, step);
				const call = place === null ? null : callFor(list, movable, place);
				if (call !== null && "order" in call) expect([...call.order].sort()).toEqual([...pathsOf(list)].sort());
			}
		}
	});
});

describe("structureKey", () => {
	const list = fixture();
	const key = structureKey(list);

	test("changes when the list, an order, a worktree, or the groups change", () => {
		const changes: ShownList[] = [
			{ ...list, repositories: list.repositories.slice(1) },
			{ ...list, repositories: [...list.repositories, repo("extra")] },
			{ ...list, repositories: [list.repositories[1]!, list.repositories[0]!, ...list.repositories.slice(2)] },
			{ ...list, repositories: list.repositories.map(each => (each.path === "/r/billing" ? { ...each, worktrees: each.worktrees.slice(1) } : each)) },
			{ ...list, repositories: list.repositories.map(each => (each.path === "/r/billing" ? { ...each, worktrees: [...each.worktrees].reverse() } : each)) },
			{ ...list, groups: { ...list.groups, groups: list.groups.groups.map(each => (each.id === "p" ? { ...each, name: "Home" } : each)) } },
			{ ...list, groups: { ...list.groups, groups: list.groups.groups.map(each => (each.id === "p" ? { ...each, parent: "w" } : each)) } },
			{ ...list, groups: { ...list.groups, groups: [...list.groups.groups].reverse() } },
			{ ...list, groups: { ...list.groups, groups: list.groups.groups.slice(1) } },
			{ ...list, groups: { ...list.groups, membership: { ...list.groups.membership, "/r/loose1": "p" } } },
			{ ...list, groups: { ...list.groups, membership: { "/r/billing": "w" } } },
		];
		for (const changed of changes) expect(structureKey(changed)).not.toBe(key);
		// A worktree in another tag group has other places, even when it is drawn where it was.
		const last = { ...list, sidebarTags: { ...emptySidebarTags(), worktrees: { "/r/billing": { "/r/billing/old": "review" } } } };
		expect(structureKey(last)).not.toBe(key);
	});

	test("does not change for sync, counts, a tag's name or color, availability, folds, or the order the membership is written in", () => {
		const same: ShownList[] = [
			{ ...list, folded: [] },
			{ ...list, tags: DEFAULT_TAGS.map(tag => ({ ...tag, name: `${tag.name} 2`, color: 5 as const })) },
			{ ...list, folded: [groupFoldKey("w"), "/r/billing"] },
			{ ...list, repositories: list.repositories.map(each => ({ ...each, available: !each.available, failure: "offline", worktrees: each.worktrees.map(worktree => ({ ...worktree, sync: { kind: "no-upstream" } as never, changes: null as never })) })) },
			{ ...list, groups: { ...list.groups, membership: Object.fromEntries(Object.entries(list.groups.membership).reverse()) } },
			{ ...list, groups: { groups: list.groups.groups.map(each => ({ ...each, color: 1 as const })), membership: list.groups.membership } },
		];
		for (const unchanged of same) expect(structureKey(unchanged)).toBe(key);
	});
});

describe("words", () => {
	const list = fixture();

	test("names, as the rows show them", () => {
		expect(nameOf(list, { kind: "repository", path: "/r/billing" })).toBe("billing");
		expect(nameOf(list, { kind: "group", id: "a" })).toBe("Client A");
		expect(nameOf(list, { kind: "worktree", repository: "/r/billing", path: "/r/billing/fix" })).toBe("fix");
		expect(nameOf(list, { kind: "repository", path: "/r/none" })).toBe("");
		expect(isListed(list, { kind: "group", id: "a" })).toBe(true);
		expect(isListed(list, { kind: "worktree", repository: "/r/billing", path: "/r/billing/none" })).toBe(false);
	});

	test("where a place would put the thing", () => {
		const billing: Movable = { kind: "repository", path: "/r/billing" };
		expect(describePlace(list, billing, { kind: "repository", group: "w", before: "/r/api" })).toBe("Before api");
		expect(describePlace(list, billing, { kind: "repository", group: "w", before: null })).toBe("To the end");
		expect(describePlace(list, billing, { kind: "repository", group: null, before: "/r/loose1" })).toBe("Out of Work, before loose1");
		expect(describePlace(list, billing, { kind: "repository", group: null, before: null })).toBe("Out of Work, to the end");
		expect(describePlace(list, billing, { kind: "repository", group: "p", before: null })).toBe("Into Personal");
		expect(describePlace(list, billing, { kind: "repository", group: "a", before: "/r/web" })).toBe("Into Work › Client A, before web");
		expect(describePlace(list, { kind: "repository", path: "/r/loose1" }, { kind: "repository", group: "w", before: "/r/api" })).toBe("Into Work, before api");
		expect(describePlace(list, { kind: "repository", path: "/r/loose1" }, { kind: "repository", group: null, before: "/r/loose3" })).toBe("Before loose3");
		expect(describePlace(list, { kind: "group", id: "p" }, { kind: "group", parent: "w", before: "b" })).toBe("Into Work, before Client B");
		expect(describePlace(list, { kind: "group", id: "b" }, { kind: "group", parent: null, before: null })).toBe("Out of Work, to the end");
		expect(describePlace(list, { kind: "group", id: "b" }, { kind: "group", parent: "w", before: "a" })).toBe("Before Client A");
		expect(describePlace(list, { kind: "worktree", repository: "/r/billing", path: "/r/billing/main" }, { kind: "worktree", before: "/r/billing/docs" })).toBe("Before docs");
		expect(describePlace(list, { kind: "worktree", repository: "/r/billing", path: "/r/billing/main" }, { kind: "worktree", before: null })).toBe("To the end");
	});

	test("where the thing is now", () => {
		expect(describeHere(list, { kind: "repository", path: "/r/loose2" })).toBe("2 of 3");
		expect(describeHere(list, { kind: "repository", path: "/r/api" })).toBe("2 of 2 in Work");
		expect(describeHere(list, { kind: "repository", path: "/r/deep1" })).toBe("1 of 1 in Work › Client A › Deep");
		expect(describeHere(list, { kind: "group", id: "p" })).toBe("2 of 3");
		expect(describeHere(list, { kind: "group", id: "b" })).toBe("2 of 2 in Work");
		expect(describeHere(list, { kind: "worktree", repository: "/r/billing", path: "/r/billing/docs" })).toBe("3 of 4");
		expect(describeHere(list, { kind: "repository", path: "/r/none" })).toBe("");
	});

	test("fold keys", () => {
		expect(groupFoldKey("z")).toBe("group:z");
		expect(foldedGroupIds(["/r/billing", "group:z", "group:w"])).toEqual(["z", "w"]);
	});
});

describe("worktrees grouped by tag (issue 1526)", () => {
	const RELEASE: Tag = { id: "tag-1", name: "Release", color: 3 };
	const NAMES = ["r1", "w1", "x1", "r2", "w2", "w3"];
	const pathOf = (name: string) => `/r/shop/${name}`;
	const sidebarTags: SidebarTags = { ...emptySidebarTags(), worktrees: { "/r/shop": { [pathOf("r1")]: "review", [pathOf("r2")]: "review", [pathOf("x1")]: "tag-1" } } };
	const list: ShownList = { repositories: [repo("shop", NAMES)], tags: [...DEFAULT_TAGS, RELEASE], sidebarTags, rowArrangement: DEFAULT_ROW_ARRANGEMENT, groups: { groups: [], membership: {} }, folded: [] };
	const thing = (name: string): Movable => ({ kind: "worktree", repository: "/r/shop", path: pathOf(name) });
	const DRAWN = ["w1", "w2", "w3", "r1", "r2", "x1"];
	const boxes = { worktrees: () => DRAWN.map((name, index) => ({ path: pathOf(name), top: index * 60, height: 60 })) } as unknown as Boxes;
	const order = (names: string[]) => ({ method: "reorderWorktrees" as const, repository: "/r/shop", order: names.map(pathOf) });

	test("the rows are drawn one tag after another, each in its saved order", () => {
		expect(drawnRowsOf(list, list.repositories[0]!).plain.map(worktree => worktree.branch)).toEqual(DRAWN);
	});

	test("a move stays in the tag group, and only that group changes places in the saved order (issue 1635)", () => {
		expect(callFor(list, thing("r1"), { kind: "worktree", before: null })).toEqual(order(["r2", "w1", "x1", "r1", "w2", "w3"]));
		expect(callFor(list, thing("w3"), { kind: "worktree", before: pathOf("w1") })).toEqual(order(["r1", "w3", "x1", "r2", "w1", "w2"]));
		expect(callFor(list, thing("w1"), { kind: "worktree", before: pathOf("r1") })).toBeNull();
		expect(callFor(list, thing("r2"), { kind: "worktree", before: null })).toBeNull();
	});

	test("Move up and Move down stop at the group's edges, and a row alone in its tag cannot move", () => {
		expect(stepPlace(list, thing("w3"), 1)).toBeNull();
		expect(stepPlace(list, thing("r1"), -1)).toBeNull();
		expect(stepPlace(list, thing("r1"), 1)).toEqual({ kind: "worktree", before: null });
		expect(canMove(list, thing("x1"))).toBe(false);
	});

	test("wherever the finger is, a drag lands in the group and its line is drawn on one of the group's rows", () => {
		for (const name of DRAWN) {
			const group = DRAWN.filter(each => each[0] === name[0]).map(pathOf);
			for (let y = -20; y < DRAWN.length * 60 + 20; y += 5) {
				const { place, mark } = landingAt(list, thing(name), y, boxes);
				if (place!.before !== null) expect(group).toContain(place!.before);
				if (mark !== null) expect(group).toContain(mark.id);
			}
		}
		expect(landingAt(list, thing("w1"), 400, boxes)).toEqual({ place: { kind: "worktree", before: null }, mark: { on: "worktree", id: pathOf("w3"), drop: "after" } });
	});

	test("the place counts the rows of the tag and names it", () => {
		expect(describeHere(list, thing("w2"))).toBe("2 of 3 in Work");
		expect(describeHere(list, thing("r2"))).toBe("2 of 2 in Review");
		expect(describeHere({ ...list, sidebarTags: emptySidebarTags() }, thing("r1"))).toBe("1 of 6");
	});
});

describe("runMove", () => {
	const saved = { outcome: "saved" } as const;

	function engineSaying(answer: unknown, calls: string[] = []): MovingEngine {
		const say = (name: string) => async () => {
			calls.push(name);
			if (answer instanceof Error) throw answer;
			return answer as never;
		};
		return { reorderRepositories: say("reorderRepositories"), reorderWorktrees: say("reorderWorktrees"), placeRepository: say("placeRepository"), moveRepositoryGroup: say("moveRepositoryGroup") };
	}

	const everyCall: MoveCall[] = [
		{ method: "reorderRepositories", order: ["/r/a", "/r/b"] },
		{ method: "reorderWorktrees", repository: "/r/a", order: ["/r/a/x", "/r/a/y"] },
		{ method: "placeRepository", path: "/r/a", group: "g", order: ["/r/a", "/r/b"] },
		{ method: "moveRepositoryGroup", id: "g", parent: null, before: null },
	];

	test("is null when saved, whichever call", async () => {
		for (const call of everyCall) {
			const calls: string[] = [];
			expect(await runMove(engineSaying(saved, calls), call)).toBeNull();
			expect(calls).toEqual([call.method]);
		}
	});

	test("says the list comes from TIMBER_APP_REPOS when overridden", async () => {
		for (const call of everyCall) expect(await runMove(engineSaying({ outcome: "overridden" }), call)).toMatch(/TIMBER_APP_REPOS.*Unset it/);
	});

	test("says why a save failed", async () => {
		expect(await runMove(engineSaying({ outcome: "failed", message: "disk full" }), everyCall[0]!)).toBe("Could not save the move: disk full");
	});

	test("uses the desktop's words for a group that cannot go there", async () => {
		const move = everyCall[3]!;
		expect(await runMove(engineSaying({ outcome: "too-deep" }), move)).toBe("Groups nest at most 3 levels deep.");
		expect(await runMove(engineSaying({ outcome: "inside-itself" }), move)).toBe("A group can't go inside itself or one of its own subgroups.");
		expect(await runMove(engineSaying({ outcome: "name-taken", name: "Work" }), move)).toBe("There is already a group named Work there.");
		expect(await runMove(engineSaying({ outcome: "name-empty" }), move)).toContain("Could not save the move");
	});

	test("never throws: an error becomes its message", async () => {
		expect(await runMove(engineSaying(new Error("socket closed")), everyCall[0]!)).toBe("socket closed");
		const odd: MovingEngine = { ...engineSaying(saved), reorderRepositories: () => Promise.reject("plain") };
		expect(await runMove(odd, everyCall[0]!)).toBe("plain");
	});

	test("refuses an order that is too long without calling", async () => {
		const order = Array.from({ length: 200 }, (_, index) => `/r/${"x".repeat(300)}${index}`);
		const calls: string[] = [];
		const engine = engineSaying(saved, calls);
		expect(await runMove(engine, { method: "reorderRepositories", order })).toBe(ORDER_TOO_LONG);
		expect(await runMove(engine, { method: "reorderWorktrees", repository: "/r/a", order })).toBe(ORDER_TOO_LONG);
		expect(await runMove(engine, { method: "placeRepository", path: "/r/a", group: null, order })).toBe(ORDER_TOO_LONG);
		expect(calls).toEqual([]);
		expect(await runMove(engine, { method: "moveRepositoryGroup", id: "g", parent: null, before: null })).toBeNull();
	});

	test("has fixed sentences for the screens", () => {
		expect(MOVE_OFFLINE).toContain("Not connected");
		expect(LIST_CHANGED).toContain("changed on the desktop");
	});
});

describe("against the mock engine", () => {
	async function listOf(engine: ReturnType<typeof createMockEngine>): Promise<ShownList> {
		return { repositories: await engine.listRepositories(), tags: DEFAULT_TAGS, sidebarTags: emptySidebarTags(), rowArrangement: DEFAULT_ROW_ARRANGEMENT, groups: await engine.listRepositoryGroups(), folded: [] };
	}

	test("a repository, a worktree, a group, and a repository into a group each move for real", async () => {
		const engine = createMockEngine(sampleRepositories);
		let list = await listOf(engine);

		const first: Movable = { kind: "repository", path: list.repositories[0]!.path };
		const down = stepPlace(list, first, 1)!;
		const reorder = callFor(list, first, down)!;
		expect(reorder.method).toBe("reorderRepositories");
		expect(await runMove(engine, reorder)).toBeNull();
		list = await listOf(engine);
		expect(pathsOf(list)).toEqual((reorder as { order: string[] }).order);
		expect(pathsOf(list)[0]).not.toBe(first.path);

		const repository = list.repositories.find(each => each.worktrees.length >= 2)!;
		const worktree: Movable = { kind: "worktree", repository: repository.path, path: repository.worktrees[0]!.path };
		const shift = callFor(list, worktree, stepPlace(list, worktree, 1)!)!;
		expect(await runMove(engine, shift)).toBeNull();
		expect((await engine.loadRepository(repository.path))!.worktrees.map(each => each.path)).toEqual((shift as { order: string[] }).order);

		await engine.createRepositoryGroup("Alpha");
		await engine.createRepositoryGroup("Beta");
		list = await listOf(engine);
		const [alpha, beta] = list.groups.groups.map(each => each.id);
		// Alpha is open and empty, so the first place up is inside it, and the next is before it.
		expect(stepPlace(list, { kind: "group", id: beta! }, -1)).toEqual({ kind: "group", parent: alpha!, before: null });
		const beforeAlpha: Place = { kind: "group", parent: null, before: alpha! };
		expect(await runMove(engine, callFor(list, { kind: "group", id: beta! }, beforeAlpha)!)).toBeNull();
		expect((await engine.listRepositoryGroups()).groups.map(each => each.id)).toEqual([beta!, alpha!]);

		list = await listOf(engine);
		const into: Place = { kind: "repository", group: alpha!, before: null };
		const place = callFor(list, first, into)!;
		expect(place.method).toBe("placeRepository");
		expect(await runMove(engine, place)).toBeNull();
		expect((await engine.listRepositoryGroups()).membership[first.path]).toBe(alpha!);
	});
});
