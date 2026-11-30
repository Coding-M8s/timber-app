import type { Repository, Worktree } from "../shared/model";
import type { Connection, SocketEngine } from "./socket-engine";

/**
 * The decisions of the phone page in App.tsx, kept apart from its hooks and
 * markup so they are tested without a browser.
 */

/** Set before the one reload a stale page does, so a page that is still stale after it does not reload again. */
const RELOADED_KEY = "timber-phone-reloaded-for";

/**
 * What a connection's result asks of the page: nothing more when it is
 * connected, to forget the pairing when refused, to reload when stale, and
 * otherwise to say why on the Pair screen after a pasted link (`pair`) or as
 * the workspace's problem (`problem`).
 */
export function settleStep(result: Connection, fromPaste: boolean): "connected" | "refused" | "stale" | "pair" | "problem" {
	if (result.state === "connected") return "connected";
	if (result.state === "refused") return "refused";
	if (result.state === "stale") return "stale";
	return fromPaste ? "pair" : "problem";
}

/**
 * Whether a stale page should reload for `build`: only once per build, noted
 * in `storage`. Without the storage the page could reload for ever, so it
 * does not reload.
 */
export function reloadsOnce(storage: () => Pick<Storage, "getItem" | "setItem">, build: string): boolean {
	let reloaded: string | null = null;
	try {
		reloaded = storage().getItem(RELOADED_KEY);
		if (reloaded !== build) storage().setItem(RELOADED_KEY, build);
	} catch {
		// Without sessionStorage the page could reload for ever, so it says so instead.
		reloaded = build;
	}
	return reloaded !== build;
}

/** Forgets the reload once a connection works, so a later stale page reloads again. */
export function forgetReload(storage: () => Pick<Storage, "removeItem">): void {
	try {
		storage().removeItem(RELOADED_KEY);
	} catch {
		// Nothing to forget.
	}
}

/** The workspace with `reason` as its problem while it has no list yet; a list already shown keeps its problem. */
export function keptProblem<T extends { repositories: unknown[] | null; problem: string | null }>(before: T, reason: string): T {
	return { ...before, problem: before.repositories === null ? reason : before.problem };
}

/** The screen once paired: the Workspace in place of Pair, any other screen as it is. */
export function pastPairing<T extends { name: string }>(before: T): T | { name: "workspace" } {
	return before.name === "pair" ? { name: "workspace" } : before;
}

/**
 * What a page back at the front does: nothing without a saved token or
 * while it connects, a quick read to check a socket that looks connected,
 * else connect again.
 */
export function comeBackStep(saved: string | null, state: Connection["state"] | undefined): "stay" | "probe" | "connect" {
	if (saved === null || state === "connecting") return "stay";
	return state === "connected" ? "probe" : "connect";
}

/** Whether the desktop answers a read within `milliseconds`. */
export function answersWithin(engine: Pick<SocketEngine, "listTerminals">, milliseconds: number): Promise<boolean> {
	return Promise.race([
		engine.listTerminals().then(() => true, () => false),
		new Promise<boolean>(answer => setTimeout(() => answer(false), milliseconds)),
	]);
}

/** After the quick read: nothing when another socket took over meanwhile (`same` false), reread when it answered, else connect again. */
export function probeOutcome(alive: boolean, same: boolean): "gone" | "alive" | "dead" {
	if (!same) return "gone";
	return alive ? "alive" : "dead";
}

/** The worktree with `id` and its repository, or null when the list has no such worktree. */
export function findWorktree(repositories: readonly Repository[] | null, id: string): { repository: Repository; worktree: Worktree } | null {
	for (const repository of repositories ?? []) {
		const worktree = repository.worktrees.find(each => each.id === id);
		if (worktree) return { repository, worktree };
	}
	return null;
}

/** What the Workspace screen says is wrong: the workspace's problem, else that another phone took over. */
export function workspaceProblem(problem: string | null, connection: Connection): string | null {
	return problem ?? (connection.state === "lost" && connection.replaced ? "Another phone paired with Timber. Come back to this tab to take over again." : null);
}
