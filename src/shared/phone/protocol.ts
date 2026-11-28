/**
 * The messages between the phone page and the desktop's phone bridge (see
 * docs/phone.md), one JSON text per WebSocket message. Both sides read them
 * with these parsers, which are pure, so the bridge and the page agree.
 *
 * A request is `{ id, method, params }` and is answered `{ id, result }` or
 * `{ id, error }`. An event, which nothing sends yet, is `{ event, data }`.
 */

/** The port the bridge listens on. */
export const PHONE_PORT = 7420;

/** How long a new socket has to say hello with the token before it is closed. */
export const HELLO_TIMEOUT_MS = 5000;

/** The largest message the bridge takes from a phone. A larger one closes the socket. */
export const MAX_MESSAGE_BYTES = 64 * 1024;

/** The path of the WebSocket, beside the page. */
export const PHONE_SOCKET_PATH = "/ws";

/** Why the bridge closed a socket, as the close code the page reads. */
export const PHONE_CLOSE = {
	/** A message that is not a request. */
	badMessage: 4400,
	/** No hello first, no token, or the wrong token. */
	refused: 4401,
	/** Another phone said hello with the token, and this one was let go. */
	replaced: 4409,
	/** No hello in time. */
	lateHello: 4408,
	/** The page was built for another desktop build. It reloads itself. */
	stale: 4426,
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

/** What `hello` carries: the token from the link, and the build of the page that says it. */
export interface HelloParams {
	token: string;
	build: string;
}

/** The answer to `hello`: the desktop's build, and whether the page is of another one. */
export interface HelloResult {
	build: string;
	stale: boolean;
}

function readJson(text: string): Record<string, unknown> | null {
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

/** The params of a hello, or null when they are not a token and a build. */
export function readHelloParams(params: unknown): HelloParams | null {
	if (typeof params !== "object" || params === null) return null;
	const { token, build } = params as Record<string, unknown>;
	return typeof token === "string" && typeof build === "string" ? { token, build } : null;
}
