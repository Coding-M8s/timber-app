/**
 * The messages between the phone page and the desktop's phone bridge (see
 * docs/phone.md), one JSON text per WebSocket message. Both sides read them
 * with these parsers, which are pure, so the bridge and the page agree.
 *
 * Since secure pairing (#451) the messages above travel inside an encrypted
 * channel (see secure-channel.ts): a clear hello and answer made from the
 * long-term keys, then `{ n, b }` frames under per-connection keys. The
 * parsers here read the decrypted JSON text.
 *
 * A request is `{ id, method, params }` and is answered `{ id, result }` or
 * `{ id, error }`. An event, which the desktop sends to the paired phone
 * only (see `PhoneEvents` in ./methods.ts), is `{ event, data }`.
 */

/** The port the bridge listens on. */
export const PHONE_PORT = 7420;

/** How long a new socket has to say hello with the token before it is closed. */
export const HELLO_TIMEOUT_MS = 5000;

/** The largest message the bridge takes from a phone. A larger one closes the socket. */
export const MAX_MESSAGE_BYTES = 64 * 1024;

/**
 * Whether a request fits in one message the bridge takes (`MAX_MESSAGE_BYTES`).
 * The sealed frame carries the JSON as base64, so it grows by a third; the
 * rest is room for the request's id and method, the box's tag, and the frame.
 */
export function fitsOneMessage(params: unknown): boolean {
	const bytes = new TextEncoder().encode(JSON.stringify(params)).length;
	return bytes <= Math.floor(MAX_MESSAGE_BYTES * 3 / 4) - 1024;
}

/** How many phone reads may run at once, over every socket, since a read runs on after its socket closes. One over it is answered with an error, and the socket stays open. */
export const MAX_READS_IN_FLIGHT = 8;

/** How many reads the phone page runs at once, the rest waiting their turn: under `MAX_READS_IN_FLIGHT`, which leaves room for a second phone. */
export const PAGE_READS_AT_ONCE = 6;

/** The error for a read past `MAX_READS_IN_FLIGHT`. The page's engine asks again after it. */
export const READS_BUSY = "Timber is busy with this phone's other reads. Try again in a moment.";

/** The path of the WebSocket, beside the page. */
export const PHONE_SOCKET_PATH = "/ws";

/** Why the bridge closed a socket, as the close code the page reads. */
export const PHONE_CLOSE = {
	/** A message that is not a request. */
	badMessage: 4400,
	/** The phone is not known, or the desktop refused it after a hello (a used code, or a removed phone). */
	refused: 4401,
	/** The same phone connected again, for example from another tab, and this socket was let go. */
	replaced: 4409,
	/** No hello in time. */
	lateHello: 4408,
	/** The page was built for another desktop build. It reloads itself. */
	stale: 4426,
	/** The phone was removed on the desktop, told in an encrypted frame first. */
	revoked: 4403,
	/** Too many sockets are waiting to say hello. */
	busy: 4429,
} as const;

export interface PhoneRequest {
	id: number;
	method: string;
	params: unknown;
}

export type PhoneAnswer = { id: number; result: unknown } | { id: number; error: string };

export interface PhoneEvent {
	event: string;
	data: unknown;
}

export type ServerMessage = PhoneAnswer | PhoneEvent;

/** The JSON object in `text`, or null for anything else. */
export function readJson(text: string): Record<string, unknown> | null {
	try {
		const value: unknown = JSON.parse(text);
		return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
	} catch {
		return null;
	}
}

const isId = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value);

/** A request from the phone, or null for anything else. */
export function parseRequest(text: string): PhoneRequest | null {
	const value = readJson(text);
	if (value === null || !isId(value.id) || typeof value.method !== "string") return null;
	return { id: value.id, method: value.method, params: value.params };
}

/** An answer or an event from the desktop, or null for anything else. */
export function parseServerMessage(text: string): ServerMessage | null {
	const value = readJson(text);
	if (value === null) return null;
	if (typeof value.event === "string") return { event: value.event, data: value.data };
	if (!isId(value.id)) return null;
	if ("error" in value) return typeof value.error === "string" ? { id: value.id, error: value.error } : null;
	if ("result" in value) return { id: value.id, result: value.result };
	return null;
}
