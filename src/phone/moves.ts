import { type ArenaRows, arenaTitle, groupArenaRows } from "../mainview/arena-format";
import { describeListNotice } from "../mainview/format";
import { type ShownGroup, arrangeSidebar, shownGroupsOf } from "../mainview/sidebar-groups";
import type { ArenaList } from "../shared/arenas";
import type { Repository } from "../shared/model";
import type { PhoneEngine } from "../shared/phone/methods";
import { orderFits } from "../shared/phone/order-params";
import { type RepositoryGroups, childrenOf, descendantsOf, groupLabel, moveGroupAmong, placeInOrder, shownOrder } from "../shared/repository-groups";
import { type BlockRank, blockOf, inBlocks, moveInBlock, rankAmong, rowRank } from "../shared/row-blocks";
import { type RowArrangement, type WorktreeSort, sortRows } from "../shared/row-sort";
import { type SidebarTags, type Tag, tagOf, worktreeTagId } from "../shared/worktree-tags";
import { worktreeName } from "./phone-format";

/**
 * Moving things in the phone's Workspace list (issue 913): a repository, a group, or a worktree, one place up or
 * down, or to the place a drag ends at. The rules are the desktop's own (the drop places of
 * `../mainview/repository-drag.ts`, `moveGroupAmong`, `placeInOrder`), so a move from the phone lands exactly where
 * the same move on the desktop would. Pure, so it is tested without a page.
 */

/** What is moved. */
export type Movable = { kind: "repository"; path: string } | { kind: "group"; id: string } | { kind: "worktree"; repository: string; path: string };

/** Where it goes. `before` null is the end. */
export type Place = { kind: "repository"; group: string | null; before: string | null } | { kind: "group"; parent: string | null; before: string | null } | { kind: "worktree"; before: string | null };

/** The list as it is shown. `folded` holds folded repositories' paths and folded groups as `groupFoldKey(id)`. */
export interface ShownList {
	repositories: readonly Repository[];
	/** Each repository's arenas (issue 920), by its path: an arena's attempts stay under its header and do not move. */
	arenas?: Readonly<Record<string, ArenaList>> | undefined;
	/** The tags in the order of Settings, and each worktree's: the rows of one tag sit together and move among each other (issue 1526). */
	tags: readonly Tag[];
	sidebarTags: SidebarTags;
	/** How rows are grouped and sorted (issue 1635): they move only in My order. */
	rowArrangement: RowArrangement;
	groups: RepositoryGroups;
	folded: readonly string[];
}

/** The call that makes a move, as the engine takes it. */
export type MoveCall =
	| { method: "reorderRepositories"; order: string[] }
	| { method: "reorderWorktrees"; repository: string; order: string[] }
	| { method: "placeRepository"; path: string; group: string | null; order: string[] }
	| { method: "moveRepositoryGroup"; id: string; parent: string | null; before: string | null };

/** The part of the engine a move needs. */
export type MovingEngine = Pick<PhoneEngine, "reorderRepositories" | "reorderWorktrees" | "placeRepository" | "moveRepositoryGroup">;

/** Said when the phone has no connection to Timber. */
export const MOVE_OFFLINE = "Not connected to Timber, so nothing can be moved.";

/** Said when the list changed on the desktop between picking a place and moving. */
export const LIST_CHANGED = "The list changed on the desktop, so nothing was moved.";

/** Said for a worktree while its rows are sorted (issue 1635). */
export const describeSorted = (sort: Exclude<WorktreeSort, "my-order">): string => `Sorted by ${sort === "issue" ? "Issue" : "Name"} on the desktop, so rows do not move. Choose My order there to move them.`;

/** Said for an arena's attempt, which the desktop's sidebar does not move either. */
export const ATTEMPT_FIXED = "An arena's attempts stay under their arena and do not move.";

/** Said when an order is too long for a phone to send. */
export const ORDER_TOO_LONG = "This list is too long to move from this device. Move it on the desktop.";

const GROUP_FOLD_PREFIX = "group:";

