import type { ArrangedChop } from "./chop-order";
import { type ListedChop, sameChopName } from "./chops";

/**
 * How a repository's chops are gathered, from how many there are and the
 * names people already gave them (issue 1453): the favorites, the chops run
 * lately, a group for each first word that several chops share, and the
 * rest. Pure and without a window, so the phone can use it too.
 */

/** With at most this many chops there are no groups and no recent chops: the list is quick to look over. */
export const CHOPS_WITHOUT_GROUPS = 12;
/** With at most this many chops groups start open. */
export const CHOPS_WITH_OPEN_GROUPS = 20;
/** How many chops must share a first word to make a group. */
export const CHOP_GROUP_LEAST = 3;
/** How many recent chops there are at most. */
export const RECENT_CHOPS_SHOWN = 3;

type Named = Pick<ListedChop, "name">;
type Entry = ArrangedChop<Named>;

/** Chops that share a first word, in the person's order. */
export interface ChopGroup<Chop extends Entry = ArrangedChop> {
	/** The shared word in lower case, which names the group in what is remembered of it. */
	id: string;
	/** The shared word, as the group's first chop has it. */
	word: string;
	chops: Chop[];
}

export interface ChopSections<Chop extends Entry = ArrangedChop> {
	favorites: Chop[];
	/** The chops run last that are not favorites, the latest first. Each is in its group or in `other` too. */
	recent: Chop[];
	/** By their word. */
	groups: ChopGroup<Chop>[];
	other: Chop[];
}

/** A name's first word: up to the first space, colon, or slash. Empty when the name starts with one. */
export function firstChopWord(name: string): string {
	return name.split(/[\s:/]/, 1)[0]!;
}

/** The chops of `chops` run last that are not favorites, the latest first. `names` are the names run, the latest first. */
export function recentOf<Chop extends Entry>(chops: readonly Chop[], names: readonly string[]): Chop[] {
	return names.flatMap(name => chops.find(({ chop, favorite }) => !favorite && sameChopName(chop.name, name)) ?? []).slice(0, RECENT_CHOPS_SHOWN);
}

/** The groups of chops that share a first word, ignoring case, by that word. */
function groupsOf<Chop extends Entry>(chops: readonly Chop[]): ChopGroup<Chop>[] {
	const groups = new Map<string, ChopGroup<Chop>>();
	for (const entry of chops) {
		const word = firstChopWord(entry.chop.name);
		const id = word.toLowerCase();
		const group = groups.get(id) ?? { id, word, chops: [] };
		group.chops.push(entry);
		groups.set(id, group);
	}
	return [...groups.values()].filter(group => group.id !== "" && group.chops.length >= CHOP_GROUP_LEAST).sort((one, other) => one.id.localeCompare(other.id));
}

/**
 * The chops in their sections. `chops` are the ones to show, in the person's
 * order (`arrangeChops`); `total` is how many the whole list has, also while
 * only one kind shows; `recent` are the names run, the latest first.
 */
export function chopSections<Chop extends Entry>(chops: readonly Chop[], total: number, recent: readonly string[]): ChopSections<Chop> {
	const favorites = chops.filter(entry => entry.favorite);
	const rest = chops.filter(entry => !entry.favorite);
	if (total <= CHOPS_WITHOUT_GROUPS) return { favorites, recent: [], groups: [], other: rest };
	const groups = groupsOf(rest);
	const grouped = new Set(groups.flatMap(group => group.chops));
	return { favorites, recent: recentOf(chops, recent), groups, other: rest.filter(entry => !grouped.has(entry)) };
}

/** What the person opened (true) or closed (false) of a repository's groups, by `ChopGroup.id`. */
export type ChopGroupChoices = Readonly<Record<string, boolean>>;

/** Whether a group is open: as the person left it, else by how many chops there are. */
export function chopGroupOpen(choices: ChopGroupChoices, id: string, total: number): boolean {
	return Object.hasOwn(choices, id) ? choices[id]! : total <= CHOPS_WITH_OPEN_GROUPS;
}

/** The heading over the chops of no group: "Other" under groups, else "Other chops". */
export function otherChopsHeading(sections: Pick<ChopSections<Entry>, "groups">): string {
	return sections.groups.length > 0 ? "Other" : "Other chops";
}

/** The section a chop has its place in, and what it is called. */
export interface ChopSection<Chop extends Entry = ArrangedChop> {
	label: string;
	chops: Chop[];
}

/** Where a chop has its place: Favorites, its group, or the rest, never the recent chops. Null when it is not there. */
export function chopSectionOf<Chop extends Entry>(sections: ChopSections<Chop>, name: string): ChopSection<Chop> | null {
	const all: ChopSection<Chop>[] = [
		{ label: "Favorites", chops: sections.favorites },
		...sections.groups.map(({ word, chops }) => ({ label: word, chops })),
		{ label: otherChopsHeading(sections), chops: sections.other },
	];
	return all.find(({ chops }) => chops.some(({ chop }) => sameChopName(chop.name, name))) ?? null;
}
