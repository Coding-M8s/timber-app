import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { PickedDoneView, PickedSleepView, pickedCandidates } from "../src/mainview/components/PickedWorktreesDialog";
import { WorktreeRow } from "../src/mainview/components/WorktreeRow";
import { createMockEngine, sampleAgentWorktreeParents, sampleAgentsRepository, sampleMergedRepository, sampleRepositories } from "../src/mainview/engine/mock";
import { type CleanUpSession, createCleanUpSession, readyRows, tickedRows } from "../src/mainview/store/clean-up-session";
import { isBeingRemoved, isSnoozed } from "../src/mainview/store/state";
import { type AppStore, createAppStore } from "../src/mainview/store/store";
import type { Repository, Worktree } from "../src/shared/model";

/**
 * Picked worktrees (issue 849): Done for several, with each loss in its one
 * confirm, and Snooze and Wake for several, where one that fails never stops
 * the rest and the toast names it. Against the mock engine.
 */

const settle = async (rounds = 4) => {
	for (let round = 0; round < rounds; round++) await Bun.sleep(0);
};
const STOREFRONT = sampleMergedRepository.path;
const at = (branch: string) => `/work/storefront-worktrees/${branch.replaceAll("/", "-")}`;
const COUPONS = at("feat/coupons");
const CART = at("feat/cart-redesign");
const ROUNDING = at("fix/currency-rounding");
const WISHLIST = at("feat/wishlist");

async function startedStore(repositories: Repository[] = [...sampleRepositories, sampleMergedRepository]) {
	const engine = createMockEngine(repositories);
	const applied: string[] = [];
	const applyDone = engine.applyDone;
	engine.applyDone = async request => {
		applied.push(request.path);
		return applyDone(request);
	};
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	return { store, engine, applied };
}

const storefront = (store: AppStore) => store.getState().repositories.find(repository => repository.path === STOREFRONT)!;
const listed = (store: AppStore, path: string) => storefront(store).worktrees.find(worktree => worktree.path === path) ?? null;
const toasts = (store: AppStore) => store.getState().toasts.map(toast => toast.text);

/** A session for picked worktrees, as the dialog makes it. */
function pickedSession(store: AppStore, paths: readonly string[], unticked: readonly string[] = []): CleanUpSession {
	return createCleanUpSession({
		repository: STOREFRONT,
		candidates: paths.map(path => listed(store, path)!),
		preview: store.previewDone,
		current: path => listed(store, path),
		beingRemoved: path => isBeingRemoved(store.getState(), STOREFRONT, path),
		apply: items => void store.cleanUpMerged({ repository: STOREFRONT, items, picked: true }),
		keepsLoss: true,
		unticked,
	});
}

async function until(check: () => boolean, what: string): Promise<void> {
	const end = Date.now() + 2000;
	while (!check()) {
		if (Date.now() > end) throw new Error(`Timed out waiting until ${what}`);
		await Bun.sleep(5);
	}
}

