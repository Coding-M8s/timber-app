import { b64url, fromB64url } from "../shared/phone/secure-channel";
import type { PushSubscriptionData } from "../shared/phone/push";
import type { PushAvailability } from "./push-state";

/**
 * What the phone page needs of the phone itself: keep the saved desktop (its keys and token, as JSON)
 * and the theme chosen with the sun button, notify, and vibrate. The page
 * fills it with browser code now; a native shell can fill it later without
 * touching the screens (see docs/phone.md).
 */
export interface PhonePlatform {
	secret: {
		get(): string | null;
		set(value: string): void;
		clear(): void;
	};
	/** The sun button's choice, as `src/phone/appearance.ts` writes it, or null when none is kept. */
	appearance: {
		get(): string | null;
		set(value: string): void;
	};
	notify(title: string, body: string): void;
	vibrate(milliseconds: number): void;
	/** Scan a pairing QR code with the camera. Only a native shell has it (issue 462); the browser leaves it out. */
	scan?: () => void;
	/** Web push (issue 460): this phone's subscription, made only when asked for inside a tap. */
	push: BrowserPush;
}

export interface BrowserPush {
	/** Whether this phone can show notifications, or why not. */
	availability(): PushAvailability;
	/** The notification permission: "granted", "denied", "default", or "unsupported". */
	permission(): string;
	/** The subscription this phone holds and the key it was made with, as the desktop's key is said (base64url), or null. */
	subscription(): Promise<{ data: PushSubscriptionData; key: string } | null>;
	/**
	 * Ask for permission, then subscribe with the desktop's `key`. The first await is the permission, since iOS asks
	 * only inside the tap, so the key is known before the tap. Throws with a plain reason.
	 */
	enable(key: string): Promise<PushSubscriptionData>;
	/** Unsubscribe, if subscribed. */
	disable(): Promise<void>;
	/** The session a tapped notification saved for the page, taken once; null when none. */
	takeOpenedSession(): Promise<string | null>;
	/** Hears a tapped notification's session while the page is open. Answers a function that stops it. */
	onOpenSession(listener: (session: string) => void): () => void;
}

const SECRET_KEY = "timber-phone-desktop";
/** Before secure pairing the page kept the pairing token here. It is removed on load. */
const OLD_SECRET_KEY = "timber-phone-token";
const APPEARANCE_KEY = "timber-phone-appearance";
/** Where the service worker saves a tapped notification's session (push-notice.ts holds the same two). */
const OPEN_CACHE = "timber-push";
const OPEN_REQUEST = "./open-session";

/** The browser's: the secret in localStorage, which can be missing or refuse, as in a private tab. */
export function browserPlatform(): PhonePlatform {
	const storage = (): Storage | null => {
		try {
			return window.localStorage;
		} catch {
			return null;
		}
	};
	try {
		storage()?.removeItem(OLD_SECRET_KEY);
	} catch {
		// Nothing was kept.
	}
	return {
		secret: {
			get() {
				try {
					return storage()?.getItem(SECRET_KEY) ?? null;
				} catch {
					return null;
				}
			},
			set(value) {
				try {
					storage()?.setItem(SECRET_KEY, value);
				} catch {
					// Kept for this visit only.
				}
			},
			clear() {
				try {
					storage()?.removeItem(SECRET_KEY);
				} catch {
					// Nothing was kept.
				}
			},
		},
		appearance: {
			get() {
				try {
					return storage()?.getItem(APPEARANCE_KEY) ?? null;
				} catch {
					return null;
				}
			},
			set(value) {
				try {
					storage()?.setItem(APPEARANCE_KEY, value);
				} catch {
					// Kept for this visit only.
				}
			},
		},
		notify(title, body) {
			if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
			new Notification(title, { body });
		},
		vibrate(milliseconds) {
			navigator.vibrate?.(milliseconds);
		},
		push: browserPush(),
	};
}

/** The dev server's demo has no desktop to notify, so it never registers the worker. */
const inDemo = () => typeof __PHONE_DEMO__ !== "undefined" && __PHONE_DEMO__;