/** How a folded group is named among the folded paths: apart from any repository path. */
export const groupFoldKey = (id: string): string => `${GROUP_FOLD_PREFIX}${id}`;

/** The ids of the folded groups among the folded paths. */
export const foldedGroupIds = (folded: readonly string[]): string[] => folded.filter(key => key.startsWith(GROUP_FOLD_PREFIX)).map(key => key.slice(GROUP_FOLD_PREFIX.length));

/** The sections as the desktop's sidebar arranges them with nothing typed in the filter: groups with their repositories, then the loose ones. */
export function arrangedOf(list: Pick<ShownList, "repositories" | "groups" | "folded">) {
	const rows = list.repositories.map(repository => ({ repository, matches: [] as readonly unknown[] }));
	return arrangeSidebar(rows, list.groups, foldedGroupIds(list.folded), "");
}

type Arranged = ReturnType<typeof arrangedOf>;
type Shown = ShownGroup<Arranged["loose"][number]>;

/** What the list is made of, apart from how it looks: it changes when the list, any order, an arena's attempts, the groups, who is in them, or the tag group a worktree is in change, and not for sync, counts, a tag's name or color, or folds. */
export function structureKey(list: ShownList): string {
	const members = Object.entries(list.groups.membership).sort(([one], [other]) => (one < other ? -1 : one > other ? 1 : 0));
	return JSON.stringify([
		list.repositories.map(repository => {
			const rank = rankIn(list, repository.path);
			return [repository.path, repository.worktrees.map(worktree => worktree.path), movingIn(list, repository.path).map(path => [path, rank(path)])];
		}),
		list.groups.groups.map(group => [group.id, group.name, group.parent ?? null]),
		members,
		list.rowArrangement.sort,
	]);
}

const repositoryOf = (list: ShownList, path: string): Repository | undefined => list.repositories.find(repository => repository.path === path);

/** Which block each of a repository's rows is in: its tag's, or one for all with grouping off. The desktop's pins are its own, so they do not count here. */
const rankIn = (list: Pick<ShownList, "tags" | "sidebarTags" | "rowArrangement">, repository: string): BlockRank => rowRank(list.tags, list.sidebarTags, repository, list.rowArrangement.groupByTag);

/** A repository's rows as the list draws them: its plain worktrees, sorted and in their blocks, and its arenas with their attempts. */
export function drawnRowsOf(list: Pick<ShownList, "arenas" | "tags" | "sidebarTags" | "rowArrangement">, { path, worktrees }: Pick<Repository, "path" | "worktrees">): ReturnType<typeof groupArenaRows> {
	const { plain, arenas } = groupArenaRows(worktrees, list.arenas?.[path]);
	return { plain: inBlocks(sortRows(plain, list.rowArrangement.sort), rankIn(list, path)), arenas };
}

const rowsOf = (list: ShownList, path: string) => drawnRowsOf(list, { path, worktrees: repositoryOf(list, path)?.worktrees ?? [] });

/** The paths of a repository's worktrees that can move, in the order shown: every one but its arenas' attempts, as on the desktop. */
const movingIn = (list: ShownList, path: string): string[] => rowsOf(list, path).plain.map(worktree => worktree.path);


/** The paths of the rows a worktree sits among, itself too, in the order shown: those of its block. None for an arena's attempt or one not listed. */
export const movingWith = (list: ShownList, { repository, path }: { repository: string; path: string }): string[] => blockOf(movingIn(list, repository), rankIn(list, repository), path);

/** The arena a thing is an attempt of, or null for anything else. */
function arenaAround(list: ShownList, movable: Movable): ArenaRows | null {
	if (movable.kind !== "worktree") return null;
	return rowsOf(list, movable.repository).arenas.find(arena => arena.rows.some(({ worktree }) => worktree.path === movable.path)) ?? null;
}

/** Why a thing does not move, wherever it is in the list, or null when it may. */
export function whyFixed(list: ShownList, movable: Movable): string | null {
	if (arenaAround(list, movable) !== null) return ATTEMPT_FIXED;
	const { sort } = list.rowArrangement;
	return movable.kind !== "worktree" || sort === "my-order" ? null : describeSorted(sort);
}

