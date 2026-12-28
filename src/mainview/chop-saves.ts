import type { ChopArrangements, ChopRename } from "../shared/chop-order";
import { type PersonalChop, listedChops } from "../shared/chops";
import { recentAfterChopsSaved } from "../shared/recent-chops";
import { type ChopTarget, chopEditBlockedReason, chopsWithout } from "./chop-format";
import { type DeletedChop, deletedChop, withChopBack } from "./chop-undo";
import { type AppState, shownChopOrder, shownRecentChops } from "./store/state";
import type { AppStore } from "./store/store";

/*
 * How the chops panel saves the person's own chops: a form's save, a delete,
 * and its Undo. Each writes the whole list, made from what is saved when it
 * starts, so they go one after the other. Undo is in a toast, which outlives
 * the panel, so none of this needs the panel to be drawn.
 */

let lastSave: Promise<unknown> = Promise.resolve();

/** Run a save once the ones before it are done. */
export function inTurn<Result>(save: () => Promise<Result>): Promise<Result> {
	const next = lastSave.then(save);
	lastSave = next.catch(() => undefined);
	return next;
}

/** Save the chops whole, with the recent ones as they are then, and with the order on screen when a rename changed it. */
export function savePanelChops(store: AppStore, chops: PersonalChop[], chopOrder: ChopArrangements | null, renames: readonly ChopRename[]) {
	const state = store.getState();
	const change = { chops, recentChops: recentAfterChopsSaved(shownRecentChops(state), state.preferences.chops, chops, renames) };
	return chopOrder === null ? store.savePreferences(change) : store.saveChopOrder(chopOrder, change);
}

/** The keeper reads the selected worktree's repository again; with none selected, the list on screen is read here. */
export function readListedAgain(store: AppStore, repository: string): void {
	if (store.getState().chops?.repository === repository) void store.readChops(repository);
}

const savedNow = (state: AppState) => ({ chops: state.preferences.chops, order: shownChopOrder(state), recent: shownRecentChops(state) });

/** The chops listed for a repository now, or null while another's are. */
const listedNow = (state: AppState, repository: string) => state.chops?.repository === repository ? listedChops(state.chops.list) : null;

let lastDeleted: DeletedChop | null = null;

/** Bring a deleted chop back. When it cannot come back, the toast says why and offers Undo again, so the chop is not lost with the first one. */
async function undoDelete(store: AppStore, deleted: DeletedChop, onBack: () => void): Promise<void> {
	const state = store.getState();
	const { chop, repository } = deleted;
	const blocked = chopEditBlockedReason(state.preferencesProblem);
	const back = blocked !== null ? { ok: false as const, problem: blocked } : withChopBack(savedNow(state), listedNow(state, repository), deleted);
	const failed = (why: string) => store.showToast(`${chop.name} was not brought back: ${why}`, true, undoAction(store, deleted, onBack));
	if (!back.ok) return failed(back.problem);
	const change = { chops: back.chops, recentChops: back.recent };
	const result = await (back.order === null ? store.savePreferences(change) : store.saveChopOrder(back.order, change));
	if (result.outcome !== "saved") return failed(result.message);
	onBack();
	readListedAgain(store, repository);
}

const undoAction = (store: AppStore, deleted: DeletedChop, onBack: () => void) =>
	({ label: "Undo", title: `Bring ${deleted.chop.name} back`, run: () => void inTurn(() => undoDelete(store, deleted, onBack)) });

/**
 * Delete one of the person's own chops, from the list of `repository`, with a
 * toast that offers Undo. One that cannot be deleted stays, and a toast says
 * why. `onDeleted` and `onBack` run once each is saved.
 */
export function deleteChop(store: AppStore, repository: string, target: ChopTarget, { onDeleted, onBack }: { onDeleted: () => void; onBack: () => void }): Promise<void> {
	return inTurn(async () => {
		const state = store.getState();
		const failed = (why: string) => store.showToast(`${target.name} was not deleted: ${why}`, true);
		const blocked = chopEditBlockedReason(state.preferencesProblem);
		if (blocked !== null) return failed(blocked);
		const chops = chopsWithout(state.preferences.chops, target);
		const deleted = deletedChop(savedNow(state), listedNow(state, repository) ?? [], repository, target, lastDeleted);
		if (chops === null || deleted === null) return failed("it is no longer saved.");
		const result = await savePanelChops(store, chops, null, []);
		if (result.outcome !== "saved") return failed(result.message);
		lastDeleted = deleted;
		store.showToast(`Deleted ${deleted.chop.name}.`, false, undoAction(store, deleted, onBack));
		onDeleted();
		readListedAgain(store, repository);
	});
}
