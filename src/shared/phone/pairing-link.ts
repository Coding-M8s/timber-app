/**
 * The pairing link the desktop prints, `http://<address>:<port>/#<token>`.
 * The token is after `#`, so a browser never sends it in a request line: the
 * page reads it and says it in `hello` over the socket.
 */

/** A token is 32 random bytes or more, in base64url: 43 characters or more. */
const TOKEN = /^[A-Za-z0-9_-]{43,}$/;

export type PairingLinkRead =
	| { ok: true; origin: string; token: string }
	| { ok: false; reason: string };

export function pairingLink(host: string, port: number, token: string): string {
	// An IPv6 address goes in brackets, as a URL needs it.
	const shown = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
	return `http://${shown}:${port}/#${token}`;
}

export function readPairingLink(text: string): PairingLinkRead {
	let url: URL;
	try {
		url = new URL(text.trim());
	} catch {
		return { ok: false, reason: "Paste the whole link Timber printed, starting with http://." };
	}
	if (url.protocol !== "http:") return { ok: false, reason: "Paste the whole link Timber printed, starting with http://." };
	const token = url.hash.slice(1);
	if (token === "") return { ok: false, reason: "This link has no pairing code after #. Copy the whole link again." };
	if (!TOKEN.test(token)) return { ok: false, reason: "This pairing code is cut short or is not one Timber made. Copy the whole link again." };
	return { ok: true, origin: url.origin, token };
}
