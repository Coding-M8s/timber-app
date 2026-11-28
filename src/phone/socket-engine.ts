import type { PhoneEngine, PhoneEngineMethod } from "../shared/phone/methods";
import { type HelloResult, PHONE_CLOSE, PHONE_SOCKET_PATH, parseServerMessage } from "../shared/phone/protocol";

/**
 * The phone page's Engine: the desktop's own handlers, called over the
 * bridge's WebSocket (see docs/phone.md). Screens take a `PhoneEngine` and
 * never see the socket. Request ids are a counter, so nothing here needs
 * crypto.randomUUID or crypto.subtle, which a phone's plain http page lacks.
 */

export type Connection =
	| { state: "connecting" }
	| { state: "connected" }
	/** The desktop is of another build: the page reloads to get its page. */
	| { state: "stale"; build: string }
	/** The desktop refused the token. */
	| { state: "refused"; message: string }
	/** The socket never opened, or the desktop did not answer hello in time. */
	| { state: "unreachable" }
	/** The desktop has too many sockets waiting to say hello. */
	| { state: "busy" }
	/** The socket closed after hello; `replaced` when another phone paired. */
	| { state: "lost"; replaced: boolean };

export interface SocketEngine extends PhoneEngine {
	/** Open the socket and say hello. Answers how that went; never throws. */
	connect(): Promise<Connection>;
	connection(): Connection;
	/** Called on every change of the connection. Answers a function that stops it. */
	onChange(listener: (connection: Connection) => void): () => void;
	close(): void;
}

export interface SocketEngineOptions {
	/** The desktop's http origin, such as `http://192.168.1.20:7420`. */
	origin: string;
	token: string;
	/** The build of this page. */
	build: string;
	/** How long a request may wait for its answer. */
	timeoutMs?: number;
}

export const NOT_CONNECTED = "Not connected to Timber.";

/** A request that got no answer in time, told apart from an error the desktop answered. */
class TimedOut extends Error {}

interface Waiting {
	done: (value: unknown) => void;
	failed: (error: Error) => void;
	timer: ReturnType<typeof setTimeout>;
}

export function createSocketEngine(options: SocketEngineOptions): SocketEngine {
	const { origin, token, build, timeoutMs = 15_000 } = options;
	const socketUrl = `${origin.replace(/^http/, "ws")}${PHONE_SOCKET_PATH}`;
	let connection: Connection = { state: "lost", replaced: false };
	let socket: WebSocket | null = null;
	let lastId = 0;
	const waiting = new Map<number, Waiting>();
	const listeners = new Set<(connection: Connection) => void>();

	function change(next: Connection): void {
		connection = next;
		for (const listener of listeners) listener(next);
	}

	function failAll(): void {
		for (const [id, entry] of waiting) {
			clearTimeout(entry.timer);
			entry.failed(new Error(NOT_CONNECTED));
			waiting.delete(id);
		}
	}

	function send(on: WebSocket, method: string, params?: unknown): Promise<unknown> {
		lastId += 1;
		const id = lastId;
		return new Promise((done, failed) => {
			const timer = setTimeout(() => {
				waiting.delete(id);
				failed(new TimedOut("Timber did not answer in time."));
			}, timeoutMs);
			waiting.set(id, { done, failed, timer });
			on.send(JSON.stringify({ id, method, params }));
		});
	}

	function call(method: PhoneEngineMethod, params?: unknown): Promise<unknown> {
		if (connection.state !== "connected" || socket === null) return Promise.reject(new Error(NOT_CONNECTED));
		return send(socket, method, params);
	}

	function connect(): Promise<Connection> {
		socket?.close();
		failAll();
		change({ state: "connecting" });
		const opening = new WebSocket(socketUrl);
		socket = opening;
		let opened = false;
		let settled = false;
		return new Promise(resolve => {
			const settle = (next: Connection) => {
				if (socket === opening) change(next);
				if (!settled) {
					settled = true;
					resolve(next);
				}
			};
			opening.addEventListener("message", event => {
				const message = parseServerMessage(String(event.data));
				if (message === null || !("id" in message)) return;
				const entry = waiting.get(message.id);
				if (!entry) return;
				waiting.delete(message.id);
				clearTimeout(entry.timer);
				if ("error" in message) entry.failed(new Error(message.error));
				else entry.done(message.result);
			});
			opening.addEventListener("open", () => {
				opened = true;
				send(opening, "hello", { token, build }).then(
					result => {
						const hello = result as HelloResult;
						settle(hello.stale ? { state: "stale", build: hello.build } : { state: "connected" });
					},
					(error: Error) => {
						// Only an answer from the desktop refuses the token. No answer in time is a desktop not there.
						if (!(error instanceof TimedOut)) return settle({ state: "refused", message: error.message });
						settle({ state: "unreachable" });
						opening.close();
					},
				);
			});
			opening.addEventListener("close", event => {
				if (socket === opening) {
					socket = null;
					failAll();
				}
				if (!opened) return settle({ state: "unreachable" });
				if (event.code === PHONE_CLOSE.busy) return settle({ state: "busy" });
				if (event.code === PHONE_CLOSE.stale || event.code === PHONE_CLOSE.refused) {
					// The answer to hello said why, and came first.
					if (!settled) settle(event.code === PHONE_CLOSE.refused ? { state: "refused", message: "Timber refused this pairing code." } : { state: "stale", build: "" });
					return;
				}
				if (!settled) return settle({ state: "unreachable" });
				if (socket === null && connection.state === "connected") change({ state: "lost", replaced: event.code === PHONE_CLOSE.replaced });
			});
		});
	}

	return {
		connect,
		connection: () => connection,
		onChange(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		close() {
			const open = socket;
			socket = null;
			open?.close();
			failAll();
		},
		listRepositories: () => call("listRepositories") as ReturnType<PhoneEngine["listRepositories"]>,
		listTerminals: () => call("listTerminals") as ReturnType<PhoneEngine["listTerminals"]>,
	};
}