describe("Done for picked worktrees", () => {
	test("a worktree whose files would be deleted is Ready with that loss on its row, not skipped as Clean up merged skips it", async () => {
		const { store } = await startedStore();
		const session = pickedSession(store, [COUPONS, CART]);
		session.start();
		await until(() => session.getState().rows.every(row => row.kind !== "loading"), "the previews answered");
		const ready = readyRows(session.getState());
		expect(ready.map(row => row.worktree.path)).toEqual([COUPONS, CART]);
		expect(ready.find(row => row.worktree.path === CART)?.loss).toBe("It has 2 modified files and 1 untracked file, which would be deleted.");
		expect(ready.find(row => row.worktree.path === COUPONS)?.loss).toBeNull();
	});

	test("every picked worktree is removed after the one confirm, one refusal does not stop the rest, and the toast names it", async () => {
		const { store, applied } = await startedStore();
		const session = pickedSession(store, [COUPONS, ROUNDING, CART]);
		session.start();
		await until(() => readyRows(session.getState()).length === 3, "all three were Ready");
		expect(session.remove()).toBe(true);
		await until(() => toasts(store).some(text => text.startsWith("Removed 2 of 3")), "the run ended");
		expect(applied).toEqual([COUPONS, ROUNDING, CART]);
		expect(listed(store, COUPONS)).toBeNull();
		expect(listed(store, CART)).toBeNull();
		expect(listed(store, ROUNDING)).not.toBeNull();
		expect(toasts(store)).toContain("Removed 2 of 3 worktrees in storefront. Not removed: fix/currency-rounding.");
	});

	test("rows that start unticked, as nested agent worktrees do, are left unless ticked, also before they are Ready", async () => {
		const { store, applied } = await startedStore();
		const session = pickedSession(store, [COUPONS, WISHLIST], [WISHLIST]);
		session.start();
		session.tickMany([WISHLIST], true);
		session.tickMany([WISHLIST], false);
		await until(() => readyRows(session.getState()).length === 2, "both were Ready");
		expect(tickedRows(session.getState()).map(row => row.worktree.path)).toEqual([COUPONS]);
		session.remove();
		await until(() => listed(store, COUPONS) === null, "coupons was removed");
		expect(applied).toEqual([COUPONS]);
		expect(listed(store, WISHLIST)).not.toBeNull();
	});

	test("the confirm says Delete anyway with Keep while a ticked row would lose something, and lists the loss", async () => {
		const { store } = await startedStore();
		const session = pickedSession(store, [COUPONS, CART]);
		session.start();
		await until(() => readyRows(session.getState()).length === 2, "both were Ready");
		const view = (state = session.getState(), nested: string[] = []) => renderToStaticMarkup(
			<PickedDoneView repository="storefront" session={state} nested={nested} beingRemoved={() => false} runningSessions={() => 0} onDeletesReviews={() => {}} onRefresh={() => {}} onOpenDone={() => {}} onTick={() => {}} onTickAll={() => {}} onNested={() => {}} onRemove={() => {}} onClose={() => {}} />,
		);
		const both = view();
		expect(both).toContain("Delete anyway?");
		expect(both).toContain(">Keep<");
		expect(both).toContain("It has 2 modified files and 1 untracked file, which would be deleted.");
		expect(both).toContain("Remove 2 worktrees");
		session.tick(CART, false);
		const safe = view();
		expect(safe).toContain("Remove 1 worktree from storefront?");
		expect(safe).not.toContain("Delete anyway?");
		// The command that runs is shown: one apply per ticked row.
		expect(safe).toContain(COUPONS);
		expect(view(session.getState(), [CART])).toContain("Include the 1 agent worktree nested under them");
	});
});

describe("which worktrees a picked action takes", () => {
	test("the picked ones, and the agent worktrees nested under them that are not picked themselves", () => {
		const repository = sampleAgentsRepository;
		const state = { arenas: {}, agentParents: { [repository.path]: sampleAgentWorktreeParents } };
		const parentPath = Object.values(sampleAgentWorktreeParents)[0]!;
		const children = Object.entries(sampleAgentWorktreeParents).filter(([, parent]) => parent === parentPath).map(([path]) => path);
		const { picked, nested } = pickedCandidates(state, repository, [parentPath]);
		expect(picked.map(worktree => worktree.path)).toEqual([parentPath]);
		expect(nested.map(worktree => worktree.path).sort()).toEqual(children.filter(path => repository.worktrees.some(worktree => worktree.path === path)).sort());
		// A nested worktree picked too is not offered twice.
		const again = pickedCandidates(state, repository, [parentPath, nested[0]!.path]);
		expect(again.nested.map(worktree => worktree.path)).not.toContain(nested[0]!.path);
	});
});

