import { describe, expect, test } from "bun:test";
import { deleteChop } from "../src/mainview/chop-saves";
import { type DeletedChop, deletedChop, withChopBack } from "../src/mainview/chop-undo";
import { chopsWithout } from "../src/mainview/chop-format";
import { chopsPanelModel } from "../src/mainview/chops-panel-format";
import { createMockEngine } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";
import { type ChopArrangements, placeChop, toggleChopFavorite, withChopArrangement } from "../src/shared/chop-order";
import type { ListedChop, PersonalChop } from "../src/shared/chops";
import type { RecentChops } from "../src/shared/recent-chops";

const REPO = "/work/timber";
const chop = (name: string, change: Partial<PersonalChop> = {}): PersonalChop => ({ name, kind: "command", text: `run ${name}`, description: "", agent: null, repository: null, sound: null, ...change });
const listed = (chops: readonly PersonalChop[]) => chops.map(({ repository: _repository, ...each }) => ({ ...each, source: "personal-every" }) as ListedChop);

interface Saved {
	chops: PersonalChop[];
	order: ChopArrangements;
	recent: RecentChops;
}

/** Delete by name, as the panel does, and what Undo then needs. */
function deleteFrom(now: Saved, name: string, last: DeletedChop | null = null): { now: Saved; deleted: DeletedChop } {
	const target = { name, repository: null };
	const deleted = deletedChop(now, listed(now.chops), REPO, target, last)!;
	const recent = Object.fromEntries(Object.entries(now.recent).map(([key, names]) => [key, names.filter(other => other !== name)]));
	return { now: { ...now, chops: chopsWithout(now.chops, target)!, recent }, deleted };
}

function undo(now: Saved, deleted: DeletedChop): Saved {
	const back = withChopBack(now, listed(now.chops), deleted);
	if (!back.ok) throw new Error(back.problem);
	return { chops: back.chops, order: back.order ?? now.order, recent: back.recent };
}

const names = (now: Saved) => now.chops.map(each => each.name).join("");
const start = (letters: string, order: ChopArrangements = {}, recent: RecentChops = {}): Saved => ({ chops: [...letters].map(letter => chop(letter)), order, recent });
const arrange = (now: Saved, change: (chops: ListedChop[], order: { favorites: readonly string[]; rest: readonly string[] }) => { favorites: readonly string[]; rest: readonly string[] }): Saved =>
	({ ...now, order: withChopArrangement(now.order, REPO, change(listed(now.chops), now.order[REPO] ?? { favorites: [], rest: [] })) });

describe("bringing a deleted chop back", () => {
	test("it has its text, description, agent, and sound, in its place", () => {
		const whole = chop("B", { kind: "prompt", text: "one\ntwo", description: "Asks", agent: "Codex", sound: { kind: "bundled", name: "ping" } });
		const { now, deleted } = deleteFrom({ ...start("AC"), chops: [chop("A"), whole, chop("C")] }, "B");
		expect(names(now)).toBe("AC");
		expect(undo(now, deleted).chops).toEqual([chop("A"), whole, chop("C")]);
	});

	test("two deleted one after the other come back in their places, whichever is first", () => {
		for (const [first, second] of [["A", "B"], ["B", "A"]] as const) {
			const one = deleteFrom(start("ABC"), first);
			const two = deleteFrom(one.now, second, one.deleted);
			expect(names(undo(undo(two.now, one.deleted), two.deleted))).toBe("ABC");
			expect(names(undo(undo(two.now, two.deleted), one.deleted))).toBe("ABC");
		}
	});

	test("what was changed since stays: another chop made, and one changed", () => {
		const { now, deleted } = deleteFrom(start("ABC"), "B");
		const later = { ...now, chops: [chop("A", { text: "changed" }), chop("C"), chop("D")] };
		expect(undo(later, deleted).chops).toEqual([chop("A", { text: "changed" }), chop("B"), chop("C"), chop("D")]);
	});

	test("the order is left alone when nothing was moved, as it still has the chop's place and star", () => {
		const order = { [REPO]: { favorites: ["A", "B", "C"], rest: [] } };
		const { now, deleted } = deleteFrom(start("ABC", order), "B");
		expect(withChopBack(now, listed(now.chops), deleted)).toMatchObject({ ok: true, order: null });
	});

	test("it finds its place and its star after another chop was moved or starred", () => {
		const favorites = deleteFrom(start("ABCD", { [REPO]: { favorites: ["A", "B", "C"], rest: ["D"] } }), "B");
		const moved = arrange(favorites.now, (chops, order) => toggleChopFavorite(chops, order, "D"));
		expect(undo(moved, favorites.deleted).order[REPO]).toEqual({ favorites: ["A", "B", "C", "D"], rest: [] });
		// Never moved or starred before, so no order named it.
		const plain = deleteFrom(start("ABCD"), "B");
		const starred = arrange(plain.now, (chops, order) => toggleChopFavorite(chops, order, "D"));
		expect(undo(starred, plain.deleted).order[REPO]).toEqual({ favorites: ["D"], rest: ["A", "B", "C"] });
		// The one before it moved away does not take it along.
		const away = arrange(plain.now, (chops, order) => placeChop(chops, order, "A", { favorite: false, before: null }));
		expect(undo(away, plain.deleted).order[REPO]).toEqual({ favorites: [], rest: ["B", "C", "D", "A"] });
	});

	test("it is among the recent ones again, after the ones run since", () => {
		const { now, deleted } = deleteFrom(start("ABCD", {}, { [REPO]: ["A", "B", "C"], "/work/other": ["D"] }), "B");
		expect(undo({ ...now, recent: { ...now.recent, [REPO]: ["D", "A", "C"] } }, deleted).recent).toEqual({ [REPO]: ["D", "A", "B", "C"], "/work/other": ["D"] });
	});

	test("it does not come back over another chop that took its name", () => {
		const { now, deleted } = deleteFrom(start("AB"), "B");
		expect(withChopBack({ ...now, chops: [...now.chops, chop("b")] }, null, deleted)).toEqual({ ok: false, problem: 'Another chop is already called "B".' });
	});
});

