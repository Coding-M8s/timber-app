import { fromB64url } from "./secure-channel";

/**
 * Web push for a paired phone (issue 460, see docs/phone.md): what the page
 * and the desktop exchange about it, and what a push carries. The desktop
 * makes its own VAPID keys and sends straight to the phone's push service;
 * there is no server of ours.
 */

/** A phone's push subscription as the desktop keeps it: the push service's URL and the browser's keys, base64url. */
export interface PushSubscriptionData {
	/** The push service's URL for this phone. A capability: never logged. */
	endpoint: string;
	/** The browser's P-256 public key, 65 bytes uncompressed, base64url. */
	p256dh: string;
	/** The browser's auth secret, 16 bytes, base64url. */
	auth: string;
}

/** What `readPush` answers a phone. */
export interface PushState {
	/** The desktop's VAPID public key, 65 bytes uncompressed P-256, base64url: the page's applicationServerKey. */
	key: string;
	/** Whether Let phones connect is on with any of Settings, Phone's three Notify phones settings: an agent needs you, an agent finishes, a terminal rings its bell. */
	enabled: boolean;
	/** Whether the desktop holds a subscription for this phone. */
	subscribed: boolean;
}

/** What one push carries, inside the push service's encryption. */
export interface PhonePushPayload {
	v: 1;
	title: string;
	body: string;
	/** The terminal session to open on a tap, or null for a test notification. */
	session: string | null;
	/**
	 * "bell" for a terminal's bell (issue 825), left out for every other push. A bell has its own topic and tag so it
	 * never replaces a Needs you push for the same session; `session` is still the plain session id, so a tap opens it.
	 * Anything else a payload holds here is read as absent.
	 */
	kind?: "bell";
}

/** The longest endpoint taken. Real ones are a few hundred characters. */
const MAX_ENDPOINT = 2048;

/**
 * A subscription as a phone sends it, or why it is refused: an https URL with
 * no user name or password, a 65-byte uncompressed P-256 key, and a 16-byte
 * auth secret. Throws with the reason, for `checked` in ./methods.ts.
 */
export function readPushSubscription(params: unknown): PushSubscriptionData {
	const { endpoint, p256dh, auth } = (typeof params === "object" && params !== null ? params : {}) as Record<string, unknown>;
	if (typeof endpoint !== "string" || endpoint.length > MAX_ENDPOINT) throw new Error("A push subscription needs its endpoint.");
	let url: URL;
	try {
		url = new URL(endpoint);
	} catch {
		throw new Error("A push endpoint must be a URL.");
	}
	if (url.protocol !== "https:" || url.username !== "" || url.password !== "") throw new Error("A push endpoint must be an https URL.");
	const key = typeof p256dh === "string" ? fromB64url(p256dh) : null;
	if (key === null || key.length !== 65 || key[0] !== 4) throw new Error("A push subscription's p256dh key must be an uncompressed P-256 key.");
	const secret = typeof auth === "string" ? fromB64url(auth) : null;
	if (secret === null || secret.length !== 16) throw new Error("A push subscription's auth secret must be 16 bytes.");
	return { endpoint, p256dh: p256dh as string, auth: auth as string };
}

/** `setPush`'s params: a subscription, or null to stop this phone's notifications. */
export function readPushParams(params: unknown): PushSubscriptionData | null {
	return params === null ? null : readPushSubscription(params);
}
