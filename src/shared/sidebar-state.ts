import { DEFAULT_MERGED_NAME_COLOR, type MergedNameColor, readMergedNameColor } from "./merged-name";
import { type Preferences, defaultPreferences } from "./preferences";
import { type RepositoryGroup, type RepositoryGroups, groupsOfList } from "./repository-groups";
import { DEFAULT_ROW_ARRANGEMENT, type RowArrangement, readRowArrangement } from "./row-sort";
import type { Settings } from "./settings";
import { type SidebarTags, type Tag, type TagColor, emptySidebarTags, isTagColor, readTags } from "./worktree-tags";

/**
 * Everything the sidebar draws that only the settings file holds, as one value:
 * the list, the order of each repository's worktrees, the groups, the tags and
 * header colors, the tags that can be set, and the color of a merged worktree's
 * name (issue 1190). The window and a phone both take
 * it from `sidebarChanged` (issue 867), so a change made on one side shows on
 * the other at once.
 */
export interface SidebarState {
	/** The primary checkouts of the list, in the saved order. */
	repositories: string[];
	/** The saved order of each repository's worktrees, by primary checkout. A repository whose worktrees were never moved is not here. */
	worktreeOrders: Record<string, string[]>;
	groups: RepositoryGroups;
	sidebarTags: SidebarTags;
	tags: Tag[];
	/** The color of a merged worktree's name. The window reads it from its preferences; a phone takes it from here. */
	mergedName: MergedNameColor;
	/** How rows are grouped and sorted (issue 1635), taken as `mergedName` is. */
	rowArrangement: RowArrangement;
}

/** The row arrangement the settings hold. */
export const rowArrangementOf = ({ groupByTag, worktreeSort }: Pick<Preferences, "groupByTag" | "worktreeSort">): RowArrangement => ({ groupByTag, sort: worktreeSort });

/** The tags as the interface reads them: only tags that are saved, of repositories and groups in the list. */
export function sidebarTagsOf(settings: Settings): SidebarTags {
	const saved = new Set((settings.preferences ?? defaultPreferences()).tags.map(tag => tag.id));
	const tags = emptySidebarTags();
	for (const repository of settings.repositories) {
		const own = Object.entries(repository.worktreeTags ?? {}).filter(([, tag]) => saved.has(tag));
		if (own.length > 0) tags.worktrees[repository.path] = Object.fromEntries(own);
		if (repository.color !== undefined) tags.repositories[repository.path] = repository.color;
		if (repository.arenaColors !== undefined && Object.keys(repository.arenaColors).length > 0) tags.arenas[repository.path] = { ...repository.arenaColors };
	}
	for (const group of settings.groups ?? []) {
		if (group.color !== undefined) tags.groups[group.id] = group.color;
	}
	return tags;
}

/** What the sidebar shows of the saved settings. Pure. */
export function sidebarStateOf(settings: Settings): SidebarState {
	const worktreeOrders: Record<string, string[]> = {};
	for (const entry of settings.repositories) {
		if (entry.worktreeOrder !== undefined && entry.worktreeOrder.length > 0) worktreeOrders[entry.path] = [...entry.worktreeOrder];
	}
	return {
		repositories: settings.repositories.map(entry => entry.path),
		worktreeOrders,
		groups: groupsOfList({ groups: settings.groups ?? [], repositories: settings.repositories }),
		sidebarTags: sidebarTagsOf(settings),
		tags: (settings.preferences ?? defaultPreferences()).tags.map(tag => ({ ...tag })),
		mergedName: (settings.preferences ?? defaultPreferences()).mergedName,
		rowArrangement: rowArrangementOf(settings.preferences ?? defaultPreferences()),
	};
}

/** Whether two states draw the same sidebar. Object keys may come in another order. */
export function sameSidebarState(one: SidebarState, other: SidebarState): boolean {
	return JSON.stringify(canonical(one)) === JSON.stringify(canonical(other));
}

