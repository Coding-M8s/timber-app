/// <reference lib="webworker" />
import { BADGE_REQUEST, OPEN_CACHE, OPEN_REQUEST, badgeStep, pushStep, tapStep, tappedSession, withSession } from "./push-notice";

/**
 * The phone page's service worker (issue 460, see docs/phone.md): it shows a
 * notification for every push, except a clear (issue 827) from a desktop that
 * takes a session's notification back, and, on a tap, brings the page to the
 * session.
 * It has no fetch handler and caches no page. Its decisions are in
 * push-notice.ts, which only this file imports.
 */
export {};
declare const self: ServiceWorkerGlobalScope;

self.addEventListener("install", () => void self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

// A notification, even for data it cannot read: Safari revokes a subscription after a silent push. Only a clear shows
// none, and the desktop sends one only to a phone that said it takes it (Google's push service, which allows a few).
self.addEventListener("push", event => {
	const text = event.data === null ? null : event.data.text();
	const step = pushStep(text);
	// The icon's badge goes beside the notification or the clear, never instead of it, and never changes what they do (issue 828).
	const badge = inTurn(() => updateBadge(text));
	if (step.kind === "show") return event.waitUntil(Promise.all([self.registration.showNotification(step.notice.title, step.notice.options), badge]));
	// No tag: the tag of a notification is not reliable on every phone, so the session in its data decides.
	event.waitUntil(Promise.all([self.registration.getNotifications().then(shown => withSession(shown, step.session).forEach(each => each.close())), badge]));
});

/** The part of the navigator that sets the app icon's badge, on the phones that have it. */
interface BadgeApi {
	setAppBadge?: (count: number) => Promise<void>;
	clearAppBadge?: () => Promise<void>;
}

/** The end of the last badge update, so updates run one after another though push events overlap. */
let lastBadge: Promise<void> = Promise.resolve();

/** Run a badge update after the ones before it. The update never rejects, so the chain never breaks. */
function inTurn(update: () => Promise<void>): Promise<void> {
	lastBadge = lastBadge.then(update);
	return lastBadge;
}

/**
 * Put a push's count on the icon (issue 828), unless it is older than the last one applied here or unreadable, then
 * tell every open page, which puts its own live count back over it. Where the phone has no badge it does nothing.
 * Never throws: the notification does not depend on it.
 */
async function updateBadge(text: string | null): Promise<void> {
	try {
		const api = self.navigator as unknown as BadgeApi;
		if (typeof api.setAppBadge !== "function" || typeof api.clearAppBadge !== "function") return;
		const cache = await caches.open(OPEN_CACHE);
		const kept = await cache.match(BADGE_REQUEST);
		const step = badgeStep(text, kept === undefined ? null : Number(await kept.text()));
		if (step.kind === "leave") return;
		await cache.put(BADGE_REQUEST, new Response(String(step.at)));
		await (step.count === 0 ? api.clearAppBadge() : api.setAppBadge(step.count));
		for (const each of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) each.postMessage({ t: "badge" });
	} catch {
		// The badge is a convenience: whatever fails here leaves the icon as it is.
	}
}

self.addEventListener("notificationclick", event => {
	event.notification.close();
	const session = tappedSession(event.notification.data);
	event.waitUntil(tapped(session));
});

/**
 * The tap: the session is saved where the page reads it, since a URL query may be dropped (iOS opens the start URL),
 * then an open window is told, else one is opened.
 */
async function tapped(session: string | null): Promise<void> {
	if (session !== null) {
		const cache = await caches.open(OPEN_CACHE);
		await cache.put(OPEN_REQUEST, new Response(session));
	}
	const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
	const [first] = windows;
	if (tapStep(windows.length) === "focus" && first !== undefined) {
		try {
			await first.focus();
			if (session !== null) first.postMessage({ t: "open-session", session });
			return;
		} catch {
			// A window that cannot be focused (it closed meanwhile) is replaced by a new one.
		}
	}
	await self.clients.openWindow("./");
}
