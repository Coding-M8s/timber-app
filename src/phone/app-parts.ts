import type { OpeningTab } from "./worktree-views";
import type { Repository, Worktree } from "../shared/model";
import { type OfferData, codeToken, readCode, readOffer, readPublicOffer } from "../shared/phone/offer";
import type { Connection, SocketEngine } from "./socket-engine";

/**
 * The decisions of the phone page in App.tsx, kept apart from its hooks and
 * markup so they are tested without a browser.
 */

/** What the page says when the same phone paired again in another tab. */
export const TAKEN_OVER_REASON = "Timber is open in another tab on this phone. Come back to this tab to take over again.";
export const USED_REASON = "This code was wrong, used, or is too old. Press New code in Settings, Phone on the desktop and scan again.";
export const REMOVED_REASON = "This phone was removed on the desktop.";
export const UNKNOWN_REASON = "This desktop no longer knows this phone. Press New code in Settings, Phone on the desktop and scan again.";
export const STALE_REASON = "This page is older than Timber on your desktop. Close this tab and open the link again.";
export const BUSY_REASON = "Timber is busy with other connections. Try again in a moment.";

/** What the page says when nothing answered at the desktop's `origin`. */
export function unreachableReason(origin: string): string {
	const { host, protocol } = new URL(origin);
	const where = protocol === "https:" ? "has Tailscale on" : "is on the same Wi-Fi";
	return `Could not reach Timber at ${host}. Check that Let phones connect is on in Settings, Phone and that this phone ${where}.`;
}

/** What the page says for a connection that did not open and proves nothing about the pairing. */
export function failureReason(result: Connection, origin: string): string {
	if (result.state === "busy") return BUSY_REASON;
	if (result.state === "lost" && result.replaced) return TAKEN_OVER_REASON;
	return unreachableReason(origin);
}

/** Why the page forgets the saved desktop, for each answer of `settleStep` that makes it. */
export const FORGET_REASONS = { removed: REMOVED_REASON, used: USED_REASON, unknown: UNKNOWN_REASON };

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

/** How long to wait before the next try to connect again, after `failures` tries that did not work: 1, 2, 4, 8, then every 15 seconds. */
export function retryDelay(failures: number): number {
	return [1000, 2000, 4000, 8000][failures] ?? 15_000;
}

/** What the page wants of the connection (issue 867). */
export type ReconnectWish = "connected" | "wants" | "waiting" | "off";

export interface ReconnectInput {
	hasSaved: boolean;
	connection: Connection;
	visible: boolean;
	screenName: string;
	demo: boolean;
}

/**
 * Whether the page connects again by itself. It does when the connection was lost (but not taken over by another tab),
 * could not be reached, or the desktop was busy, and there is a saved desktop, the page is in front, it is not on
 * Confirm or Welcome, and no demo runs. A connection being made is waited for, and one that worked is "connected",
 * which starts the delays again. Refused, revoked, stale, and replaced never retry: a retry would prove nothing or take
 * the other tab's place.
 */
