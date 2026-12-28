import { type ChopArrangement, type ChopArrangements, arrangeChops, chopArrangementOf, placeChop, sameChopArrangements, withChopArrangement } from "../shared/chop-order";
import { type ListedChop, type PersonalChop, sameChopName } from "../shared/chops";
import { type RecentChops, recentChopsOf } from "../shared/recent-chops";
import { type ChopTarget, chopsWithSaved, personalChopIndex } from "./chop-format";

/*
 * Deleting a chop of the person's own, and bringing it back with Undo
 * (issue 1454). Undo adds the one chop to what is saved when it is pressed,
 * so nothing changed since is undone with it. Pure, so it can be tested
 * without a window; ./chop-saves.ts does the saving.
 */

/** What Undo needs of a deleted chop. */
export interface DeletedChop {
	chop: PersonalChop;
	/** The person's chops in their order as it went, with the ones deleted before it still in their places. */
	chops: readonly PersonalChop[];
	/** The repository whose list it was deleted from, and the order saved and shown there then. */
	repository: string;
	order: ChopArrangement;
	shown: ChopArrangement;
	recent: RecentChops;
}

const samePersonal = (one: PersonalChop, other: PersonalChop) => one.repository === other.repository && sameChopName(one.name, other.name);

/**
 * Where `item` goes in `now` to stand as it did in `was`: with the fewest of
 * the ones that were before it now after it, and the other way round, so one
 * of its neighbors moved away does not take it along. The first such place.
 */
function placeBack<Item>(now: readonly Item[], was: readonly Item[], item: Item, same: (one: Item, other: Item) => boolean): number {
	const own = was.findIndex(other => same(other, item));
	const places = now.map(other => was.findIndex(earlier => same(earlier, other)));
	const wrongAt = (at: number) => places.filter((place, index) => place !== -1 && (index < at ? place > own : place < own)).length;
	const wrong = Array.from({ length: now.length + 1 }, (_, at) => wrongAt(at));
	return wrong.indexOf(Math.min(...wrong));
}

/** `now` with the ones only `was` has put back in their places. */
function withMissing(now: readonly PersonalChop[], was: readonly PersonalChop[]): PersonalChop[] {
	const all = [...now];
	for (const chop of was) if (!all.some(other => samePersonal(other, chop))) all.splice(placeBack(all, was, chop, samePersonal), 0, chop);
	return all;
}

/** The names of a repository's chops as the panel shows them. */
function shownNames(listed: readonly ListedChop[], order: ChopArrangement): ChopArrangement {
	const arranged = arrangeChops(listed, order);
	const names = (favorite: boolean) => arranged.filter(entry => entry.favorite === favorite).map(entry => entry.chop.name);
	return { favorites: names(true), rest: names(false) };
}

/**
 * What to keep of a chop as it is deleted, or null when it is not saved now.
 * `last` is the chop deleted before it, so two deleted one after the other
 * come back in their places whichever is brought back first.
 */
export function deletedChop(
	now: { chops: readonly PersonalChop[]; order: ChopArrangements; recent: RecentChops }, listed: readonly ListedChop[], repository: string, target: ChopTarget, last: DeletedChop | null,
): DeletedChop | null {
	const chop = now.chops[personalChopIndex(now.chops, target)];
	if (chop === undefined) return null;
	const order = chopArrangementOf(now.order, repository);
	return { chop, chops: withMissing(now.chops, last?.chops ?? []), repository, order, shown: shownNames(listed, order), recent: now.recent };
}

/** The order with the chop back in its place and with its star, or null when nothing was moved since, as the saved order still has both. */
function orderWithBack(order: ChopArrangements, listed: readonly ListedChop[] | null, { chop: { name }, repository, order: was, shown }: DeletedChop): ChopArrangements | null {
	const now = chopArrangementOf(order, repository);
	if (sameChopArrangements({ [repository]: now }, { [repository]: was })) return null;
	const names = listed?.map(chop => chop.name) ?? [...now.favorites, ...now.rest];
	const others = names.filter(other => !sameChopName(other, name)).map(other => ({ name: other }));
	const favorite = shown.favorites.some(other => sameChopName(other, name));
	const part = arrangeChops(others, now).filter(entry => entry.favorite === favorite).map(entry => entry.chop.name);
	const before = part[placeBack(part, favorite ? shown.favorites : shown.rest, name, sameChopName)] ?? null;
	return withChopArrangement(order, repository, placeChop([...others, { name }], now, name, { favorite, before }));
}

/** The recent chops with the deleted one back where it was, before the ones that ran before it. Chops run since stay first. */
function recentWithBack(recent: RecentChops, { chop: { name }, recent: was }: DeletedChop): RecentChops {
	const back = Object.entries(was).filter(([repository, names]) => names.some(other => sameChopName(other, name)) && !recentChopsOf(recent, repository).some(other => sameChopName(other, name)));
	return back.reduce<RecentChops>((all, [repository, names]) => {
		const now = [...recentChopsOf(all, repository)].reverse();
		const own = names.find(other => sameChopName(other, name))!;
		now.splice(placeBack(now, [...names].reverse(), own, sameChopName), 0, own);
		return { ...all, [repository]: now.reverse() };
	}, recent);
}

export type ChopBack = { ok: true; chops: PersonalChop[]; order: ChopArrangements | null; recent: RecentChops } | { ok: false; problem: string };

/** What Undo saves, from what is saved now: `listed` is the repository's list, or null while another's shows. Or why the chop cannot come back, such as another that took its name. */
export function withChopBack(now: { chops: readonly PersonalChop[]; order: ChopArrangements; recent: RecentChops }, listed: readonly ListedChop[] | null, deleted: DeletedChop): ChopBack {
	const check = chopsWithSaved(now.chops, null, deleted.chop);
	if (!check.ok) return check;
	const chops = [...now.chops];
	chops.splice(placeBack(chops, deleted.chops, deleted.chop, samePersonal), 0, check.chop);
	return { ok: true, chops, order: orderWithBack(now.order, listed, deleted), recent: recentWithBack(now.recent, deleted) };
}
