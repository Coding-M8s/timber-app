import { type AppCode, type OfferData, appLink, isAppHash, readAppOffer } from "../shared/phone/offer";
import { fromB64 } from "../shared/phone/secure-channel";
import type { SavedDesktop } from "./saved-desktop";

/**
 * The decisions about the home-screen app on an iPhone or iPad (issue 860, see docs/phone.md), kept apart from the
 * hooks and the browser so they are tested on their own.
 *
 * An app added to the home screen starts with storage of its own, so a pairing made in Safari is not in it. The
 * paired page gives the app a one-time code through the manifest: its `start_url` is the page's address with the code
 * after `#`, and the app pairs with it the first time it opens.
 */

export const APP_LOST_REASON = "This app is not paired. The code it was added with was used or is too old, or the phone cleared what the app had saved. Type the code from Settings, Phone on the desktop, or open Timber in Safari and add it to the Home Screen again.";
export const UNREADABLE_REASON = "What this phone had saved about its desktop could not be read, so it has to pair again.";
export const NO_STORAGE_REASON = "This browser does not let Timber save anything, as in a private tab, so a pairing lasts only while this page is open.";
export const APP_EMPTY_NOTE = "No pairing is saved in this app. Each Timber icon keeps its own, so one added again starts without it, and the phone can clear it.";
export const BROWSER_EMPTY_NOTE = "No pairing is saved in this browser. If this phone was paired here, the browser cleared it, as Safari can after seven days without a visit.";
export const LEFT_NOTE = "This phone was disconnected with Disconnect. Pair it again to use it.";
export const NOT_KEPT_NOTE = "This phone did not save the pairing, so it is lost when this page closes. A private tab does that.";

/** What the page found where it keeps the desktop: `readable` is false when the browser refuses storage. */
export interface FoundStorage {
	readable: boolean;
	text: string | null;
	/** This is an iPhone's home-screen app. */
	ownApp: boolean;
	/** Why this phone last gave up its desktop, or null. */
	left: string | null;
}

/** Why Welcome shows on opening, with no usable desktop saved: something wrong as `reason`, or only that nothing is there as `note`. */
export function emptyWhy({ readable, text, ownApp, left }: FoundStorage): { reason: string | null; note: string | null } {
	if (!readable) return { reason: NO_STORAGE_REASON, note: null };
	if (text !== null) return { reason: UNREADABLE_REASON, note: null };
	return { reason: null, note: left ?? (ownApp ? APP_EMPTY_NOTE : BROWSER_EMPTY_NOTE) };
}

/**
 * Why Welcome shows after the desktop refused a pairing. `asked` is whether someone pressed Pair on this page, which gets
 * the desktop's `reason`. Otherwise the page paired by itself: an icon keeps its spent code, so an app removed or
 * disconnected before says that (`left`), not that the code was used.
 */
export function refusedWhy({ asked, reason, left, ownApp, used }: { asked: boolean; reason: string; left: string | null; ownApp: boolean; used: string }): string {
	if (asked) return reason;
	return left ?? (ownApp ? APP_LOST_REASON : used);
}

/** Whether the page asks the desktop for the app's code: once, when connected, in a paired iPhone tab that has no manifest yet. */
export function wantsAppCode({ connected, asked, separateApp, linked }: { connected: boolean; asked: boolean; separateApp: boolean; linked: boolean }): boolean {
	return connected && !asked && separateApp && !linked;
}

export type Offered = { origin: string; offer: OfferData & { endpoint: string } };

/**
 * What an address with a home-screen app's code asks of the page. The icon keeps that address for good, so a paired
 * app opens with it every time: it connects as usual. An unpaired iPhone app pairs at once; anywhere else, Confirm asks first.
 * Null for any other address.
 */
export function appOpening(href: string, origin: string, paired: boolean, ownApp: boolean): "saved" | { pair: Offered } | { confirm: Offered } | { reason: string } | null {
	if (!isAppHash(new URL(href).hash)) return null;
	if (paired) return "saved";
	const read = readAppOffer(href);
	if (!read.ok || read.origin !== origin) return { reason: APP_LOST_REASON };
	const offered = { origin: read.origin, offer: read.offer };
	return ownApp ? { pair: offered } : { confirm: offered };
}

/** The address an app made from this page opens at: this desktop, by the key this phone pinned, with the app's own code. */
export function appAddress(saved: Pick<SavedDesktop, "origin" | "desktopKey" | "desktopName">, code: Pick<AppCode, "deviceId" | "token">): string {
	const publicKey = fromB64(saved.desktopKey);
	if (publicKey === null) throw new Error("The saved desktop has a key that is not base64.");
	return appLink(saved.origin, { publicKey, deviceId: code.deviceId, token: code.token, desktopName: saved.desktopName });
}

/**
 * The page's manifest with `start` as its start_url, as a `data:` address, so the code in it is never asked of a
 * server. Nothing in a `data:` manifest can be relative, so `base` (the page's own address) completes the rest.
 */
export function appManifest(plain: Record<string, unknown>, base: string, start: string): string {
	const full = (path: unknown) => new URL(String(path), base).href;
	const icons = Array.isArray(plain.icons) ? (plain.icons as { src: unknown }[]).map(icon => ({ ...icon, src: full(icon.src) })) : [];
	const manifest = { ...plain, start_url: start, scope: full(plain.scope ?? "./"), icons };
	return `data:application/manifest+json,${encodeURIComponent(JSON.stringify(manifest))}`;
}

/** What Workspace says about adding the app: that it opens paired while its code works, then that the page must load again for a new one. */
export type HomeHint = "ready" | "expired";