/** The value with every object's keys sorted, so the text of two equal values is equal. */
function canonical(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(canonical);
	if (typeof value !== "object" || value === null) return value;
	return Object.fromEntries(Object.entries(value).sort(([one], [other]) => (one < other ? -1 : one > other ? 1 : 0)).map(([key, each]) => [key, canonical(each)]));
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every(entry => typeof entry === "string");

const isNamed = (entry: unknown): entry is Record<string, unknown> & { id: string; name: string } => isRecord(entry) && typeof entry.id === "string" && typeof entry.name === "string";
const isOptionalString = (value: unknown): value is string | undefined => value === undefined || typeof value === "string";
const isOptionalColor = (value: unknown): value is TagColor | undefined => value === undefined || isTagColor(value);

/** One group as saved, checked, or null. */
function readGroup(entry: unknown): RepositoryGroup | null {
	if (!isNamed(entry)) return null;
	const { parent, color } = entry;
	if (!isOptionalString(parent) || !isOptionalColor(color)) return null;
	const group: RepositoryGroup = { id: entry.id, name: entry.name };
	if (parent !== undefined) group.parent = parent;
	if (color !== undefined) group.color = color;
	return group;
}

function readGroupList(value: unknown): RepositoryGroup[] | null {
	if (!Array.isArray(value)) return null;
	const groups: RepositoryGroup[] = [];
	for (const entry of value) {
		const group = readGroup(entry);
		if (group === null) return null;
		groups.push(group);
	}
	return groups;
}

function readStringRecord(value: unknown): Record<string, string> | null {
	if (!isRecord(value)) return null;
	const read: Record<string, string> = {};
	for (const [key, each] of Object.entries(value)) {
		if (typeof each !== "string") return null;
		read[key] = each;
	}
	return read;
}

function readColors(value: unknown): SidebarTags["repositories"] | null {
	if (!isRecord(value)) return null;
	const read: SidebarTags["repositories"] = {};
	for (const [key, each] of Object.entries(value)) {
		if (!isTagColor(each)) return null;
		read[key] = each;
	}
	return read;
}

function readSidebarTagsValue(value: unknown): SidebarTags | null {
	if (!isRecord(value) || !isRecord(value.worktrees)) return null;
	const worktrees: SidebarTags["worktrees"] = {};
	for (const [repository, own] of Object.entries(value.worktrees)) {
		const read = readStringRecord(own);
		if (read === null) return null;
		worktrees[repository] = read;
	}
	const repositories = readColors(value.repositories);
	const groups = readColors(value.groups);
	const arenas = readArenaColorsByRepository(value.arenas);
	return repositories === null || groups === null || arenas === null ? null : { worktrees, repositories, groups, arenas };
}

/** The arenas' colors by repository (issue 891). A desktop older than arena colors sends none, which is none. */
function readArenaColorsByRepository(value: unknown): SidebarTags["arenas"] | null {
	if (value === undefined) return {};
	if (!isRecord(value)) return null;
	const arenas: SidebarTags["arenas"] = {};
	for (const [repository, own] of Object.entries(value)) {
		const read = readColors(own);
		if (read === null) return null;
		arenas[repository] = read;
	}
	return arenas;
}

/** A state as a phone got it, checked: its shape is never assumed. Anything malformed is null. */
export function readSidebarState(data: unknown): SidebarState | null {
	if (!isRecord(data) || !isStrings(data.repositories) || !isRecord(data.worktreeOrders) || !isRecord(data.groups)) return null;
	const worktreeOrders: Record<string, string[]> = {};
	for (const [repository, order] of Object.entries(data.worktreeOrders)) {
		if (!isStrings(order)) return null;
		worktreeOrders[repository] = order;
	}
	const groupList = readGroupList(data.groups.groups);
	const membership = readStringRecord(data.groups.membership);
	const sidebarTags = readSidebarTagsValue(data.sidebarTags);
	const tags = readTags(data.tags);
	// A desktop older than this sends none, which is the default.
	const mergedName = data.mergedName === undefined ? DEFAULT_MERGED_NAME_COLOR : readMergedNameColor(data.mergedName);
	const rowArrangement = data.rowArrangement === undefined ? { ...DEFAULT_ROW_ARRANGEMENT } : readRowArrangement(data.rowArrangement);
	if (groupList === null || membership === null || sidebarTags === null || tags === undefined || mergedName === undefined || rowArrangement === undefined) return null;
	return { repositories: data.repositories, worktreeOrders, groups: { groups: groupList, membership }, sidebarTags, tags, mergedName, rowArrangement };
}
