import nacl from "tweetnacl";
import type { OfferData } from "./offer";
import { b64, fromB64 } from "./secure-channel";

/**
 * A desktop paired with, as the phone page keeps the one it has (see
 * docs/phone.md), and the app each of my computers (issue 1648). The keys are base64. The phone's public key is not kept: it
 * is made again from its secret key.
 */
export interface SavedDesktop {
	/** The desktop's http or https origin, such as `http://192.168.1.20:7420` or `https://desk.tail1234.ts.net:7420`. */
	origin: string;
	/** The desktop's long-term public key, pinned from the QR offer. */
	desktopKey: string;
	desktopName: string;
	deviceId: string;
	deviceToken: string;
	phoneSecretKey: string;
	/** The name typed for this computer when it paired (issue 1647). Absent on a phone, which names itself. */
	name?: string;
	/** This pairing was asked for and showed its check (issue 1224): kept only while it is pending. */
	asked?: true;
}

export const serializeSavedDesktop = (saved: SavedDesktop): string => JSON.stringify(saved);

function isKey(value: unknown): value is string {
	return typeof value === "string" && fromB64(value)?.length === nacl.box.publicKeyLength;
}

/** The saved desktop in `text`, or null when it is missing, cut short, or not one this page made. */
export function parseSavedDesktop(text: string | null): SavedDesktop | null {
	if (text === null) return null;
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return null;
	}
	if (typeof value !== "object" || value === null) return null;
	const { origin, desktopKey, desktopName, deviceId, deviceToken, phoneSecretKey } = value as Record<string, unknown>;
	if (typeof origin !== "string" || typeof desktopName !== "string" || typeof deviceId !== "string" || typeof deviceToken !== "string") return null;
	if (deviceId === "" || deviceToken === "" || !isKey(desktopKey) || !isKey(phoneSecretKey)) return null;
	try {
		const { protocol } = new URL(origin);
		if (protocol !== "http:" && protocol !== "https:") return null;
	} catch {
		return null;
	}
	const { asked, name } = value as { asked?: unknown; name?: unknown };
	return { origin, desktopKey, desktopName, deviceId, deviceToken, phoneSecretKey, ...(typeof name === "string" && { name }), ...(asked === true && { asked: true as const }) };
}

/** What the socket engine takes to connect to a saved desktop. */
export function engineKeys(saved: SavedDesktop): { desktopKey: Uint8Array; phoneKeys: nacl.BoxKeyPair } {
	const desktopKey = fromB64(saved.desktopKey);
	const secret = fromB64(saved.phoneSecretKey);
	if (desktopKey === null || secret === null) throw new Error("The saved desktop has a key that is not base64.");
	return { desktopKey, phoneKeys: nacl.box.keyPair.fromSecretKey(secret) };
}

/** A new saved desktop for an offer's data, with a fresh phone keypair. */
export function newSavedDesktop(origin: string, offer: { publicKey: Uint8Array; desktopName: string; deviceId: string; token: string }): SavedDesktop {
	return {
		origin,
		desktopKey: b64(offer.publicKey),
		desktopName: offer.desktopName,
		deviceId: offer.deviceId,
		deviceToken: offer.token,
		phoneSecretKey: b64(nacl.box.keyPair().secretKey),
	};
}

/** Whether a desktop that just paired takes the place of another one saved before it, whose worktrees are not its own (issue 911). Pairing the same desktop again is not another. */
export const anotherDesktop = (saved: SavedDesktop | null, paired: SavedDesktop): boolean => saved !== null && saved.desktopKey !== paired.desktopKey;

/**
 * The desktop an offer pairs, as kept while pairing. Another try of the same offer keeps the keys of the one before,
 * which the desktop may have taken with the code, and takes the computer's `name` as it is typed now.
 */
export function pairingRecord(kept: SavedDesktop | null, { origin, offer }: { origin: string; offer: OfferData }, name?: string): SavedDesktop {
	const record = kept !== null && kept.deviceId === offer.deviceId && kept.origin === origin ? kept : newSavedDesktop(origin, offer);
	return name === undefined ? record : { ...record, name };
}