/** Whether this is an iPhone or iPad, where notifications need the home-screen app. */
function isApple(): boolean {
	return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isStandalone(): boolean {
	return (navigator as { standalone?: boolean }).standalone === true || matchMedia("(display-mode: standalone)").matches;
}

export const NEEDS_HTTPS = "Notifications need the HTTPS address. Open Timber from the https link in Settings, Phone on the desktop, add it to the home screen, and pair there.";
export const NEEDS_HOME_SCREEN = "On iPhone, add Timber to the Home Screen from the HTTPS address and open it from there to get notifications.";
export const NO_PUSH = "This browser cannot show notifications from Timber.";
export const PUSH_BLOCKED = "Notifications are blocked for Timber in this phone's settings.";

/** Whether notifications can work here, in the order a person fixes them. */
export function pushAvailability(): PushAvailability {
	if (inDemo()) return { ok: false, reason: NO_PUSH };
	if (!window.isSecureContext) return { ok: false, reason: NEEDS_HTTPS };
	const supported = "serviceWorker" in navigator && "PushManager" in window && typeof Notification !== "undefined";
	if (!supported) return { ok: false, reason: isApple() && !isStandalone() ? NEEDS_HOME_SCREEN : NO_PUSH };
	if (Notification.permission === "denied") return { ok: false, reason: PUSH_BLOCKED };
	return { ok: true };
}

/** The key as bytes, for the push manager. */
function keyBytes(key: string): Uint8Array<ArrayBuffer> {
	const bytes = fromB64url(key);
	if (bytes === null) throw new Error("Timber sent a notification key this phone cannot read.");
	return new Uint8Array(bytes);
}

/** The worker, registered at the page's root and ready. */
async function worker(): Promise<ServiceWorkerRegistration> {
	await navigator.serviceWorker.register(new URL("sw.js", document.baseURI), { scope: "./" });
	return navigator.serviceWorker.ready;
}

/** A subscription, or null; never registers a worker. */
async function heldSubscription(): Promise<PushSubscription | null> {
	if (!pushAvailable()) return null;
	const registration = await navigator.serviceWorker.getRegistration("./");
	return (await registration?.pushManager.getSubscription()) ?? null;
}

const pushAvailable = () => !inDemo() && "serviceWorker" in navigator && "PushManager" in window;

const keyOf = (subscription: PushSubscription): string => {
	const key = subscription.options.applicationServerKey;
	return key === null ? "" : b64url(new Uint8Array(key));
};

const dataOf = (subscription: PushSubscription): PushSubscriptionData => {
	const p256dh = subscription.getKey("p256dh");
	const auth = subscription.getKey("auth");
	if (p256dh === null || auth === null) throw new Error("This phone's push subscription has no keys.");
	return { endpoint: subscription.endpoint, p256dh: b64url(new Uint8Array(p256dh)), auth: b64url(new Uint8Array(auth)) };
};

/** The browser's web push: the service worker at sw.js, and a subscription made only by `enable`. */
function browserPush(): BrowserPush {
	return {
		availability: pushAvailability,
		permission: () => (typeof Notification === "undefined" ? "unsupported" : Notification.permission),
		async subscription() {
			const held = await heldSubscription();
			return held === null ? null : { data: dataOf(held), key: keyOf(held) };
		},
		async enable(key) {
			// The permission comes first, inside the tap: iOS asks only there, and nothing may wait before it.
			const permission = await Notification.requestPermission();
			if (permission !== "granted") throw new Error(permission === "denied" ? PUSH_BLOCKED : "Notifications were not allowed.");
			const registration = await worker();
			const existing = await registration.pushManager.getSubscription();
			if (existing !== null && keyOf(existing) !== key) await existing.unsubscribe();
			const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
			return dataOf(subscription);
		},
		async disable() {
			await (await heldSubscription())?.unsubscribe();
		},
		async takeOpenedSession() {
			if (typeof caches === "undefined" || inDemo()) return null;
			try {
				const cache = await caches.open(OPEN_CACHE);
				const request = new URL(OPEN_REQUEST, document.baseURI).href;
				const saved = await cache.match(request);
				if (saved === undefined) return null;
				await cache.delete(request);
				return (await saved.text()) || null;
			} catch {
				return null;
			}
		},
		onOpenSession(listener) {
			if (!pushAvailable()) return () => undefined;
			const heard = (event: MessageEvent) => {
				const { t, session } = (event.data ?? {}) as { t?: unknown; session?: unknown };
				if (t === "open-session" && typeof session === "string") listener(session);
			};
			navigator.serviceWorker.addEventListener("message", heard);
			return () => navigator.serviceWorker.removeEventListener("message", heard);
		},
	};
}
