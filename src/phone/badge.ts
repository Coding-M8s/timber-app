/**
 * The number on the home-screen app's icon (issue 828, see docs/phone.md): the page's side of the badge. The service
 * worker sets it from a push (push-notice.ts decides); the page puts its own live count over it. Where the browser has
 * no badge (most of them) every call does nothing and breaks nothing.
 */

/** What the page does with the icon. Nothing here ever throws, nor rejects unhandled. */
export interface BrowserBadge {
	/** Put this many on the icon, or take the badge off with 0. */
	set(count: number): void;
	/** Take the badge off and drop the worker's kept time of its last push, since another desktop has another clock. Best effort. */
	forget(): void;
	/** Hears the worker say it set the badge from a push, so the page can put its own count back. Answers a function that stops it. Does nothing where there is no worker. */
	onPushed(listener: () => void): () => void;
}

/** The part of the navigator that sets the icon's badge, where the phone has it. */
interface BadgeApi {
	setAppBadge?: (count: number) => Promise<void>;
	clearAppBadge?: () => Promise<void>;
}

/** The cache and request the worker keeps the time of its last badge under (push-notice.ts holds the same two). */
const BADGE_CACHE = "timber-push";
const BADGE_REQUEST = "./badge-stamp";

/** Call a badge function that may be missing, throw, or reject, and let none of that out. */
function quietly(call: () => Promise<void> | undefined): void {
	try {
		void Promise.resolve(call()).catch(() => undefined);
	} catch {
		// A badge that cannot be set is left as it is.
	}
}

/** Put the count on the icon, or take it off with 0. */
function setBadge(count: number): void {
	const api = navigator as BadgeApi;
	quietly(() => (count === 0 ? api.clearAppBadge?.() : api.setAppBadge?.(count)));
}

/** Drop the worker's kept time. */
async function dropStamp(): Promise<void> {
	if (typeof caches === "undefined") return;
	const cache = await caches.open(BADGE_CACHE);
	await cache.delete(new URL(BADGE_REQUEST, document.baseURI).href);
}

export function browserBadge(): BrowserBadge {
	return {
		set: setBadge,
		forget() {
			setBadge(0);
			quietly(() => dropStamp());
		},
		onPushed(listener) {
			if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return () => undefined;
			const heard = (event: MessageEvent) => {
				if (((event.data ?? {}) as { t?: unknown }).t === "badge") listener();
			};
			navigator.serviceWorker.addEventListener("message", heard);
			return () => navigator.serviceWorker.removeEventListener("message", heard);
		},
	};
}
