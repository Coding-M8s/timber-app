/// <reference lib="webworker" />
import { OPEN_CACHE, OPEN_REQUEST, noticeFor, sessionOf, tapStep } from "./push-notice";

/**
 * The phone page's service worker (issue 460, see docs/phone.md): it shows a
 * notification for every push and, on a tap, brings the page to the session.
 * It has no fetch handler and caches no page. Its decisions are in
 * push-notice.ts, which only this file imports.
 */
export {};
declare const self: ServiceWorkerGlobalScope;

self.addEventListener("install", () => void self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

// Always a notification, even for data it cannot read: Safari revokes a subscription after a silent push.
self.addEventListener("push", event => {
	const { title, options } = noticeFor(event.data === null ? null : event.data.text());
	event.waitUntil(self.registration.showNotification(title, options));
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