export function reconnectWish({ hasSaved, connection, visible, screenName, demo }: ReconnectInput): ReconnectWish {
	if (!hasSaved || !visible || demo || screenName === "confirm" || screenName === "welcome") return "off";
	if (connection.state === "connected") return "connected";
	if (connection.state === "connecting") return "waiting";
	if (connection.state === "unreachable" || connection.state === "busy") return "wants";
	return connection.state === "lost" && !connection.replaced ? "wants" : "off";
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

/** What the page does about a tapped session's id now (issue 460), as `openedSessionStep` decides once it may. */
export interface OpenedSessionState {
	pending: string | null;
	/** The id a read was started for, and whether it has finished. */
	read: { id: string; done: boolean } | null;
	/** The page is on the demo, Welcome, or Confirm, where a session cannot be opened. */
	away: boolean;
	connected: boolean;
	repositories: readonly Repository[] | null;
	sessions: readonly { id: string; worktree: string }[];
}

/** "idle" with no id, "drop" the id, "wait" for the connection, "forget" a read made before it dropped, "read" the workspace again first, or where the id goes. */
export function openedEffectStep(state: OpenedSessionState): "idle" | "drop" | "wait" | "forget" | "read" | "none" | { worktree: string } {
	const { pending, read, away, connected, repositories, sessions } = state;
	if (pending === null) return "idle";
	if (away) return "drop";
	// A read made before the connection dropped proves nothing: forget it, and read again once connected.
	if (!connected) return read === null ? "wait" : "forget";
	// A page resumed by the tap holds lists from before it slept, and a socket that may be dead: read again, and decide after.
	if (read?.id !== pending) return "read";
	return openedSessionStep(repositories, sessions, pending, read.done);
}

/**
 * Where a tapped notification goes (issue 460): the worktree of session `id`, or "wait" while the workspace has not
 * been read, or "none" when it has and the session is not in it. Found as `waitingBanner` finds a session's worktree.
 * `fresh` is whether a read that started after the id was taken has finished: a page resumed by the tap holds lists
 * from before it slept, which lack a session made meanwhile, so nothing is decided from them.
 */
export function openedSessionStep(repositories: readonly Repository[] | null, sessions: readonly { id: string; worktree: string }[], id: string, fresh: boolean): { worktree: string } | "wait" | "none" {
	if (repositories === null || !fresh) return "wait";
	const session = sessions.find(each => each.id === id);
	const found = session === undefined ? null : findWorktree(repositories, session.worktree);
	return found === null ? "none" : { worktree: found.worktree.id };
}

/** The page is somewhere a tapped session cannot be opened: on the demo, Welcome, or Confirm. */
export function openedAway(demoActive: boolean, screenName: string): boolean {
	return demoActive || screenName === "welcome" || screenName === "confirm";
}

/** The screens a tapped notification can end on. */
export type OpenedScreen = { name: "workspace" } | { name: "worktree"; id: string; session: string };

/** What the effect does: forget the read, wait, read again, or finish the tap (and go to `screen`, when it is not null). */
export type OpenedPlan = { act: "clear" | "wait" | "read" } | { act: "open"; screen: OpenedScreen | null };

/** `openedEffectStep` as the effect acts on it. */
export function openedEffectPlan(state: OpenedSessionState): OpenedPlan {
	const step = openedEffectStep(state);
	if (step === "idle" || step === "forget") return { act: "clear" };
	if (step === "wait" || step === "read") return { act: step };
	if (step === "drop") return { act: "open", screen: null };
	if (step === "none") return { act: "open", screen: { name: "workspace" } };
	return { act: "open", screen: { name: "worktree", id: step.worktree, session: state.pending ?? "" } };
}

/** Whether the socket a read started on is still the page's and connected. `connected` is asked only of a socket. */
export function socketHeld(started: unknown, current: unknown, connected: () => boolean): boolean {
	return started !== null && current === started && connected();
}

/** The read after the one for `id` finished: done when its socket held (or on the demo), forgotten when not, and any other id's read as it was. */
export function settledRead(now: { id: string; done: boolean } | null, id: string, held: boolean): { id: string; done: boolean } | null {
	if (now?.id !== id) return now;
	return held ? { id, done: true } : null;
}

/**
 * The screen in place of one the app came back to by itself (issue 911), or null to leave it. Workspace once the list
 * was read and has no such worktree, and also while a tapped notification waits and the list was not read yet, so the
 * remembered session is never opened, and marked seen, before the tapped one.
 */
export function insteadOfRestored(screen: { name: string; id?: string; restored?: boolean | undefined }, repositories: readonly Repository[] | null, tapped: boolean): { name: "workspace" } | null {
	if (screen.name !== "worktree" || screen.restored !== true) return null;
	const keep = repositories === null ? !tapped : findWorktree(repositories, screen.id ?? "") !== null;
	return keep ? null : { name: "workspace" };
}

/** The screen a paired phone opens on: the worktree it was on, else Workspace, which also shows until the list is read. */
export const openingScreen = (left: string | null): { name: "workspace" } | { name: "worktree"; id: string; restored: true } =>
	left === null ? { name: "workspace" } : { name: "worktree", id: left, restored: true };

/**
 * The worktree screen's worktree and what keys its page, or null when the page is not on one or its worktree is not
 * listed. One the app came back to waits until the page has `looked` for a tapped notification, which may take its place.
 */
export function shownWorktree(repositories: readonly Repository[] | null, screen: { name: string; id?: string; session?: string | undefined; tab?: OpeningTab | undefined; restored?: boolean | undefined }, looked: boolean): { repository: Repository; worktree: Worktree; session: string | undefined; tab: OpeningTab | undefined; restored: boolean; key: string } | null {
	const restored = screen.restored === true;
	if (restored && !looked) return null;
	const found = screen.name === "worktree" ? findWorktree(repositories, screen.id ?? "") : null;
	if (found === null) return null;
	// The tab is in the key, so a worktree opened on a tab, as on its pull request mounts afresh, with that tab chosen.
	return { ...found, session: screen.session, tab: screen.tab, restored, key: `${found.worktree.id}\0${screen.session ?? ""}\0${screen.tab ?? ""}` };
}

/**
 * The screen after Done removed the worktree `id` (issue 458): Workspace in place of it, also when it was opened from
 * an arena, and any other screen as it is, since the answer can come after the person went elsewhere.
 */
export const afterRemoval = <Screen extends { name: string; id?: string | undefined }>(screen: Screen, id: string): Screen | { name: "workspace" } =>
	screen.name === "worktree" && screen.id === id ? { name: "workspace" } : screen;

/** Whether the screen of this name has a header, whose surface the status bar's color follows. Welcome and Confirm have none. */
export function hasHeader(screen: string): boolean {
	return screen !== "welcome" && screen !== "confirm";
}
