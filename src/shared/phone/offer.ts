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
 * Each offer also has a short code, typed into the installed app where no
 * camera link can reach it. The page reads the offer's public part from
 * OFFER_PATH on its own origin, and puts the code, with 32 random bytes of its
 * own, in the place of the token inside the hello box, which is sealed to the
 * desktop's key, so the code never crosses the network in clear.
 */

/** Where the bridge answers the public part of the offer on offer: key, device id, and name, never the token or the code. */
export const OFFER_PATH = "/offer";

export interface OfferData {
	publicKey: Uint8Array;
	/** 12 random bytes, base64url. */
	deviceId: string;
	/** 32 random bytes, base64url. */
	token: string;
	desktopName: string;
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

const WHOLE = "Scan the code in Settings, Phone on the desktop, type its short code, or paste the whole link, starting with http:// or https://.";
const NOT_TIMBER = "This is not a pairing code Timber made. Press New code in Settings, Phone on the desktop.";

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
	if (url.protocol !== "http:" && url.protocol !== "https:") return bad(WHOLE);
	const payload = readPayload(url);
	if (!payload.ok) return payload;
	if (payload.value.v !== 1) return bad("This pairing code is from another version of Timber. Update both and try again.");
	const offer = offerOf(payload.value, url.host);
	return offer === null ? notTimber() : { ok: true, origin: url.origin, offer };
}

/** The letters of a short code: Crockford base32, with no I, L, O, or U. */
const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const CODE_LENGTH = 8;

/** A new short code: 8 Crockford base32 characters, 40 random bits. */
export function makeCode(randomBytes: (length: number) => Uint8Array = nacl.randomBytes): string {
	const bytes = randomBytes(5);
	let bits = 0n;
	for (const byte of bytes) bits = (bits << 8n) | BigInt(byte);
	let code = "";
	for (let place = CODE_LENGTH - 1; place >= 0; place -= 1) code += CODE_ALPHABET[Number((bits >> BigInt(place * 5)) & 31n)];
	return code;
}

/** A code as Settings, Phone shows it: `XXXX-XXXX`. */
export const formatCode = (code: string): string => `${code.slice(0, 4)}-${code.slice(4)}`;

/**
 * A typed code as the desktop made it, or null when it is not one: case,
 * spaces and dashes do not matter, and O is read as 0, I and L as 1.
 */
export function readCode(text: string): string | null {
	const code = text.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
	if (code.length !== CODE_LENGTH || [...code].some(character => !CODE_ALPHABET.includes(character))) return null;
	return code;
}

const CODE_TOKEN = new RegExp(`^([${CODE_ALPHABET}]{${CODE_LENGTH}})\\.([A-Za-z0-9_-]{43})$`);

/** The token a phone pairing by code sends: the code, a dot, and 32 random bytes of its own (base64url), which stay its token. */
export function codeToken(code: string, randomBytes: (length: number) => Uint8Array = nacl.randomBytes): string {
	return `${code}.${b64url(randomBytes(32))}`;
}

/** The code part of a token made by `codeToken`, or null for any other token. */
export function codeOfToken(token: string): string | null {
	const match = CODE_TOKEN.exec(token);
	return match === null || fromB64url(match[2]!)?.length !== 32 ? null : match[1]!;
}

/** What OFFER_PATH answers: the offer's public part. No endpoint: the page uses its own origin. */
export interface PublicOffer {
	v: 1;
	publicKeyB64: string;
	deviceId: string;
	desktopName: string;
}

export function publicOffer(offer: OfferData): PublicOffer {
	return { v: 1, publicKeyB64: b64(offer.publicKey), deviceId: offer.deviceId, desktopName: offer.desktopName };
}

/** The offer's public part read from OFFER_PATH's answer, or null when it is not one this version made. */
export function readPublicOffer(value: unknown): Omit<OfferData, "token"> | null {
	if (typeof value !== "object" || value === null) return null;
	const { v, publicKeyB64, deviceId, desktopName } = value as Record<string, unknown>;
	if (v !== 1 || typeof publicKeyB64 !== "string" || typeof deviceId !== "string" || typeof desktopName !== "string") return null;
	const publicKey = fromB64(publicKeyB64);
	if (publicKey?.length !== nacl.box.publicKeyLength || fromB64url(deviceId)?.length !== 12 || desktopName.length > 32) return null;
	return { publicKey, deviceId, desktopName };
}
