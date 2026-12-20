import { messageOf } from "../../shared/error-message";
import type { ReorderRepositoriesResult, ReorderWorktreesResult, Repository, RepositoryGroupsResult } from "../../shared/model";
import { applyOrder, sameOrder } from "../../shared/repository-order";
import { type RepositoryGroups, emptyGroups } from "../../shared/repository-groups";
import type { SidebarState } from "../../shared/sidebar-state";
import { latestRead, latestReads } from "./latest-read";
import type { AppState } from "./state";

/**
 * The sidebar arrangement (see GLOSSARY.md): the order of the repositories, the order of each one's worktrees, and the
 * groups, as the desktop's settings save them and phones share them. One rule keeps it: a change the window shows wins
 * over a list read while its save is pending; a failed save puts the last saved state back; and a state heard in
 * `sidebarChanged` (issues 913, 914) waits until no change of the window's own is pending, no removal of a repository
 * runs, and no read of a list with other repositories in it runs.
 *
 * `AppState.repositories` and `repositoryGroups` stay the only copy of what is shown: this module keeps the pending,
 * saved and heard copies, and shows through the host's `update`.
 */

export interface SidebarArrangementHost {
	state(): Pick<AppState, "repositories" | "repositoryGroups" | "groupNameProblem">;
	update(change: Partial<AppState>): void;
	/** Read the whole list again (the store's full reload). */
	readList(): Promise<void>;
	/** Read one repository again. */
	readRepository(path: string): Promise<void>;
	/** Drop what the window remembers of a repository that left the list. */
	forget(path: string): void;
}

/** The order a change of the groups shows at once, and the order to put back if it fails. */
type ShownOrder = { order: string[]; before: string[] };

type OrderResult = ReorderRepositoriesResult | ReorderWorktreesResult;

/**
 * `repositories` in the heard order, each with its worktrees in the heard order. Only an order is applied:
 * a repository the state does not list stays (after the listed ones), and one it lists that is not on screen is
 * not made up, so the list never loses or gains a repository. The same array when nothing moves.
 */
function withHeardOrders(repositories: readonly Repository[], heard: SidebarState): readonly Repository[] {
	const ordered = applyOrder(repositories, heard.repositories).map(repository => {
		const order = heard.worktreeOrders[repository.path];
		if (order === undefined) return repository;
		const worktrees = applyOrder(repository.worktrees, order);
		return sameOrder(worktrees, repository.worktrees) ? repository : { ...repository, worktrees };
	});
	const unchanged = ordered.every((repository, at) => repository === repositories[at]);
	return unchanged ? repositories : ordered;
}

/** Whether two sets of groups are the same groups with the same members. Membership keys may come in another order. */
function sameGroups(one: RepositoryGroups, other: RepositoryGroups): boolean {
	const own = Object.entries(one.membership);
	return JSON.stringify(one.groups) === JSON.stringify(other.groups)
		&& own.length === Object.keys(other.membership).length
		&& own.every(([path, group]) => other.membership[path] === group);
}

/** The notice for an order save that was not saved, or null when it was. */
async function orderFailure(save: () => Promise<OrderResult>): Promise<AppState["notice"]> {
	try {
		const result = await save();
		if (result.outcome === "overridden") return { kind: "overridden" };
		if (result.outcome === "failed") return { kind: "failed", action: "reorder", message: result.message };
		return null;
	} catch (error) {
		return { kind: "failed", action: "reorder", message: messageOf(error) };
	}
}

