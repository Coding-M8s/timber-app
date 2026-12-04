import type { Repository, Worktree } from "../shared/model";
import { type OfferData, codeToken, readCode, readOffer, readPublicOffer } from "../shared/phone/offer";
import type { Connection, SocketEngine } from "./socket-engine";

/**
 * The decisions of the phone page in App.tsx, kept apart from its hooks and
 * markup so they are tested without a browser.
 */

/** What the page says when the same phone paired again in another tab. */
export const TAKEN_OVER_REASON = "Timber is open in another tab on this phone. Come back to this tab to take over again.";

/** Set before the one reload a stale page does, so a page that is still stale after it does not reload again. */
const RELOADED_KEY = "timber-phone-reloaded-for";

/**
 * What a connection's result asks of the page: nothing more when it is
 * connected, to reload when stale, to forget the desktop when it refused
 * (`removed` when the desktop says the phone was removed, `used` when the
 * code was spent or is old, which it can only be while pairing, else
 * `unknown`), and otherwise that it failed without proving anything.
 */
export function settleStep(result: Connection, pairing: boolean): "connected" | "stale" | "removed" | "used" | "unknown" | "failed" {
	if (result.state === "connected" || result.state === "stale") return result.state;
	if (result.state === "revoked" || (result.state === "refused" && result.revoked)) return "removed";
	if (result.state === "refused") return pairing ? "used" : "unknown";
	return "failed";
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

/**
 * The screen once connected: the Workspace in place of Welcome, and in place of
 * Confirm only when the connection came from Confirm (`fromConfirm`). A
 * connection that is not from Confirm never takes Confirm away: it may hold
 * an offer not yet scanned in. Any other screen stays.
 */
export function connectedScreen<T extends { name: string }>(before: T, fromConfirm: boolean): T | { name: "workspace" } {
	return before.name === "welcome" || (before.name === "confirm" && fromConfirm) ? { name: "workspace" } : before;
}

/** Whether a connection change ends the setup waits: a socket that was lost or revoked will not hear the setup session end. */
export const endsSetupWaits = (state: Connection["state"]): boolean => state === "lost" || state === "revoked";

/**
 * What a page back at the front does: nothing without a saved desktop, while
 * it connects, or on Confirm (the saved desktop is not the one being paired,
 * and connecting it would end Confirm), a quick read to check a socket that
 * looks connected, else connect again.
 */
export function comeBackStep(saved: object | null, state: Connection["state"] | undefined, confirming: boolean): "stay" | "probe" | "connect" {
	if (saved === null || confirming || state === "connecting") return "stay";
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
	return problem ?? (connection.state === "lost" && connection.replaced ? TAKEN_OVER_REASON : null);
}

/**
 * What a link asks of the page at `origin`: to open another desktop's own page
 * (`elsewhere`, the address to go to, which keeps the link's `#` part), to say
 * why it cannot be read on Welcome (`reason`), or to show Confirm for its offer.
 */
export function linkStep(text: string, origin: string): { elsewhere: string } | { reason: string } | { origin: string; offer: OfferData & { endpoint: string } } {
	const read = readOffer(text);
	if (!read.ok) return { reason: read.reason };
	if (read.origin !== origin) return { elsewhere: `${read.origin}/${new URL(text.trim()).hash}` };
	return { origin: read.origin, offer: read.offer };
}

/** What the page says when the desktop has no code on offer, or answers one this page cannot read. */
export const NO_OFFER_REASON = "No code is on offer. Check that Settings, Phone on the desktop shows one, and that Let phones connect is on.";

/** The short code in `text`, as the desktop made it, or null when `text` is not one (a link, say). */
export const typedCode = (text: string): string | null => readCode(text);

/**
 * The offer for a typed `code`, from what the desktop's OFFER_PATH answered at
 * `origin` (`answer` is the parsed JSON, or null when there was none): the
 * public part of its offer, and a token of the code's own. Confirm still
 * shows it, with the desktop's fingerprint, before anything is paired.
 */
export function codeStepOffer(code: string, origin: string, answer: unknown): { origin: string; offer: OfferData & { endpoint: string } } | { reason: string } {
	const published = readPublicOffer(answer);
	if (published === null) return { reason: NO_OFFER_REASON };
	return { origin, offer: { ...published, token: codeToken(code), endpoint: new URL(origin).host } };
}