/** Whether the thing is in the list now. */
export function isListed(list: ShownList, movable: Movable): boolean {
	if (movable.kind === "repository") return repositoryOf(list, movable.path) !== undefined;
	if (movable.kind === "group") return list.groups.groups.some(group => group.id === movable.id);
	return repositoryOf(list, movable.repository)?.worktrees.some(worktree => worktree.path === movable.path) ?? false;
}

/** The name the phone shows for a thing: a repository's or group's name, or what a worktree's row shows. Empty when it is not listed. */
export function nameOf(list: ShownList, movable: Movable): string {
	if (movable.kind === "repository") return repositoryOf(list, movable.path)?.name ?? "";
	if (movable.kind === "group") return list.groups.groups.find(group => group.id === movable.id)?.name ?? "";
	const worktree = repositoryOf(list, movable.repository)?.worktrees.find(candidate => candidate.path === movable.path);
	return worktree ? worktreeName(worktree) : "";
}

/** What trying a place comes to: the call that makes the move, or null when none does, and whether the thing is there already. */
interface Attempt {
	call: MoveCall | null;
	same: boolean;
}

const NOWHERE: Attempt = { call: null, same: false };
const ALREADY: Attempt = { call: null, same: true };

/** The paths of the repositories that sit in a group (null for the loose ones), in order, shown whether the group is folded or not. */
function membersOf(arranged: Arranged, group: string | null): string[] {
	const rows = group === null ? arranged.loose : shownGroupsOf(arranged.grouped).find(shown => shown.group.id === group)?.items ?? [];
	return rows.map(row => row.repository.path);
}

/** The group a repository is in, null when it is loose. */
function homeOf(arranged: Arranged, path: string): string | null {
	return shownGroupsOf(arranged.grouped).find(shown => shown.items.some(row => row.repository.path === path))?.group.id ?? null;
}

const sameList = (one: readonly string[], other: readonly string[]): boolean => JSON.stringify(one) === JSON.stringify(other);

/** The places a repository can be dropped in a group, in the order shown: before each of its repositories, its end, then its subgroups. A folded group is its end only. */
function repositoryPlacesIn(shown: readonly Shown[], self: string): Place[] {
	return shown.flatMap(group => {
		const end: Place = { kind: "repository", group: group.group.id, before: null };
		if (!group.open) return [end];
		return [...beforeEach(group.items.map(row => row.repository.path), self, group.group.id), end, ...repositoryPlacesIn(group.children, self)];
	});
}

/** A place before each path but `self`, among the repositories of `group`. */
const beforeEach = (paths: readonly string[], self: string, group: string | null): Place[] => paths.filter(path => path !== self).map(path => ({ kind: "repository", group, before: path }));

/** Every place a drag can drop a repository at, top to bottom as shown, with the repository itself taken out. */
function repositoryPlaces(arranged: Arranged, self: string): Place[] {
	const loose = arranged.loose.map(row => row.repository.path);
	return [...repositoryPlacesIn(arranged.grouped, self), ...beforeEach(loose, self, null), { kind: "repository", group: null, before: null }];
}

/** Every place a drag can drop a group at: before each group, the places inside it, then the end of those sharing a parent. Never the group itself, nor inside it. */
function groupPlacesIn(shown: readonly Shown[], self: string, parent: string | null): Place[] {
	const found = shown.filter(group => group.group.id !== self).flatMap((group): Place[] => {
		const before: Place = { kind: "group", parent, before: group.group.id };
		return [before, ...(group.open ? groupPlacesIn(group.children, self, group.group.id) : [{ kind: "group", parent: group.group.id, before: null } as Place])];
	});
	return [...found, { kind: "group", parent, before: null }];
}