export function createSidebarArrangement(host: SidebarArrangementHost) {
	// The order the person moved the repositories into, until the engine has saved it, so a list read meanwhile keeps it.
	let pendingOrder: string[] | null = null;
	const orderMoves = latestRead();
	// Saves run one after another, so the last move is the one saved last.
	let saves: Promise<void> = Promise.resolve();
	// The same for each repository's worktrees, until the engine has saved the order the person moved them into.
	const pendingWorktreeOrders = new Map<string, string[]>();
	const worktreeMoves = latestReads<string>();
	// The groups as the engine last saved them, so a save that fails can put them back.
	let savedGroups: RepositoryGroups = emptyGroups();
	// Group changes asked for that have not answered yet. A list read meanwhile keeps the groups on screen.
	let groupChanges = 0;
	// The states a phone's change made the engine tell this window (issue 913): how many, the last, and whether it is
	// still to be shown. It is held while a move of this window's own is unsaved, and shown once none is. A read asked for
	// before one was heard may answer with the older list, so it counts them, and the last one is shown over such an answer.
	let heardCount = 0;
	let heard: SidebarState | null = null;
	let held = false;
	// The removals of this window's own that run, and the reads of a list that holds other repositories than the one shown
	// (issue 914). A state heard meanwhile waits for the read: shown before it, a repository that is going would jump to the
	// end of the list, out of its group, until the read takes it away.
	let removing = 0;
	let otherReads = 0;
	const waiting = () => pendingOrder !== null || groupChanges > 0 || pendingWorktreeOrders.size > 0 || removing > 0 || otherReads > 0;

	/** Show the last state heard, if it has not been shown and nothing waits. Parts that did not change are left alone. */
	function showHeard(): void {
		if (!held || heard === null || waiting()) return;
		held = false;
		const state = host.state();
		const repositories = withHeardOrders(state.repositories, heard);
		const groupsChanged = !sameGroups(state.repositoryGroups, heard.groups);
		// What is saved now, so a change that fails later puts these groups back and not older ones.
		savedGroups = heard.groups;
		if (repositories === state.repositories && !groupsChanged) return;
		host.update({
			...(repositories === state.repositories ? {} : { repositories: [...repositories] }),
			...(groupsChanged ? { repositoryGroups: heard.groups } : {}),
		});
	}

	/**
	 * Take the last state heard: its order and groups, or when it holds other repositories than the list shown (a phone adds
	 * and removes them too, issue 914), the list read again first, after any read that runs now. What this window remembers of
	 * a repository that is gone goes once the list is read, so its group or rows do not change before they go. While a removal
	 * of this window's own runs it waits for that, which reads the list itself.
	 */
	function takeHeard(): void {
		if (!held || heard === null || removing > 0) return;
		const listed = new Set(heard.repositories);
		const shown = new Set(host.state().repositories.map(repository => repository.path));
		const gone = [...shown].filter(path => !listed.has(path));
		if (gone.length === 0 && shown.size === listed.size) return showHeard();
		otherReads++;
		void host.readList().finally(() => {
			otherReads--;
			for (const path of gone) if (heard?.repositories.includes(path) === false) host.forget(path);
			showHeard();
		});
	}

	/** Queue a save after every one asked for before it, and answer the whole line. */
	function queue(save: () => Promise<void>): Promise<void> {
		saves = saves.then(save);
		return saves;
	}

	/** Show the repositories in `order` at once, and save it with `save` after the saves before it. */
	function moveRepositories(order: string[], save: () => Promise<ReorderRepositoriesResult>): Promise<void> {
		const move = orderMoves.begin();
		pendingOrder = order;
		host.update({ notice: null, repositories: applyOrder(host.state().repositories, order) });
		return queue(async () => {
			// A later move is already on screen and will save itself.
			if (!move.latest()) return;
			const failure = await orderFailure(save);
			if (!move.latest()) return;
			pendingOrder = null;
			if (failure) {
				host.update({ notice: failure });
				// Read the list again, so it shows the order that is saved.
				await host.readList();
			}
			showHeard();
		});
	}

	/** Show the worktrees of one repository in `order` at once, and save it with `save` after the saves before it. */
	function moveWorktrees(repository: string, order: string[], save: () => Promise<ReorderWorktreesResult>): Promise<void> {
		const move = worktreeMoves.begin(repository);
		pendingWorktreeOrders.set(repository, order);
		host.update({ notice: null, repositories: host.state().repositories.map(candidate => candidate.path === repository ? { ...candidate, worktrees: applyOrder(candidate.worktrees, order) } : candidate) });
		return queue(async () => {
			// A later move of this repository is already on screen and will save itself.
			if (!move.latest()) return;
			const failure = await orderFailure(save);
			if (!move.latest()) return;
			pendingWorktreeOrders.delete(repository);
			if (failure) {
				host.update({ notice: failure });
				// Read the repository again, so it shows the order that is saved.
				await host.readRepository(repository);
			}
			showHeard();
		});
	}

	/**
	 * Ask the engine for a change to the groups, after every move and group change asked for before it, so each
	 * builds on what the last one saved. `shown` is the whole new order when the change shows a new one at once,
	 * with the order to put back if it fails. Answers whether it was saved.
	 */
	function changeGroups(call: () => Promise<RepositoryGroupsResult>, shown: ShownOrder | null, onSaved?: (groups: RepositoryGroups) => void, moving = false): Promise<boolean> {
		// Only a change that shows a new order takes its place in line: one that does not leaves a move's save alone.
		const move = shown ? orderMoves.begin() : null;
		if (shown) pendingOrder = shown.order;
		groupChanges++;
		const run = saves.then(async () => {
			let result: RepositoryGroupsResult;
			try {
				result = await call();
			} catch (error) {
				result = { outcome: "failed", message: messageOf(error) };
			}
			groupChanges--;
			if (move?.latest()) pendingOrder = null;
			const settled = settleGroupChange(result, shown, onSaved, moving);
			showHeard();
			return settled;
		});
		saves = run.then(() => {}, () => {});
		return run;
	}

	/** Take in the engine's answer to a change of the groups. Whether it was saved. */
	function settleGroupChange(result: RepositoryGroupsResult, shown: ShownOrder | null, onSaved: ((groups: RepositoryGroups) => void) | undefined, moving: boolean): boolean {
		switch (result.outcome) {
			case "saved":
				savedGroups = result.groups;
				// A later change already on screen answers for itself.
				if (groupChanges === 0 || !shown) host.update({ repositoryGroups: result.groups });
				if (host.state().groupNameProblem) host.update({ groupNameProblem: null });
				onSaved?.(result.groups);
				return true;
			case "name-empty":
				host.update({ groupNameProblem: { kind: "empty" } });
				return false;
			case "name-taken":
				// A move has no name field to say it under, so the sidebar's notice says it.
				if (moving) host.update({ notice: { kind: "group-refused", reason: "name-taken", name: result.name }, repositoryGroups: savedGroups });
				else host.update({ groupNameProblem: { kind: "taken", name: result.name } });
				return false;
			case "inside-itself":
			case "too-deep":
				// Only when the groups changed on the way, as checked before asking.
				host.update({ notice: { kind: "group-refused", reason: result.outcome }, repositoryGroups: savedGroups });
				return false;
			case "overridden":
			case "failed":
				// Put back what is saved, without reading anything again.
				host.update({
					notice: result.outcome === "overridden" ? { kind: "overridden" } : { kind: "failed", action: "group", message: result.message },
					repositoryGroups: savedGroups,
					...(shown ? { repositories: applyOrder(host.state().repositories, shown.before) } : {}),
				});
				return false;
		}
	}

	return {
		moveRepositories,
		moveWorktrees,
		changeGroups,
		/** `repository` with its worktrees in the order that is waiting to be saved, if one is. */
		withPendingWorktrees(repository: Repository): Repository {
			const pending = pendingWorktreeOrders.get(repository.path);
			return pending ? { ...repository, worktrees: applyOrder(repository.worktrees, pending) } : repository;
		},
		/** A list read in the order that is waiting to be saved, if one is. */
		inPendingOrder(repositories: Repository[]): Repository[] {
			return pendingOrder ? applyOrder(repositories, pendingOrder) : repositories;
		},
		/** Begin a read of the list or of one repository. Taken before the read asks. */
		beginRead() {
			const heardBefore = heardCount;
			return {
				/** Show the groups read beside the list, unless a change of them is on its way or a state was heard since. */
				groups(groups: RepositoryGroups | null): void {
					if (!groups || groupChanges !== 0 || heardCount !== heardBefore) return;
					savedGroups = groups;
					host.update({ repositoryGroups: groups });
				},
				/** The read was shown: a state heard while it was read is newer than its answer, and is shown over it. */
				ended(): void {
					if (heardCount === heardBefore) return;
					held = true;
					showHeard();
				},
			};
		},
		/** A state heard in `sidebarChanged`: shown now, or once nothing of the window's own waits. */
		hear(state: SidebarState): void {
			heardCount++;
			heard = state;
			held = true;
			takeHeard();
		},
		/** A removal of a repository of the window's own begins. A state heard meanwhile waits for it. */
		beginRemoval(): void {
			removing++;
		},
		/** It ended, whatever its outcome: a state heard meanwhile is taken now. */
		endRemoval(): void {
			removing--;
			takeHeard();
		},
	};
}
