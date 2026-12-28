import { CHOP_ORDER_REPOSITORY_LIMIT, type ChopRename, renameInArrangements } from "./chop-order";
import { type PersonalChop, sameChopName } from "./chops";
import { cleanSessionName } from "./terminal";

/**
 * The chops run lately in each repository (issue 1453), by its primary
 * checkout: their names, the latest first. Kept in the app's settings (the
 * `recentChops` preference), never in the repository. Pure. A name no longer
 * listed is passed over where they show (`recentOf` in ./chop-groups.ts).
 */
export type RecentChops = Readonly<Record<string, readonly string[]>>;

/** How many names are kept for a repository: more than show, as favorites and chops of the kind not chosen are passed over. */
export const RECENT_CHOPS_KEPT = 30;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isName = (value: unknown): value is string => typeof value === "string" && cleanSessionName(value) === value;

/** The names that can be read, each once ignoring case, up to the limit. */
function readNames(value: unknown): string[] {
	const names = (Array.isArray(value) ? value : []).filter(isName);
	return names.filter((name, index) => names.findIndex(other => sameChopName(other, name)) === index).slice(0, RECENT_CHOPS_KEPT);
}

/** What can be read of recent chops, or undefined when there is nothing to read them from. */
export function salvageRecentChops(value: unknown): Record<string, string[]> | undefined {
	if (!isRecord(value)) return undefined;
	const read = Object.entries(value).map(([repository, names]) => [repository, readNames(names)] as const);
	return Object.fromEntries(read.filter(([repository, names]) => repository !== "" && names.length > 0).slice(-CHOP_ORDER_REPOSITORY_LIMIT));
}

/** The recent chops from a save, or undefined when any of them cannot be read. */
export function readRecentChops(value: unknown): Record<string, string[]> | undefined {
	if (!isRecord(value) || Object.keys(value).length > CHOP_ORDER_REPOSITORY_LIMIT) return undefined;
	const whole = Object.entries(value).every(([repository, names]) => repository !== "" && Array.isArray(names) && readNames(names).length === names.length);
	return whole ? salvageRecentChops(value) : undefined;
}

export function sameRecentChops(one: RecentChops, other: RecentChops): boolean {
	const keys = Object.keys(one);
	return keys.length === Object.keys(other).length && keys.every(key => Object.hasOwn(other, key) && JSON.stringify(one[key]) === JSON.stringify(other[key]));
}

export function writeRecentChops(recent: RecentChops): Record<string, string[]> {
	return Object.fromEntries(Object.entries(recent).map(([repository, names]) => [repository, [...names]]));
}

/** The names run in a repository, the latest first. */
export function recentChopsOf(recent: RecentChops, repository: string): readonly string[] {
	return Object.hasOwn(recent, repository) ? recent[repository]! : [];
}

/** The recent chops once one was run. The repository goes last, so past the limit the one a chop ran in longest ago is dropped. The same object when it was the latest already. */
export function withRecentChop(recent: RecentChops, repository: string, name: string): RecentChops {
	const names = recentChopsOf(recent, repository);
	if (names[0] === name) return recent;
	const others = Object.entries(recent).filter(([key]) => key !== repository);
	const kept = [name, ...names.filter(other => !sameChopName(other, name))].slice(0, RECENT_CHOPS_KEPT);
	return Object.fromEntries([...others, [repository, kept] as const].slice(-CHOP_ORDER_REPOSITORY_LIMIT));
}

/** The recent chops with chops renamed, under the rules that keep a renamed chop's place and star (`renameInArrangements`). */
export function renameInRecentChops(recent: RecentChops, renames: readonly ChopRename[]): RecentChops {
	if (renames.length === 0) return recent;
	const arrangements = Object.fromEntries(Object.entries(recent).map(([repository, names]) => [repository, { favorites: names, rest: [] }]));
	return Object.fromEntries(Object.entries(renameInArrangements(arrangements, renames)).map(([repository, { favorites }]) => [repository, favorites]));
}

/**
 * The recent chops once the person's own chops are saved: a renamed chop
 * stays, and a deleted one leaves, also where a chop of the repository's
 * file now has its name, as that one was not run.
 */
export function recentAfterChopsSaved(recent: RecentChops, before: readonly PersonalChop[], after: readonly PersonalChop[], renames: readonly ChopRename[] = []): RecentChops {
	const has = (chops: readonly PersonalChop[], repository: string, name: string) => chops.some(chop => (chop.repository === null || chop.repository === repository) && sameChopName(chop.name, name));
	const kept = Object.entries(renameInRecentChops(recent, renames)).map(([repository, names]) =>
		[repository, names.filter(name => !has(before, repository, name) || has(after, repository, name))] as const);
	return Object.fromEntries(kept.filter(([, names]) => names.length > 0));
}