/** Every place a worktree can go: before each other one of its block, then the block's end. None for an arena's attempt, or while the rows are sorted. */
function worktreePlaces(list: ShownList, movable: { repository: string; path: string }): Place[] {
	const paths = movingWith(list, movable);
	if (paths.length === 0 || list.rowArrangement.sort !== "my-order") return [];
	return [...paths.filter(path => path !== movable.path).map((path): Place => ({ kind: "worktree", before: path })), { kind: "worktree", before: null }];
}

/** Every place the thing can go, in the order shown, with itself taken out. */
function placesOf(list: ShownList, movable: Movable): Place[] {
	if (movable.kind === "repository") return repositoryPlaces(arrangedOf(list), movable.path);
	if (movable.kind === "group") return groupPlacesIn(arrangedOf(list).grouped, movable.id, null);
	return worktreePlaces(list, movable);
}

/** Whether a repository place is one the list has: its group exists, and what it goes before is another repository of that group. */
function repositoryPlaceExists(list: ShownList, arranged: Arranged, path: string, place: { group: string | null; before: string | null }): boolean {
	if (place.group !== null && !list.groups.groups.some(group => group.id === place.group)) return false;
	return place.before === null || (place.before !== path && membersOf(arranged, place.group).includes(place.before));
}

function repositoryAttempt(list: ShownList, path: string, place: Place): Attempt {
	if (place.kind !== "repository" || !isListed(list, { kind: "repository", path })) return NOWHERE;
	const arranged = arrangedOf(list);
	if (!repositoryPlaceExists(list, arranged, path, place)) return NOWHERE;
	const paths = list.repositories.map(repository => repository.path);
	const order = placeInOrder(paths, list.groups, path, place.group, place.before);
	if (order === null) return NOWHERE;
	if (homeOf(arranged, path) !== place.group) return { call: { method: "placeRepository", path, group: place.group, order }, same: false };
	if (sameList(order, shownOrder(paths, list.groups))) return ALREADY;
	return { call: { method: "reorderRepositories", order }, same: false };
}

function groupAttempt(list: ShownList, id: string, place: Place): Attempt {
	const { groups } = list.groups;
	if (place.kind !== "group" || !groups.some(group => group.id === id)) return NOWHERE;
	if (place.parent !== null && !groups.some(group => group.id === place.parent)) return NOWHERE;
	if (place.before !== null && !childrenOf(groups, place.parent).some(group => group.id === place.before)) return NOWHERE;
	const moved = moveGroupAmong(groups, id, place.parent, place.before);
	if (moved.outcome === "unchanged") return ALREADY;
	return moved.outcome === "changed" ? { call: { method: "moveRepositoryGroup", id, parent: place.parent, before: place.before }, same: false } : NOWHERE;
}

function worktreeAttempt(list: ShownList, movable: { repository: string; path: string }, place: Place): Attempt {
	const paths = movingWith(list, movable);
	if (place.kind !== "worktree" || paths.length === 0 || list.rowArrangement.sort !== "my-order") return NOWHERE;
	if (place.before !== null && !paths.includes(place.before)) return NOWHERE;
	// Made on the whole saved order, as the desktop's own move: the grouping is never written into it, and the arenas' attempts keep their places.
	const all = repositoryOf(list, movable.repository)?.worktrees.map(worktree => worktree.path) ?? [];
	const order = moveInBlock(all, rankAmong(rankIn(list, movable.repository), movingIn(list, movable.repository)), movable.path, place.before);
	return order === null ? ALREADY : { call: { method: "reorderWorktrees", repository: movable.repository, order }, same: false };
}

function attempt(list: ShownList, movable: Movable, place: Place): Attempt {
	if (movable.kind === "repository") return repositoryAttempt(list, movable.path, place);
	if (movable.kind === "group") return groupAttempt(list, movable.id, place);
	return worktreeAttempt(list, movable, place);
}

/** The call that moves the thing to the place: null when nothing would change, or the thing or the place is gone, or the desktop would refuse. */
export const callFor = (list: ShownList, movable: Movable, place: Place): MoveCall | null => attempt(list, movable, place).call;