describe("Snooze and Wake for picked worktrees", () => {
	const TIMBER = "/work/timber";
	const timber = sampleRepositories[0]!;
	const linked = timber.worktrees.filter(worktree => !worktree.primary).slice(0, 3) as [Worktree, Worktree, Worktree];

	test("each is snoozed in turn, one kept awake does not stop the rest, and the toast names it with its reason", async () => {
		const { store, engine } = await startedStore();
		for (const worktree of linked) await store.openTerminal({ repository: TIMBER, worktree: worktree.path, cols: 80, rows: 24 });
		await settle();
		const kept = store.getState().terminals.find(session => session.worktree === linked[1].id)!;
		const sleepSessions = engine.sleepSessions;
		engine.sleepSessions = async request => request.sessions.includes(kept.id) ? [{ id: kept.id, outcome: "kept", reason: "It is busy." }] : sleepSessions(request);
		await store.sleepPicked({ action: "snooze", repository: TIMBER, worktrees: linked.map(worktree => worktree.id) });
		await settle();
		expect(linked.map(worktree => isSnoozed(store.getState(), worktree.id))).toEqual([true, false, true]);
		expect(toasts(store)).toContain(`Snoozed 2 of 3 worktrees in timber. Not snoozed: ${linked[1].branch} (It is busy).`);
		// The reason is kept for the menu, not put in the pane, which the toast stands for.
		expect(store.getState().sleepRefusals[kept.id]).toBe("It is busy.");
		expect(store.getState().terminalProblem).toBeNull();

		await store.sleepPicked({ action: "wake", repository: TIMBER, worktrees: [linked[0].id, linked[2].id] });
		await settle();
		expect(linked.map(worktree => isSnoozed(store.getState(), worktree.id))).toEqual([false, false, false]);
		expect(toasts(store)).toContain("Woke 2 worktrees in timber.");
	});

	test("a worktree whose sleeping session does not start is named, and the others still wake", async () => {
		const { store, engine } = await startedStore();
		for (const worktree of linked.slice(0, 2)) await store.openTerminal({ repository: TIMBER, worktree: worktree.path, cols: 80, rows: 24 });
		await settle();
		await store.sleepPicked({ action: "snooze", repository: TIMBER, worktrees: [linked[0].id, linked[1].id] });
		await settle();
		const openTerminal = engine.openTerminal;
		engine.openTerminal = async request => request.worktree === linked[0].path ? { outcome: "unsupported", message: "No shell." } as const : openTerminal(request);
		await store.sleepPicked({ action: "wake", repository: TIMBER, worktrees: [linked[0].id, linked[1].id] });
		await settle();
		const last = toasts(store).at(-1);
		expect(last).toStartWith("Woke 1 of 2 worktrees in timber. Not woken: ");
		expect(last).toContain(`${linked[0].branch} (A sleeping session did not start; its pane says why)`);
	});

	test("the confirm lists each worktree with what happens to it, and offers the nested ones", () => {
		const html = renderToStaticMarkup(
			<PickedSleepView action="snooze" repository="timber" rows={linked.slice(0, 2).map(worktree => ({ worktree, effect: "1 running session goes to sleep. What it printed is not kept." }))} nested={2} included={false} onNested={() => {}} onConfirm={() => {}} onClose={() => {}} />,
		);
		expect(html).toContain("Snooze 2 worktrees in timber?");
		expect(html).toContain(linked[0].path);
		expect(html).toContain("1 running session goes to sleep.");
		expect(html).toContain("Include the 2 agent worktrees nested under them");
		expect(html).toContain("No Timber command runs");
	});
});

describe("a picked row", () => {
	const worktree = sampleMergedRepository.worktrees[1]!;
	const row = (props: Partial<Parameters<typeof WorktreeRow>[0]> = {}) => renderToStaticMarkup(<WorktreeRow worktree={worktree} selected={false} onSelect={() => {}} {...props} />);

	test("is marked, says Picked first in its description, and names the pick keys", () => {
		const picked = row({ picked: true, onPick: () => {}, onMenuChoice: () => {} });
		expect(picked).toContain("row-item picked");
		expect(picked).toMatch(/class="row-description"[^>]*>Picked\. /);
		expect(picked).toContain("Control+Enter Shift+Enter Delete");
	});

	test("a row that cannot be picked says nothing about it, as before", () => {
		const plain = row();
		expect(plain).not.toContain("picked");
		expect(plain).not.toContain("Picked.");
		expect(plain).not.toContain("Shift+Enter");
	});
});
