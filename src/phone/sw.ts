/// <reference lib="webworker" />
import { OPEN_CACHE, OPEN_REQUEST, pushStep, sessionOf, tapStep, withSession } from "./push-notice";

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
	const step = pushStep(event.data === null ? null : event.data.text());
	if (step.kind === "show") return event.waitUntil(self.registration.showNotification(step.notice.title, step.notice.options));
	// No tag: the tag of a notification is not reliable on every phone, so the session in its data decides.
	event.waitUntil(self.registration.getNotifications().then(shown => withSession(shown, step.session).forEach(each => each.close())));
});

self.addEventListener("notificationclick", event => {
	event.notification.close();
	const session = sessionOf(event.notification.data);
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