/** The outermost folded group holding what `holds` finds, or null when it is not hidden in one. */
function foldedAround(shown: readonly Shown[], holds: (group: Shown) => boolean): string | null {
	const holder = shown.find(holds);
	if (holder === undefined) return null;
	return holder.open ? foldedAround(holder.children, holds) : holder.group.id;
}

/** The folded group a thing is hidden in, at any depth, or null when it shows. */
export function hiddenIn(list: ShownList, movable: Movable): string | null {
	const { grouped } = arrangedOf(list);
	if (movable.kind === "repository") return foldedAround(grouped, group => group.paths.includes(movable.path));
	if (movable.kind !== "group") return null;
	const id = movable.id;
	return foldedAround(grouped, group => group.group.id !== id && descendantsOf(list.groups.groups, group.group.id).includes(id));
}

/** Where the thing is among its places: the one that changes nothing, or for what is hidden in a folded group, that group's place. -1 when unlisted. */
function hereAmong(list: ShownList, movable: Movable, places: readonly Place[]): number {
	const owner = hiddenIn(list, movable);
	if (owner === null) return places.findIndex(place => attempt(list, movable, place).same);
	return places.findIndex(place => (place.kind === "repository" ? place.group === owner && place.before === null : place.kind === "group" && place.parent === owner && place.before === null));
}

/**
 * The next place up (-1) or down (1) from where the thing is, among every place a drag can drop it, in the order shown
 * with the thing itself taken out. Places that change nothing or that the desktop would refuse are skipped. Null at an
 * end, or when the thing is not listed.
 */
export function stepPlace(list: ShownList, movable: Movable, step: -1 | 1): Place | null {
	if (!isListed(list, movable)) return null;
	const places = placesOf(list, movable);
	const here = hereAmong(list, movable, places);
	if (here < 0) return null;
	for (let at = here + step; at >= 0 && at < places.length; at += step) {
		if (attempt(list, movable, places[at]!).call !== null) return places[at]!;
	}
	return null;
}

/** The call that moves the thing one place up (-1) or down (1), or null when it cannot go there. */
export function stepCall(list: ShownList, movable: Movable, step: -1 | 1): MoveCall | null {
	const place = stepPlace(list, movable, step);
	return place === null ? null : callFor(list, movable, place);
}

/** Whether there is at least one other place the thing can go. */
export const canMove = (list: ShownList, movable: Movable): boolean => stepPlace(list, movable, -1) !== null || stepPlace(list, movable, 1) !== null;

/** The group a thing is in now (null for the top level), or undefined for a worktree, which has none. */
function containerOf(list: ShownList, movable: Movable): string | null | undefined {
	if (movable.kind === "repository") return homeOf(arrangedOf(list), movable.path);
	if (movable.kind === "group") return list.groups.groups.find(group => group.id === movable.id)?.parent ?? null;
	return undefined;
}

/** The group a place is in, null for the top level, undefined for a worktree's place. */
const containerOfPlace = (place: Place): string | null | undefined => (place.kind === "repository" ? place.group : place.kind === "group" ? place.parent : undefined);

/** The thing a place is before, as `movable` is: a repository before a repository, a group before a group. */
function beforeOf(movable: Movable, place: Place): Movable | null {
	if (place.before === null) return null;
	if (movable.kind === "repository") return { kind: "repository", path: place.before };
	if (movable.kind === "group") return { kind: "group", id: place.before };
	return { kind: "worktree", repository: movable.repository, path: place.before };
}

/** How a place is entered: "Into Work" when it is in another group, "Out of Work" when it leaves one for the top level, null when it stays. */
function crossing(list: ShownList, movable: Movable, place: Place): { into: boolean; label: string } | null {
	const from = containerOf(list, movable);
	const to = containerOfPlace(place);
	if (from === undefined || to === undefined || from === to) return null;
	return to === null ? { into: false, label: groupLabel(list.groups.groups, from!) } : { into: true, label: groupLabel(list.groups.groups, to) };
}

