import nacl from "tweetnacl";
import { readJson } from "./protocol";
import { b64, b64url, fromB64, fromB64url } from "./secure-channel";

/**
 * The offer the desktop shows as a QR code, `http://<host>:<port>/#<payload>`.
 * The payload is base64url JSON after `#`, so a browser never sends it in a
 * request line. It holds the desktop's public key, which the phone pins, and a
 * one-time token and device id.
 */

export interface OfferData {
	publicKey: Uint8Array;
	/** 12 random bytes, base64url. */
	deviceId: string;
	/** 32 random bytes, base64url. */
	token: string;
	desktopName: string;
}

export type OfferRead =
	| { ok: true; origin: string; offer: OfferData & { endpoint: string } }
	| { ok: false; reason: string };

const WHOLE = "Scan the code in Settings, Phone on the desktop, or paste the whole link, starting with http://.";
const NOT_TIMBER = "This is not a pairing code Timber made. Press New code in Settings, Phone on the desktop.";

function shownHost(host: string): string {
	// An IPv6 address goes in brackets, as a URL needs it.
	return host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
}

export function offerLink(host: string, port: number, offer: OfferData): string {
	const payload = {
		v: 1,
		endpoint: `${shownHost(host)}:${port}`,
		deviceToken: offer.token,
		publicKeyB64: b64(offer.publicKey),
		deviceId: offer.deviceId,
		desktopName: offer.desktopName,
	};
	const text = b64url(new TextEncoder().encode(JSON.stringify(payload)));
	return `http://${shownHost(host)}:${port}/#${text}`;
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
	const { endpoint, deviceToken, publicKeyB64, deviceId, desktopName } = value;
	if (typeof endpoint !== "string" || typeof deviceToken !== "string" || typeof publicKeyB64 !== "string" || typeof deviceId !== "string" || typeof desktopName !== "string") return null;
	const publicKey = fromB64(publicKeyB64);
	if (publicKey?.length !== nacl.box.publicKeyLength) return null;
	const sized = fromB64url(deviceId)?.length === 12 && fromB64url(deviceToken)?.length === 32;
	if (!sized || desktopName.length > 32 || endpoint !== host) return null;
	return { endpoint, publicKey, deviceId, token: deviceToken, desktopName };
}

export function readOffer(text: string): OfferRead {
	let url: URL;
	try {
		url = new URL(text.trim());
	} catch {
		return bad(WHOLE);
	}
	if (url.protocol !== "http:") return bad(WHOLE);
	const payload = readPayload(url);
	if (!payload.ok) return payload;
	if (payload.value.v !== 1) return bad("This pairing code is from another version of Timber. Update both and try again.");
	const offer = offerOf(payload.value, url.host);
	return offer === null ? notTimber() : { ok: true, origin: url.origin, offer };
}
