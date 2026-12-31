import { describe, expect, test } from "bun:test";
import { sampleRepositories } from "../src/mainview/engine/mock";
import type { ReorderRepositoriesResult, ReorderWorktreesResult, Repository, RepositoryGroupsResult } from "../src/shared/model";
import type { RepositoryGroups } from "../src/shared/repository-groups";
import type { SidebarState } from "../src/shared/sidebar-state";
import { emptySidebarTags } from "../src/shared/worktree-tags";
import { createSidebarArrangement } from "../src/mainview/store/sidebar-arrangement";
import type { AppState } from "../src/mainview/store/state";

const settle = async () => {
	for (let round = 0; round < 8; round++) await Bun.sleep(0);
};

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void };
function deferred<T>(): Deferred<T> {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>(done => (resolve = done));
	return { promise, resolve };
}

const [A, B] = sampleRepositories.slice(0, 2).map(repository => repository.path) as [string, string];
const worktreesOfA = sampleRepositories[0]!.worktrees.map(worktree => worktree.path);
const NO_GROUPS: RepositoryGroups = { groups: [], membership: {} };
const WORK: RepositoryGroups = { groups: [{ id: "group-1", name: "Work" }], membership: { [B]: "group-1" } };
const HOME: RepositoryGroups = { groups: [{ id: "group-2", name: "Home" }], membership: { [A]: "group-2" } };
const stateOf = (change: Partial<SidebarState> = {}): SidebarState => ({
	repositories: [A, B], worktreeOrders: {}, groups: NO_GROUPS, sidebarTags: emptySidebarTags(), tags: [], mergedName: "purple", rowArrangement: { groupByTag: true, sort: "my-order" }, ...change,
});

/** The module with a host that keeps what is shown, and list reads that answer when the test says. */
function arranged() {
	const listed = () => structuredClone(sampleRepositories.slice(0, 2));
	let shown: Pick<AppState, "repositories" | "repositoryGroups" | "groupNameProblem" | "notice"> = {
		repositories: listed(), repositoryGroups: NO_GROUPS, groupNameProblem: null, notice: null,
	};
	const listReads: Deferred<Repository[]>[] = [];
	const forgotten: string[] = [];
	const repositoryReads: string[] = [];
	const arrangement = createSidebarArrangement({
		state: () => shown,
		update: change => {
			shown = { ...shown, ...change };
		},
		// As the store's full reload: the answer in the pending order, each repository with its pending worktree order.
		readList: async () => {
			const read = deferred<Repository[]>();
			listReads.push(read);
			const answer = await read.promise;
			shown = { ...shown, repositories: arrangement.inPendingOrder(answer.map(arrangement.withPendingWorktrees)) };
		},
		readRepository: async path => {
			repositoryReads.push(path);
		},
		forget: path => forgotten.push(path),
	});
	const paths = () => shown.repositories.map(repository => repository.path);
	const worktrees = () => shown.repositories.find(repository => repository.path === A)!.worktrees.map(worktree => worktree.path);
	return { arrangement, shown: () => shown, listed, listReads, forgotten, repositoryReads, paths, worktrees };
}