describe("deleting from the panel, over the mock engine", () => {
	const settle = async () => {
		for (let round = 0; round < 20; round += 1) await Bun.sleep(0);
	};

	async function started() {
		const engine = createMockEngine();
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		store.select(store.getState().repositories[0]!.worktrees[1]!.id);
		await store.savePreferences({
			chops: [chop("A"), chop("B", { sound: { kind: "bundled", name: "ping" } }), chop("C")], chopOrder: { [REPO]: { favorites: ["A", "B", "C"], rest: [] } }, recentChops: { [REPO]: ["B"] },
		});
		await store.readChops(REPO);
		const heard: string[] = [];
		const remove = (name: string) => deleteChop(store, REPO, { name, repository: null }, { onDeleted: () => heard.push(`deleted ${name}`), onBack: () => heard.push(`back ${name}`) });
		const rows = () => chopsPanelModel(store.getState(), null, "").rows.filter(row => row.chop.source === "personal-every").map(row => `${row.chop.name}${row.favorite ? "*" : ""}`).join(" ");
		const toast = () => store.getState().toasts.at(-1);
		return { engine, store, heard, remove, rows, toast };
	}

	test("a delete goes at once with a toast, and Undo brings the chop back as it was", async () => {
		const { store, heard, remove, rows, toast } = await started();
		const before = store.getState().preferences;
		await remove("B");
		await settle();
		expect(rows()).toBe("A* C*");
		expect(toast()).toMatchObject({ text: "Deleted B.", action: { label: "Undo" } });
		expect(store.getState().preferences.recentChops).toEqual({});
		toast()!.action!.run();
		await settle();
		expect(rows()).toBe("A* B* C*");
		const { chops, chopOrder, recentChops } = store.getState().preferences;
		expect({ chops, chopOrder, recentChops }).toEqual({ chops: before.chops, chopOrder: before.chopOrder, recentChops: before.recentChops });
		expect(heard).toEqual(["deleted B", "back B"]);
	});

	test("two deletes asked at once both go", async () => {
		const { store, remove } = await started();
		await Promise.all([remove("A"), remove("C")]);
		expect(store.getState().preferences.chops.map(each => each.name)).toEqual(["B"]);
	});

	test("a delete that cannot be saved keeps the chop and says why, with no Undo", async () => {
		const { engine, heard, remove, rows, toast } = await started();
		engine.failPreferenceSaves("The disk is full.");
		await remove("B");
		await settle();
		expect(rows()).toBe("A* B* C*");
		expect(toast()).toMatchObject({ text: "B was not deleted: The disk is full.", problem: true });
		expect(toast()!.action).toBeUndefined();
		expect(heard).toEqual([]);
	});

	test("an Undo that cannot be saved says why and is offered again", async () => {
		const { engine, remove, rows, toast } = await started();
		await remove("B");
		engine.failPreferenceSaves("The disk is full.");
		toast()!.action!.run();
		await settle();
		expect(toast()).toMatchObject({ text: "B was not brought back: The disk is full.", problem: true, action: { label: "Undo" } });
		engine.failPreferenceSaves(null);
		toast()!.action!.run();
		await settle();
		expect(rows()).toBe("A* B* C*");
	});

	test("with the saved settings unread nothing is deleted, and the toast says why", async () => {
		const { store, remove, toast } = await started();
		(store.getState() as { preferencesProblem: string | null }).preferencesProblem = "Unexpected token";
		await remove("B");
		expect(store.getState().preferences.chops).toHaveLength(3);
		expect(toast()!.text).toStartWith("B was not deleted: The saved settings could not be read");
	});

	test("before the saved settings are read nothing is deleted or brought back, and the toast says why", async () => {
		const { store, remove, rows, toast } = await started();
		// Each change of the store is a new object, so it is asked for every time.
		const state = () => store.getState() as { preferencesAtStart: unknown };
		const read = state().preferencesAtStart;
		state().preferencesAtStart = null;
		await remove("B");
		expect(rows()).toBe("A* B* C*");
		expect(toast()!.text).toStartWith("B was not deleted: The saved settings have not been read yet");
		state().preferencesAtStart = read;
		await remove("B");
		await settle();
		state().preferencesAtStart = null;
		toast()!.action!.run();
		await settle();
		expect(rows()).toBe("A* C*");
		expect(toast()!.text).toStartWith("B was not brought back: The saved settings have not been read yet");
	});
});