/** Where a move to the place would put the thing, in a few words: "Before billing", "To the end", "Into Work, before billing", "Out of Work, to the end". */
export function describePlace(list: ShownList, movable: Movable, place: Place): string {
	const before = beforeOf(movable, place);
	const name = before === null ? null : nameOf(list, before);
	const across = crossing(list, movable, place);
	if (across === null) return name === null ? "To the end" : `Before ${name}`;
	const lead = across.into ? `Into ${across.label}` : `Out of ${across.label}`;
	if (name !== null) return `${lead}, before ${name}`;
	return across.into ? lead : `${lead}, to the end`;
}

/** The name of a worktree's tag when its repository shows more than one tag's rows, so a count says which rows it counts; else null. */
function tagShown(list: ShownList, { repository, path }: { repository: string; path: string }, siblings: number): string | null {
	return !list.rowArrangement.groupByTag || siblings === movingIn(list, repository).length ? null : tagOf(list.tags, worktreeTagId(list.sidebarTags, repository, path)).name;
}

/** The things the thing is ordered among now, with the name of the group or tag they are in, if any. */
function siblingsOf(list: ShownList, movable: Movable): { ids: string[]; own: string; within: string | null } {
	const labelOf = (group: string | null) => (group === null ? null : groupLabel(list.groups.groups, group));
	if (movable.kind === "repository") {
		const arranged = arrangedOf(list);
		const group = homeOf(arranged, movable.path);
		return { ids: membersOf(arranged, group), own: movable.path, within: labelOf(group) };
	}
	if (movable.kind === "group") {
		const parent = containerOf(list, movable) as string | null;
		return { ids: childrenOf(list.groups.groups, parent).map(group => group.id), own: movable.id, within: labelOf(parent) };
	}
	const ids = movingWith(list, movable);
	return { ids, own: movable.path, within: tagShown(list, movable, ids.length) };
}

/** Where the thing is now, for a screen reader: "2 of 5", or "2 of 3 in Work" for a group or a tag, or for an arena's attempt the arena it is under. Empty when it is not listed. */
export function describeHere(list: ShownList, movable: Movable): string {
	if (!isListed(list, movable)) return "";
	const arena = arenaAround(list, movable);
	if (arena !== null) return `under ${arenaTitle(arena.name)}`;
	const { ids, own, within } = siblingsOf(list, movable);
	const count = `${ids.indexOf(own) + 1} of ${ids.length}`;
	return within === null ? count : `${count} in ${within}`;
}

/** The words for a move the engine did not save. */
function describeRefusal(result: Awaited<ReturnType<MovingEngine[keyof MovingEngine]>>): string | null {
	switch (result.outcome) {
		case "saved":
			return null;
		case "overridden": {
			const notice = describeListNotice({ kind: "overridden" }, []);
			return `${notice.title}. ${notice.text}`;
		}
		case "failed":
			return `Could not save the move: ${result.message}`;
		case "name-empty":
			return "Could not save the move: the group has no name.";
		default:
			return describeListNotice(result.outcome === "name-taken" ? { kind: "group-refused", reason: "name-taken", name: result.name } : { kind: "group-refused", reason: result.outcome }, []).text;
	}
}

/** Makes the call on the engine and answers what it said. */
function send(engine: MovingEngine, call: MoveCall) {
	switch (call.method) {
		case "reorderRepositories":
			return engine.reorderRepositories(call.order);
		case "reorderWorktrees":
			return engine.reorderWorktrees(call.repository, call.order);
		case "placeRepository":
			return engine.placeRepository(call.path, call.group, call.order);
		case "moveRepositoryGroup":
			return engine.moveRepositoryGroup(call.id, call.parent, call.before);
	}
}

/**
 * Makes a move. Null when it was saved, else a sentence saying why nothing moved. An order too long for a phone to
 * send is refused without a call. Never throws: an error becomes its message.
 */
export async function runMove(engine: MovingEngine, call: MoveCall): Promise<string | null> {
	if ("order" in call && !orderFits(call.order)) return ORDER_TOO_LONG;
	try {
		return describeRefusal(await send(engine, call));
	} catch (error) {
		return error instanceof Error ? error.message : String(error);
	}
}
