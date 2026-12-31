import nacl from "tweetnacl";
import { readJson } from "./protocol";
import { b64, b64url, fromB64, fromB64url } from "./secure-channel";

/**
 * The offer the desktop shows as a QR code, `http://<host>:<port>/#<payload>`
 * on the Wi-Fi, or `https://<name>:<port>/#<payload>` through a private
 * network (issue 459). The payload is base64url JSON after `#`, so a browser
 * never sends it in a request line. It holds the desktop's public key, which
 * the phone pins, and a one-time token and device id.
 *
 * A phone that has no link to scan, such as a home-screen app, asks to be
 * allowed instead (issue 1224). It reads the desktop's key and name from
 * OFFER_PATH on its own origin, which answers only while the desktop's
 * Connect a phone dialog is open.
 */

/** Where the bridge answers the desktop's key and name while a phone may ask to be allowed. Never a token. */
export const OFFER_PATH = "/offer";

export interface OfferData {
	publicKey: Uint8Array;
	/** 12 random bytes, base64url. */
	deviceId: string;
	/** 32 random bytes, base64url. */
	token: string;
	desktopName: string;
	/** Set on an offer made for a computer (issue 1647). The desktop saves what uses it as one, and the page asks its name. */
	device?: "computer";
}

/** A handover code as the desktop answers it (issue 860): the home-screen app's own device id, its one-time token, and for how many milliseconds it works, since the two clocks may differ. */
export interface AppCode {
	deviceId: string;
	token: string;
	expiresIn: number;
}

export type OfferRead =
	| { ok: true; origin: string; offer: OfferData & { endpoint: string } }
	| { ok: false; reason: string };

const WHOLE = "Scan the code under Connect a phone on the desktop, or paste the whole link, starting with http:// or https://. A computer's link is under Connect a computer.";
const NOT_TIMBER = "This is not a pairing code Timber made. Press New code under Connect a phone, or New link under Connect a computer, on the desktop.";

function shownHost(host: string): string {
	// An IPv6 address goes in brackets, as a URL needs it.
	return host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
}

export type LinkScheme = "http" | "https";

/** The offer as the text after `#`, for the desktop at `endpoint`. */
function payloadText(endpoint: string, offer: OfferData): string {
	const payload = {
		v: 1,
		endpoint,
		deviceToken: offer.token,
		publicKeyB64: b64(offer.publicKey),
		deviceId: offer.deviceId,
		desktopName: offer.desktopName,
		...(offer.device && { device: offer.device }),
	};
	return b64url(new TextEncoder().encode(JSON.stringify(payload)));
}

export function offerLink(scheme: LinkScheme, host: string, port: number, offer: OfferData): string {
	const endpoint = `${shownHost(host)}:${port}`;
	return `${scheme}://${endpoint}/#${payloadText(endpoint, offer)}`;
}

/** What a home-screen app's own link starts with after `#`, so the page tells it from a scanned one. */
const APP_MARK = "#app=";

/** The address a home-screen app opens at (issue 860): the desktop's page with the app's handover code after `#`, which no request carries. */
export const appLink = (origin: string, offer: OfferData): string => `${origin}/${APP_MARK}${payloadText(new URL(origin).host, offer)}`;

/** Whether the part of an address after `#` is a home-screen app's. */
export const isAppHash = (hash: string): boolean => hash.startsWith(APP_MARK);

/** The offer in a home-screen app's address, read and checked as a scanned link is. */
export function readAppOffer(text: string): OfferRead {
	return readOffer(text.replace(APP_MARK, "#"));
}

const bad = (reason: string): OfferRead => ({ ok: false, reason });
const notTimber = (): OfferRead => bad(NOT_TIMBER);

/** The JSON object after `#`, or the reason there is none. */
function readPayload(url: URL): { ok: true; value: Record<string, unknown> } | { ok: false; reason: string } {
	const hash = url.hash.slice(1);
	if (hash === "") return { ok: false, reason: "This link has no pairing code after #. Copy the whole link again." };
	const bytes = fromB64url(hash);
	const value = bytes === null ? null : readJson(new TextDecoder().decode(bytes));
	if (value === null) return { ok: false, reason: "This pairing code is cut short or is not one Timber made. Copy the whole link again." };
	return { ok: true, value };
}

/** The offer a payload holds, or null when a field is missing, of the wrong kind, or not of the right size. */
function offerOf(value: Record<string, unknown>, host: string): (OfferData & { endpoint: string }) | null {
	const { endpoint, deviceToken, publicKeyB64, deviceId, desktopName, device } = value;
	if (typeof endpoint !== "string" || typeof deviceToken !== "string" || typeof publicKeyB64 !== "string" || typeof deviceId !== "string" || typeof desktopName !== "string") return null;
	const publicKey = fromB64(publicKeyB64);
	if (publicKey?.length !== nacl.box.publicKeyLength) return null;
	const sized = fromB64url(deviceId)?.length === 12 && fromB64url(deviceToken)?.length === 32;
	if (!sized || desktopName.length > 32 || endpoint !== host) return null;
	return { endpoint, publicKey, deviceId, token: deviceToken, desktopName, ...(device === "computer" && { device }) };
}

export function readOffer(text: string): OfferRead {
	let url: URL;
	try {
		url = new URL(text.trim());
	} catch {
		return bad(WHOLE);
	}
	if (url.protocol !== "http:" && url.protocol !== "https:") return bad(WHOLE);
	const payload = readPayload(url);
	if (!payload.ok) return payload;
	if (payload.value.v !== 1) return bad("This pairing code is from another version of Timber. Update both and try again.");
	const offer = offerOf(payload.value, url.host);
	return offer === null ? notTimber() : { ok: true, origin: url.origin, offer };
}

/** What OFFER_PATH answers: what a phone that asks needs before it asks. No endpoint: the page uses its own origin. */
export interface PublicOffer {
	v: 1;
	publicKeyB64: string;
	desktopName: string;
}

export function publicOffer(desktop: { publicKey: Uint8Array; desktopName: string }): PublicOffer {
	return { v: 1, publicKeyB64: b64(desktop.publicKey), desktopName: desktop.desktopName };
}

/** OFFER_PATH's answer read, or null when it is not one this version made. */
export function readPublicOffer(value: unknown): Pick<OfferData, "publicKey" | "desktopName"> | null {
	if (typeof value !== "object" || value === null) return null;
	const { v, publicKeyB64, desktopName } = value as Record<string, unknown>;
	if (v !== 1 || typeof publicKeyB64 !== "string" || typeof desktopName !== "string") return null;
	const publicKey = fromB64(publicKeyB64);
	if (publicKey?.length !== nacl.box.publicKeyLength || desktopName.length > 32) return null;
	return { publicKey, desktopName };
}

/** A device id and a token of the sizes the desktop takes, as a phone that asks makes its own. */
export function ownIdAndToken(randomBytes: (length: number) => Uint8Array = nacl.randomBytes): { deviceId: string; token: string } {
	return { deviceId: b64url(randomBytes(12)), token: b64url(randomBytes(32)) };
}

export const isDeviceId = (text: string): boolean => fromB64url(text)?.length === 12;
export const isDeviceToken = (text: string): boolean => fromB64url(text)?.length === 32;