describe("the sidebar arrangement", () => {
	test("an old list read that answers after a move keeps the moved order", async () => {
		const { arrangement, listed, paths } = arranged();
		const save = deferred<ReorderRepositoriesResult>();
		const moving = arrangement.moveRepositories([B, A], () => save.promise);
		expect(paths()).toEqual([B, A]);
		// A read asked before the move answers with the order as it was.
		expect(arrangement.inPendingOrder(listed()).map(repository => repository.path)).toEqual([B, A]);
		save.resolve({ outcome: "saved" });
		await moving;
		expect(arrangement.inPendingOrder(listed()).map(repository => repository.path)).toEqual([A, B]);
	});

	test("an old read of a repository that answers after a move of its worktrees keeps the moved order", async () => {
		const { arrangement, listed, worktrees } = arranged();
		const order = [...worktreesOfA].reverse();
		const save = deferred<ReorderWorktreesResult>();
		const moving = arrangement.moveWorktrees(A, order, () => save.promise);
		expect(worktrees()).toEqual(order);
		expect(arrangement.withPendingWorktrees(listed()[0]!).worktrees.map(worktree => worktree.path)).toEqual(order);
		save.resolve({ outcome: "saved" });
		await moving;
		expect(arrangement.withPendingWorktrees(listed()[0]!).worktrees.map(worktree => worktree.path)).toEqual(worktreesOfA);
	});

	test("a state heard during a pending move waits for the save, then shows", async () => {
		const { arrangement, shown, paths } = arranged();
		const save = deferred<ReorderRepositoriesResult>();
		const moving = arrangement.moveRepositories([B, A], () => save.promise);
		arrangement.hear(stateOf({ repositories: [A, B], groups: WORK }));
		expect([paths(), shown().repositoryGroups]).toEqual([[B, A], NO_GROUPS]);
		save.resolve({ outcome: "saved" });
		await moving;
		expect([paths(), shown().repositoryGroups]).toEqual([[A, B], WORK]);
	});

	test("a state heard during a pending move of worktrees waits for the save, then shows", async () => {
		const { arrangement, worktrees } = arranged();
		const own = [...worktreesOfA.slice(1), worktreesOfA[0]!];
		const reversed = [...worktreesOfA].reverse();
		const save = deferred<ReorderWorktreesResult>();
		const moving = arrangement.moveWorktrees(A, own, () => save.promise);
		arrangement.hear(stateOf({ worktreeOrders: { [A]: reversed } }));
		expect(worktrees()).toEqual(own);
		save.resolve({ outcome: "saved" });
		await moving;
		expect(worktrees()).toEqual(reversed);
	});

	test("a state heard during a removal waits for it, then reads the list, and forgets a repository that is gone", async () => {
		const { arrangement, shown, listReads, forgotten, paths } = arranged();
		arrangement.beginRemoval();
		arrangement.hear(stateOf({ repositories: [B], groups: WORK }));
		expect([paths(), shown().repositoryGroups, listReads.length]).toEqual([[A, B], NO_GROUPS, 0]);
		arrangement.endRemoval();
		// The heard state has other repositories than the list: the list is read again first.
		expect(listReads).toHaveLength(1);
		expect(shown().repositoryGroups).toEqual(NO_GROUPS);
		listReads.shift()!.resolve(structuredClone(sampleRepositories.slice(1, 2)));
		await settle();
		expect([paths(), shown().repositoryGroups, forgotten]).toEqual([[B], WORK, [A]]);
	});

	test("a state heard during another list's read waits for that read", async () => {
		const { arrangement, shown, listReads, forgotten, paths } = arranged();
		arrangement.hear(stateOf({ repositories: [B] }));
		expect(listReads).toHaveLength(1);
		// Heard meanwhile: the order and groups wait for the read too.
		arrangement.hear(stateOf({ repositories: [B], groups: WORK }));
		expect([paths(), shown().repositoryGroups]).toEqual([[A, B], NO_GROUPS]);
		for (const read of listReads.splice(0)) read.resolve(structuredClone(sampleRepositories.slice(1, 2)));
		await settle();
		expect([paths(), shown().repositoryGroups]).toEqual([[B], WORK]);
		expect([...new Set(forgotten)]).toEqual([A]);
	});

	test("groups read beside a list are dropped when a state was heard since the read began, and the state is shown over it", () => {
		const { arrangement, shown, paths } = arranged();
		const read = arrangement.beginRead();
		arrangement.hear(stateOf({ repositories: [B, A], groups: WORK }));
		read.groups(HOME);
		expect(shown().repositoryGroups).toEqual(WORK);
		read.ended();
		expect([paths(), shown().repositoryGroups]).toEqual([[B, A], WORK]);
	});

	test("groups read while a change of them is on its way are dropped", async () => {
		const { arrangement, shown } = arranged();
		const answer = deferred<RepositoryGroupsResult>();
		const changing = arrangement.changeGroups(() => answer.promise, null);
		arrangement.beginRead().groups(HOME);
		expect(shown().repositoryGroups).toEqual(NO_GROUPS);
		answer.resolve({ outcome: "saved", groups: WORK });
		expect(await changing).toBe(true);
		expect(shown().repositoryGroups).toEqual(WORK);
	});

	test("a failed save of the groups puts back the last saved groups and the order before it", async () => {
		const { arrangement, shown, paths } = arranged();
		// The groups as last saved.
		expect(await arrangement.changeGroups(async () => ({ outcome: "saved", groups: HOME }), null)).toBe(true);
		// The next change shows its order at once, then fails.
		const failing = arrangement.changeGroups(async () => ({ outcome: "failed", message: "No disk." }), { order: [B, A], before: [A, B] });
		expect(await failing).toBe(false);
		expect([paths(), shown().repositoryGroups]).toEqual([[A, B], HOME]);
		expect(shown().notice).toEqual({ kind: "failed", action: "group", message: "No disk." });
	});

	test("a failed save of the groups after a heard state puts back the heard groups", async () => {
		const { arrangement, shown } = arranged();
		arrangement.beginRead().groups(HOME);
		arrangement.hear(stateOf({ groups: WORK }));
		expect(await arrangement.changeGroups(async () => ({ outcome: "overridden" }), null)).toBe(false);
		expect(shown().repositoryGroups).toEqual(WORK);
		expect(shown().notice).toEqual({ kind: "overridden" });
	});

	test("a failed move reads the list again and then shows a state heard meanwhile", async () => {
		const { arrangement, shown, listReads, paths } = arranged();
		const save = deferred<ReorderRepositoriesResult>();
		const moving = arrangement.moveRepositories([B, A], () => save.promise);
		arrangement.hear(stateOf({ groups: WORK }));
		save.resolve({ outcome: "failed", message: "No disk." });
		await settle();
		expect(shown().notice).toEqual({ kind: "failed", action: "reorder", message: "No disk." });
		expect(shown().repositoryGroups).toEqual(NO_GROUPS);
		listReads.shift()!.resolve(structuredClone(sampleRepositories.slice(0, 2)));
		await moving;
		expect([paths(), shown().repositoryGroups]).toEqual([[A, B], WORK]);
	});

	test("saves run one after another, and only the last of overlapping moves is saved", async () => {
		const { arrangement, paths } = arranged();
		const saved: string[][] = [];
		const first = deferred<ReorderRepositoriesResult>();
		const one = arrangement.moveRepositories([B, A], () => {
			saved.push([B, A]);
			return first.promise;
		});
		await settle();
		const two = arrangement.moveRepositories([A, B], async () => {
			saved.push([A, B]);
			return { outcome: "saved" };
		});
		const three = arrangement.moveRepositories([B, A], async () => {
			saved.push(["last"]);
			return { outcome: "saved" };
		});
		first.resolve({ outcome: "saved" });
		await Promise.all([one, two, three]);
		expect(saved).toEqual([[B, A], ["last"]]);
		expect(paths()).toEqual([B, A]);
	});

	test("a move of worktrees that was overridden or threw says why and reads that repository again", async () => {
		for (const answer of ["overridden", "threw"] as const) {
			const { arrangement, shown, repositoryReads } = arranged();
			await arrangement.moveWorktrees(A, [...worktreesOfA].reverse(), async () => {
				if (answer === "threw") throw new Error("No answer in time.");
				return { outcome: "overridden" };
			});
			expect(shown().notice).toEqual(answer === "threw" ? { kind: "failed", action: "reorder", message: "No answer in time." } : { kind: "overridden" });
			expect(repositoryReads).toEqual([A]);
		}
	});

	test("a change of the groups that throws puts back the groups last saved", async () => {
		const { arrangement, shown } = arranged();
		arrangement.beginRead().groups(HOME);
		expect(await arrangement.changeGroups(async () => { throw new Error("Gone."); }, null)).toBe(false);
		expect([shown().repositoryGroups, shown().notice]).toEqual([HOME, { kind: "failed", action: "group", message: "Gone." }]);
	});

	test("a refused place puts back the groups only; a refused name is said under the name field, and the next save clears it", async () => {
		for (const reason of ["inside-itself", "too-deep"] as const) {
			const { arrangement, shown, paths } = arranged();
			arrangement.beginRead().groups(HOME);
			expect(await arrangement.changeGroups(async () => ({ outcome: reason }), { order: [B, A], before: [A, B] })).toBe(false);
			expect([shown().repositoryGroups, shown().notice]).toEqual([HOME, { kind: "group-refused", reason }]);
			// The order shown by the change stays: the store showed it, and only a failure puts the one before back.
			expect(paths()).toEqual([A, B]);
		}
		const { arrangement, shown } = arranged();
		arrangement.beginRead().groups(HOME);
		expect(await arrangement.changeGroups(async () => ({ outcome: "name-taken", name: "Home" }), null, undefined, true)).toBe(false);
		expect([shown().repositoryGroups, shown().notice]).toEqual([HOME, { kind: "group-refused", reason: "name-taken", name: "Home" }]);
		expect(await arrangement.changeGroups(async () => ({ outcome: "name-taken", name: "Home" }), null)).toBe(false);
		expect(shown().groupNameProblem).toEqual({ kind: "taken", name: "Home" });
		expect(await arrangement.changeGroups(async () => ({ outcome: "name-empty" }), null)).toBe(false);
		expect(shown().groupNameProblem).toEqual({ kind: "empty" });
		const saved: RepositoryGroups[] = [];
		expect(await arrangement.changeGroups(async () => ({ outcome: "saved", groups: WORK }), null, groups => saved.push(groups))).toBe(true);
		expect([shown().groupNameProblem, saved]).toEqual([null, [WORK]]);
	});

	test("a change that shows an order leaves the groups to a later one on screen, which answers for itself", async () => {
		const { arrangement, shown } = arranged();
		const first = deferred<RepositoryGroupsResult>();
		const one = arrangement.changeGroups(() => first.promise, { order: [B, A], before: [A, B] });
		const two = arrangement.changeGroups(async () => ({ outcome: "saved", groups: WORK }), { order: [A, B], before: [B, A] });
		first.resolve({ outcome: "saved", groups: HOME });
		expect(await one).toBe(true);
		// The later change is still on its way, so the first answer's groups are not shown.
		expect(shown().repositoryGroups).toEqual(NO_GROUPS);
		expect(await two).toBe(true);
		expect(shown().repositoryGroups).toEqual(WORK);
	});

	test("a change of the groups that shows an order keeps it over a list read until the latest such change answered", async () => {
		const { arrangement, listed } = arranged();
		const first = deferred<RepositoryGroupsResult>();
		const second = deferred<RepositoryGroupsResult>();
		const one = arrangement.changeGroups(() => first.promise, { order: [B, A], before: [A, B] });
		const two = arrangement.changeGroups(() => second.promise, { order: [B, A], before: [B, A] });
		first.resolve({ outcome: "saved", groups: HOME });
		await one;
		// Not the latest: the order of the change after it still waits.
		expect(arrangement.inPendingOrder(listed()).map(repository => repository.path)).toEqual([B, A]);
		second.resolve({ outcome: "saved", groups: HOME });
		await two;
		expect(arrangement.inPendingOrder(listed()).map(repository => repository.path)).toEqual([A, B]);
	});
});
